import { useId, useState } from 'react';
import { commitBehaviorPatch } from '../../../mesh/behaviorWrites';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { PluginAccountSelect } from '../accounts/PluginAccountPicker';
import type { PluginNameDoc } from '@vspark/shared/types';
import { pluginForKind } from '../../../plugins/loader';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { SIGNAL_TYPE_COLORS } from '@vspark/shared/signal';
import type { NodeDisplay, NodePortMeta } from '@vspark/shared/signal';
import { useEditorStore, type Behavior } from '../../../store/editorStore';
import { useCollection, useMeshAll } from '@fennsorenn/mesh-react';
import { useComposeLayers } from '../../../mesh/compose';
import { useSceneNodes } from '../../../mesh/nodes';
import { nodePortNameSpec, useNameSuggestions } from '../../../mesh/names';
import { SuggestionList } from '../actions/draftInputs';
import { paramPathsFor, type ParamTargetKind } from '@vspark/shared/paramPaths';
import { CHAT_RANKS } from '@vspark/shared/actions';
import { ShortcutRecorder } from '../actions/ShortcutRecorder';
import type { HotkeyCombo } from '../actions/keymap';
import { meshBatch } from '../../../mesh/peer';
import { NodeWarnings, kindHasWarnings } from './nodeWarnings';

export interface SignalNodeData extends Record<string, unknown> {
  nodeId: string;
  graphId: string;
  kind: string;
  display: NodeDisplay | undefined;
  /** The catalog does not know the kind (e.g. its plugin is not installed):
   *  shown as a placeholder; the backend runs it as an inert node. */
  missing?: boolean;
  inputPorts: NodePortMeta[];
  outputPorts: NodePortMeta[];
  connectedInputPorts: string[];
  /** Where the `scope` input is wired from, if it is (name suggestions). */
  scopeSource?: 'graph' | 'other';
  readonly: boolean;
  lastExecutedAt: number | null;
  portValues: Record<string, unknown>;
  config: unknown;
}

// ──────────────────────────────────────────────────────────────────────────────
// Helpers
// ──────────────────────────────────────────────────────────────────────────────

function typeColor(type: string): string {
  return SIGNAL_TYPE_COLORS[type as keyof typeof SIGNAL_TYPE_COLORS] ?? '#888';
}

function RelativeTime({ ts }: { ts: number | null }) {
  const { t } = useTranslation('signalGraph');
  if (!ts)
    return (
      <span style={{ color: '#444', fontSize: 9 }}>{t('nodeCard.never')}</span>
    );
  const age = Date.now() - ts;
  const text =
    age < 1000
      ? `${age}ms ago`
      : age < 60000
        ? `${(age / 1000).toFixed(1)}s ago`
        : 'idle';
  const fresh = age < 500;
  return (
    <span style={{ fontSize: 9, color: fresh ? '#4ade80' : '#666' }}>
      {fresh && <span style={{ marginRight: 3 }}>●</span>}
      {text}
    </span>
  );
}

