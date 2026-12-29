/** The `theme_file` and `library_command` requests. Re-exported from `types.ts`. */
import type { BlobRefValue } from './blob.js';

/**
 * A request on the `theme_file` collection (control channel): pack a theme
 * file from what the tab gathered (`theme` without `files`, the asset ids it
 * uses), or read one into a project (the reply carries `theme.json` and where
 * each of its files landed). Themes plan phase 6.
 */
export type ThemeFileCommand =
  | {
      action: 'export';
      projectId: string;
      theme: Record<string, unknown>;
      assetIds: string[];
    }
  | { action: 'import'; projectId: string; file: BlobRefValue };

/** `library_command` requests (control channel): what the editor's file
 *  and preset library asks the server for (backend mesh/libraryCommands.ts).
 *  `copy_asset`: a separate copy of a project file (a Live2D model's whole
 *  folder too) as a new asset. `create_preset`: a project preset from a
 *  payload (a theme preset moved out of its theme). */
export type LibraryCommand =
  | { action: 'copy_asset'; projectId: string; assetId: string }
  | {
      action: 'copy_assets';
      projectId: string;
      /** Each source file and the id its copy gets. */
      copies: { from: string; id: string }[];
    }
  | { action: 'delete_assets'; projectId: string; assetIds: string[] }
  | {
      action: 'create_preset';
      projectId: string;
      name: string;
      description?: string;
      rootKind: string;
      payload: unknown;
    };

export interface LibraryReply {
  ok: boolean;
  error?: 'offline' | 'not_found' | 'failed' | string;
  message?: string;
  /** `copy_asset`: the new asset's id. `create_preset`: the new preset's. */
  newId?: string;
  /** `copy_assets`: the copies' ids, in order. */
  newIds?: string[];
}

export interface ThemeFileReply {
  ok: boolean;
  error?: 'offline' | 'not_a_theme' | 'too_large' | 'failed' | string;
  message?: string;
  /** Export: the file and a name to save it under. */
  file?: BlobRefValue;
  filename?: string;
  /** Import: `theme.json`, and file id → the project's asset id. */
  theme?: Record<string, unknown>;
  assets?: Record<string, string>;
}
