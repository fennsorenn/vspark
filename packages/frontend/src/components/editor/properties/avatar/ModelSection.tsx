import { useTranslation } from 'react-i18next';
import { HelpButton } from '../../../../help/HelpButton';
import { useEditorStore } from '../../../../store/editorStore';
import type { StageObject } from '../../../../store/editorStore';
import type { AssetFile } from '../../../../api/client';
import { useLoadErrorStore } from '../../../../store/loadErrorStore';
import { commitNodePath } from '../../../../mesh/multiEdit';
import { useAssets } from '../../../../mesh/assets';
import { AssetUrlInput } from '../../AssetOptions';
import { PickButton } from '../PickButton';
import { sectionHeader, textInput } from '../styles';

/** The node's model or animation failed to load in the viewport: say which
 *  file and why (the loader's own message as a tooltip). */
function NodeLoadErrors({ nodeId }: { nodeId: string }) {
  const { t } = useTranslation('properties');
  const errors = useLoadErrorStore((s) => s.errors[nodeId]);
  if (!errors) return null;
  return (
    <>
      {(['model', 'animation'] as const).map((slot) => {
        const e = errors[slot];
        if (!e) return null;
        const file = decodeURIComponent(e.url.split('/').pop() ?? e.url);
        return (
          <div
            key={slot}
            className="vs-node-load-error"
            role="alert"
            title={e.detail}
            style={{ marginTop: 4, fontSize: 11, color: '#f87171' }}
          >
            {t(`avatar.loadError.${slot}.${e.code}`, { file })}
          </div>
        );
      })}
    </>
  );
}

/** The model file of an avatar or model node. */
export function ModelSection({ node }: { node: StageObject }) {
  const { t } = useTranslation('properties');
  const flashBottomTab = useEditorStore((s) => s.flashBottomTab);
  const assets = useAssets();
  const modelAssets: AssetFile[] = assets.filter((a) => a.kind === 'model');
  return (
    <>
      {/* Model (avatar/model file) */}
      {(node.kind === 'avatar' || node.kind === 'model') && (
        <>
          <div
            style={{
              ...sectionHeader,
              display: 'flex',
              alignItems: 'center',
            }}
          >
            {node.kind === 'avatar' ? (
              <>
                {t('avatar.modelHeader')}
                <HelpButton
                  topic="avatar"
                  anchor="loading"
                  tip={t('help.avatar')}
                />
              </>
            ) : (
              t('avatar.modelHeader')
            )}
            <PickButton onClick={() => flashBottomTab('models')} />
          </div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <AssetUrlInput
              listId="model-list"
              assets={modelAssets}
              style={{ ...textInput, flex: 1 }}
              placeholder={
                modelAssets.length
                  ? t('avatar.modelPlaceholder')
                  : t('avatar.modelNoAssets')
              }
              value={node.filePath}
              // '' (not null) is the cleared value: REST's field-presence
              // merge drops a null, so the fallback would never clear it.
              onCommit={(url) => commitNodePath(node.id, 'filePath', url)}
            />
            {node.filePath && (
              <button
                title={t('avatar.modelClear')}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#666',
                  cursor: 'pointer',
                  fontSize: 16,
                  padding: '0 2px',
                  flexShrink: 0,
                }}
                onClick={() => {
                  commitNodePath(node.id, 'filePath', '');
                }}
              >
                ×
              </button>
            )}
          </div>
          <NodeLoadErrors nodeId={node.id} />
          {modelAssets.length > 0 && (
            <div
              style={{
                marginTop: 6,
                display: 'flex',
                flexWrap: 'wrap',
                gap: 4,
              }}
            >
              {modelAssets.map((a) => (
                <button
                  key={a.id}
                  style={{
                    background: node.filePath === a.url ? '#1a3a5a' : '#1e1e1e',
                    border: '1px solid #3a3a3a',
                    color: '#ccc',
                    borderRadius: 4,
                    padding: '2px 8px',
                    cursor: 'pointer',
                    fontSize: 11,
                    maxWidth: 220,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                  title={a.name}
                  onClick={() => {
                    commitNodePath(node.id, 'filePath', a.url);
                  }}
                >
                  {a.name}
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </>
  );
}
