/**
 * Bottom drawer of the Actions tab: every Action kind as a card, grouped into
 * tabs — All, Built-in and one per plugin (decided: user, 2026-12-04). Clicking
 * a card creates an action of that kind and opens it. Mirrors the Logic tab's
 * node palette (same dock, tab strip and search).
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ACTION_KINDS, type ActionKindDef } from '@vspark/shared/actions';
import type { PluginDoc } from '@vspark/shared/types';
import { useCollection, useMeshAll } from '@vspark/mesh-react';
import { useEditorStore } from '../../../store/editorStore';
import { HelpButton } from '../../../help/HelpButton';
import { BottomDockResizeHandle } from '../AssetManager';
import { kindKey } from './kindKeys';
import { useAddAction } from './useAddAction';

type TabId = 'all' | 'builtin' | `plugin:${string}`;

export function ActionKindDrawer() {
  const { t, i18n } = useTranslation('actions');
  const bottomDockHeight = useEditorStore((s) => s.bottomDockHeight);
  const pluginDocs = useMeshAll(useCollection<PluginDoc>('plugin'));
  const addAction = useAddAction();
  const [tab, setTab] = useState<TabId>('all');
  const [query, setQuery] = useState('');

  const pluginName = (id: string) => {
    const doc = pluginDocs.find((d) => d.pluginId === id);
    return doc?.name?.[i18n.resolvedLanguage ?? 'en'] ?? doc?.name?.en ?? id;
  };
  const pluginIds = [...new Set(ACTION_KINDS.map((k) => k.plugin).filter((p): p is string => !!p))].sort((a, b) =>
    pluginName(a).localeCompare(pluginName(b))
  );
  const tabs: { id: TabId; label: string }[] = [
    { id: 'all', label: t('drawer.tabs.all') },
    { id: 'builtin', label: t('drawer.tabs.builtin') },
    ...pluginIds.map((id) => ({ id: `plugin:${id}` as TabId, label: pluginName(id) })),
  ];

  const label = (k: ActionKindDef) => t(kindKey(k.kind, 'label'));
  const description = (k: ActionKindDef) => t(kindKey(k.kind, 'description'));
  const q = query.trim().toLowerCase();
  // A search spans every tab, like the node palette.
  const visible = ACTION_KINDS.filter((k) =>
    q
      ? label(k).toLowerCase().includes(q) || description(k).toLowerCase().includes(q) || k.kind.includes(q)
      : tab === 'all' || (tab === 'builtin' ? !k.plugin : tab === `plugin:${k.plugin}`)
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
        <span style={{ fontSize: 10, color: '#444', textTransform: 'uppercase', letterSpacing: 0.5, flexShrink: 0 }}>
          {t('drawer.header')}
        </span>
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
              className={`vs-action-drawer-tab vs-action-drawer-tab-${tb.id.replace(':', '-')}`}
              style={tabStyle(tab === tb.id && !q)}
              onClick={() => {
                setTab(tb.id);
                setQuery('');
              }}
            >
              {tb.label}
            </button>
          ))}
        </div>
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
      <div
        style={{
          flex: 1,
          overflowX: 'auto',
          overflowY: 'hidden',
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '8px 12px',
        }}
      >
        {visible.length === 0 ? (
          <span style={{ color: '#444', fontSize: 12 }}>
            {q ? t('drawer.noMatch', { query }) : t('drawer.empty')}
          </span>
        ) : (
          visible.map((k) => (
            <button
              key={k.kind}
              className={`vs-action-add-kind vs-action-add-kind-${k.kind}`}
              title={description(k)}
              onClick={() => void addAction(k.kind)}
              style={{
                flexShrink: 0,
                width: 190,
                minHeight: 74,
                textAlign: 'left',
                background: '#1a1a26',
                border: '1px solid #2a2a40',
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
                {k.icon} {label(k)}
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
                {description(k)}
              </span>
            </button>
          ))
        )}
      </div>
    </div>
  );
}
