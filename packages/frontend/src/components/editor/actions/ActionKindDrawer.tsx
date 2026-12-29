/**
 * Bottom drawer of the Actions tab (decided: user, 2026-12-04): three modes —
 * **Actions** (ready-made trigger → step presets), **Triggers**, **Steps** —
 * each grouped into All + one tab per category (`categoryOf`: built-in
 * categories, a plugin's own), with a search.
 *
 * Every card says what it does (decided: user, 2026-12-06): "New action"
 * creates an action from it; with an action open, a trigger card's "Use as
 * trigger" replaces that action's trigger and a step card's "Add step"
 * appends it. The editor's "Change trigger" / "Add step" only switch the
 * drawer's mode.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ACTION_KIND,
  ACTION_PRESETS,
  STEP_TYPES,
  TRIGGER_TYPES,
  categoryOf,
  compareCategories,
  presetCategory,
  settingsFromPreset,
  settingsFromStep,
  settingsFromTrigger,
  stepDefaults,
  stepsOf,
  triggerDefaults,
} from '@vspark/shared/actions';
import { useProjectStore } from '../../../store/projectStore';
import { useLayoutStore } from '../../../store/layoutStore';
import {
  useActionsViewStore,
  type ActionDrawerMode,
} from '../../../store/actionsViewStore';
import { useProjectActions } from '../../../mesh/actions';
import { HelpButton } from '../../../help/HelpButton';
import { BottomDockResizeHandle } from '../AssetManager';
import { presetKey, stepKey, triggerKey, triggerTypeOf } from './modelKeys';
import { useAddAction } from './useAddAction';
import { useSetSetting } from './ActionEditor';
import { useCategoryLabel } from './useCategoryLabel';
import { buttonStyle } from './styles';
import './actions.css';

const MODES: ActionDrawerMode[] = ['actions', 'triggers', 'steps'];

interface CardButton {
  className: string;
  label: string;
  tip: string;
  primary?: boolean;
  disabled?: boolean;
  onClick: () => void;
}

interface Card {
  id: string;
  icon: string;
  label: string;
  description: string;
  category: string;
  buttons: CardButton[];
}

export function ActionKindDrawer() {
  const { t } = useTranslation('actions');
  const categoryLabel = useCategoryLabel();
  const bottomDockHeight = useLayoutStore((s) => s.bottomDockHeight);
  const projectId = useProjectStore((s) => s.projectId) ?? undefined;
  const mode = useActionsViewStore((s) => s.actionDrawerMode);
  const setMode = useActionsViewStore((s) => s.setActionDrawerMode);
  const activeId = useActionsViewStore((s) => s.activeActionId);
  const actions = useProjectActions(projectId);
  const addAction = useAddAction();
  // The open action, when it is a trigger → steps action (cards add to it).
  const target = actions.find(
    (a) => a.id === activeId && a.kind === ACTION_KIND
  );
  const setSetting = useSetSetting(target);
  // The tab and search belong to a mode: switching it (here or from the
  // editor's "Change trigger" / "Add step") starts at All with no search.
  const [view, setView] = useState({ mode, tab: 'all', query: '' });
  const current = view.mode === mode ? view : { mode, tab: 'all', query: '' };
  const { tab, query } = current;
  const setQuery = (q: string) => setView({ ...current, query: q });

  const newAction = (onClick: () => void, primary: boolean): CardButton => ({
    className: 'vs-action-card-new',
    label: t('drawer.newAction'),
    tip: t('drawer.newActionTip'),
    primary,
    onClick,
  });

  const cards: Card[] =
    mode === 'actions'
      ? ACTION_PRESETS.map((p) => ({
          id: p.id,
          icon: p.icon,
          label: t(presetKey(p, 'label')),
          description: t(presetKey(p, 'description')),
          category: presetCategory(p),
          buttons: [
            newAction(
              () =>
                void addAction(settingsFromPreset(p), t(presetKey(p, 'label'))),
              true
            ),
          ],
        }))
      : mode === 'triggers'
        ? Object.values(TRIGGER_TYPES).map((d) => {
            const current =
              !!target && triggerTypeOf(target.settings) === d.type;
            return {
              id: d.type,
              icon: d.icon,
              label: t(triggerKey(d.type, 'label')),
              description: t(triggerKey(d.type, 'description')),
              category: categoryOf(d),
              buttons: [
                ...(target
                  ? [
                      {
                        className: 'vs-action-card-use',
                        label: current
                          ? t('drawer.currentTrigger')
                          : t('drawer.useTrigger'),
                        tip: t('drawer.useTriggerTip', { name: target.name }),
                        primary: true,
                        disabled: current,
                        onClick: () =>
                          void setSetting('trigger', triggerDefaults(d.type)),
                      },
                    ]
                  : []),
                newAction(
                  () => void addAction(settingsFromTrigger(d.type)),
                  !target
                ),
              ],
            };
          })
        : Object.values(STEP_TYPES).map((d) => ({
            id: d.type,
            icon: d.icon,
            label: t(stepKey(d.type, 'label')),
            description: t(stepKey(d.type, 'description')),
            category: categoryOf(d),
            buttons: [
              ...(target
                ? [
                    {
                      className: 'vs-action-card-add',
                      label: t('drawer.addStep'),
                      tip: t('drawer.addStepTip', { name: target.name }),
                      primary: true,
                      onClick: () =>
                        void setSetting(
                          `steps.${stepsOf(target.settings.steps).length}`,
                          stepDefaults(d.type)
                        ),
                    },
                  ]
                : []),
              newAction(
                () => void addAction(settingsFromStep(d.type)),
                !target
              ),
            ],
          }));

  const categories = [...new Set(cards.map((c) => c.category))].sort(
    compareCategories
  );
  const tabs = [
    { id: 'all', label: t('drawer.tabs.all') },
    ...categories.map((c) => ({ id: c, label: categoryLabel(c) })),
  ];
  const activeTab = tabs.some((x) => x.id === tab) ? tab : 'all';
  const q = query.trim().toLowerCase();
  const visible = cards
    .filter((c) =>
      q
        ? c.label.toLowerCase().includes(q) ||
          c.description.toLowerCase().includes(q) ||
          c.id.includes(q)
        : activeTab === 'all' || c.category === activeTab
    )
    // "All" lists category by category.
    .sort((a, b) => compareCategories(a.category, b.category));

  const tabStyle = (active: boolean): React.CSSProperties => ({
    padding: '4px 10px',
    fontSize: 11,
    fontWeight: 600,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    color: active ? '#e0e0e0' : '#555',
    background: 'none',
    border: 'none',
    borderBottom: active ? '2px solid #4a90d9' : '2px solid transparent',
    cursor: 'pointer',
    flexShrink: 0,
  });
  const modeStyle = (active: boolean): React.CSSProperties => ({
    ...buttonStyle,
    padding: '2px 8px',
    fontSize: 11,
    color: active ? '#fff' : '#888',
    background: active ? '#2a3a5a' : 'transparent',
  });

  return (
    <div
      className="vs-action-drawer"
      style={{
        height: bottomDockHeight,
        background: '#111',
        borderTop: '1px solid #2a2a2a',
        display: 'flex',
        flexDirection: 'column',
        fontFamily: 'system-ui, sans-serif',
        flexShrink: 0,
        position: 'relative',
      }}
    >
      <BottomDockResizeHandle />
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          borderBottom: '1px solid #1e1e2e',
          padding: '0 8px',
          gap: 6,
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', gap: 2, flexShrink: 0 }} role="tablist">
          {MODES.map((m) => (
            <button
              key={m}
              className={`vs-action-drawer-mode vs-action-drawer-mode-${m}`}
              style={modeStyle(mode === m)}
              onClick={() => {
                setMode(m);
              }}
            >
              {t(`drawer.modes.${m}`)}
            </button>
          ))}
        </div>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 2,
            flex: 1,
            minWidth: 0,
            overflowX: 'auto',
            scrollbarWidth: 'thin',
          }}
        >
          {tabs.map((tb) => (
            <button
              key={tb.id}
              className={`vs-action-drawer-tab vs-action-drawer-tab-${tb.id.replace(/:/g, '-')}`}
              style={tabStyle(activeTab === tb.id && !q)}
              onClick={() => {
                setView({ mode, tab: tb.id, query: '' });
              }}
            >
              {tb.label}
            </button>
          ))}
        </div>
        {mode !== 'actions' && (
          <span
            className="vs-action-drawer-target"
            title={target?.name}
            style={{
              fontSize: 11,
              color: target ? '#8ab4e8' : '#555',
              flexShrink: 1,
              minWidth: 0,
              maxWidth: 220,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {target
              ? t('drawer.target', { name: target.name })
              : t('drawer.noTarget')}
          </span>
        )}
        <input
          className="vs-action-drawer-search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('drawer.search')}
          style={{
            flexShrink: 0,
            width: 150,
            background: '#1a1a2a',
            border: '1px solid #2a2a4a',
            borderRadius: 4,
            color: '#e0e0e0',
            fontSize: 11,
            padding: '3px 8px',
            outline: 'none',
          }}
        />
        <HelpButton
          topic="actions"
          anchor="add"
          tip={t('help.add')}
          style={{ flexShrink: 0 }}
        />
      </div>
      <div
        style={{
          flex: 1,
          overflowX: 'auto',
          overflowY: 'hidden',
          display: 'flex',
          alignItems: 'stretch',
          gap: 8,
          padding: '10px 12px',
        }}
      >
        {visible.length === 0 ? (
          <span style={{ color: '#444', fontSize: 12, alignSelf: 'center' }}>
            {q ? t('drawer.noMatch', { query }) : t('drawer.empty')}
          </span>
        ) : (
          visible.map((c) => (
            <div
              key={c.id}
              className={`ac-card vs-action-card vs-action-card-${mode}-${c.id}`}
              title={c.description}
            >
              <div className="ac-head">
                <span className="ac-icon">{c.icon}</span>
                <span className="ac-title">{c.label}</span>
              </div>
              {activeTab === 'all' && !q && (
                <span className="ac-category">{categoryLabel(c.category)}</span>
              )}
              <span className="ac-description">{c.description}</span>
              <div className="ac-buttons">
                {c.buttons.map((b) => (
                  <button
                    key={b.className}
                    className={`${b.className}${b.primary ? ' is-primary' : ''}`}
                    title={b.tip}
                    disabled={b.disabled}
                    onClick={b.onClick}
                  >
                    {b.label}
                  </button>
                ))}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