function ConfigRow({ label, value }: { label: string; value: unknown }) {
  const display =
    value === null || value === undefined
      ? '—'
      : typeof value === 'object'
        ? JSON.stringify(value).slice(0, 40)
        : String(value);
  return (
    <div
      style={{
        display: 'flex',
        gap: 4,
        alignItems: 'baseline',
        padding: '1px 10px',
      }}
    >
      <span
        style={{
          fontSize: 9,
          color: '#555',
          fontFamily: 'monospace',
          flexShrink: 0,
        }}
      >
        {label}
      </span>
      <span
        style={{
          fontSize: 9,
          color: '#888',
          fontFamily: 'monospace',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {display}
      </span>
    </div>
  );
}

// ──────────────────────────────────────────────────────────────────────────────
// Inline static input — shown on unconnected value input ports
// ──────────────────────────────────────────────────────────────────────────────

const STATIC_INPUT_TYPES = new Set([
  'String',
  'Float',
  'Bool',
  'Account',
  'SceneNode',
  'ComposeLayer',
  'SceneEntity',
]);

const staticInputStyle: React.CSSProperties = {
  background: '#0e0e1a',
  border: '1px solid #333',
  color: '#ccc',
  borderRadius: 3,
  padding: '2px 5px',
  fontSize: 10,
  fontFamily: 'monospace',
  outline: 'none',
  minWidth: 0,
};

/** The node a static input belongs to, for suggesting names already in use
 *  (variable / trigger / scope names; see mesh/names.ts). */
interface NameCtx {
  kind: string;
  /** The node's plugin account provider(s): one for all its `Account`
   *  inputs, or per input port name. */
  accountProvider?: string | Record<string, string>;
  /** The scope its variable lives in; null when only known at run time. */
  scope: string | null;
  /** A property setter (Set Object / Layer Property): what its `paramPath`
   *  can name — `targetId` the entity picked on the card, null when wired. */
  paramTarget?: { targetKind: ParamTargetKind; targetId: string | null };
  /** A System Hotkey: its combo, recorded on the `key` input. */
  hotkey?: HotkeyCombo;
}

function StaticInput({
  port,
  configValue,
  onChange,
  onChangeMany,
  nameCtx,
}: {
  port: NodePortMeta;
  configValue: unknown;
  onChange: (value: unknown) => void;
  /** Set several inputs at once (one undo step). */
  onChangeMany: (values: Record<string, unknown>) => void;
  nameCtx: NameCtx;
}) {
  const listId = useId();
  const suggestions = useNameSuggestions(
    port.typeTag === 'String'
      ? nodePortNameSpec(nameCtx.kind, port.name, nameCtx.scope, '')
      : null
  );
  if (port.typeTag === 'Account') {
    const ap = nameCtx.accountProvider;
    const provider = typeof ap === 'string' ? ap : ap?.[port.name];
    if (provider)
      return (
        <PluginAccountInput
          provider={provider}
          configValue={configValue}
          onChange={onChange}
        />
      );
    return <AccountSelect configValue={configValue} onChange={onChange} />;
  }
  if (
    port.typeTag === 'SceneEntity' ||
    port.typeTag === 'SceneNode' ||
    port.typeTag === 'ComposeLayer'
  ) {
    return (
      <SceneEntitySelect
        typeTag={port.typeTag}
        configValue={configValue}
        onChange={onChange}
      />
    );
  }
  if (nameCtx.hotkey && port.name === 'key') {
    return (
      <span
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <ShortcutRecorder
          className="vs-graph-hotkey-record"
          combo={nameCtx.hotkey}
          onChange={(c) => onChangeMany({ ...c })}
        />
      </span>
    );
  }
  if (nameCtx.kind === 'chat_rank' && port.name === 'minRank') {
    return <ChatRankSelect configValue={configValue} onChange={onChange} />;
  }
  if (port.name === 'paramPath' && nameCtx.paramTarget) {
    return (
      <ParamPathInput
        target={nameCtx.paramTarget}
        configValue={configValue}
        onChange={onChange}
      />
    );
  }
  if (port.typeTag === 'Bool') {
    return (
      <label
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 4,
          cursor: 'pointer',
        }}
      >
        <input
          type="checkbox"
          defaultChecked={!!configValue}
          key={String(configValue)}
          onChange={(e) => onChange(e.target.checked)}
          style={{ cursor: 'pointer' }}
        />
        <span style={{ fontSize: 9, color: '#666' }}>
          {configValue ? 'true' : 'false'}
        </span>
      </label>
    );
  }
  return (
    <>
      <input
        type={port.typeTag === 'Float' ? 'number' : 'text'}
        list={suggestions ? listId : undefined}
        defaultValue={(configValue as string | number | undefined) ?? ''}
        key={JSON.stringify(configValue)}
        placeholder={port.typeTag === 'Float' ? '0' : port.name}
        style={{
          ...staticInputStyle,
          width: port.typeTag === 'Float' ? 70 : 140,
        }}
        // Commit on blur / Enter, like the Actions forms' DraftText /
        // DraftNumber: Escape puts the stored value back, and an empty or
        // invalid number reverts instead of becoming 0.
        onBlur={(e) => {
          const el = e.target;
          const stored = (configValue as string | number | undefined) ?? '';
          if (cancelledInputs.delete(el)) {
            el.value = String(stored);
            return;
          }
          const raw = el.value;
          if (port.typeTag !== 'Float') {
            if (raw !== stored) onChange(raw);
            return;
          }
          const n = Number(raw);
          if (raw.trim() === '' || !Number.isFinite(n))
            el.value = String(stored);
          else if (n !== stored) onChange(n);
        }}
        onKeyDown={(e) => {
          // Prevent ReactFlow from stealing keyboard events
          e.stopPropagation();
          const el = e.target as HTMLInputElement;
          if (e.key === 'Enter') el.blur();
          else if (e.key === 'Escape') {
            e.preventDefault();
            cancelledInputs.add(el);
            el.blur();
          }
        }}
        onClick={(e) => e.stopPropagation()}
      />
      {suggestions && <SuggestionList id={listId} suggestions={suggestions} />}
    </>
  );
}

