/**
 * The autoplay anchor: when an autoplay video or audio entity starts.
 *
 * Every player follows the entity's shared playback document
 * (@vspark/shared/mediaPlayback), so "autoplay" can no longer mean "each
 * player starts when it loads" — viewers would each start at their own
 * moment. This server writes the anchor instead (decided by the user,
 * 2026-12-11): an autoplay video starts when it becomes shown (its own flag
 * or a graph's `visible` override, and every parent's), restarts each time
 * it is shown again, and when its source or autoplay setting changes. Audio
 * is not hidden by visibility, so an autoplay audio entity starts when it
 * appears.
 *
 * With an OBS connection, a compose layer counts as shown only while OBS has
 * its compose scene on air (obs/onAir.ts), so its video starts at the moment
 * OBS switches to a scene showing it (D3). Without one, visibility alone.
 *
 * A document that already exists is left alone at boot: it was persisted
 * with its anchor, so a looping video carries on in phase across a restart.
 * Only entities of our own projects: a collaborator's server anchors its own.
 */
import {
  autoplayFrom,
  emptyMediaPlayback,
  type MediaPlaybackDoc,
} from '@vspark/shared/mediaPlayback';
import type { MediaTargetKind } from '@vspark/shared';
import { getDb } from '../db/index.js';
import { isProjectActive } from '../projects/activation.js';
import { getMeshCollection } from '../mesh/index.js';
import { onAirScenes, onOnAirChange } from '../obs/onAir.js';
import { overrideCollection, overrideKey } from '../mesh/runtime.js';
import { mediaPlaybackOf, putMediaPlayback } from './manager.js';

type Dto = Record<string, unknown>;

/** What decides an entity's autoplay. */
export interface MediaSpec {
  autoplay: boolean;
  /** Changes when the entity's own media changes. */
  source: string;
  /** Video is anchored to being shown; audio is not hidden by visibility. */
  followsVisibility: boolean;
}

const obj = (v: unknown): Dto => (v && typeof v === 'object' ? (v as Dto) : {});

/** The autoplay inputs of a media entity, or null for anything else. */
export function mediaSpecOf(kind: MediaTargetKind, doc: Dto): MediaSpec | null {
  if (kind === 'compose_layer') {
    const cfg = obj(doc.config);
    const source = String(doc.assetId ?? cfg.url ?? '');
    if (doc.kind === 'video')
      return {
        autoplay: cfg.autoplay !== false,
        source,
        followsVisibility: true,
      };
    if (doc.kind === 'audio')
      return {
        autoplay: cfg.autoplay === true,
        source,
        followsVisibility: false,
      };
    return null;
  }
  const comps = obj(doc.components);
  if (doc.kind === 'video') {
    const v = obj(comps.video);
    return {
      autoplay: v.autoplay !== false,
      source: String(v.sourceUrl ?? ''),
      followsVisibility: true,
    };
  }
  if (doc.kind === 'audio') {
    const a = obj(comps.audio);
    return {
      autoplay: a.autoplay !== false,
      source: String(a.sourceUrl ?? ''),
      followsVisibility: false,
    };
  }
  return null;
}

/** What the anchor remembers per entity between passes. */
export interface AnchorState {
  shown: boolean;
  autoplay: boolean;
  source: string;
}

/**
 * The write (if any) for one entity, given what it was last pass (`prev`,
 * undefined on first sight) and is now. Pure, for tests.
 */
export function anchorDecision(
  prev: AnchorState | undefined,
  now: AnchorState,
  doc: MediaPlaybackDoc | undefined
): 'start' | 'stop' | null {
  const live = now.autoplay && now.shown;
  if (!prev) return live && !doc ? 'start' : null;
  if (!now.autoplay) {
    return prev.autoplay &&
      doc?.origin === 'autoplay' &&
      doc.state === 'playing'
      ? 'stop'
      : null;
  }
  if (!live) return null;
  if (!prev.shown || !prev.autoplay || prev.source !== now.source)
    return 'start';
  return null;
}

const KINDS: { rtype: MediaTargetKind; table: string }[] = [
  { rtype: 'compose_layer', table: 'compose_layers' },
  { rtype: 'scene_node', table: 'scene_nodes' },
];

const states = new Map<string, AnchorState>();
const stops: (() => void)[] = [];

function ownProject(id: unknown): boolean {
  return (
    typeof id === 'string' &&
    !!getDb()
      .prepare('SELECT 1 FROM projects WHERE id = ? AND owner_peer_id IS NULL')
      .get(id)
  );
}

