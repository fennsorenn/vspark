import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { ACTION_KIND, type ActionSettings } from '@vspark/shared/actions';
import { commitActionCreate, useProjectActions } from '../../../mesh/actions';
import { useProjectStore } from '../../../store/projectStore';
import { useActionsViewStore } from '../../../store/actionsViewStore';
import { actionTitleKey } from './modelKeys';

/** Create a trigger → steps action from initial settings (a preset, a lone
 *  trigger or step) — named "<label> <n>" — and open it in the main view.
 *  Used by the action drawer and the "+" of a group in the Actions list. */
export function useAddAction(
  projectIdOverride?: string
): (initial: ActionSettings, label?: string) => Promise<void> {
  const { t } = useTranslation('actions');
  const storeProjectId = useProjectStore((s) => s.projectId);
  const projectId = projectIdOverride ?? storeProjectId ?? undefined;
  const actions = useProjectActions(projectId);
  const setActiveAction = useActionsViewStore((s) => s.setActiveAction);
  const busy = useRef(false);

  return async (initial: ActionSettings, label?: string) => {
    if (!projectId || busy.current) return;
    busy.current = true;
    try {
      const base =
        label ??
        t(
          actionTitleKey({ kind: ACTION_KIND, settings: initial }) ??
            'editor.untitled'
        );
      const taken = new Set(actions.map((a) => a.name));
      let n = 1;
      while (taken.has(`${base} ${n}`)) n++;
      const created = await commitActionCreate(
        projectId,
        ACTION_KIND,
        `${base} ${n}`,
        initial
      );
      if (created) setActiveAction(created.id);
    } finally {
      busy.current = false;
    }
  };
}