/** Inline fields whose pending blur comes from Escape: it reverts instead of
 *  committing. */
const cancelledInputs = new WeakSet<HTMLInputElement>();

/**
 * Chat Rank's `minRank`: the ranks as a dropdown with the Actions' labels,
 * instead of free text where a typo silently blocks everyone. A stored value
 * that is not a rank stays visible, marked as unknown.
 */
function ChatRankSelect({
  configValue,
  onChange,
}: {
  configValue: unknown;
  onChange: (value: unknown) => void;
}) {
  const { t } = useTranslation('actions');
  const raw = typeof configValue === 'string' ? configValue.trim() : '';
  const current = raw === '' ? 'everyone' : raw.toLowerCase();
  const known = (CHAT_RANKS as readonly string[]).includes(current);
  return (
    <select
      className="vs-graph-chat-rank"
      value={current}
      style={{ ...staticInputStyle, width: 140 }}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      {!known && (
        <option value={current}>{t('rankUnknown', { value: raw })}</option>
      )}
      {CHAT_RANKS.map((r) => (
        <option key={r} value={r}>
          {t(`rank.${r}`)}
        </option>
      ))}
    </select>
  );
}

/** The kinds whose `paramPath` names a property of their target. */
const PARAM_SETTERS: Record<string, ParamTargetKind> = {
  set_scene_node_param: 'scene_node',
  set_compose_layer_param: 'compose_layer',
};

/**
 * A property setter's `paramPath`: a combo box (type freely, or pick) offering
 * every property of the target kind — only the picked entity's when one is
 * chosen on the card (user request 2026-12-22).
 */
function ParamPathInput({
  target,
  configValue,
  onChange,
}: {
  target: { targetKind: ParamTargetKind; targetId: string | null };
  configValue: unknown;
  onChange: (value: unknown) => void;
}) {
  const listId = useId();
  const nodes = useSceneNodes();
  const layers = useComposeLayers();
  const entityKind = target.targetId
    ? target.targetKind === 'scene_node'
      ? nodes.find((n) => n.id === target.targetId)?.kind
      : layers.find((l) => l.id === target.targetId)?.kind
    : undefined;
  const suggestions = paramPathsFor(target.targetKind, entityKind).map((p) => ({
    value: p.path,
    label: p.type,
  }));
  return (
    <>
      <input
        type="text"
        className="vs-graph-param-path"
        list={listId}
        defaultValue={typeof configValue === 'string' ? configValue : ''}
        key={JSON.stringify(configValue)}
        placeholder="paramPath"
        style={{ ...staticInputStyle, width: 140 }}
        onBlur={(e) => {
          const el = e.target;
          const stored = typeof configValue === 'string' ? configValue : '';
          if (cancelledInputs.delete(el)) {
            el.value = stored;
            return;
          }
          const next = el.value.trim();
          if (next !== stored) onChange(next);
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          const el = e.target as HTMLInputElement;
          if (e.key === 'Enter') el.blur();
          else if (e.key === 'Escape') {
            e.preventDefault();
            cancelledInputs.add(el);
            el.blur();
          }
        }}
        onClick={(e) => e.stopPropagation()}
      />
      <SuggestionList id={listId} suggestions={suggestions} />
    </>
  );
}

