import { create } from 'zustand';

/** What a viewer or audio page may play (see MediaState.outputAudio). */
export interface OutputAudio {
  media: boolean;
  cues: boolean;
  sinkId: string | null;
}

/** The captures the Media window runs: microphone (lip sync), camera
 *  (tracking). */
export interface MediaCapture {
  mic: boolean;
  camera: boolean;
}

/** Media in this tab: the Media window and its captures, editor audio
 *  preview, and what an output page may play. */
export interface MediaState {
  /** Whether audio (audio nodes + unmuted video) is audible in the EDITOR
   *  viewport. Off by default so authoring isn't noisy; the viewer/output page
   *  always plays audio regardless. Session-only, not persisted. */
  editorAudioPreviewEnabled: boolean;
  /** What a viewer or audio page may play, from the project's audio route
   *  (audio/output.ts): media audio, project sounds, and the output device
   *  (an id of this page's, output windows only). Audible until a route says
   *  otherwise, so a server without one plays as before. */
  outputAudio: OutputAudio;
  mediaModalOpen: boolean;
  setMediaModalOpen: (open: boolean) => void;
  /** Which captures this tab's Media window is running (lip sync from the
   *  microphone, tracking from the camera), so the top bar can show them
   *  while the window is hidden. Written by MediaInputWindow; the standalone
   *  `/media-input` tab runs in another tab and is not seen here. */
  mediaCapture: MediaCapture;
  setMediaCapture: (c: Partial<MediaCapture>) => void;
  /** Bumped by {@link stopMediaCapture}; MediaInputWindow stops the
   *  microphone and the camera whenever it changes. */
  mediaStopNonce: number;
  /** Ask the Media window to stop every capture it runs ("Stop all"). */
  stopMediaCapture: () => void;
  setEditorAudioPreviewEnabled: (on: boolean) => void;
  setOutputAudio: (o: OutputAudio) => void;
}

export const useMediaStore = create<MediaState>((set, get) => ({
  editorAudioPreviewEnabled: false,
  outputAudio: { media: true, cues: true, sinkId: null },
  mediaModalOpen: false,
  setMediaModalOpen: (open) => set({ mediaModalOpen: open }),
  mediaCapture: { mic: false, camera: false },
  setMediaCapture: (c) =>
    set((s) => {
      const next = { ...s.mediaCapture, ...c };
      return next.mic === s.mediaCapture.mic &&
        next.camera === s.mediaCapture.camera
        ? s
        : { mediaCapture: next };
    }),
  mediaStopNonce: 0,
  stopMediaCapture: () =>
    set((s) => ({ mediaStopNonce: s.mediaStopNonce + 1 })),
  setEditorAudioPreviewEnabled: (on) => set({ editorAudioPreviewEnabled: on }),
  setOutputAudio: (o) => {
    const cur = get().outputAudio;
    if (cur.media !== o.media || cur.cues !== o.cues || cur.sinkId !== o.sinkId)
      set({ outputAudio: o });
  },
}));
