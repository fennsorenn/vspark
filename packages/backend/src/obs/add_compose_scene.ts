/**
 * "Add to OBS" for a compose scene: puts it into OBS over the project's
 * obs-websocket connection, into OBS's current program scene or a new scene.
 *
 * - Without `config.obsWindowCapture` it is a **Browser Source** showing the
 *   scene's viewer, sized to the compose resolution.
 * - With it, a **Window Capture** source on the scene's off-screen output
 *   window (output_window/manager.ts): `window_capture` on Windows (matched by
 *   title), `xcomposite_input` on Linux X11 (matched by title + WM_CLASS). OBS
 *   builds without either (macOS, Wayland) get `window_capture_unsupported`;
 *   there is deliberately no silent fallback to a Browser Source.
 *
 * A source of the same name is reused — added to the target scene as another
 * scene item, its settings refreshed — so repeated adds don't pile up copies.
 * The source is fitted to the OBS canvas when the sizes differ.
 */
import { parentOf } from '@fennsorenn/mesh';
import {
  obsOutputWindowTitle,
  type ObsCommand,
  type ObsCommandReply,
} from '@vspark/shared';
import { composeViewerUrl, OUTPUT_WINDOW_X11_CLASS } from '../output_window/manager.js';

/** The part of ObsWsClient this needs (a fake in tests). */
export interface ObsRequester {
  request(
    requestType: string,
    requestData?: Record<string, unknown>
  ): Promise<Record<string, unknown>>;
}

export interface ComposeSceneForObs {
  id: string;
  projectId: string;
  name: string;
  width: number;
  height: number;
  config?: Record<string, unknown>;
}

/** Electron's window class on Windows (OBS treats it as generic and matches
 *  by title, which `priority: 1` asks for anyway). */
const WIN_ELECTRON_CLASS = 'Chrome_WidgetWin_1';
const WIN_ELECTRON_EXE = 'electron.exe';
/** OBS `window_priority`: 0 class, 1 title, 2 exe. */
const WIN_PRIORITY_TITLE = 1;

/** OBS's encoding of one part of a Windows `window` setting
 *  (libobs/util/windows/window-helpers.c `encode_dstr`). */
