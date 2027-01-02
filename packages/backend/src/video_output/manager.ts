/**
 * Project video output: which open pages render slowly.
 *
 * From the pages' `viewer_presence` documents (published for the audio
 * output, audio_output/manager.ts; held here in this server's cache of each
 * linked page's home, which goes when the page's link drops), the project's `video_settings` and what
 * OBS has on air, this works out the route (`routeVideo`,
 * @vspark/shared/videoOutput) and publishes it as the project's `video_route`
 * document. A compose-scene page listed there caps its frame rate.
 */
import type { Collection, MeshPeer } from '@fennsorenn/mesh';
import { RUNTIME, typedCollection } from '@vspark/shared/models';
import type {
  OnAirScenes,
  ViewerPresenceDoc,
} from '@vspark/shared/audioOutput';
import {
  defaultVideoSettings,
  routeVideo,
  videoRouteId,
  videoSettingsId,
  type VideoRouteDoc,
  type VideoSettingsDoc,
} from '@vspark/shared/videoOutput';
import { getDb } from '../db/index.js';
import { getMeshCollection, putDoc } from '../mesh/stored.js';
import { onAirScenes, onOnAirChange } from '../obs/onAir.js';
import { VIEWER_PRESENCE_RTYPE } from '../audio_output/manager.js';

export const VIDEO_ROUTE_RTYPE = 'video_route';

type RouteDoc = VideoRouteDoc & Record<string, unknown>;

let _presence: Collection<ViewerPresenceDoc & Record<string, unknown>> | null =
  null;
let _routes: Collection<RouteDoc> | null = null;
const unsubs: (() => void)[] = [];
let scheduled = false;
/** What OBS has on air, per project (obs-websocket); null = unknown. */
let onAirOf: (projectId: string) => OnAirScenes = onAirScenes;

/** Open the route collection, grant our tabs, and route on every change.
 *  Runs after the audio output opened the presence collection. */
export function initVideoOutput(peer: MeshPeer): void {
  if (_routes) return;
  _presence = typedCollection(peer, VIEWER_PRESENCE_RTYPE);
  _routes = typedCollection<RouteDoc>(peer, VIDEO_ROUTE_RTYPE);
  peer.grants.grant({
    id: 'tabs:' + VIDEO_ROUTE_RTYPE,
    grantee: peer.id,
    root: { rtype: 'home', id: peer.id },
    types: [VIDEO_ROUTE_RTYPE],
    rights: { read: true },
  });
  unsubs.push(_presence.observe('**', () => scheduleVideoRoute()));
  unsubs.push(onOnAirChange(() => scheduleVideoRoute()));
  const settings = getMeshCollection('video_settings');
  if (settings) unsubs.push(settings.observe('**', () => scheduleVideoRoute()));
  scheduleVideoRoute();
}

/** Where on-air information comes from (tests). */
export function setVideoOnAirSource(
  fn: (projectId: string) => OnAirScenes
): void {
  onAirOf = fn;
  scheduleVideoRoute();
}

/** Something the route depends on changed: route again (batched). */
export function scheduleVideoRoute(): void {
  if (scheduled) return;
  scheduled = true;
  queueMicrotask(() => {
    scheduled = false;
    routeAllVideo();
  });
}

/** A project's video settings (the defaults when none were saved). */
export function videoSettingsOf(projectId: string): VideoSettingsDoc {
  const doc = getMeshCollection('video_settings')?.get(
    videoSettingsId(projectId)
  ) as VideoSettingsDoc | undefined;
  return doc ?? defaultVideoSettings(projectId);
}

/** Route every project of ours now. Returns the routes (tests). */
export function routeAllVideo(): VideoRouteDoc[] {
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
  const out: VideoRouteDoc[] = [];
  for (const projectId of projects) {
    const next = routeVideo(
      projectId,
      videoSettingsOf(projectId),
      byProject.get(projectId) ?? [],
      onAirOf(projectId)
    );
    out.push(next);
    const prev = _routes.get(videoRouteId(projectId));
    if (!prev || JSON.stringify(prev) !== JSON.stringify(next))
      putDoc(_routes, next as RouteDoc, {
        channel: RUNTIME,
        parent: { rtype: 'project', id: projectId },
      });
  }
  return out;
}

/** The route collection (tests), or null before init. */
export function videoRouteCollection(): Collection<RouteDoc> | null {
  return _routes;
}

/** Test seam — the next init rebuilds against a fresh peer. */
export function resetVideoOutput(): void {
  for (const u of unsubs.splice(0)) u();
  _presence = null;
  _routes = null;
  scheduled = false;
  onAirOf = onAirScenes;
}
