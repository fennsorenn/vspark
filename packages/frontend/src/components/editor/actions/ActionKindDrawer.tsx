/**
 * Bottom drawer of the Actions tab (decided: user, 2026-12-04): three modes —
 * **Actions** (ready-made trigger → step presets), **Triggers**, **Steps** —
 * each grouped into All / Built-in / one tab per plugin, with a search.
 *
 * Clicking a card creates a new action (from the preset, with only that
 * trigger, or with that step and its default trigger). When an action slot is
 * waiting (the editor's "Change trigger" / "Change step" / "Add step"), the
 * drawer switches to the matching mode and the clicked card fills the slot
 * instead.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ACTION_PRESETS,
  STEP_TYPES,
  TRIGGER_TYPES,
  settingsFromPreset,
  settingsFromStep,
  settingsFromTrigger,
  stepDefaults,
  stepsOf,
  triggerDefaults,
} from '@vspark/shared/actions';
import type { PluginDoc } from '@vspark/shared/types';
import { useCollection, useMeshAll } from '@vspark/mesh-react';
import { useEditorStore } from '../../../store/editorStore';
import { useProjectActions } from '../../../mesh/actions';
import { HelpButton } from '../../../help/HelpButton';
import { BottomDockResizeHandle } from '../AssetManager';
import { presetKey, stepKey, triggerKey } from './modelKeys';
import { useAddAction } from './useAddAction';
import { useSetSetting } from './ActionEditor';
import { buttonStyle } from './styles';

type Mode = 'actions' | 'triggers' | 'steps';
type TabId = 'all' | 'builtin' | `plugin:${string}`;
const MODES: Mode[] = ['actions', 'triggers', 'steps'];

interface Card {
  id: string;
  icon: string;
  label: string;
  description: string;
  plugin?: string;
  onPick: () => void;
}

export function ActionKindDrawer() {
  const { t, i18n } = useTranslation('actions');
  const bottomDockHeight = useEditorStore((s) => s.bottomDockHeight);
  const projectId = useEditorStore((s) => s.projectId) ?? undefined;
  const slot = useEditorStore((s) => s.actionSlot);
  const setActionSlot = useEditorStore((s) => s.setActionSlot);
  const actions = useProjectActions(projectId);
  const pluginDocs = useMeshAll(useCollection<PluginDoc>('plugin'));
  const addAction = useAddAction();
  const slotAction = slot ? actions.find((a) => a.id === slot.actionId) : undefined;
  const setSetting = useSetSetting(slotAction);
  const [chosenMode, setMode] = useState<Mode>('actions');
  const [tab, setTab] = useState<TabId>('all');
  const [query, setQuery] = useState('');
  // A waiting slot decides the mode.
  const mode: Mode = slot ? (slot.slot === 'trigger' ? 'triggers' : 'steps') : chosenMode;

  const fill = async (path: string, value: unknown) => {
    if (await setSetting(path, value)) setActionSlot(null);
  };

  const cards: Card[] =
    mode === 'actions'
      ? ACTION_PRESETS.map((p) => ({
          id: p.id,
          icon: p.icon,
          label: t(presetKey(p, 'label')),
          description: t(presetKey(p, 'description')),
          plugin: p.plugin,
          onPick: () => void addAction(settingsFromPreset(p), t(presetKey(p, 'label'))),
        }))
      : mode === 'triggers'
        ? Object.values(TRIGGER_TYPES).map((d) => ({
            id: d.type,
            icon: d.icon,
            label: t(triggerKey(d.type, 'label')),
            description: t(triggerKey(d.type, 'description')),
            plugin: d.plugin,
            onPick: () =>
              slot?.slot === 'trigger'
                ? void fill('trigger', triggerDefaults(d.type))
                : void addAction(settingsFromTrigger(d.type)),
          }))
        : Object.values(STEP_TYPES).map((d) => ({
            id: d.type,
            icon: d.icon,
            label: t(stepKey(d.type, 'label')),
            description: t(stepKey(d.type, 'description')),
            plugin: d.plugin,
            onPick: () => {
              if (slot?.slot === 'step') return void fill(`steps.${slot.index}`, stepDefaults(d.type));
              if (slot?.slot === 'newStep' && slotAction)
                return void fill(`steps.${stepsOf(slotAction.settings.steps).length}`, stepDefaults(d.type));
              void addAction(settingsFromStep(d.type));
            },
          }));

  const pluginName = (id: string) => {
    const doc = pluginDocs.find((d) => d.pluginId === id);
    return doc?.name?.[i18n.resolvedLanguage ?? 'en'] ?? doc?.name?.en ?? id;
  };
  const pluginIds = [...new Set(cards.map((c) => c.plugin).filter((p): p is string => !!p))].sort((a, b) =>
    pluginName(a).localeCompare(pluginName(b))
  );
  const tabs: { id: TabId; label: string }[] = [
    { id: 'all', label: t('drawer.tabs.all') },
    { id: 'builtin', label: t('drawer.tabs.builtin') },
    ...pluginIds.map((id) => ({ id: `plugin:${id}` as TabId, label: pluginName(id) })),
  ];
  const activeTab: TabId = tabs.some((x) => x.id === tab) ? tab : 'all';
  const q = query.trim().toLowerCase();
  const visible = cards.filter((c) =>
    q
      ? c.label.toLowerCase().includes(q) || c.description.toLowerCase().includes(q) || c.id.includes(q)
      : activeTab === 'all' || (activeTab === 'builtin' ? !c.plugin : activeTab === `plugin:${c.plugin}`)
  );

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
      <div style={{ display: 'flex', alignItems: 'center', borderBottom: '1px solid #1e1e2e', padding: '0 8px', gap: 6, flexShrink: 0 }}>
        <div style={{ display: 'flex', gap: 2, flexShrink: 0 }} role="tablist">
          {MODES.map((m) => (
            <button
              key={m}
              className={`vs-action-drawer-mode vs-action-drawer-mode-${m}`}
              style={modeStyle(mode === m)}
              disabled={!!slot && mode !== m}
              onClick={() => {
                setMode(m);
                setTab('all');
                setQuery('');
              }}
            >
              {t(`drawer.modes.${m}`)}
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 2, flex: 1, minWidth: 0, overflowX: 'auto', scrollbarWidth: 'thin' }}>
          {tabs.map((tb) => (
            <button
              key={tb.id}
              className={`vs-action-drawer-tab vs-action-drawer-tab-${tb.id.replace(':', '-')}`}
              style={tabStyle(activeTab === tb.id && !q)}
              onClick={() => {
                setTab(tb.id);
                setQuery('');
              }}
            >
              {tb.label}
            </button>
          ))}
        </div>
        {slot && (
          <span className="vs-action-drawer-slot" style={{ fontSize: 11, color: '#8ab4e8', flexShrink: 0 }}>
            {t(slot.slot === 'trigger' ? 'drawer.fillTrigger' : 'drawer.fillStep', { name: slotAction?.name ?? '' })}
            <button className="vs-action-drawer-slot-cancel" style={{ ...buttonStyle, marginLeft: 6 }} onClick={() => setActionSlot(null)}>
              {t('editor.cancel')}
            </button>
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
        <HelpButton topic="actions" anchor="add" tip={t('help.add')} style={{ flexShrink: 0 }} />
      </div>
      <div style={{ flex: 1, overflowX: 'auto', overflowY: 'hidden', display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px' }}>
        {visible.length === 0 ? (
          <span style={{ color: '#444', fontSize: 12 }}>{q ? t('drawer.noMatch', { query }) : t('drawer.empty')}</span>
        ) : (
          visible.map((c) => (
            <button
              key={c.id}
              className={`vs-action-card vs-action-card-${mode}-${c.id}`}
              title={c.description}
              onClick={c.onPick}
              style={{
                flexShrink: 0,
                width: 190,
                minHeight: 74,
                textAlign: 'left',
                background: '#1a1a26',
                border: `1px solid ${slot ? '#3a5a8a' : '#2a2a40'}`,
                borderRadius: 6,
                padding: '8px 10px',
                color: '#ddd',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
                fontFamily: 'inherit',
              }}
            >
              <span style={{ fontSize: 12, fontWeight: 600 }}>
                {c.icon} {c.label}
              </span>
              <span
                style={{
                  fontSize: 10,
                  color: '#888',
                  lineHeight: 1.35,
                  display: '-webkit-box',
                  WebkitLineClamp: 3,
                  WebkitBoxOrient: 'vertical',
                  overflow: 'hidden',
                }}
              >
                {c.description}
              </span>
            </button>
          ))
        )}
      </div>
    </div>
  );
}
