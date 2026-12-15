/**
 * Watches the uploads folder so files added, changed or deleted there by hand
 * (outside vspark) show in the project's file list without a restart.
 *
 * One recursive `fs.watch` on `UPLOADS_DIR` (Node's own; recursive on Linux
 * since Node 20). A change under `<projectId>/…` schedules the folder scan
 * (`discoverAssets`) for that project, debounced so a burst — a copy in
 * progress, a Live2D bundle of many files — runs it once. The scan writes
 * `asset_file` documents (assets/store.ts), so open pages see the result at
 * once. Generated thumbnails (`<projectId>/thumbnails/…`) are ignored.
 *
 * vspark's own writes (uploads, deletes) also fire events; the scan then finds
 * nothing new, as their documents are already written.
 */
import { watch, mkdirSync, type FSWatcher } from 'fs';
import { sep } from 'path';

export interface UploadsWatcher {
  close(): void;
}

export interface UploadsWatcherOptions {
  /** Called once per project after its folder settled. */
  onProject: (projectId: string) => void;
  /** Quiet time before a project is scanned. */
  debounceMs?: number;
}

/** The project a changed path (relative to the uploads folder) belongs to,
 *  or null for paths the scan does not cover. */
export function projectOfPath(rel: string): string | null {
  const parts = rel.split(/[\\/]/).filter(Boolean);
  if (parts.length < 2) return null; // the project folder itself / stray file
  if (parts[1] === 'thumbnails') return null;
  return parts[0];
}

export function watchUploads(
  dir: string,
  { onProject, debounceMs = 500 }: UploadsWatcherOptions
): UploadsWatcher {
  mkdirSync(dir, { recursive: true });
  const timers = new Map<string, NodeJS.Timeout>();
  let watcher: FSWatcher | null = null;
  try {
    watcher = watch(dir, { recursive: true }, (_event, filename) => {
      if (!filename) return;
      const projectId = projectOfPath(filename.toString().split(sep).join('/'));
      if (!projectId) return;
      clearTimeout(timers.get(projectId));
      timers.set(
        projectId,
        setTimeout(() => {
          timers.delete(projectId);
          try {
            onProject(projectId);
          } catch (e) {
            console.warn(
              `[assets] scan of ${projectId} failed: ${(e as Error).message}`
            );
          }
        }, debounceMs)
      );
    });
    watcher.on('error', (e) =>
      console.warn(`[assets] uploads watcher: ${e.message}`)
    );
  } catch (e) {
    console.warn(
      `[assets] cannot watch the uploads folder: ${(e as Error).message}`
    );
  }
  return {
    close() {
      watcher?.close();
      for (const t of timers.values()) clearTimeout(t);
      timers.clear();
    },
  };
}
