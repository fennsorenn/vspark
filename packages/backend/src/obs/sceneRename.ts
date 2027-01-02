/**
 * Carry a compose scene's rename over to OBS.
 *
 * A compose scene's name is in what "Add to OBS" made of it: the output
 * window's title (which a window capture looks for), the source's name and,
 * for a new OBS scene, that scene's name. After a rename the window capture
 * would look for a window that is gone, so:
 *
 * - every window capture pointing at the old title is pointed at the new one;
 * - a source still carrying the name vspark gave it is renamed;
 * - an OBS scene still carrying the old compose scene name, and holding one
 *   of those sources, is renamed.
 *
 * A name the user changed in OBS since is left as it is, and nothing is
 * renamed onto a name OBS already uses. Needs the OBS connection: a rename
 * while OBS is not connected is not carried over later.
 */
import { parentOf } from '@fennsorenn/mesh';
import {
  obsSourceName,
  windowCaptureSettings,
  type WindowCaptureKind,
} from './add_compose_scene.js';
import { composeSceneOfUrl, windowTitleOf, type ObsRequest } from './onAir.js';
import { obsOutputWindowTitle } from '@vspark/shared';

export interface ComposeSceneRename {
  projectId: string;
  sceneId: string;
  oldName: string;
  newName: string;
}

const WINDOW_KINDS: readonly WindowCaptureKind[] = [
  'xcomposite_input',
  'window_capture',
];

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** What was changed in OBS, for logs and tests. */
export interface RenameResult {
  /** Window captures now pointing at the new title. */
  retargeted: string[];
  /** Sources renamed (old → new). */
  sources: [string, string][];
  /** OBS scenes renamed (old → new). */
  scenes: [string, string][];
}

export async function followComposeSceneRename(
  request: ObsRequest,
  r: ComposeSceneRename
): Promise<RenameResult> {
  const out: RenameResult = { retargeted: [], sources: [], scenes: [] };
  if (r.oldName === r.newName) return out;
  const oldTitle = obsOutputWindowTitle(r.oldName);
  const newTitle = obsOutputWindowTitle(r.newName);

  const { inputs } = await request('GetInputList', {});
  const list = ((inputs ?? []) as Record<string, unknown>[]).map((i) => ({
    name: str(i.inputName),
    kind: str(i.inputKind ?? i.unversionedInputKind),
  }));
  const names = new Set(list.map((i) => i.name));
  // The sources (by current name) that show this compose scene.
  const ours: string[] = [];

  for (const input of list) {
    if (!input.name) continue;
    const settings = ((
      await request('GetInputSettings', { inputName: input.name })
    ).inputSettings ?? {}) as Record<string, unknown>;
    let mode: 'window' | 'browser' | null = null;
    if ((WINDOW_KINDS as readonly string[]).includes(input.kind)) {
      if (windowTitleOf(input.kind, settings) !== oldTitle) continue;
      mode = 'window';
      await request('SetInputSettings', {
        inputName: input.name,
        inputSettings: windowCaptureSettings(
          input.kind as WindowCaptureKind,
          newTitle
        ),
        overlay: true,
      });
      out.retargeted.push(input.name);
    } else if (composeSceneOfUrl(settings.url, r.projectId) === r.sceneId) {
      mode = 'browser';
    }
    if (!mode) continue;
    let name = input.name;
    const from = obsSourceName(r.oldName, mode);
    const to = obsSourceName(r.newName, mode);
    if (name === from && !names.has(to)) {
      await request('SetInputName', { inputName: from, newInputName: to });
      names.delete(from);
      names.add(to);
      out.sources.push([from, to]);
      name = to;
    }
    ours.push(name);
  }
  if (ours.length === 0) return out;

  // The OBS scene "Add to OBS" made with the compose scene's name.
  const { scenes } = await request('GetSceneList', {});
  const sceneNames = new Set(
    ((scenes ?? []) as Record<string, unknown>[]).map((s) => str(s.sceneName))
  );
  if (sceneNames.has(r.oldName) && !sceneNames.has(r.newName)) {
    const { sceneItems } = await request('GetSceneItemList', {
      sceneName: r.oldName,
    });
    const holds = ((sceneItems ?? []) as Record<string, unknown>[]).some((it) =>
      ours.includes(str(it.sourceName))
    );
    if (holds) {
      await request('SetSceneName', {
        sceneName: r.oldName,
        newSceneName: r.newName,
      });
      out.scenes.push([r.oldName, r.newName]);
    }
  }
  return out;
}

/** The fields of a compose-layer document the watcher reads. */
interface SceneDoc {
  id?: unknown;
  kind?: unknown;
  name?: unknown;
}

/**
 * Calls `onRename` for each compose scene whose name differs from the last
 * time `check` saw it. The first `check` only records the names.
 */
export function composeSceneRenameWatcher(
  onRename: (r: ComposeSceneRename) => void
): (docs: readonly SceneDoc[]) => void {
  let known: Map<string, { name: string; projectId: string }> | null = null;
  return (docs) => {
    const next = new Map<string, { name: string; projectId: string }>();
    for (const d of docs) {
      if (d.kind !== 'compose_scene' || typeof d.id !== 'string') continue;
      next.set(d.id, { name: str(d.name), projectId: parentOf(d)?.id ?? '' });
    }
    if (known)
      for (const [id, cur] of next) {
        const prev = known.get(id);
        if (prev && prev.name !== cur.name)
          onRename({
            projectId: cur.projectId,
            sceneId: id,
            oldName: prev.name,
            newName: cur.name,
          });
      }
    known = next;
  };
}
