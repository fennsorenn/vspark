import { EventEmitter } from 'node:events';

/**
 * Project lifecycle for plugins (`ctx.projects`).
 *
 * `loaded` / `unloaded` mean "starts / stops running here": a project is
 * loaded while it exists and is active (plan:
 * dev-notes/plans/project-activation.md). Plugins start their per-project
 * work (polling, connections) on load and stop it on unload, so switching a
 * project off stops it too.
 */
export const projectEvents = new EventEmitter();
projectEvents.setMaxListeners(0);

export const emitProjectLoaded = (id: string) => projectEvents.emit('loaded', id);
export const emitProjectUnloaded = (id: string) =>
  projectEvents.emit('unloaded', id);
