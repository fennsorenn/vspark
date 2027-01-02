/** The channels vspark's documents use beside the mesh's own `committed` and
 *  `preview`. A model lists them (`channels: [...]`); a write names one
 *  (`{ channel: RUNTIME }`). */
import { defineChannel } from '@fennsorenn/mesh';

/** State the server's graphs and managers publish: reliable, sent to late
 *  joiners, never saved and never on an undo stack; gone on a restart.
 *
 *  TEMP(mesh-0.4, V5): it stays when the link to its writer drops, as in mesh
 *  0.3, so a mounted scene keeps its overrides while its author is offline. The
 *  mesh's own `runtime` channel ends with its writer; V5 decides which this
 *  state should be. */
export const RUNTIME = defineChannel('live_state', {
  type: 'runtime',
  endsWithWriter: false,
});

/** What a server says about itself and what it runs: as {@link RUNTIME}, but it
 *  ends with its writer. A server that runs a behavior in a scene it mounts
 *  reports it in the author's tree; once it is gone, so is what it reported. */
export const STATUS = 'runtime';

/** Frames of a stream (a pose, blendshapes): only the latest counts, and some
 *  may get lost. Not signed and not checked: measured, a signature check per
 *  frame costs a slow laptop's browser 17% of a core per avatar at 60 Hz
 *  (mesh 0.4 decision 79). Such values are only as trustworthy as the servers
 *  they pass through. */
export const STREAM = defineChannel('stream', {
  type: 'preview',
  signed: false,
  validated: false,
});
