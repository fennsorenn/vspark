/** The `project_archive` request. Re-exported from `types.ts`. */
import type { BlobRefValue } from './blob.js';

/**
 * A request on the `project_archive` collection (control channel), from a tab
 * to its own server: export a project to a `.vspark` file, or import one
 * (dev-notes/plans/project-export-import.md). The file travels as a mesh blob
 * both ways (`BlobRefValue`).
 *
 * Export: `data`, `assets` and `secrets` choose what goes in; a file without
 * data is an asset pack. Import: a project file becomes a new project (fresh
 * ids); an asset pack adds its files to `targetProjectId`. Duplicate: the
 * server exports the project to a temp file and imports it again, without
 * the file passing through the tab.
 */
export type ProjectArchiveCommand =
  | {
      action: 'export';
      projectId: string;
      data: boolean;
      assets: boolean;
      secrets: boolean;
      /** The receiving server's peer id (see the import variant). */
      home?: string;
    }
  | {
      action: 'import';
      file: BlobRefValue;
      /** Where an asset pack's files go (ignored for a project file). */
      targetProjectId?: string;
      /** The receiving server's peer id: the request hangs off its home
       *  when it names no project. */
      home?: string;
    }
  | {
      /** A copy of a project next to it on the same server: everything
       *  (data, asset files, logins), arriving switched off like an import. */
      action: 'duplicate';
      projectId: string;
      /** The copy's name (the tab sends the localized "<name> (copy)");
       *  without one the server names it "<name> (copy)". */
      name?: string;
      /** The receiving server's peer id (see the import variant). */
      home?: string;
    };

/** Why a `project_archive` request failed (`home:archive.error.*`). */
export type ProjectArchiveError =
  | 'offline'
  | 'not_found'
  | 'nothing_selected'
  | 'not_an_archive'
  | 'newer_version'
  | 'no_target_project'
  | 'too_large'
  | 'failed';

/** The reply to a `project_archive` request. */
export interface ProjectArchiveReply {
  ok: boolean;
  error?: ProjectArchiveError | string;
  message?: string;
  /** Export: the file, and a name to save it under. */
  file?: BlobRefValue;
  filename?: string;
  /** Import / duplicate: what the file was, and the project it went into. */
  kind?: 'project' | 'assets';
  projectId?: string;
  projectName?: string;
  /** Import: how many asset files were written. */
  assetCount?: number;
}
