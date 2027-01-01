/** The compose layer document type this server stores (`@stored`,
 *  mesh/stored.ts). */
import { isClientParticipant, type ValidateContext } from '@fennsorenn/mesh';
import { ComposeLayerModel } from '@vspark/shared/models';
import { validateFeedConfig } from '@vspark/shared/feedValidation';
import { type Dto, rowExists, stored, TAB_AUTHORED } from '../mesh/stored.js';
import { guardClientComposeLayer } from '../mesh/docGuards.js';
import { guardPartMove } from '../composites/guard.js';
import { runtimeOverrideManager } from '../runtime_overrides/manager.js';

@stored({ table: 'compose_layers', clients: TAB_AUTHORED })
export class StoredComposeLayer extends ComposeLayerModel {
  /** Runtime overrides target a doc by id and outlive its row, so they go
   *  with it. */
  static onRemoving(id: string): void {
    runtimeOverrideManager.clearAllForTarget('compose_layer', id);
  }

  /** Tabs author layers directly (so they land on the authoring tab's undo
   *  stack), bypassing the REST route — so its server-owned fields are
   *  re-derived here instead. Collab peers are servers, not clients. A feed
   *  layer's template/css must compile whoever wrote it: refusing it nacks
   *  the write instead of storing markup that renders nothing. */
  static validate(
    data: unknown,
    { origin, prev, decides, store }: ValidateContext<Dto>
  ): Dto {
    const d =
      decides && isClientParticipant(origin)
        ? guardClientComposeLayer({ ...(data as Dto) }, store)
        : (data as Dto);
    guardPartMove('compose_layer', d, prev, (id) =>
      store.get('compose_layer', id)
    );
    const err = validateFeedConfig(d.config);
    if (err) throw new Error(err);
    return d;
  }

  static persists(d: Dto): boolean {
    return rowExists('projects', d.projectId);
  }
}
