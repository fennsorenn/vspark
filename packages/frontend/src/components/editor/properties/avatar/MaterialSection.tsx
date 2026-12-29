import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { HelpButton } from '../../../../help/HelpButton';
import { useSelectionStore } from '../../../../store/selectionStore';
import { useRigStore } from '../../../../store/rigStore';
import type { StageObject } from '../../../../store/editorTypes';
import { useLoadErrorStore } from '../../../../store/loadErrorStore';
import { multiEditScope } from '../../../../mesh/multiEdit';
import { getVrm } from '../../../../vrmRegistry';
import { getMaterialSlots } from '../../materialOverrides';
import { PropSection } from '../PropSection';
import { ShaderTag, slotShader } from './MaterialCard';
import { MaterialsWindow, type MaterialFocus } from './MaterialsWindow';

/** What the Materials window belongs to: it closes when any of it changes
 *  (another node, another model, another selection). */
function useWindowOwnerKey(node: StageObject): string {
  const selection = useSelectionStore(
    (s) =>
      `${s.selectedNodeId ?? ''}|${s.selections.scene_node?.ids.join(',') ?? ''}`
  );
  return `${node.id}|${node.filePath ?? ''}|${selection}`;
}

/** The Materials section of an avatar (UX bundle B15, PROP-9): a short list
 *  of the loaded VRM's materials with their shader, and "Edit materials…",
 *  which opens the Materials window with every material setting (or why
 *  there is nothing to edit yet). */
export function MaterialSection({ node }: { node: StageObject }) {
  const { t } = useTranslation('properties');
  // Re-render when the VRM (re)loads. The materials slice is written LAST in the
  // Viewport load path (after registerVrm), so when this fires the registry
  // read below is guaranteed populated — the fix for the empty-until-reload bug.
  const loadedMaterials = useRigStore((s) => s.vrmMaterialsByNode[node.id]);
  const modelFailed = useLoadErrorStore((s) => !!s.errors[node.id]?.model);
  const ownerKey = useWindowOwnerKey(node);
  // The key the window was opened for; it shows only while that still holds,
  // and the effect forgets it, so going back to the same node keeps it shut.
  const [openFor, setOpenFor] = useState<string | null>(null);
  const [focus, setFocus] = useState<MaterialFocus | null>(null);
  useEffect(() => {
    setOpenFor((k) => (k === ownerKey ? k : null));
  }, [ownerKey]);

  const vrm = getVrm(node.id);
  const help = (
    <HelpButton
      topic="materials"
      anchor="materials"
      tip={t('help.materials')}
    />
  );
  if (!vrm || !loadedMaterials) {
    return (
      <PropSection
        fold="material.header"
        title={t('material.header')}
        help={help}
      >
        <div style={{ fontSize: 11, color: '#555' }}>
          {modelFailed ? t('material.modelFailed') : t('material.noModel')}
        </div>
      </PropSection>
    );
  }
  const slots = getMaterialSlots(vrm);
  if (slots.length === 0) return null;

  const open = (slot?: string) => {
    setOpenFor(ownerKey);
    // A slot: open its card and scroll to it; without one, keep the cards
    // as they were left.
    setFocus((f) => (slot ? { slot, n: (f?.n ?? 0) + 1 } : null));
  };
  // Several avatars edited together: the title says how many.
  const scope = multiEditScope();
  const many =
    scope?.rtype === 'scene_node' && scope.representativeId === node.id
      ? scope.ids.length
      : 1;
  const title =
    many > 1
      ? t('material.windowTitleMany', { count: many })
      : t('material.windowTitle', { name: node.name });

  return (
    <>
      <PropSection
        fold="material.header"
        title={t('material.header')}
        count={slots.length}
        help={help}
        bodyStyle={{ gap: 2 }}
      >
        {slots.map((slot) => (
          <button
            key={slot.key}
            type="button"
            className="vs-materials-panel-item"
            title={t('material.openSlot', { name: slot.displayName })}
            onClick={() => open(slot.key)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              padding: '3px 4px',
              background: 'none',
              border: 0,
              borderRadius: 4,
              cursor: 'pointer',
              textAlign: 'left',
            }}
          >
            <span
              style={{
                flex: 1,
                minWidth: 0,
                fontSize: 11,
                color: '#bbb',
                fontFamily: 'monospace',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {slot.displayName}
            </span>
            <ShaderTag shader={slotShader(node, slot)} />
          </button>
        ))}
        <div style={{ paddingTop: 6 }}>
          <button
            type="button"
            className="vs-materials-edit"
            onClick={() => open()}
            style={{
              background: '#1e1e1e',
              border: '1px solid #3a3a3a',
              color: '#ccc',
              borderRadius: 4,
              padding: '3px 10px',
              fontSize: 11,
              cursor: 'pointer',
            }}
          >
            {t('material.editButton')}
          </button>
        </div>
      </PropSection>
      {openFor === ownerKey && (
        <MaterialsWindow
          node={node}
          slots={slots}
          title={title}
          focus={focus}
          onClose={() => setOpenFor(null)}
        />
      )}
    </>
  );
}
