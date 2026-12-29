/**
 * Actions panel (left-dock tab) — the list of the project's actions:
 * project-level workflows configured by a settings form, each backed by a
 * stored, editable Logic graph generated from its kind's template. See
 * dev-notes/modules/actions.md.
 *
 * Grouped by trigger category (the default), step category, trigger type or
 * step type (decided: user, 2026-12-04 / 2026-12-06; an action of a kind that
 * is not the trigger → steps kind — a plugin's former kind, or one whose
 * plugin is missing — gets a group of its own). The step groupings go by the
 * first step. Each row shows its name and badges, then its trigger and one
 * line per step (@vspark/shared/actions preview), Modified / template update /
 * missing-plugin / needs-input badges and an enable toggle. Clicking a row
 * opens it in the main view (ActionEditor). All writes go through the mesh
 * (mesh/actions.ts).
 */
import { isDeleteKey } from '../../../lib/keys';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ACTION_KIND,
  STEP_TYPES,
  TRIGGER_TYPES,
  actionKind,
  actionRunnable,
  categoryOf,
  compareCategories,
  settingsFromStep,
  settingsFromTrigger,
  stepType,
  triggerType,
  unmetInputs,
  type ActionSettings,
} from '@vspark/shared/actions';
import { useProjectStore } from '../../../store/projectStore';
import { useSelectionStore } from '../../../store/selectionStore';
import {
  useActionsViewStore,
  type ActionGrouping,
} from '../../../store/actionsViewStore';
import {
  commitActionDelete,
  commitActionPatch,
  statusOf,
  useActionGraphs,
  useProjectActions,
  type ActionRecord,
} from '../../../mesh/actions';
import { HelpButton } from '../../../help/HelpButton';
import { kindKey } from './kindKeys';
import {
  firstStepTypeOf,
  stepKey,
  triggerKey,
  triggerTypeOf,
} from './modelKeys';
import { useAddAction } from './useAddAction';
import { useCategoryLabel } from './useCategoryLabel';
import { PreviewLine, RenderBoundary, StatusBadges } from './parts';
import { buttonStyle } from './styles';
import { useListSelection } from '../../../hooks/useListSelection';
import { meshBatch } from '../../../mesh/peer';
import { useConfirm } from '../../DialogProvider';
import { ContextMenu, type ContextMenuItem } from '../ContextMenu';
import './actions.css';

const GROUPINGS: ActionGrouping[] = [
  'triggerCategory',
  'stepCategory',
  'trigger',
  'step',
];
const GROUPING_LABEL: Record<ActionGrouping, string> = {
  triggerCategory: 'group.byTriggerCategory',
  stepCategory: 'group.byStepCategory',
  trigger: 'group.byTrigger',
  step: 'group.byStep',
};

const warnBadge: React.CSSProperties = {
  fontSize: 10,
  color: '#e0a040',
  flexShrink: 0,
};

// ── row ──────────────────────────────────────────────────────────────────────

