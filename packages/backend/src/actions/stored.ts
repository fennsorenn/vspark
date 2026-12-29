/** The action document type this server stores (`@stored`,
 *  mesh/stored.ts). */
import { isClientParticipant, type ValidateContext } from '@fennsorenn/mesh';
import { ActionModel } from '@vspark/shared/models';
import { type Dto, homeHere, stored, TAB_AUTHORED } from '../mesh/stored.js';
import { actionLifecycle, guardAction } from './lifecycle.js';

/** Value edits reach the running graph live; a shape edit rebuilds an
 *  unmodified graph; an enable toggle starts or stops it. Deciding which
 *  needs the document as it was, hence withPrev. The graph itself is a child
 *  document (logic parented to the action), so removing the action removes
 *  it through removeTree in the persistence tap. */
@stored({ table: 'actions', clients: TAB_AUTHORED, withPrev: true })
export class StoredAction extends ActionModel {
  /** Settings are normalized for every writer (a correction when they were
   *  not), an unknown kind or a foreign project is refused. */
  static check(
    data: unknown,
    { origin, decides, store }: ValidateContext<Dto>
  ): Dto {
    return guardAction(
      data as Dto,
      decides && isClientParticipant(origin),
      store
    );
  }

  static onSaved(d: Dto, prev?: Dto): void {
    actionLifecycle.onCommitted(d, prev);
  }

  static persists(d: Dto): boolean {
    return homeHere('action', d.id);
  }
}
