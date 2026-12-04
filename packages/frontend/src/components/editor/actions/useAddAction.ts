import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { commitActionCreate, useProjectActions } from '../../../mesh/actions';
import { useEditorStore } from '../../../store/editorStore';
import { kindKey } from './kindKeys';

/** Create an action of a kind (named "<kind label> <n>") and open it in the
 *  main view. Used by the action drawer and the per-kind "+" in the panel. */
export function useAddAction(projectIdOverride?: string): (kind: string) => Promise<void> {
  const { t } = useTranslation('actions');
  const storeProjectId = useEditorStore((s) => s.projectId);
  const projectId = projectIdOverride ?? storeProjectId ?? undefined;
  const actions = useProjectActions(projectId);
  const setActiveAction = useEditorStore((s) => s.setActiveAction);
  const busy = useRef(false);

  return async (kind: string) => {
    if (!projectId || busy.current) return;
    busy.current = true;
    try {
      const sameKind = actions.filter((a) => a.kind === kind).length;
      const created = await commitActionCreate(projectId, kind, `${t(kindKey(kind, 'label'))} ${sameKind + 1}`);
      if (created) setActiveAction(created.id);
    } finally {
      busy.current = false;
    }
  };
}