/**
 * Account dropdown rendered for unconnected `Account` value ports. Pulls
 * the project's overlive accounts from the editor store (loaded once on
 * Editor mount and refreshed by the Accounts modal). Value persisted is
 * the account id string; an empty string clears the selection.
 */
function AccountSelect({
  configValue,
  onChange,
}: {
  configValue: unknown;
  onChange: (value: unknown) => void;
}) {
  const { t } = useTranslation('signalGraph');
  const accounts = useEditorStore((s) => s.overliveAccounts);
  const current = typeof configValue === 'string' ? configValue : '';
  return (
    <select
      value={current}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      style={{ ...staticInputStyle, width: 180 }}
    >
      <option value="">{t('nodeCard.selectAccount')}</option>
      {accounts.map((a) => (
        <option key={a.id} value={a.id}>
          {a.platform === 'twitch' ? '🟣' : '🟢'} {a.label}
        </option>
      ))}
    </select>
  );
}

/** A plugin provider's accounts for an unconnected `Account` input (the
 *  node's `accountProvider`); with none yet, the Accounts setup link. */
function PluginAccountInput({
  provider,
  configValue,
  onChange,
}: {
  provider: string;
  configValue: unknown;
  onChange: (value: unknown) => void;
}) {
  const projectId = useEditorStore((s) => s.projectId) ?? '';
  return (
    <span
      onKeyDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <PluginAccountSelect
        className="vs-node-account"
        provider={provider}
        projectId={projectId}
        value={typeof configValue === 'string' ? configValue : ''}
        onChange={onChange}
        style={{ ...staticInputStyle, width: 180 }}
      />
    </span>
  );
}

/**
 * Entity-reference dropdown for unconnected `SceneNode` / `ComposeLayer` /
 * `SceneEntity` value ports (e.g. `set_data`'s `scope`, the `targetId` of the
 * `set_*_param` nodes). The stored value is the entity's bare **id string** (or
 * null/empty for unset) — the same runtime shape these ports carry when wired.
 * `SceneNode` lists scene nodes, `ComposeLayer` lists compose layers, and the
 * generic `SceneEntity` lists both. When a compatible output is wired in, this
 * editor is hidden.
 */
function SceneEntitySelect({
  typeTag,
  configValue,
  onChange,
}: {
  typeTag: string;
  configValue: unknown;
  onChange: (value: unknown) => void;
}) {
  const { t } = useTranslation('signalGraph');
  const layers = useComposeLayers();
  const nodes = useSceneNodes();
  const showLayers = typeTag === 'ComposeLayer' || typeTag === 'SceneEntity';
  const showNodes = typeTag === 'SceneNode' || typeTag === 'SceneEntity';
  const current = typeof configValue === 'string' ? configValue : '';
  const emptyLabel =
    typeTag === 'SceneEntity'
      ? t('nodeCard.selectGlobal')
      : t('nodeCard.selectNone');
  return (
    <select
      value={current}
      onChange={(e) => onChange(e.target.value || null)}
      onKeyDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      style={{ ...staticInputStyle, width: 180 }}
    >
      <option value="">{emptyLabel}</option>
      {showLayers && layers.length > 0 && (
        <optgroup label={t('nodeCard.groupComposeLayers')}>
          {layers.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name || l.kind}
            </option>
          ))}
        </optgroup>
      )}
      {showNodes && nodes.length > 0 && (
        <optgroup label={t('nodeCard.groupSceneNodes')}>
          {nodes.map((n) => (
            <option key={n.id} value={n.id}>
              {n.name || n.kind}
            </option>
          ))}
        </optgroup>
      )}
    </select>
  );
}

// ──────────────────────────────────────────────────────────────────────────────
// Port handle row
// ──────────────────────────────────────────────────────────────────────────────

