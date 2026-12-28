import { useTranslation } from 'react-i18next';
import { useEditorStore } from '../../../../store/editorStore';
import type { StageObject } from '../../../../store/editorStore';
import { sectionHeader } from '../styles';

/** Editor-only debug toggles of an avatar. */
export function DebugSection({ node }: { node: StageObject }) {
  const { t } = useTranslation('properties');
  const { fbxDebugVisible, setFbxDebugVisible } = useEditorStore();
  return (
    <>
      {/* FBX debug toggle — avatar only */}
      {node.kind === 'avatar' && (
        <>
          <div style={sectionHeader}>{t('avatar.debugHeader')}</div>
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              fontSize: 12,
              color: '#888',
              cursor: 'pointer',
              userSelect: 'none',
            }}
          >
            <input
              type="checkbox"
              checked={fbxDebugVisible[node.id] ?? false}
              onChange={(e) => setFbxDebugVisible(node.id, e.target.checked)}
            />
            {t('avatar.showFbxModel')}
          </label>
        </>
      )}
    </>
  );
}
