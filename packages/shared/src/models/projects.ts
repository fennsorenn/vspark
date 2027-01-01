/** A project and its files. */
import { field, model } from '@fennsorenn/mesh';

/** A project of this install: name, description and the active switch (an
 *  inactive project runs nothing on the server). It hangs off the home of
 *  the server that holds it (`home`, that server's peer id). */
@model('project', { parents: ['home'], ordered: false })
export class ProjectModel {
  @field('uuid') id!: string;
  @field('string') home!: string;
}

/** A file of a project (uploads, files found in its uploads folder, preset
 *  and archive imports): name, path, type, size, hash, model metadata.
 *  Written by the server only; it hangs off its project, so removing the
 *  project removes its files' documents. */
@model('asset_file', { parents: ['project'], ordered: false })
export class AssetFileModel {
  @field('uuid') id!: string;
  @field('uuid') projectId!: string;
}
