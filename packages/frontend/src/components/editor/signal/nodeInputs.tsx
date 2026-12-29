/**
 * The field editors of a logic node, shared by its card on the canvas
 * (SignalNodeCard) and the node inspector in Properties
 * (SignalNodeProperties), so both edit the same document field the same way
 * (plan ux-layout-b-bundles B18, LOGIC-9). Every write goes through
 * `commitNodeSetting` (mesh/logicWrites).
 *
 * - `StaticInput`: the field of an unwired value input — text, number, tick
 *   box, and the specialized editors (account, scene entity, chat rank,
 *   property path, hotkey recorder).
 * - `PackFieldsEditor`: the named-field list of the field-editor kinds.
 * - `nameCtxOf` / `settingEntriesOf`: what the editors need to know about the
 *   node, and its settings that are not input ports.
 */
import { useId, useState } from 'react';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { PluginAccountSelect } from '../accounts/PluginAccountPicker';
import type { NodeDisplay, NodePortMeta } from '@vspark/shared/signal';
import { useProjectStore } from '../../../store/projectStore';
import { useCatalogStore } from '../../../store/catalogStore';
import { useComposeLayers } from '../../../mesh/compose';
import { useSceneNodes } from '../../../mesh/nodes';
import { nodePortNameSpec, useNameSuggestions } from '../../../mesh/names';
import { SuggestionList } from '../actions/draftInputs';
import { paramPathsFor, type ParamTargetKind } from '@vspark/shared/paramPaths';
import { CHAT_RANKS } from '@vspark/shared/actions';
import { ShortcutRecorder } from '../actions/ShortcutRecorder';
import type { HotkeyCombo } from '../actions/keymap';
import { USER_NAMED_INPUT_KINDS } from './portLabel';

/** Port types that take a typed value: an unwired input of one shows a field. */
export const STATIC_INPUT_TYPES = new Set([
  'String',
  'Float',
  'Bool',
  'Account',
  'SceneNode',
  'ComposeLayer',
  'SceneEntity',
]);