function PortRow({
  port,
  side,
  portValue,
  connected,
  configValue,
  onStaticChange,
  nameCtx,
}: {
  port: NodePortMeta;
  side: 'input' | 'output';
  nameCtx: NameCtx;
  portValue: unknown;
  connected: boolean;
  configValue: unknown;
  onStaticChange: (portName: string, value: unknown) => void;
}) {
  const color = typeColor(port.typeTag);
  const id = side === 'input' ? `in-${port.name}` : `out-${port.name}`;
  const isValue = port.transport === 'value';
  const hasEvent = Boolean(
    portValue &&
    typeof portValue === 'object' &&
    '_event' in (portValue as object)
  );
  const isRight = side === 'output';
  const showStatic =
    side === 'input' &&
    isValue &&
    !connected &&
    STATIC_INPUT_TYPES.has(port.typeTag);

  return (
    <div style={{ position: 'relative' }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: isRight ? 'flex-end' : 'flex-start',
          padding: '2px 10px',
          gap: 4,
        }}
      >
        <Handle
          type={side === 'input' ? 'target' : 'source'}
          position={side === 'input' ? Position.Left : Position.Right}
          id={id}
          style={{
            background: color,
            border: isValue ? `2px solid ${color}` : 'none',
            backgroundColor: isValue ? 'transparent' : color,
            width: 9,
            height: 9,
            borderRadius: isValue ? 0 : 2,
            transform: isValue ? 'rotate(45deg)' : undefined,
          }}
        />
        <span
          style={{
            fontSize: 10,
            color: '#aaa',
            fontFamily: 'monospace',
            order: isRight ? -1 : 0,
          }}
        >
          {port.name}
        </span>
        <span
          style={{ fontSize: 8, color, opacity: 0.7, fontFamily: 'monospace' }}
        >
          {isValue ? '◆' : '▶'} {port.typeTag}
        </span>
        {hasEvent && (
          <span
            style={{ fontSize: 8, color: '#4ade80', marginLeft: 2 }}
            aria-hidden
          >
            ●
          </span>
        )}
      </div>
      {showStatic && (
        <div style={{ paddingLeft: 22, paddingRight: 10, paddingBottom: 4 }}>
          <StaticInput
            port={port}
            configValue={configValue}
            onChange={(v) => onStaticChange(port.name, v)}
            onChangeMany={(values) =>
              meshBatch(() => {
                for (const [k, v] of Object.entries(values))
                  onStaticChange(k, v);
              })
            }
            nameCtx={nameCtx}
          />
        </div>
      )}
    </div>
  );
}

// ──────────────────────────────────────────────────────────────────────────────
// pack_event named-field editor — names live in config.fields (types inferred
// from what gets wired in). Each named field becomes an input port; the trailing
// "add" input appends a new name.
// ──────────────────────────────────────────────────────────────────────────────

function PackFieldsEditor({
  fields,
  onChange,
}: {
  fields: string[];
  onChange: (next: string[]) => void;
}) {
  const { t } = useTranslation('signalGraph');
  const [draft, setDraft] = useState('');
  const add = () => {
    const name = draft.trim();
    if (!name || fields.includes(name)) return;
    onChange([...fields, name]);
    setDraft('');
  };
  return (
    <div style={{ borderTop: '1px solid #2a2a4a', padding: '4px 10px' }}>
      <div style={{ fontSize: 9, color: '#777', marginBottom: 3 }}>
        {t('nodeCard.fields')}
      </div>
      {fields.map((f) => (
        <div
          key={f}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 4,
            fontSize: 10,
            fontFamily: 'monospace',
            color: '#aaa',
          }}
        >
          <span style={{ flex: 1 }}>{f}</span>
          <button
            onClick={() => onChange(fields.filter((x) => x !== f))}
            style={{
              background: 'none',
              border: 'none',
              color: '#c87070',
              cursor: 'pointer',
              fontSize: 11,
              padding: 0,
            }}
            title={t('nodeCard.removeField')}
          >
            <X size={12} />
          </button>
        </div>
      ))}
      <input
        value={draft}
        placeholder={t('nodeCard.fieldPlaceholder')}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') add();
        }}
        onBlur={add}
        onClick={(e) => e.stopPropagation()}
        style={{ ...staticInputStyle, width: '100%', marginTop: 2 }}
      />
    </div>
  );
}

// ──────────────────────────────────────────────────────────────────────────────
// Node card
// ──────────────────────────────────────────────────────────────────────────────

