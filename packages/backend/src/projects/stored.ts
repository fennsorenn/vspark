/** The project document type this server stores (`@stored`,
 *  mesh/stored.ts). */
import { HOME_RTYPE, type ValidateContext } from '@fennsorenn/mesh';
import { ProjectModel } from '@vspark/shared/models';
import { type Dto, stored, TAB_AUTHORED } from '../mesh/stored.js';
import { getIdentity } from '../multiplayer/identity.js';
import { emitProjectLoaded } from '../plugins/projectEvents.js';
import { projectActivationChanged } from './activation.js';

/** A project as any writer may put it: a name, a description, the switch.
 *  `home` (its parent in the tree) is always this server's own peer id,
 *  whatever the writer sent: every project document is this server's.
 *  `createdAt` is stamped here on a create (neither the tabs nor the REST
 *  route send one) and kept as it was on every later write, so a project
 *  made since the server started carries it too, not only one loaded from
 *  the database. Same format as SQLite's `datetime('now')` (UTC). */
export function guardProject(d: Dto, prev?: Dto): Dto {
  const id = d.id;
  if (typeof id !== 'string' || !id) throw new Error('A project needs an id.');
  const name = typeof d.name === 'string' ? d.name.trim().slice(0, 200) : '';
  if (!name) throw new Error('A project needs a name.');
  return {
    id,
    name,
    description:
      typeof d.description === 'string' ? d.description.slice(0, 2000) : '',
    active: d.active !== false,
    createdAt:
      typeof prev?.createdAt === 'string'
        ? prev.createdAt
        : typeof d.createdAt === 'string'
          ? d.createdAt
          : sqliteNow(),
    home: getIdentity().peerId,
  };
}

/** Now, as SQLite's `datetime('now')` writes it: `YYYY-MM-DD HH:MM:SS` UTC. */
function sqliteNow(): string {
  return new Date().toISOString().replace('T', ' ').slice(0, 19);
}

/** A project of this install: name, description and the active switch
 *  (plan: dev-notes/plans/project-activation.md). Switching it brings every
 *  runtime in line; a new active project is announced to plugins; a removed
 *  one stops whatever of it ran. */
@stored({ table: 'projects', clients: TAB_AUTHORED, withPrev: true })
export class StoredProject extends ProjectModel {
  static validate(data: unknown, ctx: ValidateContext<Dto>): Dto {
    const { prev, parent } = ctx;
    // The mesh doesn't refuse a home it has never heard of; moved there, the
    // project would no longer be this server's.
    if (parent?.rtype === HOME_RTYPE && parent.id !== getIdentity().peerId)
      throw new Error('A project stays on the server it was made on.');
    return guardProject(data as Dto, prev as Dto | undefined);
  }

  static onSaved(d: Dto, prev?: Dto): void {
    if (!prev) {
      if (d.active !== false) emitProjectLoaded(d.id as string);
    } else if ((prev.active !== false) !== (d.active !== false))
      projectActivationChanged(d.id as string);
  }

  static onRemoved(id: string): void {
    projectActivationChanged(id);
  }
}
