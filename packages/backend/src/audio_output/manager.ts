/**
 * Project audio output: decides which open page plays a project's sound.
 *
 * Viewers and audio pages publish a `viewer_presence` document each. It hangs
 * off the page's own home, which the page decides; this server holds it in
 * its cache of the page's home while the page is linked, and the cache goes
 * (a `dropped` remove, no delete record) when the link drops. From those,
 * the project's `audio_settings` and what OBS has on air, this manager works
 * out the route (`routeAudio`, @vspark/shared/audioOutput) and publishes it as
 * the project's `audio_route` document; every page plays only what the route
 * gives it. In `app` mode it also asks for the transparent audio window of
 * the output-window app (output_window/manager.ts).
 */
import type { Collection, MeshPeer } from '@fennsorenn/mesh';
import {
  audioRouteId,
  audioSettingsId,
  defaultAudioSettings,
  routeAudio,
  viewerPresenceId,
  type AudioRouteDoc,
  type AudioSettingsDoc,
  type OnAirScenes,
  type ViewerPresenceDoc,
} from '@vspark/shared/audioOutput';
import { getDb } from '../db/index.js';
import {
  RUNTIME,
  typedCollection,
  ViewerPresenceModel,
} from '@vspark/shared/models';
import { getMeshCollection, putDoc } from '../mesh/stored.js';
import { onAirScenes, onOnAirChange } from '../obs/onAir.js';
import {
  isProjectActive,
  onProjectActivation,
} from '../projects/activation.js';

export const VIEWER_PRESENCE_RTYPE = 'viewer_presence';
export const AUDIO_ROUTE_RTYPE = 'audio_route';

type PresenceDoc = ViewerPresenceDoc & Record<string, unknown>;
type RouteDoc = AudioRouteDoc & Record<string, unknown>;

let _presence: Collection<PresenceDoc> | null = null;
let _routes: Collection<RouteDoc> | null = null;
const unsubs: (() => void)[] = [];
let scheduled = false;
/** What OBS has on air, per project (obs-websocket); null = unknown. */
let onAirOf: (projectId: string) => OnAirScenes = onAirScenes;
/** Told the projects that want an audio window (mode `app`). */
let audioWindowsOf: ((projectIds: string[]) => void) | null = null;
let lastWindows = '';

/** A tab may only publish its own presence: `vp:<its participant id>`.
 *  The tab decides it; this runs again when it reaches this server's cache
 *  of the tab's home (`origin` is the tab). */
export function guardPresence(
  doc: unknown,
  ctx: { origin: string }
): PresenceDoc {
  const d = doc as PresenceDoc;
  if (d.id !== viewerPresenceId(ctx.origin) && ctx.origin !== _ownId)
    throw new Error('A page publishes only its own presence.');
  if (typeof d.projectId !== 'string' || d.projectId === '')
    throw new Error('Presence needs a project.');
  return d;
}
let _ownId = '';

/** The presence type as this server checks it. */
export class ServerViewerPresence extends ViewerPresenceModel {
  static validate(doc: any, ctx: { origin: string }): any {
    return guardPresence(doc, ctx);
  }
}

/** Open the collections, grant our tabs, and route on every change. */
export function initAudioOutput(peer: MeshPeer): void {
  if (_presence) return;
  _ownId = peer.id;
  _presence = typedCollection<PresenceDoc>(peer, VIEWER_PRESENCE_RTYPE);
  _routes = typedCollection<RouteDoc>(peer, AUDIO_ROUTE_RTYPE);
  for (const [rtype, rights] of [
    // Pages decide their own presence (under their own home) and grant this
    // server read on it; the editor lists every page's presence through this.
    [VIEWER_PRESENCE_RTYPE, { read: true }],
    [AUDIO_ROUTE_RTYPE, { read: true }],
  ] as const)
    peer.grants.grant({
      id: 'tabs:' + rtype,
      grantee: peer.id,
      root: { rtype: 'home', id: peer.id },
      types: [rtype],
      rights,
    });
  // Observers also see a page's presence dropped with its link (a remove
  // with `dropped: true`), so the route follows pages closing.
  unsubs.push(_presence.observe('**', () => scheduleRoute()));
  unsubs.push(onOnAirChange(() => scheduleRoute()));
  // An inactive project has no audio window (nothing of it runs).
  unsubs.push(onProjectActivation(() => scheduleRoute()));
  const settings = getMeshCollection('audio_settings');
  if (settings) unsubs.push(settings.observe('**', () => scheduleRoute()));
  scheduleRoute();
}

/** Where on-air information comes from (obs/onAir.ts). */
export function setOnAirSource(fn: (projectId: string) => OnAirScenes): void {
  onAirOf = fn;
  scheduleRoute();
}

/** Who opens the audio windows (index.ts → output-window manager). */
export function setAudioWindowSink(fn: (projectIds: string[]) => void): void {
  audioWindowsOf = fn;
  lastWindows = '';
  scheduleRoute();
}

/** Something the route depends on changed: route again (batched). */
export function scheduleRoute(): void {
  if (scheduled) return;
  scheduled = true;
  queueMicrotask(() => {
    scheduled = false;
    routeAll();
  });
}

/** A project's audio settings (the defaults when none were saved). */
export function audioSettingsOf(projectId: string): AudioSettingsDoc {
  const doc = getMeshCollection('audio_settings')?.get(
    audioSettingsId(projectId)
  ) as AudioSettingsDoc | undefined;
  return doc ?? defaultAudioSettings(projectId);
}

/** Route every project of ours now. Returns the routes (tests). */
export function routeAll(): AudioRouteDoc[] {
  if (!_presence || !_routes) return [];
  const projects = (
    getDb()
      .prepare('SELECT id FROM projects WHERE owner_peer_id IS NULL')
      .all() as { id: string }[]
  ).map((r) => r.id);
  const byProject = new Map<string, ViewerPresenceDoc[]>();
  for (const p of _presence.all()) {
    const list = byProject.get(p.projectId) ?? [];
    list.push(p);
    byProject.set(p.projectId, list);
  }
  const out: AudioRouteDoc[] = [];
  const windows: string[] = [];
  for (const projectId of projects) {
    const settings = audioSettingsOf(projectId);
    if (settings.mode === 'app' && isProjectActive(projectId))
      windows.push(projectId);
    const prev = _routes.get(audioRouteId(projectId)) ?? null;
    const next = routeAudio(
      projectId,
      settings,
      byProject.get(projectId) ?? [],
      onAirOf(projectId),
      prev
    );
    out.push(next);
    if (!prev || JSON.stringify(prev) !== JSON.stringify(next))
      putDoc(_routes, next as RouteDoc, {
        channel: RUNTIME,
        parent: { rtype: 'project', id: projectId },
      });
  }
  const key = windows.sort().join(',');
  if (audioWindowsOf && key !== lastWindows) {
    lastWindows = key;
    audioWindowsOf(windows);
  }
  return out;
}

/** The route collection (tests), or null before init. */
export function audioRouteCollection(): Collection<RouteDoc> | null {
  return _routes;
}

/** The presence collection (tests), or null before init. */
export function viewerPresenceCollection(): Collection<PresenceDoc> | null {
  return _presence;
}

/** Test seam — the next init rebuilds against a fresh peer. */
export function resetAudioOutput(): void {
  for (const u of unsubs.splice(0)) u();
  _presence = null;
  _routes = null;
  _ownId = '';
  scheduled = false;
  lastWindows = '';
  onAirOf = onAirScenes;
  audioWindowsOf = null;
}