function visibleOverride(kind: MediaTargetKind, id: string): unknown {
  return overrideCollection()?.get(overrideKey(kind, id, 'visible'))?.value;
}

/** Shown: its own flag (or a graph's `visible` override) and every parent's. */
function isShown(kind: MediaTargetKind, id: string, depth = 0): boolean {
  if (depth > 64) return false;
  const doc = getMeshCollection(kind)?.get(id);
  if (!doc) return true; // the parent chain ends (a scene root)
  const ov = visibleOverride(kind, id);
  const own =
    typeof ov === 'boolean'
      ? ov
      : kind === 'compose_layer'
        ? doc.visible !== false
        : doc.hidden !== true;
  if (!own) return false;
  const parent = doc.parentId;
  return typeof parent === 'string' && parent
    ? isShown(kind, parent, depth + 1)
    : true;
}

/** One pass over every media entity: write what changed. */
export function evaluateAutoplay(now = Date.now()): void {
  const seen = new Set<string>();
  // Passes run on every burst of edits (a drag): ask the database once per
  // project per pass.
  const owned = new Map<unknown, boolean>();
  const active = new Map<unknown, boolean>();
  const isActive = (projectId: unknown) => {
    let v = active.get(projectId);
    if (v === undefined)
      active.set(
        projectId,
        (v = typeof projectId === 'string' && isProjectActive(projectId))
      );
    return v;
  };
  const isOwn = (projectId: unknown) => {
    let v = owned.get(projectId);
    if (v === undefined) owned.set(projectId, (v = ownProject(projectId)));
    return v;
  };
  // With an OBS connection a compose layer is shown only while OBS has its
  // scene on air, so a video starts when OBS switches to it (D3).
  const airs = new Map<string, Set<string> | null>();
  const onAirOk = (kind: MediaTargetKind, doc: Dto): boolean => {
    if (kind !== 'compose_layer') return true;
    const projectId = String(doc.projectId);
    if (!airs.has(projectId)) airs.set(projectId, onAirScenes(projectId));
    const set = airs.get(projectId);
    return !set || set.has(String(doc.rootComposeSceneId));
  };
  for (const { rtype } of KINDS) {
    const col = getMeshCollection(rtype);
    if (!col) continue;
    for (const doc of col.all()) {
      const spec = mediaSpecOf(rtype, doc);
      if (!spec) continue;
      const id = String(doc.id);
      if (!isOwn(doc.projectId)) continue;
      seen.add(id);
      // An inactive project counts as not shown: its media stops, and starts
      // again when it is switched on (projects/activation.ts).
      const state: AnchorState = {
        shown:
          isActive(doc.projectId) &&
          (spec.followsVisibility
            ? isShown(rtype, id) && onAirOk(rtype, doc)
            : true),
        autoplay: spec.autoplay,
        source: spec.source,
      };
      const cur = mediaPlaybackOf(id);
      const what = anchorDecision(states.get(id), state, cur);
      states.set(id, state);
      if (what === 'start')
        putMediaPlayback(
          autoplayFrom(cur ?? emptyMediaPlayback(rtype, id), now)
        );
      else if (what === 'stop' && cur)
        putMediaPlayback({
          ...cur,
          state: 'stopped',
          startEpoch: null,
          pausedAtT: null,
        });
    }
  }
  for (const id of [...states.keys()]) if (!seen.has(id)) states.delete(id);
}

/** Watch media entities, their parents and `visible` overrides. */
export function startAutoplayAnchor(): void {
  stopAutoplayAnchor();
  evaluateAutoplay();
  let queued = false;
  const queue = () => {
    if (queued) return;
    queued = true;
    // One pass per burst of changes (a whole tree arriving at once).
    queueMicrotask(() => {
      queued = false;
      evaluateAutoplay();
    });
  };
  for (const { rtype } of KINDS) {
    const col = getMeshCollection(rtype);
    if (col) stops.push(col.observe('**', queue));
  }
  stops.push(onOnAirChange(queue));
  const ov = overrideCollection();
  if (ov)
    stops.push(
      // Graphs write overrides many times a second; only `visible` ones (and
      // removals, which carry no document) can show or hide an entity.
      ov.observe('**', (c) => {
        if (!c.doc || c.doc.paramPath === 'visible') queue();
      })
    );
}

export function stopAutoplayAnchor(): void {
  for (const s of stops.splice(0)) s();
  states.clear();
}
