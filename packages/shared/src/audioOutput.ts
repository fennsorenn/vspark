/**
 * Project audio output: which page plays a project's sound.
 *
 * Every viewer (OBS browser source, output window, browser tab) used to play
 * the project's sounds and its media audio to the local device, so with
 * several viewers every sound played several times. Now one place decides:
 *
 * - each viewer and audio page publishes a presence document
 *   ({@link ViewerPresenceDoc}) in its own home's tree: its server holds a
 *   cache of that home, which goes when the link to the page drops;
 * - the project's audio settings ({@link AudioSettingsDoc}) pick a mode;
 * - the backend works out the route ({@link routeAudio}) and publishes it
 *   ({@link AudioRouteDoc}); a page plays only what the route gives it.
 *
 * Modes (decided by the user, 2026-12-11):
 * - `auto` — one output window if any is open, else one OBS browser source,
 *   else one browser tab; one on air (OBS) is preferred.
 * - `manual` — the viewers of the picked compose scenes (a scene shown both
 *   in an output window and elsewhere plays in the window).
 * - `web` — a dedicated audio page added to OBS as a browser source.
 * - `app` — the audio page in a transparent window of the output-window app,
 *   for OBS Application Audio Capture (or a chosen output device).
 *
 * Project sounds (Play Sound cues) play on one page only; media audio plays on
 * every page the route names (manual mode with several scenes).
 */

export type AudioMode = 'auto' | 'manual' | 'web' | 'app';
export const AUDIO_MODES: readonly AudioMode[] = [
  'auto',
  'manual',
  'web',
  'app',
];

/** What a page is: a compose-scene viewer, a single-camera viewer, or the
 *  dedicated audio page. */
export type PresencePage = 'compose' | 'camera' | 'audio';
/** What it runs in: an output window (Electron), an OBS browser source, or
 *  an ordinary browser tab. */
export type PresenceSource = 'window' | 'obs' | 'browser';

/** An output device as a page in an output window sees it. */
export interface AudioDevice {
  /** The page's own id for the device (ids differ per browser profile). */
  id: string;
  label: string;
}

/** A viewer or audio page, while it is open. */
export interface ViewerPresenceDoc {
  /** `vp:<page's mesh participant id>` */
  id: string;
  projectId: string;
  page: PresencePage;
  /** The compose scene (compose page) or camera node (camera page) shown;
   *  null for the audio page. */
  sceneId: string | null;
  source: PresenceSource;
  /** OBS browser source: whether OBS shows the source in its program (its
   *  `obsSourceActiveChanged` event); null when unknown. */
  obsActive: boolean | null;
  /** Output window: the output devices it can play to. */
  devices?: AudioDevice[];
}

export const viewerPresenceId = (participantId: string): string =>
  `vp:${participantId}`;

/** The address of the page a presence id names (its home's id), or null
 *  when `id` is not a presence id. */
export const viewerPresenceHome = (id: string): string | null =>
  id.startsWith('vp:') && id.length > 'vp:'.length
    ? id.slice('vp:'.length)
    : null;

/** A project's audio settings (Settings → Audio). */
export interface AudioSettingsDoc {
  /** `as:<projectId>` */
  id: string;
  projectId: string;
  mode: AudioMode;
  /** Compose scenes: in `manual` the scenes whose viewers play; in `web` and
   *  `app` the scenes whose media the audio page plays when OBS doesn't say
   *  which are on air. */
  scenes: string[];
  /** Output device for pages in an output window, by label (a device's id
   *  differs per browser profile); null = the system default. */
  device: string | null;
}

export const audioSettingsId = (projectId: string): string => `as:${projectId}`;

export function defaultAudioSettings(projectId: string): AudioSettingsDoc {
  return {
    id: audioSettingsId(projectId),
    projectId,
    mode: 'auto',
    scenes: [],
    device: null,
  };
}

/** Why the route is what it is, for a hint on the Audio tab. */
export type AudioRouteNote =
  /** Nothing to play on: no viewer (or audio page, in web/app) is open. */
  | 'no-output'
  /** Auto picked one of several equal pages (no OBS on-air information). */
  | 'auto-guess'
  /** Manual: none of the picked scenes is open in a viewer. */
  | 'no-scene'
  | null;

/** Who plays a project's sound right now (written by the backend). */
export interface AudioRouteDoc {
  /** `ar:<projectId>` */
  id: string;
  projectId: string;
  /** Presence ids that play media audio (video/audio entities). */
  media: string[];
  /** The presence id that plays project sounds, or null. */
  cues: string | null;
  /** Audio page: the compose scenes whose media it plays. */
  scenes: string[];
  /** Output device label for pages in an output window (settings.device). */
  device: string | null;
  note: AudioRouteNote;
}