/** Node kinds whose labeled input ports are the names in `config.fields`. */
const FIELDS_EDITOR_KINDS = new Set([
  'pack_event',
  'set_data',
  'overlive_send_chat',
  'text_format',
  'format_number',
  'format_record',
]);

export function SignalNodeCard({
  data,
  selected,
}: NodeProps & { data: SignalNodeData }) {
  const {
    nodeId,
    graphId,
    display,
    kind,
    inputPorts,
    outputPorts,
    connectedInputPorts,
    lastExecutedAt,
    portValues,
    config,
    scopeSource,
    missing,
  } = data;
  const { t, i18n } = useTranslation('signalGraph');
  const headerColor = missing ? '#6a2a2a' : (display?.color ?? '#2a2a3a');
  const label = missing
    ? t('missingKind.label', { kind })
    : (display?.label ?? kind);
  const maxPorts = Math.max(inputPorts.length, outputPorts.length);
  const connectedSet = new Set(connectedInputPorts);
  const configRecord =
    config && typeof config === 'object'
      ? (config as Record<string, unknown>)
      : {};

  const behaviorCol = useCollection<Behavior>('behavior');
  // A missing kind may belong to a plugin we (or a peer we share with) know
  // by name: say which one is needed.
  const pluginDocs = useMeshAll(useCollection<PluginNameDoc>('plugin_name'));
  const neededPlugin = missing
    ? pluginForKind(pluginDocs, kind, i18n.resolvedLanguage)
    : undefined;
  const nameCtx: NameCtx = {
    kind,
    ...(display?.accountProvider
      ? { accountProvider: display.accountProvider }
      : {}),
    ...(PARAM_SETTERS[kind]
      ? {
          paramTarget: {
            targetKind: PARAM_SETTERS[kind]!,
            targetId:
              !connectedSet.has('targetId') &&
              typeof configRecord.targetId === 'string' &&
              configRecord.targetId
                ? configRecord.targetId
                : null,
          },
        }
      : {}),
    ...(kind === 'system_hotkey'
      ? {
          hotkey: {
            key: typeof configRecord.key === 'string' ? configRecord.key : '',
            ctrl: configRecord.ctrl === true,
            shift: configRecord.shift === true,
            alt: configRecord.alt === true,
            meta: configRecord.meta === true,
          },
        }
      : {}),
    scope:
      scopeSource === 'graph'
        ? graphId
        : scopeSource === 'other'
          ? null
          : typeof configRecord.scope === 'string'
            ? configRecord.scope.trim()
            : '',
  };

  const handleStaticChange = (portName: string, value: unknown) => {
    // Behavior-owned graphs use the "kind:behaviorId" id shape. Standalone
    // project logic use a bare UUID — they don't have a behaviors row
    // to update, so we delegate to the canvas via a custom event which mutates
    // the descriptor's defaultConfig and persists via PUT.
    if (!graphId.includes(':')) {
      window.dispatchEvent(
        new CustomEvent('vspark:project-graph-literal', {
          detail: { graphId, nodeId, portName, value },
        })
      );
      return;
    }
    const behaviorId = graphId.split(':').slice(1).join(':');
    const comp = behaviorCol.get(behaviorId);
    if (!comp) return;
    const prevConfig = comp.config as Record<string, unknown>;
    const prevNodeConf = (prevConfig.nodeConfig ?? {}) as Record<
      string,
      unknown
    >;
    const prevNodeEntry = (prevNodeConf[nodeId] ?? {}) as Record<
      string,
      unknown
    >;
    const newConfig = {
      ...prevConfig,
      nodeConfig: {
        ...prevNodeConf,
        [nodeId]: { ...prevNodeEntry, [portName]: value },
      },
    };
    commitBehaviorPatch(behaviorId, { config: newConfig });
  };

  // User-defined named input fields (config.fields: string[]) — each becomes a
  // labeled input port.
  const hasFieldsEditor = FIELDS_EDITOR_KINDS.has(kind);
  const packFields: string[] =
    hasFieldsEditor && Array.isArray(configRecord.fields)
      ? (configRecord.fields as string[])
      : [];
  const setPackFields = (next: string[]) => handleStaticChange('fields', next);

  // Config display: skip null/undefined and internal _ keys. Hide `fields` (it
  // has its own editor below) and set_data's `scope` (edited on the port).
  const configEntries = Object.entries(configRecord).filter(
    ([k, v]) =>
      !k.startsWith('_') &&
      v !== null &&
      v !== undefined &&
      !(hasFieldsEditor && k === 'fields') &&
      !(kind === 'set_data' && k === 'scope')
  );

  return (
    <div
      style={{
        minWidth: 200,
        background: '#1a1a2a',
        border: `1px solid ${selected ? '#4a90d9' : '#2a2a4a'}`,
        borderRadius: 6,
        boxShadow: selected
          ? '0 0 0 2px #4a90d944'
          : '0 2px 8px rgba(0,0,0,0.4)',
        fontFamily: 'system-ui, sans-serif',
      }}
    >
      {/* Header */}
      <div
        style={{
          background: headerColor,
          borderRadius: '5px 5px 0 0',
          padding: '5px 10px',
          display: 'flex',
          alignItems: 'center',
          gap: 6,
        }}
      >
        <span
          className={missing ? 'vs-signal-node-missing' : undefined}
          title={
            missing
              ? neededPlugin
                ? t('missingKind.tipPlugin', { kind, plugin: neededPlugin })
                : t('missingKind.tip', { kind })
              : undefined
          }
          style={{ fontSize: 11, fontWeight: 600, color: '#fff', flex: 1 }}
        >
          {label}
        </span>
        <RelativeTime ts={lastExecutedAt} />
        {display?.tags.map((tag) => (
          <span
            key={tag}
            style={{
              fontSize: 9,
              color: '#ffffff99',
              background: '#ffffff22',
              borderRadius: 3,
              padding: '1px 4px',
              textTransform: 'uppercase',
              letterSpacing: 0.3,
            }}
          >
            {tag}
          </span>
        ))}
      </div>

      {kindHasWarnings(kind) && (
        <NodeWarnings
          kind={kind}
          data={{ config, portValues, connectedInputPorts }}
        />
      )}

      {/* Ports */}
      {maxPorts > 0 && (
        <div style={{ padding: '4px 0' }}>
          {Array.from({ length: maxPorts }).map((_, i) => (
            <div key={i} style={{ display: 'flex' }}>
              <div style={{ flex: 1 }}>
                {inputPorts[i] && (
                  <PortRow
                    port={inputPorts[i]}
                    side="input"
                    portValue={portValues[`in:${inputPorts[i].name}`]}
                    connected={connectedSet.has(inputPorts[i].name)}
                    configValue={configRecord[inputPorts[i].name]}
                    onStaticChange={handleStaticChange}
                    nameCtx={nameCtx}
                  />
                )}
              </div>
              <div style={{ flex: 1 }}>
                {outputPorts[i] && (
                  <PortRow
                    port={outputPorts[i]}
                    side="output"
                    portValue={portValues[`out:${outputPorts[i].name}`]}
                    connected={false}
                    configValue={undefined}
                    onStaticChange={handleStaticChange}
                    nameCtx={nameCtx}
                  />
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* named-field editor (FIELDS_EDITOR_KINDS) */}
      {hasFieldsEditor && (
        <PackFieldsEditor fields={packFields} onChange={setPackFields} />
      )}

      {/* Config / parameter values */}
      {configEntries.length > 0 && (
        <div style={{ borderTop: '1px solid #2a2a4a', padding: '4px 0' }}>
          {configEntries.slice(0, 6).map(([k, v]) => (
            <ConfigRow key={k} label={k} value={v} />
          ))}
          {configEntries.length > 6 && (
            <div style={{ fontSize: 9, color: '#444', padding: '1px 10px' }}>
              +{configEntries.length - 6} more…
            </div>
          )}
        </div>
      )}

      {/* Kind chip */}
      <div
        style={{
          borderTop: '1px solid #1e1e3a',
          padding: '2px 10px',
          fontSize: 9,
          color: '#333',
          fontFamily: 'monospace',
          letterSpacing: 0.3,
        }}
      >
        {kind}
      </div>
    </div>
  );
}