function ActionRow({
  action,
  graph,
  selected,
  picked,
  onSelect,
  onPick,
  onMenu,
}: {
  action: ActionRecord;
  graph: ReturnType<typeof useActionGraphs>[string] | undefined;
  /** Open in the main view. */
  selected: boolean;
  /** In the multi-selection (step 9). */
  picked: boolean;
  onSelect: () => void;
  /** A click: plain opens it, Ctrl/Shift select. */
  onPick: (e: React.MouseEvent) => void;
  onMenu: (e: React.MouseEvent) => void;
}) {
  const { t } = useTranslation('actions');
  const def = actionKind(action.kind);
  const status = statusOf(action, graph);
  const composed = action.kind === ACTION_KIND;
  const icon = composed
    ? (triggerType(triggerTypeOf(action.settings))?.icon ?? '…')
    : (def?.icon ?? '⚠');
  return (
    <div
      className={`ac-row vs-action-row${action.enabled ? '' : ' is-disabled'}`}
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      aria-selected={picked}
      onClick={onPick}
      onContextMenu={onMenu}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect();
        }
      }}
    >
      <div
        style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}
      >
        <input
          type="checkbox"
          className="vs-action-enable"
          checked={action.enabled}
          title={t('row.enabled')}
          aria-label={t('row.enabled')}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) =>
            commitActionPatch(action.id, { enabled: e.target.checked })
          }
          style={{ margin: 0, flexShrink: 0 }}
        />
        <span
          style={{
            fontSize: 12,
            flexShrink: 0,
            width: 16,
            textAlign: 'center',
          }}
        >
          {icon}
        </span>
        <span
          title={action.name}
          style={{
            flex: 1,
            minWidth: 0,
            fontSize: 12,
            fontWeight: 600,
            color: selected ? '#e8eefc' : '#d0d0d8',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {action.name}
        </span>
        {!actionRunnable(action.kind, action.settings) && (
          <span
            className="vs-action-badge-missing"
            title={t('badge.missingTip')}
            style={warnBadge}
          >
            ⚠ {t('badge.missing')}
          </span>
        )}
        {composed && unmetInputs(action.settings).length > 0 && (
          <span
            className="vs-action-badge-input"
            title={t('editor.inputMissing')}
            style={warnBadge}
          >
            ⚠ {t('badge.input')}
          </span>
        )}
        <StatusBadges status={status} compact />
      </div>
      {def && (
        <div style={{ paddingLeft: 41, minWidth: 0 }}>
          <PreviewLine preview={def.preview(action.settings)} />
        </div>
      )}
    </div>
  );
}

// ── grouping ─────────────────────────────────────────────────────────────────

interface Group {
  key: string;
  icon?: string;
  label: string;
  description?: string;
  /** Settings of another action for this group's "+", if it has one. */
  add?: ActionSettings;
  items: ActionRecord[];
  /** Type groups sort by registry order, category groups by `compareCategories`. */
  order: number;
  category?: string;
}

function useGroupOf(grouping: ActionGrouping) {
  const { t } = useTranslation('actions');
  const categoryLabel = useCategoryLabel();
  const stepOrder = Object.keys(STEP_TYPES);
  const triggerOrder = Object.keys(TRIGGER_TYPES);

  return (a: ActionRecord): Omit<Group, 'items'> => {
    if (a.kind !== ACTION_KIND) {
      const def = actionKind(a.kind);
      return {
        key: `kind-${a.kind}`,
        icon: def?.icon ?? '⚠',
        label: def
          ? t(kindKey(a.kind, 'label'))
          : t('editor.missingType', { type: a.kind }),
        order: 1000,
      };
    }
    const byStep = grouping === 'step' || grouping === 'stepCategory';
    const type = byStep
      ? firstStepTypeOf(a.settings)
      : triggerTypeOf(a.settings);
    const none = byStep ? 'group.noStep' : 'group.noTrigger';
    if (!type)
      return {
        key: byStep ? 'step-none' : 'trigger-none',
        icon: '…',
        label: t(none),
        order: 900,
      };
    const def = byStep ? stepType(type) : triggerType(type);
    if (grouping === 'triggerCategory' || grouping === 'stepCategory') {
      const category = categoryOf(def);
      return {
        key: `category-${category.replace(/:/g, '-')}`,
        label: categoryLabel(category),
        category,
        order: 0,
      };
    }
    if (!def)
      return {
        key: `${byStep ? 'step' : 'trigger'}-${type}`,
        icon: '⚠',
        label: t('editor.missingType', { type }),
        order: 900,
      };
    return byStep
      ? {
          key: `step-${type}`,
          icon: def.icon,
          label: t(stepKey(type, 'label')),
          description: t(stepKey(type, 'description')),
          add: settingsFromStep(type),
          order: stepOrder.indexOf(type),
        }
      : {
          key: `trigger-${type}`,
          icon: def.icon,
          label: t(triggerKey(type, 'label')),
          description: t(triggerKey(type, 'description')),
          add: settingsFromTrigger(type),
          order: triggerOrder.indexOf(type),
        };
  };
}

const compareGroups = (x: Omit<Group, 'items'>, y: Omit<Group, 'items'>) =>
  x.order - y.order ||
  (x.category !== undefined && y.category !== undefined
    ? compareCategories(x.category, y.category)
    : 0) ||
  x.label.localeCompare(y.label);

// ── panel ────────────────────────────────────────────────────────────────────

