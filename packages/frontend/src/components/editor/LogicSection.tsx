import { useEffect, useMemo, useState } from 'react';
import { notifyError } from '../../lib/notify';
import { useTranslation } from 'react-i18next';
import {
  commitLogicCreate,
  commitLogicPaste,
  commitLogicPatch,
} from '../../mesh/logicWrites';
import { useLogicSelection } from '../../hooks/useLogicSelection';
import { useLogicViewStore } from '../../store/logicViewStore';
import { useClipboardStore } from '../../store/clipboardStore';
import { type LogicRecord } from '../../api/client';
import { pasteFromClipboard, clipboardItems } from '../../clipboard';
import { ContextMenu } from './ContextMenu';
import { HelpButton } from '../../help/HelpButton';
import { usePrompt } from '../DialogProvider';
import { useLogicRecords } from '../../mesh/logicReads';
import { LogicRowName } from './RowNames';
import { isUnder } from '../../mesh/tree';

/** Inline, expandable list of standalone logic attached to a single scene
 *  node or compose layer — mirrors ClipsSection. Selecting a graph opens it
 *  in the bottom-dock graph canvas. */
export function LogicSection({
  owner,
  flat = false,
  inPanel = false,
  addSignal = 0,
  onCount,
}: {
  owner: { kind: 'node'; id: string } | { kind: 'layer'; id: string };
  /** Render without the standalone bordered box (used inside a merged section). */
  flat?: boolean;
  /** The bordered box in the Properties panel: no indent under a tree row. */
  inPanel?: boolean;
  /** Bumped by a parent to trigger "add graph" (used by the merged section's
   *  unified add menu, since the logic list lives in this component's state). */
  addSignal?: number;
  /** Reports the current graph count to a parent (for a shared empty state). */
  onCount?: (n: number) => void;
}) {
  const { t } = useTranslation('signalGraph');
  const prompt = usePrompt();
  const setActiveLogic = useLogicViewStore((s) => s.setActiveLogic);
  const activeLogicId = useLogicViewStore((s) => s.activeLogicId);
  const clipboardPayload = useClipboardStore((s) => s.clipboardPayload);
  const canPasteLogic = clipboardItems(clipboardPayload, 'graph').length > 0;

  // Fed from the mesh replica. This used to be local state refreshed by a
  // 3-second REST poll, which is why another tab's edit took up to 3s to show
  // and two people editing one graph silently overwrote each other.
  const allLogic = useLogicRecords();
  const logic = useMemo(
    () =>
      Object.values(allLogic)
        .filter((g) =>
          isUnder(
            g,
            owner.kind === 'node' ? 'scene_node' : 'compose_layer',
            owner.id
          )
        )
        .sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? '')),
    [allLogic, owner.kind, owner.id]
  );
  const order = useMemo(() => logic.map((g) => g.id), [logic]);
  // Several graphs, also across owners (multi-select step 9).
  const logicSel = useLogicSelection(order);
  /** Open context menu state. Null when no menu is currently up. */
  const [ctxMenu, setCtxMenu] = useState<{
    x: number;
    y: number;
    graph: LogicRecord;
  } | null>(null);

  const handleAdd = async () => {
    const name = await prompt({
      title: t('logic.promptName'),
      defaultValue: t('logic.promptDefault'),
      confirmLabel: t('common:actions.create'),
    });
    if (!name?.trim()) return;
    try {
      const created = await commitLogicCreate(
        {
          kind: owner.kind === 'node' ? 'scene_node' : 'compose_layer',
          id: owner.id,
        },
        name.trim()
      );
      openLogic(created.id);
    } catch (e) {
      notifyError(t('logic.failCreate'), e);
    }
  };

  // Merged-section hooks: trigger add on signal change, report count upward.
  useEffect(() => {
    if (addSignal) void handleAdd();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addSignal]);
  useEffect(() => {
    onCount?.(logic.length);
  }, [logic.length, onCount]);

  const handleToggleEnabled = async (g: LogicRecord) => {
    try {
      commitLogicPatch(g.id, { enabled: !g.enabled });
    } catch (e) {
      notifyError(t('logic.failToggle'), e);
    }
  };

  // Opening a graph swaps the main canvas to the SignalGraphCanvas (the
  // editor's main pane). Clearing activeLogic (e.g. selecting a non-graph
  // tab in the left dock) returns to the viewport.
  const openLogic = (id: string) => setActiveLogic(id);

  const handlePaste = async () => {
    const payload = await pasteFromClipboard(clipboardPayload);
    const items = clipboardItems(payload, 'graph');
    if (items.length === 0) return;
    try {
      // Name and descriptor land in one committed write, so a paste is a
      // single undoable action rather than the create + PUT pair it used to be.
      const created = await commitLogicPaste(
        {
          kind: owner.kind === 'node' ? 'scene_node' : 'compose_layer',
          id: owner.id,
        },
        items
      );
      if (created.length === 1) openLogic(created[0]!.id);
    } catch (e) {
      notifyError(t('logic.failPaste'), e);
    }
  };

  return (
    <div
      style={
        flat
          ? { overflow: 'hidden' }
          : {
              marginLeft: inPanel ? 0 : 28,
              marginRight: inPanel ? 0 : 4,
              marginBottom: 4,
              background: '#111',
              borderRadius: 4,
              border: '1px solid #222',
              overflow: 'hidden',
            }
      }
    >
      {!flat && logic.length === 0 && (
        <div
          style={{
            padding: '4px 10px',
            fontSize: 11,
            color: '#444',
            fontStyle: 'italic',
          }}
        >
          {t('logic.empty')}
        </div>
      )}
      {logic.map((g) => {
        const isActive = activeLogicId === g.id;
        return (
          <div
            key={g.id}
            className="vs-logic-row"
            aria-selected={logicSel.sel.isSelected(g.id)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              padding: '4px 8px',
              borderBottom: '1px solid #1a1a1a',
              fontSize: 12,
              cursor: 'pointer',
              background: isActive
                ? '#1a3a5a'
                : logicSel.sel.isSelected(g.id)
                  ? '#1c2a36'
                  : 'transparent',
            }}
            onClick={(e) => logicSel.onRowClick(e, g.id, () => openLogic(g.id))}
            onContextMenu={(e) => {
              e.preventDefault();
              logicSel.onRowMenu(g.id);
              setCtxMenu({ x: e.clientX, y: e.clientY, graph: g });
            }}
          >
            <span
              style={{
                fontSize: 13,
                color: g.enabled ? '#7aa86a' : '#555',
              }}
              title={g.enabled ? t('logic.enabled') : t('logic.disabled')}
            >
              ⊕
            </span>
            <LogicRowName
              id={g.id}
              name={g.name}
              open={isActive}
              style={{
                flex: 1,
                minWidth: 0,
                color: isActive ? '#fff' : g.enabled ? '#ccc' : '#666',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            />
            <button
              title={g.enabled ? t('logic.disable') : t('logic.enable')}
              style={{
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                color: g.enabled ? '#7aa86a' : '#555',
                fontSize: 11,
                padding: '0 4px',
                lineHeight: 1,
              }}
              onClick={(e) => {
                e.stopPropagation();
                handleToggleEnabled(g);
              }}
            >
              {g.enabled ? '●' : '○'}
            </button>
          </div>
        );
      })}
      {!flat && (
        <div
          style={{
            padding: '3px 6px',
            display: 'flex',
            gap: 6,
            alignItems: 'center',
          }}
        >
          <button
            onClick={handleAdd}
            style={{
              background: 'none',
              border: '1px dashed #2a2a2a',
              borderRadius: 4,
              color: '#888',
              cursor: 'pointer',
              fontSize: 11,
              padding: '3px 8px',
              flex: 1,
              textAlign: 'left',
            }}
          >
            {t('logic.addButton')}
          </button>
          {canPasteLogic && (
            <button
              onClick={handlePaste}
              title={t('logic.pasteTitle')}
              style={{
                background: 'none',
                border: '1px dashed #3a5a4a',
                borderRadius: 4,
                color: '#9bc090',
                cursor: 'pointer',
                fontSize: 11,
                padding: '3px 8px',
                textAlign: 'left',
              }}
            >
              {t('logic.pasteButton')}
            </button>
          )}
          <HelpButton
            topic="logic"
            anchor="automations"
            tip={t('help.automations')}
            size={12}
          />
        </div>
      )}
      {ctxMenu && (
        <ContextMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          onClose={() => setCtxMenu(null)}
          items={logicSel.menuFor(ctxMenu.graph.id)}
        />
      )}
    </div>
  );
}
