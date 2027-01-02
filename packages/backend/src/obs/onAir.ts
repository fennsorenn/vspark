/**
 * Which compose scenes OBS has on air, per project.
 *
 * Read over the project's obs-websocket connection (ws_manager.ts): the
 * current program scene is walked — nested scenes and groups included, hidden
 * items skipped — for the sources vspark adds to OBS ("Add to OBS",
 * add_compose_scene.ts): a browser source showing a compose scene's viewer
 * (matched by its URL), or a window capture of a compose scene's output
 * window (matched by its title). The scenes those include count as on air
 * too.
 *
 * Used by the audio output (which page plays, which scenes the audio page
 * plays — audio_output/manager.ts) and by autoplay, which restarts a video
 * when OBS switches to a scene showing it (media_control/autoplay.ts).
 * Without a connection a project's on-air set is unknown (null).
 */
import { sceneRootOf } from '../mesh/stored.js';
import { parentOf } from '@fennsorenn/mesh';
import { obsOutputWindowTitle } from '@vspark/shared';
import { getMeshCollection } from '../mesh/index.js';

/** Sends one obs-websocket request (the connection's `client.request`). */
export type ObsRequest = (
  type: string,
  data?: Record<string, unknown>
) => Promise<Record<string, unknown>>;

/** The compose scene a vspark viewer URL shows, if it is one of `projectId`. */
export function composeSceneOfUrl(
  url: unknown,
  projectId: string
): string | null {
  if (typeof url !== 'string') return null;
  const m = url.match(/\/viewer\/([^/?#]+)\/compose\/([^/?#]+)/);
  return m && decodeURIComponent(m[1]) === projectId
    ? decodeURIComponent(m[2])
    : null;
}

/** The window title a window-capture input points at (Windows
 *  `window_capture`: "title:class:exe", parts encoded; Linux
 *  `xcomposite_input`: "id\r\ntitle\r\nclass"). */
export function windowTitleOf(
  inputKind: string,
  settings: Record<string, unknown>
): string | null {
  if (inputKind === 'window_capture' && typeof settings.window === 'string') {
    const part = settings.window.split(':')[0] ?? '';
    return part.replace(/#3A/g, ':').replace(/#22/g, '#');
  }
  if (
    inputKind === 'xcomposite_input' &&
    typeof settings.capture_window === 'string'
  )
    return settings.capture_window.split('\r\n')[1] ?? null;
  return null;
}

interface SceneItem {
  sourceName?: string;
  sourceType?: string;
  inputKind?: string | null;
  isGroup?: boolean | null;
  sceneItemEnabled?: boolean;
}

/**
 * The compose scenes of `projectId` that OBS's program scene shows.
 * `sceneByTitle` maps an output window title to its compose scene id.
 */
export async function programComposeScenes(
  request: ObsRequest,
  projectId: string,
  sceneByTitle: ReadonlyMap<string, string>
): Promise<Set<string>> {
  const program = await request('GetCurrentProgramScene');
  const name = String(
    program.currentProgramSceneName ?? program.sceneName ?? ''
  );
  const out = new Set<string>();
  const visited = new Set<string>();
  const walk = async (scene: string, group: boolean): Promise<void> => {
    if (!scene || visited.has(scene) || visited.size > 64) return;
    visited.add(scene);
    const res = await request(
      group ? 'GetGroupSceneItemList' : 'GetSceneItemList',
      { sceneName: scene }
    );
    for (const item of (res.sceneItems ?? []) as SceneItem[]) {
      if (item.sceneItemEnabled === false || !item.sourceName) continue;
      if (item.isGroup) await walk(item.sourceName, true);
      else if (item.sourceType === 'OBS_SOURCE_TYPE_SCENE')
        await walk(item.sourceName, false);
      else if (item.inputKind) {
        const kind = item.inputKind;
        if (
          kind !== 'browser_source' &&
          kind !== 'window_capture' &&
          kind !== 'xcomposite_input'
        )
          continue;
        const settings = ((
          await request('GetInputSettings', { inputName: item.sourceName })
        ).inputSettings ?? {}) as Record<string, unknown>;
        const id =
          kind === 'browser_source'
            ? composeSceneOfUrl(settings.url, projectId)
            : (sceneByTitle.get(windowTitleOf(kind, settings) ?? '') ?? null);
        if (id) out.add(id);
      }
    }
  };
  await walk(name, false);
  return out;
}

/** Output window title → compose scene id, for a project's compose scenes. */
export function windowTitles(projectId: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const d of getMeshCollection('compose_layer')?.all() ?? [])
    if (d.kind === 'compose_scene' && parentOf(d)?.id === projectId)
      map.set(obsOutputWindowTitle(String(d.name ?? '')), String(d.id));
  return map;
}

/** `scenes` and every compose scene they include (scene_include layers). */
export function withIncludes(scenes: ReadonlySet<string>): Set<string> {
  const out = new Set(scenes);
  const layers = getMeshCollection('compose_layer')?.all() ?? [];
  let grew = true;
  while (grew) {
    grew = false;
    for (const l of layers) {
      const inc = (l.config as Record<string, unknown> | undefined)
        ?.includeSceneId;
      if (
        l.kind === 'scene_include' &&
        typeof inc === 'string' &&
        out.has(sceneRootOf('compose_layer', String(l.id))) &&
        !out.has(inc)
      ) {
        out.add(inc);
        grew = true;
      }
    }
  }
  return out;
}

const onAir = new Map<string, Set<string>>();
const listeners = new Set<(projectId: string) => void>();

/** A project's on-air compose scenes (includes added), or null when OBS isn't
 *  connected for it. */
export function onAirScenes(projectId: string): Set<string> | null {
  const raw = onAir.get(projectId);
  return raw ? withIncludes(raw) : null;
}

/** Set (or, with null, forget) what OBS has on air for a project. */
export function setOnAir(projectId: string, scenes: Set<string> | null): void {
  const prev = onAir.get(projectId);
  const same =
    scenes === null
      ? prev === undefined
      : !!prev &&
        prev.size === scenes.size &&
        [...scenes].every((s) => prev.has(s));
  if (same) return;
  if (scenes === null) onAir.delete(projectId);
  else onAir.set(projectId, scenes);
  for (const cb of listeners) cb(projectId);
}

/** Be told when a project's on-air scenes change. Returns the unsubscribe. */
export function onOnAirChange(cb: (projectId: string) => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** Test seam. */
export function resetOnAir(): void {
  onAir.clear();
  listeners.clear();
}
