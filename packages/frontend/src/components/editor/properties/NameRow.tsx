import type { Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { HelpButton } from '../../../help/HelpButton';
import type { StageObject } from '../../../store/editorTypes';
import { useMeshField } from '../../../hooks/useMeshField';
import { NODE_KIND_ICON } from '../../icons';
import { nodeKindI18nKey } from '../nodeKindDefs';
import { textInput } from './styles';
import { nodeKindHelp } from './kindHelp';

/** The top of a node's Properties: its kind icon (the kind's name as the
 *  tooltip), the name field and a ? that opens the kind's help. */
export function NameRow({
  node,
  inputRef,
}: {
  node: StageObject;
  inputRef?: Ref<HTMLInputElement>;
}) {
  const { t } = useTranslation('properties');
  // Bound straight to the node's mesh doc: no draft state, and it tracks
  // renames from other tabs live.
  const nameField = useMeshField<string>(node.id, 'name', '');
  const kindName = t(`kinds:node.${nodeKindI18nKey(node)}`, {
    defaultValue: node.kind,
  });
  const KindIcon = NODE_KIND_ICON[node.kind];
  const help = nodeKindHelp(node.kind);
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      {KindIcon && (
        <span
          role="img"
          aria-label={kindName}
          title={kindName}
          style={{ display: 'inline-flex', color: '#cfcfcf', flexShrink: 0 }}
        >
          <KindIcon size={16} aria-hidden="true" />
        </span>
      )}
      <input
        ref={inputRef}
        className="vs-node-name"
        aria-label={t('name')}
        style={{ ...textInput, flex: 1, minWidth: 0 }}
        {...nameField.bind()}
      />
      <HelpButton
        topic={help.topic}
        anchor={help.anchor}
        tip={t('help.kind', { kind: kindName })}
      />
    </div>
  );
}
