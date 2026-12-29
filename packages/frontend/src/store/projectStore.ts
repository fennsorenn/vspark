import { create } from 'zustand';

/** The open project and its active scene. */
export interface ProjectState {
  projectId: string | null;
  projectName: string;
  activeSceneId: string | null;

  // Actions
  setProject: (id: string, name: string) => void;
  setActiveScene: (id: string | null) => void;
}

export const useProjectStore = create<ProjectState>((set) => ({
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
    globalThis as unknown as { __projectStore?: typeof useProjectStore }
  ).__projectStore = useProjectStore;
}
