import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { FloatingWindow } from '../../../FloatingWindow';
import type { StageObject } from '../../../../store/editorTypes';
import { setFoldOpen } from '../../../../lib/folds';
import type { MaterialSlotInfo } from '../../materialOverrides';
import {
  MaterialCard,
  ShaderTag,
  materialFoldKey,
  slotShader,
} from './MaterialCard';

/** Which card to show: the slot plus a counter, so asking for the same slot
 *  again scrolls to it again. */
export interface MaterialFocus {
  slot: string;
  n: number;
}

/**
 * The Materials window of one avatar (UX bundle B15, PROP-9): the toon hint
 * and the list of material slots on the left, a foldable card per slot with
 * every material setting on the right. Clicking a slot in the list opens its
 * card and scrolls to it.
 *
 * It is portalled to the document body but stays a React child of the
 * Properties panel, so the multi-selection context (MixedValuesProvider) and
 * the multi-edit scope of an embedded panel still reach every control. The
 * owner (MaterialSection) closes it when the node, its model or the
 * selection changes.
 */
export function MaterialsWindow({
  node,
  slots,
  title,
  focus,
  onClose,
}: {
  node: StageObject;
  slots: MaterialSlotInfo[];
  title: string;
  focus: MaterialFocus | null;
  onClose: () => void;
}) {
  const { t } = useTranslation('properties');
  const cards = useRef(new Map<string, HTMLDivElement>());
  const [current, setCurrent] = useState<string | null>(focus?.slot ?? null);

  const show = (slot: string) => {
    setCurrent(slot);
    setFoldOpen(materialFoldKey(node.id, slot), true, false);
    // After the card has opened (one frame), bring it into view.
    requestAnimationFrame(() =>
      cards.current
        .get(slot)
        ?.scrollIntoView?.({ block: 'start', behavior: 'smooth' })
    );
  };

  useEffect(() => {
    if (focus) show(focus.slot);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.slot, focus?.n]);

  return createPortal(
    <FloatingWindow
      id="materials"
      title={title}
      onClose={onClose}
      className="vs-materials-window"
      closeClassName="vs-materials-window-close"
      help={{
        topic: 'materials',
        anchor: 'window',
        tip: t('help.materialsWindow'),
      }}
      defaultPlace={(vw) => ({ x: Math.max(16, vw - 560 - 320), y: 80 })}
      resizable={{
        minW: 420,
        minH: 280,
        defaultSize: (_vw, vh) => ({ w: 560, h: Math.min(720, vh - 120) }),
      }}
      bodyStyle={{ display: 'flex', overflow: 'hidden' }}
    >
      <div
        style={{
          width: 170,
          flexShrink: 0,
          borderRight: '1px solid #2a2a2a',
          padding: 6,
          display: 'flex',
          flexDirection: 'column',
          gap: 2,
          overflowY: 'auto',
        }}
      >
        <div
          style={{
            fontSize: 10,
            color: '#777',
            lineHeight: 1.4,
            padding: '2px 4px 6px',
          }}
        >
          {t('material.toonHint')}
        </div>
        {slots.map((slot) => (
          <button
            key={slot.key}
            type="button"
            className="vs-materials-window-item"
            aria-current={current === slot.key ? 'true' : undefined}
            title={slot.displayName}
            onClick={() => show(slot.key)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 4,
              padding: '5px 6px',
              borderRadius: 4,
              border: 0,
              background: current === slot.key ? '#1a3a5a' : 'none',
              color: '#ccc',
              fontFamily: 'monospace',
              fontSize: 11,
              cursor: 'pointer',
              textAlign: 'left',
            }}
          >
            <span
              style={{
                flex: 1,
                minWidth: 0,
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
      </div>
      <div style={{ flex: 1, minWidth: 0, overflowY: 'auto', padding: 8 }}>
        {slots.map((slot) => (
          <MaterialCard
            key={slot.key}
            ref={(el) => {
              if (el) cards.current.set(slot.key, el);
              else cards.current.delete(slot.key);
            }}
            node={node}
            slot={slot}
          />
        ))}
      </div>
    </FloatingWindow>,
    document.body
  );
}