export const staticInputStyle: React.CSSProperties = {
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
export interface NameCtx {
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

export function StaticInput({
  port,
  label,
  configValue,
  onChange,
  onChangeMany,
  nameCtx,
  wide = false,
}: {
  port: NodePortMeta;
  /** The port's plain name (the text field's placeholder). */
  label: string;
  configValue: unknown;
  onChange: (value: unknown) => void;
  /** Set several inputs at once (one undo step). */
  onChangeMany: (values: Record<string, unknown>) => void;
  nameCtx: NameCtx;
  /** Full width of its column (the node inspector), instead of card size. */
  wide?: boolean;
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
          wide={wide}
        />
      );
    return (
      <AccountSelect
        configValue={configValue}
        onChange={onChange}
        wide={wide}
      />
    );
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
        wide={wide}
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
    return (
      <ChatRankSelect
        configValue={configValue}
        onChange={onChange}
        wide={wide}
      />
    );
  }
  if (port.name === 'paramPath' && nameCtx.paramTarget) {
    return (
      <ParamPathInput
        target={nameCtx.paramTarget}
        configValue={configValue}
        onChange={onChange}
        wide={wide}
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
        placeholder={port.typeTag === 'Float' ? '0' : label}
        style={{
          ...fieldStyle(wide),
          width: wide ? '100%' : port.typeTag === 'Float' ? 70 : 140,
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

/** The field look: card size, or the node inspector's larger text. */
function fieldStyle(wide: boolean): React.CSSProperties {
  return wide
    ? { ...staticInputStyle, fontSize: 12, padding: '4px 6px' }
    : staticInputStyle;
}

/**
 * Chat Rank's `minRank`: the ranks as a dropdown with the Actions' labels,
 * instead of free text where a typo silently blocks everyone. A stored value
 * that is not a rank stays visible, marked as unknown.
 */
function ChatRankSelect({
  configValue,
  onChange,
  wide,
}: {
  configValue: unknown;
  onChange: (value: unknown) => void;
  wide: boolean;
}) {
  const { t } = useTranslation('actions');
  const raw = typeof configValue === 'string' ? configValue.trim() : '';
  const current = raw === '' ? 'everyone' : raw.toLowerCase();
  const known = (CHAT_RANKS as readonly string[]).includes(current);
  return (
    <select
      className="vs-graph-chat-rank"
      value={current}
      style={{ ...fieldStyle(wide), width: wide ? '100%' : 140 }}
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
export const PARAM_SETTERS: Record<string, ParamTargetKind> = {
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
  wide,
}: {
  target: { targetKind: ParamTargetKind; targetId: string | null };
  configValue: unknown;
  onChange: (value: unknown) => void;
  wide: boolean;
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
        style={{ ...fieldStyle(wide), width: wide ? '100%' : 140 }}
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
  wide,
}: {
  configValue: unknown;
  onChange: (value: unknown) => void;
  wide: boolean;
}) {
  const { t } = useTranslation('signalGraph');
  const accounts = useCatalogStore((s) => s.overliveAccounts);
  const current = typeof configValue === 'string' ? configValue : '';
  return (
    <select
      value={current}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      style={{ ...fieldStyle(wide), width: wide ? '100%' : 180 }}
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
  wide,
}: {
  provider: string;
  configValue: unknown;
  onChange: (value: unknown) => void;
  wide: boolean;
}) {
  const projectId = useProjectStore((s) => s.projectId) ?? '';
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
        style={{ ...fieldStyle(wide), width: wide ? '100%' : 180 }}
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
  wide,
}: {
  typeTag: string;
  configValue: unknown;
  onChange: (value: unknown) => void;
  wide: boolean;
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
      style={{ ...fieldStyle(wide), width: wide ? '100%' : 180 }}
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

/** A disabled fieldset around a field on a read-only graph: every input,
 *  select and button inside goes inert, whichever editor it is. */
export function Inert({
  readonly,
  children,
}: {
  readonly: boolean;
  children: React.ReactNode;
}) {
  return (
    <fieldset
      disabled={readonly}
      style={{
        border: 'none',
        margin: 0,
        padding: 0,
        minWidth: 0,
        display: 'contents',
      }}
    >
      {children}
    </fieldset>
  );
}

// ──────────────────────────────────────────────────────────────────────────────
// pack_event named-field editor — names live in config.fields (types inferred
// from what gets wired in). Each named field becomes an input port; the trailing
// "add" input appends a new name.
// ──────────────────────────────────────────────────────────────────────────────

export function PackFieldsEditor({
  fields,
  onChange,
  wide = false,
}: {
  fields: string[];
  onChange: (next: string[]) => void;
  /** The node inspector: no card divider, larger text. */
  wide?: boolean;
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
    <div
      className="vs-signal-fields"
      style={
        wide
          ? { fontSize: 12 }
          : { borderTop: '1px solid #2a2a4a', padding: '4px 10px' }
      }
    >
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
            fontSize: wide ? 12 : 10,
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
        style={{ ...fieldStyle(wide), width: '100%', marginTop: 2 }}
      />
    </div>
  );
}

/** Node kinds whose labeled input ports are the names in `config.fields`. */
export const FIELDS_EDITOR_KINDS = USER_NAMED_INPUT_KINDS;

/** What the field editors need to know about the node they edit. */
export function nameCtxOf(args: {
  kind: string;
  display: NodeDisplay | undefined;
  graphId: string;
  connected: ReadonlySet<string>;
  config: Record<string, unknown>;
  scopeSource?: 'graph' | 'other';
}): NameCtx {
  const { kind, display, graphId, connected, config, scopeSource } = args;
  return {
    kind,
    ...(display?.accountProvider
      ? { accountProvider: display.accountProvider }
      : {}),
    ...(PARAM_SETTERS[kind]
      ? {
          paramTarget: {
            targetKind: PARAM_SETTERS[kind]!,
            targetId:
              !connected.has('targetId') &&
              typeof config.targetId === 'string' &&
              config.targetId
                ? config.targetId
                : null,
          },
        }
      : {}),
    ...(kind === 'system_hotkey'
      ? {
          hotkey: {
            key: typeof config.key === 'string' ? config.key : '',
            ctrl: config.ctrl === true,
            shift: config.shift === true,
            alt: config.alt === true,
            meta: config.meta === true,
          },
        }
      : {}),
    scope:
      scopeSource === 'graph'
        ? graphId
        : scopeSource === 'other'
          ? null
          : typeof config.scope === 'string'
            ? config.scope.trim()
            : '',
  };
}

/** A node's settings that are not an input port (those show as fields on
 *  their row): no null/undefined, no internal `_` keys, and not `fields` (its
 *  own editor) or Set Data's `scope`. */
export function settingEntriesOf(
  kind: string,
  config: Record<string, unknown>,
  inputPorts: readonly NodePortMeta[]
): [string, unknown][] {
  const inputNames = new Set(inputPorts.map((p) => p.name));
  const hasFieldsEditor = FIELDS_EDITOR_KINDS.has(kind);
  return Object.entries(config).filter(
    ([k, v]) =>
      !k.startsWith('_') &&
      v !== null &&
      v !== undefined &&
      !inputNames.has(k) &&
      !(hasFieldsEditor && k === 'fields') &&
      !(kind === 'set_data' && k === 'scope')
  );
}

/** A stored value as a short text (the card's settings rows). */
export function settingText(value: unknown): string {
  return value === null || value === undefined
    ? '—'
    : typeof value === 'object'
      ? JSON.stringify(value).slice(0, 40)
      : String(value);
}