export function ActionsPanel({
  projectId: propProjectId,
}: {
  projectId?: string;
}) {
  const { t } = useTranslation('actions');
  const storeProjectId = useProjectStore((s) => s.projectId);
  const projectId = propProjectId ?? storeProjectId ?? undefined;
  const actions = useProjectActions(projectId);
  const graphs = useActionGraphs();
  const activeId = useActionsViewStore((s) => s.activeActionId);
  const setActiveAction = useActionsViewStore((s) => s.setActiveAction);
  // New actions are added from the action drawer at the bottom; the "+" on a
  // type's group header adds another with that trigger / step.
  const onAdd = useAddAction(projectId);

  const grouping = useActionsViewStore((s) => s.actionGrouping);
  const setGrouping = useActionsViewStore((s) => s.setActionGrouping);
  const groupOf = useGroupOf(grouping);
  const byKey = new Map<string, Group>();
  for (const a of actions) {
    const g = groupOf(a);
    const cur = byKey.get(g.key) ?? { ...g, items: [] };
    cur.items.push(a);
    byKey.set(g.key, cur);
  }
  const groups = [...byKey.values()].sort(compareGroups);

  // ── Several actions (multi-select step 9) ────────────────────────────────
  const order = useMemo(
    () => groups.flatMap((g) => g.items.map((a) => a.id)),
    // The groups are rebuilt each render; their ids are what counts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [groups.map((g) => g.items.map((a) => a.id).join()).join('|')]
  );
  const sel = useListSelection('action', order);
  const pruneSelection = useSelectionStore((s) => s.pruneSelection);
  useEffect(() => {
    const shown = new Set(order);
    pruneSelection('action', (id) => shown.has(id));
  }, [order, pruneSelection]);
  const confirm = useConfirm();
  const [menu, setMenu] = useState<{ x: number; y: number; id: string } | null>(
    null
  );
  /** The actions a menu on `id` covers: the selection when `id` is in it. */
  const actionsFor = (id: string) =>
    (sel.isSelected(id) ? sel.ids : [id])
      .map((x) => actions.find((a) => a.id === x))
      .filter((a): a is ActionRecord => !!a);
  const setEnabled = (list: ActionRecord[], enabled: boolean) =>
    meshBatch(() => {
      for (const a of list)
        if (a.enabled !== enabled) commitActionPatch(a.id, { enabled });
    });
  /** Delete the actions (and their graphs) after asking once; one undo step. */
  const deleteMany = async (list: ActionRecord[]) => {
    if (list.length === 0) return;
    const ok = await confirm({
      title: t('selection.confirmTitle'),
      message:
        list.length === 1
          ? t('selection.confirmOne', { name: list[0]!.name })
          : t('selection.confirmMany', { count: list.length }),
      confirmLabel: t('selection.confirmLabel'),
      danger: true,
    });
    if (!ok) return;
    const ids = list.map((a) => a.id);
    if (activeId && ids.includes(activeId)) setActiveAction(null);
    sel.clear();
    await Promise.all(meshBatch(() => ids.map(commitActionDelete)));
  };
  const menuItems = (id: string): ContextMenuItem[] => {
    const list = actionsFor(id);
    const n = list.length;
    const out: ContextMenuItem[] = [];
    if (list.some((a) => !a.enabled))
      out.push({
        kind: 'item',
        label:
          n > 1 ? t('selection.enableN', { count: n }) : t('selection.enable'),
        onClick: () => setEnabled(list, true),
      });
    if (list.some((a) => a.enabled))
      out.push({
        kind: 'item',
        label:
          n > 1
            ? t('selection.disableN', { count: n })
            : t('selection.disable'),
        onClick: () => setEnabled(list, false),
      });
    out.push(
      { kind: 'divider' },
      {
        kind: 'item',
        danger: true,
        label:
          n > 1 ? t('selection.deleteN', { count: n }) : t('selection.delete'),
        onClick: () => void deleteMany(list),
      }
    );
    return out;
  };

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 6,
          padding: '8px 10px',
          borderBottom: '1px solid #222',
          position: 'relative',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <span style={{ fontSize: 12, fontWeight: 600, color: '#ccc' }}>
            {t('title')}
          </span>
          <HelpButton
            topic="actions"
            anchor="overview"
            tip={t('help.overview')}
            size={12}
          />
          {sel.ids.length > 1 && (
            <span
              role="status"
              style={{
                fontSize: 11,
                color: '#8ab',
                display: 'flex',
                alignItems: 'center',
              }}
            >
              {t('selection.count', { count: sel.ids.length })}
              <HelpButton
                topic="actions"
                anchor="select-several"
                tip={t('selection.help')}
                size={12}
              />
            </span>
          )}
        </div>
        <select
          className="vs-action-grouping"
          value={grouping}
          onChange={(e) => setGrouping(e.target.value as ActionGrouping)}
          title={t('group.by')}
          style={{ ...buttonStyle, fontSize: 10, minWidth: 0 }}
        >
          {GROUPINGS.map((g) => (
            <option key={g} value={g}>
              {t(GROUPING_LABEL[g])}
            </option>
          ))}
        </select>
      </div>
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={menuItems(menu.id)}
          onClose={() => setMenu(null)}
        />
      )}
      <div
        className="vs-action-list"
        tabIndex={-1}
        onClick={(e) => {
          // A click on empty space clears the selection.
          if (!(e.target as HTMLElement).closest('.ac-row, button, select'))
            sel.clear();
        }}
        onKeyDown={(e) => {
          if ((e.target as HTMLElement).closest('input, select, textarea'))
            return;
          if (e.key === 'Escape' && sel.ids.length) {
            e.stopPropagation();
            sel.clear();
          } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
            e.preventDefault();
            sel.selectAll();
          } else if (isDeleteKey(e) && sel.ids.length) {
            // The actions, not the selected scene element.
            e.preventDefault();
            e.stopPropagation();
            void deleteMany(actionsFor(sel.ids[0]!));
          }
        }}
        style={{
          outline: 'none',
          flex: 1,
          overflowY: 'auto',
          padding: 8,
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
        }}
      >
        {actions.length === 0 && (
          <div
            style={{
              fontSize: 11,
              color: '#555',
              padding: 12,
              textAlign: 'center',
            }}
          >
            {t('empty')}
          </div>
        )}
        {groups.map(({ key, icon, label, description, add, items }) => (
          <section
            key={key}
            className={`ac-group vs-action-group vs-action-group-${key}`}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                fontSize: 10,
                fontWeight: 600,
                textTransform: 'uppercase',
                letterSpacing: 0.6,
                color: '#8a8aa0',
                marginBottom: 6,
                paddingBottom: 4,
                borderBottom: '1px solid #1e1e2a',
              }}
            >
              {icon && <span>{icon}</span>}
              <span title={description}>{label}</span>
              <span style={{ color: '#555', fontWeight: 400 }}>
                {items.length}
              </span>
              <div style={{ flex: 1 }} />
              {add && (
                <button
                  className="ac-group-add vs-action-group-add"
                  onClick={() => void onAdd(add)}
                  title={t('addOfKind', { kind: label })}
                  aria-label={t('addOfKind', { kind: label })}
                  style={{
                    ...buttonStyle,
                    color: '#8ac',
                    padding: '0 6px',
                    textTransform: 'none',
                  }}
                >
                  +
                </button>
              )}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {items.map((a) => (
                <RenderBoundary
                  key={a.id}
                  fallback={
                    <div
                      style={{
                        fontSize: 10,
                        color: '#c66',
                        padding: 8,
                        border: '1px solid #402020',
                        borderRadius: 5,
                      }}
                    >
                      {t('rowError')}
                    </div>
                  }
                >
                  <ActionRow
                    action={a}
                    graph={graphs[a.id]}
                    selected={a.id === activeId}
                    picked={sel.isSelected(a.id)}
                    onSelect={() => setActiveAction(a.id)}
                    onPick={(e) => {
                      sel.onItemClick(e, a.id);
                      if (!(e.ctrlKey || e.metaKey || e.shiftKey))
                        setActiveAction(a.id);
                    }}
                    onMenu={(e) => {
                      e.preventDefault();
                      sel.ensureSelected(a.id);
                      setMenu({ x: e.clientX, y: e.clientY, id: a.id });
                    }}
                  />
                </RenderBoundary>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