function encodeWindowPart(s: string): string {
  return s.replace(/#/g, '#22').replace(/:/g, '#3A');
}

export type WindowCaptureKind = 'window_capture' | 'xcomposite_input';

/** The settings that point a window-capture input at a window by title,
 *  with the mouse cursor left out of the capture. */
export function windowCaptureSettings(
  kind: WindowCaptureKind,
  title: string
): Record<string, unknown> {
  if (kind === 'window_capture')
    return {
      window: [title, WIN_ELECTRON_CLASS, WIN_ELECTRON_EXE]
        .map(encodeWindowPart)
        .join(':'),
      priority: WIN_PRIORITY_TITLE,
      cursor: false,
    };
  // "<id>\r\n<name>\r\n<class>": id 0 matches no window, so OBS looks the
  // window up by name and class (xcomposite-input.c `xcomp_find_window`).
  return {
    capture_window: `0\r\n${title}\r\n${OUTPUT_WINDOW_X11_CLASS}`,
    show_cursor: false,
  };
}

/** Name of the OBS source for a compose scene in either mode. */
export function obsSourceName(sceneName: string, mode: 'browser' | 'window'): string {
  const title = obsOutputWindowTitle(sceneName);
  return mode === 'window' ? `${title} (window)` : title;
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

export async function addComposeSceneToObs(
  obs: ObsRequester,
  args: {
    scene: ComposeSceneForObs;
    viewerOrigin: string;
    target: 'current' | 'new';
    sceneName?: string;
  }
): Promise<ObsCommandReply> {
  const { scene } = args;
  const width = Math.max(1, Math.round(scene.width || 1920));
  const height = Math.max(1, Math.round(scene.height || 1080));
  const mode = scene.config?.obsWindowCapture === true ? 'window' : 'browser';
  const sourceName = obsSourceName(scene.name, mode);

  try {
    let inputKind: string;
    let inputSettings: Record<string, unknown>;
    if (mode === 'window') {
      const res = await obs.request('GetInputKindList', { unversioned: true });
      const kinds = Array.isArray(res.inputKinds) ? (res.inputKinds as unknown[]) : [];
      const kind = (['window_capture', 'xcomposite_input'] as const).find((k) =>
        kinds.includes(k)
      );
      if (!kind) return { ok: false, error: 'window_capture_unsupported', mode };
      inputKind = kind;
      inputSettings = windowCaptureSettings(kind, obsOutputWindowTitle(scene.name));
    } else {
      inputKind = 'browser_source';
      inputSettings = {
        url: composeViewerUrl(args.viewerOrigin, scene.projectId, scene.id),
        width,
        height,
      };
    }

    // An existing source of that name: reuse it if it is the same kind.
    const inputs = (await obs.request('GetInputList')).inputs;
    const existing = (Array.isArray(inputs) ? inputs : []).find(
      (i) => str((i as Record<string, unknown>).inputName) === sourceName
    ) as Record<string, unknown> | undefined;
    if (existing) {
      const kind =
        str(existing.unversionedInputKind) || str(existing.inputKind);
      if (kind !== inputKind)
        return { ok: false, error: 'source_name_taken', sourceName, mode };
    }

    // The target scene.
    let sceneName: string;
    if (args.target === 'new') {
      sceneName = (args.sceneName ?? '').trim();
      if (!sceneName) return { ok: false, error: 'no_scene_name', mode };
      const list = (await obs.request('GetSceneList')).scenes;
      const taken = (Array.isArray(list) ? list : []).some(
        (s) => str((s as Record<string, unknown>).sceneName) === sceneName
      );
      if (taken) return { ok: false, error: 'scene_exists', sceneName, mode };
      await obs.request('CreateScene', { sceneName });
    } else {
      const cur = await obs.request('GetCurrentProgramScene');
      sceneName = str(cur.sceneName) || str(cur.currentProgramSceneName);
    }

    let sceneItemId: number;
    if (existing) {
      await obs.request('SetInputSettings', {
        inputName: sourceName,
        inputSettings,
        overlay: true,
      });
      const inScene = await obs
        .request('GetSceneItemId', { sceneName, sourceName })
        .then((r) => r.sceneItemId as number)
        .catch(() => null);
      if (typeof inScene === 'number')
        return {
          ok: true,
          sceneName,
          sourceName,
          mode,
          reused: true,
          alreadyInScene: true,
        };
      sceneItemId = (await obs.request('CreateSceneItem', { sceneName, sourceName }))
        .sceneItemId as number;
    } else {
      sceneItemId = (
        await obs.request('CreateInput', {
          sceneName,
          inputName: sourceName,
          inputKind,
          inputSettings,
        })
      ).sceneItemId as number;
    }

    // Fit to the canvas when the compose resolution differs from it.
    const video = await obs.request('GetVideoSettings');
    const cw = Number(video.baseWidth) || 0;
    const ch = Number(video.baseHeight) || 0;
    if (cw > 0 && ch > 0 && (cw !== width || ch !== height)) {
      await obs.request('SetSceneItemTransform', {
        sceneName,
        sceneItemId,
        sceneItemTransform: {
          positionX: 0,
          positionY: 0,
          alignment: 5, // top-left
          boundsType: 'OBS_BOUNDS_SCALE_INNER',
          boundsAlignment: 0, // centre
          boundsWidth: cw,
          boundsHeight: ch,
        },
      });
    }

    return { ok: true, sceneName, sourceName, mode, reused: !!existing };
  } catch (e) {
    return {
      ok: false,
      error: 'obs_error',
      message: e instanceof Error ? e.message : String(e),
      mode,
    };
  }
}

/** Answer one `obs_command` request. */
export async function handleObsCommand(
  cmd: ObsCommand,
  deps: {
    /** The project's identified OBS client, or null. */
    clientFor: (projectId: string) => ObsRequester | null;
    /** A compose_layer document by id. */
    composeLayer: (id: string) => Record<string, unknown> | undefined;
    viewerOrigin: string;
  }
): Promise<ObsCommandReply> {
  if (cmd?.action !== 'add_compose_scene') return { ok: false, error: 'unknown_action' };
  const doc = deps.composeLayer(cmd.composeSceneId);
  if (!doc || doc.kind !== 'compose_scene' || parentOf(doc)?.id !== cmd.projectId)
    return { ok: false, error: 'not_found' };
  const client = deps.clientFor(cmd.projectId);
  if (!client) return { ok: false, error: 'not_connected' };
  return addComposeSceneToObs(client, {
    scene: { ...doc, projectId: cmd.projectId } as unknown as ComposeSceneForObs,
    viewerOrigin: deps.viewerOrigin,
    target: cmd.target === 'new' ? 'new' : 'current',
    sceneName: cmd.sceneName,
  });
}
