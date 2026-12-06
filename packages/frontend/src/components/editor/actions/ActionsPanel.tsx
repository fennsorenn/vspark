/**
 * Actions panel (left-dock tab) — the list of the project's actions:
 * project-level workflows configured by a settings form, each backed by a
 * stored, editable Logic graph generated from its kind's template. See
 * dev-notes/modules/actions.md.
 *
 * Grouped by step or by trigger (decided: user, 2026-12-04; an action of a
 * kind that is not the trigger → steps kind — a plugin's former kind, or one
 * whose plugin is missing — gets a group of its own). Each row previews its
 * most important settings (@vspark/shared/actions), shows Modified / template
 * update / missing-plugin / needs-input badges and an enable toggle. Clicking a
 * row opens it in the main view (ActionEditor). All writes go through the mesh
 * (mesh/actions.ts).
 */
import { useTranslation } from 'react-i18next';
import {
  ACTION_KIND,
  STEP_TYPES,
  TRIGGER_TYPES,
  actionKind,
  actionRunnable,
  settingsFromStep,
  settingsFromTrigger,
  stepType,
  triggerType,
  unmetInputs,
  type ActionSettings,
} from '@vspark/shared/actions';
import { useEditorStore } from '../../../store/editorStore';
import {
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
import { PreviewLine, RenderBoundary, StatusBadges } from './parts';
import { buttonStyle } from './styles';

// ── row ──────────────────────────────────────────────────────────────────────

function ActionRow({
  action,
  graph,
  selected,
  onSelect,
}: {
  action: ActionRecord;
  graph: ReturnType<typeof useActionGraphs>[string] | undefined;
  selected: boolean;
  onSelect: () => void;
}) {
  const { t } = useTranslation('actions');
  const def = actionKind(action.kind);
  const status = statusOf(action, graph);
  return (
    <div
      className="vs-action-row"
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect();
        }
      }}
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 3,
        padding: '4px 6px',
        borderRadius: 4,
        cursor: 'pointer',
        background: selected ? '#1c2233' : '#141420',
        border: `1px solid ${selected ? '#3a5a8a' : '#262636'}`,
        opacity: action.enabled ? 1 : 0.55,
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
          title={action.name}
          style={{
            flex: 1,
            minWidth: 0,
            fontSize: 12,
            color: '#ccc',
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
            style={{ fontSize: 10, color: '#e0a040' }}
          >
            ⚠ {t('badge.missing')}
          </span>
        )}
        {action.kind === ACTION_KIND &&
          unmetInputs(action.settings).length > 0 && (
            <span
              className="vs-action-badge-input"
              title={t('editor.inputMissing')}
              style={{ fontSize: 10, color: '#e0a040' }}
            >
              ⚠ {t('badge.input')}
            </span>
          )}
        <StatusBadges status={status} compact />
      </div>
      {def && (
        <div style={{ paddingLeft: 19, minWidth: 0 }}>
          <PreviewLine preview={def.preview(action.settings)} />
        </div>
      )}
    </div>
  );
}

interface Group {
  key: string;
  icon: string;
  label: string;
  description?: string;
  /** Settings of another action for this group's "+", if it has one. */
  add?: ActionSettings;
  items: ActionRecord[];
  order: number;
}

// ── panel ────────────────────────────────────────────────────────────────────

export function ActionsPanel({
  projectId: propProjectId,
}: {
  projectId?: string;
}) {
  const { t } = useTranslation('actions');
  const storeProjectId = useEditorStore((s) => s.projectId);
  const projectId = propProjectId ?? storeProjectId ?? undefined;
  const actions = useProjectActions(projectId);
  const graphs = useActionGraphs();
  const activeId = useEditorStore((s) => s.activeActionId);
  const setActiveAction = useEditorStore((s) => s.setActiveAction);
  // New actions are added from the action drawer at the bottom; the "+" on a
  // kind's group header adds another of that kind.
  const onAdd = useAddAction(projectId);

  const grouping = useEditorStore((s) => s.actionGrouping);
  const setGrouping = useEditorStore((s) => s.setActionGrouping);
  const byKey = new Map<string, Group>();
  const stepOrder = Object.keys(STEP_TYPES);
  const triggerOrder = Object.keys(TRIGGER_TYPES);
  for (const a of actions) {
    let g: Omit<Group, 'items'>;
    if (a.kind !== ACTION_KIND) {
      const def = actionKind(a.kind);
      g = {
        key: `kind-${a.kind}`,
        icon: def?.icon ?? '⚠',
        label: def
          ? t(kindKey(a.kind, 'label'))
          : t('editor.missingType', { type: a.kind }),
        order: 1000,
      };
    } else if (grouping === 'step') {
      const type = firstStepTypeOf(a.settings);
      const def = stepType(type);
      g = def
        ? {
            key: `step-${type}`,
            icon: def.icon,
            label: t(stepKey(type, 'label')),
            description: t(stepKey(type, 'description')),
            add: settingsFromStep(type),
            order: stepOrder.indexOf(type),
          }
        : {
            key: type ? `step-${type}` : 'step-none',
            icon: type ? '⚠' : '…',
            label: type ? t('editor.missingType', { type }) : t('group.noStep'),
            order: 900,
          };
    } else {
      const type = triggerTypeOf(a.settings);
      const def = triggerType(type);
      g = def
        ? {
            key: `trigger-${type}`,
            icon: def.icon,
            label: t(triggerKey(type, 'label')),
            description: t(triggerKey(type, 'description')),
            add: settingsFromTrigger(type),
            order: triggerOrder.indexOf(type),
          }
        : {
            key: type ? `trigger-${type}` : 'trigger-none',
            icon: type ? '⚠' : '…',
            label: type
              ? t('editor.missingType', { type })
              : t('group.noTrigger'),
            order: 900,
          };
    }
    const cur = byKey.get(g.key) ?? { ...g, items: [] };
    cur.items.push(a);
    byKey.set(g.key, cur);
  }
  const groups = [...byKey.values()].sort(
    (x, y) => x.order - y.order || x.label.localeCompare(y.label)
  );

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
        </div>
        <select
          className="vs-action-grouping"
          value={grouping}
          onChange={(e) =>
            setGrouping(e.target.value === 'trigger' ? 'trigger' : 'step')
          }
          title={t('group.by')}
          style={{ ...buttonStyle, fontSize: 10 }}
        >
          <option value="step">{t('group.byStep')}</option>
          <option value="trigger">{t('group.byTrigger')}</option>
        </select>
      </div>
      <div
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: 8,
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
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
            className={`vs-action-group vs-action-group-${key}`}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                fontSize: 10,
                textTransform: 'uppercase',
                letterSpacing: 0.5,
                color: '#888',
                marginBottom: 6,
              }}
            >
              <span>{icon}</span>
              <span title={description}>{label}</span>
              <span style={{ color: '#555' }}>({items.length})</span>
              <div style={{ flex: 1 }} />
              {add && (
                <button
                  className="vs-action-group-add"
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
            <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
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
                    onSelect={() => setActiveAction(a.id)}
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