export const audioRouteId = (projectId: string): string => `ar:${projectId}`;

const SOURCE_RANK: Record<PresenceSource, number> = {
  window: 0,
  obs: 1,
  browser: 2,
};

/** What the backend knows about OBS: the compose scenes in its program scene
 *  (obs-websocket), or null without a connection. */
export type OnAirScenes = ReadonlySet<string> | null;

/** Is page `p` on air: by obs-websocket when connected, else by its own OBS
 *  browser-source event; null when unknown. */
export function onAirOf(
  p: ViewerPresenceDoc,
  onAir: OnAirScenes
): boolean | null {
  if (onAir) return p.sceneId !== null && onAir.has(p.sceneId);
  if (p.source === 'obs') return p.obsActive;
  return null;
}

/** The best of `cands`: on air first, then what played before (no flapping),
 *  then the stronger source, then by id. */
function pickOne(
  cands: readonly ViewerPresenceDoc[],
  onAir: OnAirScenes,
  prev: ReadonlySet<string>
): ViewerPresenceDoc | undefined {
  const score = (p: ViewerPresenceDoc) => [
    onAirOf(p, onAir) === true ? 0 : onAirOf(p, onAir) === null ? 1 : 2,
    prev.has(p.id) ? 0 : 1,
    SOURCE_RANK[p.source],
  ];
  return [...cands].sort((a, b) => {
    const sa = score(a);
    const sb = score(b);
    for (let i = 0; i < sa.length; i++)
      if (sa[i] !== sb[i]) return sa[i] - sb[i];
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  })[0];
}

/**
 * The route for a project: who plays its media audio and its sounds.
 * `presences` are the project's open pages; `prev` the route before (a page
 * that already plays keeps playing when nothing better appeared).
 */
export function routeAudio(
  settings: AudioSettingsDoc,
  presences: readonly ViewerPresenceDoc[],
  onAir: OnAirScenes,
  prev?: AudioRouteDoc | null
): AudioRouteDoc {
  const before = new Set(prev?.media ?? []);
  const route = (
    media: ViewerPresenceDoc[],
    note: AudioRouteNote,
    scenes: string[] = []
  ): AudioRouteDoc => ({
    id: audioRouteId(settings.projectId),
    projectId: settings.projectId,
    media: media.map((p) => p.id),
    cues: media[0]?.id ?? null,
    scenes,
    device: settings.device,
    note,
  });
  const viewers = presences.filter((p) => p.page !== 'audio');

  if (settings.mode === 'web' || settings.mode === 'app') {
    const pages = presences.filter(
      (p) =>
        p.page === 'audio' &&
        (settings.mode === 'app') === (p.source === 'window')
    );
    const page = pickOne(pages, null, before);
    return route(
      page ? [page] : [],
      page ? null : 'no-output',
      audioPageScenes(settings, viewers, onAir)
    );
  }

  if (settings.mode === 'manual') {
    const picked: ViewerPresenceDoc[] = [];
    for (const sceneId of settings.scenes) {
      const showing = viewers.filter(
        (p) => p.page === 'compose' && p.sceneId === sceneId
      );
      // A scene in an output window plays only there (decided, for now).
      const best = Math.min(...showing.map((p) => SOURCE_RANK[p.source]));
      const p = pickOne(
        showing.filter((s) => SOURCE_RANK[s.source] === best),
        onAir,
        before
      );
      if (p) picked.push(p);
    }
    return route(
      picked,
      viewers.length === 0 ? 'no-output' : picked.length ? null : 'no-scene'
    );
  }

  // auto: windows, else OBS browser sources, else browser tabs — one of them.
  for (const source of ['window', 'obs', 'browser'] as const) {
    const cands = viewers.filter((p) => p.source === source);
    if (!cands.length) continue;
    const p = pickOne(cands, onAir, before)!;
    const known = cands.some((c) => onAirOf(c, onAir) !== null);
    return route([p], cands.length > 1 && !known ? 'auto-guess' : null);
  }
  return route([], 'no-output');
}

/** The compose scenes the audio page plays the media of: those on air (OBS),
 *  else the picked ones, else those open in a viewer. */
export function audioPageScenes(
  settings: AudioSettingsDoc,
  viewers: readonly ViewerPresenceDoc[],
  onAir: OnAirScenes
): string[] {
  const compose = viewers.filter((p) => p.page === 'compose' && p.sceneId);
  if (onAir) return [...onAir].sort();
  const active = compose.filter((p) => p.obsActive === true);
  const from = active.length
    ? active.map((p) => p.sceneId!)
    : settings.scenes.length
      ? settings.scenes
      : compose.map((p) => p.sceneId!);
  return [...new Set(from)].sort();
}
