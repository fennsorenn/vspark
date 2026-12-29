import { useRef, useState, type DragEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { HelpButton } from '../../../../help/HelpButton';
import { useProjectStore } from '../../../../store/projectStore';
import { useLayoutStore } from '../../../../store/layoutStore';
import type { StageObject } from '../../../../store/editorTypes';
import type { AssetFile } from '../../../../api/client';
import { useLoadErrorStore } from '../../../../store/loadErrorStore';
import { commitNodePath } from '../../../../mesh/multiEdit';
import { assetNow, useAssets } from '../../../../mesh/assets';
import { sceneNodeNow } from '../../../../mesh/nodes';
import { api } from '../../../../api/client';
import { notifyError } from '../../../../lib/notify';
import { DND_ASSET, assetDrag, isFileDrag } from '../../dndPayloads';
import { AssetUrlInput } from '../../AssetOptions';
import { PickButton } from '../PickButton';
import { textInput } from '../styles';
import { PropSection } from '../PropSection';
import { LabelRow, UnderControl } from '../LabelRow';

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

/** File names the backend reads as models (assets.ts: model metadata). */
const MODEL_FILE = /\.(vrm|glb|gltf)$/i;

/** With no model set: a drop area for a model card dragged from the Models
 *  tab or a model file from the computer (uploaded like a drop on the dock,
 *  then assigned), and a button that opens the Models tab (UX bundle B15,
 *  PROP-5; plan D59 option b). */
function ModelDropArea({ node }: { node: StageObject }) {
  const { t } = useTranslation('properties');
  const flashBottomTab = useLayoutStore((s) => s.flashBottomTab);
  const projectId = useProjectStore((s) => s.projectId);
  const [over, setOver] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null);
  /** Set synchronously while an upload runs, so a second drop that lands
   *  before the re-render is refused too. */
  const busy = useRef(false);

  /** A model card, or OS files. Other dock cards (images, animations…) are
   *  not taken; during the hover only the card's kind is known. Nothing is
   *  taken while an upload runs. */
  const accepts = (e: DragEvent) =>
    !busy.current &&
    (isFileDrag(e) ||
      (e.dataTransfer.types.includes(DND_ASSET) &&
        (assetDrag.current?.kind ?? 'model') === 'model'));

  const assign = (url: string) => commitNodePath(node.id, 'filePath', url);

  const onDrop = async (e: DragEvent) => {
    if (!accepts(e)) return;
    e.preventDefault();
    e.stopPropagation();
    setOver(false);
    const assetId = e.dataTransfer.getData(DND_ASSET);
    if (assetId) {
      const asset = assetNow(assetId);
      if (asset?.kind === 'model') assign(asset.url);
      else notifyError(t('avatar.modelDropNotModel'));
      return;
    }
    const file = Array.from(e.dataTransfer.files).find((f) =>
      MODEL_FILE.test(f.name)
    );
    if (!file) {
      notifyError(t('avatar.modelDropNotModel'));
      return;
    }
    if (!projectId) return;
    busy.current = true;
    setUploading(file.name);
    try {
      const asset = await api.uploadAsset(projectId, file);
      if (asset.kind !== 'model') notifyError(t('avatar.modelDropNotModel'));
      // A model picked (chip, field) while the upload ran stays: the
      // upload is assigned only to a node that still has none.
      else if (!sceneNodeNow(node.id)?.filePath) assign(asset.url);
    } catch (err) {
      notifyError(t('avatar.modelDropFailed', { file: file.name }), err);
    } finally {
      busy.current = false;
      setUploading(null);
    }
  };

  return (
    <div
      className="vs-model-drop"
      onDragEnter={(e) => {
        if (accepts(e)) setOver(true);
      }}
      onDragOver={(e) => {
        if (!accepts(e)) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = 'copy';
        if (!over) setOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null))
          setOver(false);
      }}
      onDrop={(e) => void onDrop(e)}
      style={{
        border: `1px dashed ${over ? '#4a9eff' : '#3a3a3a'}`,
        background: over ? '#14243a' : 'transparent',
        borderRadius: 6,
        padding: '10px 8px',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 6,
        textAlign: 'center',
        fontSize: 11,
        color: over ? '#9cc4ee' : '#777',
      }}
    >
      <span role="status">
        {uploading
          ? t('avatar.modelDropUploading', { file: uploading })
          : over
            ? t('avatar.modelDropHover')
            : t('avatar.modelDrop')}
      </span>
      <button
        type="button"
        className="vs-model-drop-open-tab"
        onClick={() => flashBottomTab('models')}
        style={{
          background: '#1a3a5a',
          border: 'none',
          color: '#7ab',
          borderRadius: 4,
          padding: '3px 10px',
          cursor: 'pointer',
          fontSize: 11,
        }}
      >
        {t('avatar.modelDropOpenTab')}
      </button>
    </div>
  );
}

/** The Model section of an avatar or model node: the model file (field, ×,
 *  load errors, one chip per uploaded model) and its path. */
export function ModelSection({ node }: { node: StageObject }) {
  const { t } = useTranslation('properties');
  const flashBottomTab = useLayoutStore((s) => s.flashBottomTab);
  const assets = useAssets();
  const modelAssets: AssetFile[] = assets.filter((a) => a.kind === 'model');
  return (
    <PropSection
      fold="avatar.model"
      title={t('avatar.modelHeader')}
      help={
        node.kind === 'avatar' ? (
          <HelpButton topic="avatar" anchor="loading" tip={t('help.avatar')} />
        ) : undefined
      }
      action={<PickButton onClick={() => flashBottomTab('models')} />}
    >
      <LabelRow label={t('avatar.modelLabel')}>
        <AssetUrlInput
          listId="model-list"
          assets={modelAssets}
          style={{ ...textInput, flex: 1, minWidth: 0 }}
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
            aria-label={t('avatar.modelClear')}
            style={clearBtn}
            onClick={() => {
              commitNodePath(node.id, 'filePath', '');
            }}
          >
            ×
          </button>
        )}
      </LabelRow>
      <UnderControl>
        <NodeLoadErrors nodeId={node.id} />
      </UnderControl>
      {!node.filePath && <ModelDropArea node={node} />}
      {modelAssets.length > 0 && (
        <UnderControl style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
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
                maxWidth: '100%',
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
        </UnderControl>
      )}
      {node.filePath && (
        <LabelRow label={t('file.header')}>
          <span
            title={node.filePath}
            style={{
              fontSize: 11,
              color: '#888',
              fontFamily: 'monospace',
              wordBreak: 'break-all',
            }}
          >
            {node.filePath}
          </span>
        </LabelRow>
      )}
    </PropSection>
  );
}

const clearBtn = {
  background: 'none',
  border: 'none',
  color: '#666',
  cursor: 'pointer',
  fontSize: 16,
  padding: '0 2px',
  flexShrink: 0,
} as const;
