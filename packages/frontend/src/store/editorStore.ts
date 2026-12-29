import { create } from 'zustand';

export interface EditorState {
  projectId: string | null;
  projectName: string;
  activeSceneId: string | null;

  // Actions
  setProject: (id: string, name: string) => void;
  setActiveScene: (id: string | null) => void;
}

export const useEditorStore = create<EditorState>((set) => ({
  projectId: null,
  projectName: '',
  activeSceneId: null,

  setProject: (id, name) => set({ projectId: id, projectName: name }),
  setActiveScene: (id) => set({ activeSceneId: id }),
}));

// Dev-only handle for debugging / e2e harnesses (inspect or poke store state
// from the console or Playwright). Never present in production builds.
if (import.meta.env.DEV) {
  (
    globalThis as unknown as { __editorStore?: typeof useEditorStore }
  ).__editorStore = useEditorStore;
}
