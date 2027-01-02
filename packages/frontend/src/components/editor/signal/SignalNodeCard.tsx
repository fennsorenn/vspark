import { useTranslation } from 'react-i18next';
import type { PluginNameDoc } from '@vspark/shared/types';
import { pluginForKind } from '../../../plugins/loader';
import { Handle, Position, useConnection, type NodeProps } from '@xyflow/react';
import { SIGNAL_TYPE_COLORS } from '@vspark/shared/signal';
import type { NodeDisplay, NodePortMeta } from '@vspark/shared/signal';
import { useLogicViewStore } from '../../../store/logicViewStore';
import { useCatalogStore } from '../../../store/catalogStore';
import { useMeshAll } from '@fennsorenn/mesh-react';
import { useCollection } from '../../../mesh/useCollection';
import { useComposeLayers } from '../../../mesh/compose';
import { useSceneNodes } from '../../../mesh/nodes';
import { meshBatch } from '../../../mesh/peer';
import { commitNodeSetting } from '../../../mesh/logicWrites';
import { NodeWarnings, kindHasWarnings } from './nodeWarnings';
import {
  portLabel,
  settingLabel,
  type LabelKind,
  type LabelT,
} from './portLabel';
import {
  FIELDS_EDITOR_KINDS,
  Inert,
  PackFieldsEditor,
  STATIC_INPUT_TYPES,
  StaticInput,
  nameCtxOf,
  settingEntriesOf,
  settingText,
  type NameCtx,
} from './nodeInputs';

/** What feeds a wired input: the source's output port, node label and kind
 *  (for the port's plain name). */
export interface InputSource {
  port: string;
  node: string;
  /** The source node's kind; unknown when absent. */
  kind?: LabelKind;
}

export interface SignalNodeData extends Record<string, unknown> {
  nodeId: string;
  graphId: string;
  kind: string;
  display: NodeDisplay | undefined;
  /** The kind as port and setting names need it (see portLabel.ts); the
   *  kind id alone when absent. */
  labelKind?: LabelKind;
  /** The catalog does not know the kind (e.g. its plugin is not installed):
   *  shown as a placeholder; the backend runs it as an inert node. */
  missing?: boolean;
  inputPorts: NodePortMeta[];
  outputPorts: NodePortMeta[];
  connectedInputPorts: string[];
  /** Output ports with at least one wire (Compact keeps them visible). */
  connectedOutputPorts?: string[];
  /** Per wired input port, what feeds it (shown as "← source"). */
  inputSources?: Record<string, InputSource>;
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
      ? t('nodeCard.ageMs', { n: age })
      : age < 60000
        ? t('nodeCard.ageS', { n: (age / 1000).toFixed(1) })
        : t('nodeCard.idle');
  const fresh = age < 500;
  return (
    <span style={{ fontSize: 9, color: fresh ? '#4ade80' : '#666' }}>
      {fresh && <span style={{ marginRight: 3 }}>●</span>}
      {text}
    </span>
  );
}

function ConfigRow({
  name,
  label,
  value,
}: {
  name: string;
  label: string;
  value: unknown;
}) {
  const display = settingText(value);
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
        title={name}
        style={{
          fontSize: 9,
          color: '#666',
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
          marginLeft: 'auto',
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
// Port handle row
// ──────────────────────────────────────────────────────────────────────────────

function PortRow({
  port,
  labelKind,
  side,
  portValue,
  connected,
  source,
  configValue,
  onStaticChange,
  nameCtx,
  readonly,
}: {
  port: NodePortMeta;
  labelKind: LabelKind;
  side: 'input' | 'output';
  nameCtx: NameCtx;
  portValue: unknown;
  connected: boolean;
  /** What feeds this input, when wired. */
  source?: InputSource;
  configValue: unknown;
  onStaticChange: (portName: string, value: unknown) => void;
  readonly: boolean;
}) {
  const { t } = useTranslation('signalGraph');
  const { t: tn } = useTranslation('signalNodes');
  const label = portLabel(tn as unknown as LabelT, labelKind, port.name, side);
  const sourceLabel = source
    ? portLabel(
        tn as unknown as LabelT,
        source.kind ?? { kind: '' },
        source.port,
        'output'
      )
    : '';
  const color = typeColor(port.typeTag);
  const id = side === 'input' ? `in-${port.name}` : `out-${port.name}`;
  const isValue = port.transport === 'value';
  const hasEvent = Boolean(
    portValue &&
    typeof portValue === 'object' &&
    '_event' in (portValue as object)
  );
  const isRight = side === 'output';
  const takesField =
    side === 'input' && isValue && STATIC_INPUT_TYPES.has(port.typeTag);
  const showStatic = takesField && !connected;
  const showSource = side === 'input' && connected && isValue && !!source;

  return (
    <div
      className="vs-signal-port"
      style={{
        position: 'relative',
        display: 'flex',
        alignItems: 'center',
        justifyContent: isRight ? 'flex-end' : 'flex-start',
        padding: '2px 10px',
        gap: 6,
        minHeight: 20,
      }}
    >
      {/* Shape shows moment (filled square) or value (hollow diamond);
       *  colour shows the type (help logic#events, the canvas legend). */}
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
        title={port.name}
        style={{
          fontSize: 10,
          color: '#bbb',
          order: isRight ? -1 : 0,
          whiteSpace: 'nowrap',
        }}
      >
        {label}
      </span>
      {hasEvent && (
        <span
          style={{
            fontSize: 8,
            color: '#4ade80',
            order: isRight ? -2 : 0,
          }}
          aria-hidden
        >
          ●
        </span>
      )}
      {showStatic && (
        <span
          className="nodrag"
          style={{
            marginLeft: 'auto',
            display: 'flex',
            alignItems: 'center',
            minWidth: 0,
          }}
        >
          <Inert readonly={readonly}>
            <StaticInput
              port={port}
              label={label}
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
          </Inert>
        </span>
      )}
      {showSource && (
        <span
          className="vs-signal-port-source"
          title={t('nodeCard.fedBy', {
            node: source!.node,
            port: sourceLabel,
          })}
          style={{
            marginLeft: 'auto',
            fontSize: 10,
            fontStyle: 'italic',
            color: '#777',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            maxWidth: 160,
          }}
        >
          ← {sourceLabel}
        </span>
      )}
    </div>
  );
}

// ──────────────────────────────────────────────────────────────────────────────
// Compact view (LOGIC-8): a one-line summary of the typed values
// ──────────────────────────────────────────────────────────────────────────────

/** Values shown in a Compact card's summary before "+N more…". */
const SUMMARY_SHOWN = 3;

/** One typed value of a node as a few words: the value itself for text and
 *  numbers, the entity's or account's name for a reference, the setting's
 *  name for a ticked box. Null when it has nothing to say (empty, unticked). */
function useSummaryText(): (
  typeTag: string | undefined,
  label: string,
  value: unknown
) => string | null {
  const nodes = useSceneNodes();
  const layers = useComposeLayers();
  const accounts = useCatalogStore((s) => s.overliveAccounts);
  return (typeTag, label, value) => {
    if (value === null || value === undefined || value === '') return null;
    if (typeof value === 'boolean') return value ? label : null;
    if (typeof value === 'string') {
      if (
        typeTag === 'SceneNode' ||
        typeTag === 'ComposeLayer' ||
        typeTag === 'SceneEntity'
      ) {
        const n = nodes.find((x) => x.id === value);
        const l = layers.find((x) => x.id === value);
        return n?.name || l?.name || value;
      }
      if (typeTag === 'Account')
        return accounts.find((a) => a.id === value)?.label ?? value;
      return value.length > 24 ? `${value.slice(0, 23)}…` : value;
    }
    return settingText(value);
  };
}

function CompactSummary({
  items,
  fields,
  hiddenInputs,
  hiddenOutputs,
}: {
  /** Label and value of each typed value, in card order. */
  items: { typeTag?: string; label: string; value: unknown }[];
  /** The named fields of a field-editor kind. */
  fields: string[] | null;
  hiddenInputs: number;
  hiddenOutputs: number;
}) {
  const { t } = useTranslation('signalGraph');
  const textOf = useSummaryText();
  const parts = items
    .map((i) => ({ label: i.label, text: textOf(i.typeTag, i.label, i.value) }))
    .filter((p): p is { label: string; text: string } => p.text !== null);
  const hidden = [
    hiddenInputs > 0 ? t('compact.hiddenInputs', { count: hiddenInputs }) : '',
    hiddenOutputs > 0
      ? t('compact.hiddenOutputs', { count: hiddenOutputs })
      : '',
  ].filter(Boolean);
  const line = {
    fontSize: 10,
    color: '#8a8a9a',
    padding: '1px 10px',
    whiteSpace: 'nowrap' as const,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    maxWidth: 260,
  };
  if (!parts.length && !fields?.length && !hidden.length) return null;
  return (
    <div
      className="vs-signal-compact-summary"
      style={{ borderTop: '1px solid #2a2a4a', padding: '3px 0' }}
    >
      {fields && fields.length > 0 && (
        <div style={line} title={fields.join(', ')}>
          {t('compact.fields', { names: fields.join(', ') })}
        </div>
      )}
      {parts.length > 0 && (
        <div
          style={line}
          title={parts.map((p) => `${p.label}: ${p.text}`).join('\n')}
        >
          {[
            ...parts.slice(0, SUMMARY_SHOWN).map((p) => p.text),
            ...(parts.length > SUMMARY_SHOWN
              ? [
                  t('nodeCard.moreSettings', {
                    count: parts.length - SUMMARY_SHOWN,
                  }),
                ]
              : []),
          ].join(' · ')}
        </div>
      )}
      {hidden.length > 0 && (
        <div style={{ ...line, color: '#666' }}>{hidden.join(' · ')}</div>
      )}
    </div>
  );
}

// ──────────────────────────────────────────────────────────────────────────────
// Node card
// ──────────────────────────────────────────────────────────────────────────────

/** Settings shown on a card before "+N more…" (decision 46). */
const SETTINGS_SHOWN = 3;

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
    connectedOutputPorts,
    lastExecutedAt,
    portValues,
    config,
    scopeSource,
    missing,
    inputSources,
    readonly,
  } = data;
  const labelKind: LabelKind = data.labelKind ?? { kind };
  const { t, i18n } = useTranslation('signalGraph');
  const { t: tn } = useTranslation('signalNodes');
  const nameOfSetting = (key: string) =>
    settingLabel(tn as unknown as LabelT, labelKind, key);
  const headerColor = missing ? '#6a2a2a' : (display?.color ?? '#2a2a3a');
  const label = missing
    ? t('missingKind.label', { kind })
    : (display?.label ?? kind);
  const connectedSet = new Set(connectedInputPorts);
  const configRecord =
    config && typeof config === 'object'
      ? (config as Record<string, unknown>)
      : {};

  // Compact (a view preference): only a selected node shows everything —
  // and every node while a wire is being drawn, so any input can take it.
  const compact = useLogicViewStore((s) => s.logicCompact);
  const connecting = useConnection((c) => c.inProgress);
  const full = !compact || selected || connecting;

  // A missing kind may belong to a plugin we (or a peer we share with) know
  // by name: say which one is needed.
  const pluginDocs = useMeshAll(useCollection<PluginNameDoc>('plugin_name'));
  const neededPlugin = missing
    ? pluginForKind(pluginDocs, kind, i18n.resolvedLanguage)
    : undefined;
  const nameCtx: NameCtx = nameCtxOf({
    kind,
    display,
    graphId,
    connected: connectedSet,
    config: configRecord,
    scopeSource,
  });

  // One field of this node's settings (mesh/logicWrites): a behavior's graph
  // writes the behavior's nodeConfig entry, any other graph the node's
  // defaultConfig — that one path, nothing else.
  const handleStaticChange = (portName: string, value: unknown) =>
    commitNodeSetting(graphId, nodeId, portName, value);

  // User-defined named input fields (config.fields: string[]) — each becomes a
  // labeled input port.
  const hasFieldsEditor = FIELDS_EDITOR_KINDS.has(kind);
  const packFields: string[] =
    hasFieldsEditor && Array.isArray(configRecord.fields)
      ? (configRecord.fields as string[])
      : [];
  const setPackFields = (next: string[]) => handleStaticChange('fields', next);

  const configEntries = settingEntriesOf(kind, configRecord, inputPorts);

  // Compact: only wired ports stay (their wires stay attached); the typed
  // values of the rest go into a one-line summary.
  const wiredOutputs = new Set(connectedOutputPorts ?? []);
  const shownInputs = full
    ? inputPorts
    : inputPorts.filter((p) => connectedSet.has(p.name));
  const shownOutputs = full
    ? outputPorts
    : outputPorts.filter((p) => wiredOutputs.has(p.name));
  const maxPorts = Math.max(shownInputs.length, shownOutputs.length);
  const inputName = (p: NodePortMeta) =>
    portLabel(tn as unknown as LabelT, labelKind, p.name, 'input');
  const summaryItems = full
    ? []
    : [
        ...inputPorts
          .filter(
            (p) =>
              !connectedSet.has(p.name) &&
              p.transport === 'value' &&
              STATIC_INPUT_TYPES.has(p.typeTag)
          )
          .map((p) => ({
            typeTag: p.typeTag,
            label: inputName(p),
            value: configRecord[p.name],
          })),
        ...configEntries.map(([k, v]) => ({
          label: nameOfSetting(k),
          value: v,
        })),
      ];

  return (
    <div
      className={compact && !full ? 'vs-signal-node-compact' : undefined}
      style={{
        minWidth: full ? 200 : 160,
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
          // The kind id and categories are in the node inspector (B18).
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
                {shownInputs[i] && (
                  <PortRow
                    port={shownInputs[i]}
                    labelKind={labelKind}
                    side="input"
                    portValue={portValues[`in:${shownInputs[i].name}`]}
                    connected={connectedSet.has(shownInputs[i].name)}
                    source={inputSources?.[shownInputs[i].name]}
                    configValue={configRecord[shownInputs[i].name]}
                    onStaticChange={handleStaticChange}
                    nameCtx={nameCtx}
                    readonly={readonly}
                  />
                )}
              </div>
              <div style={{ flex: 1 }}>
                {shownOutputs[i] && (
                  <PortRow
                    port={shownOutputs[i]}
                    labelKind={labelKind}
                    side="output"
                    portValue={portValues[`out:${shownOutputs[i].name}`]}
                    connected={false}
                    configValue={undefined}
                    onStaticChange={handleStaticChange}
                    nameCtx={nameCtx}
                    readonly={readonly}
                  />
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {!full && (
        <CompactSummary
          items={summaryItems}
          fields={hasFieldsEditor ? packFields : null}
          hiddenInputs={inputPorts.length - shownInputs.length}
          hiddenOutputs={outputPorts.length - shownOutputs.length}
        />
      )}

      {/* named-field editor (FIELDS_EDITOR_KINDS) */}
      {full && hasFieldsEditor && (
        <Inert readonly={readonly}>
          <PackFieldsEditor fields={packFields} onChange={setPackFields} />
        </Inert>
      )}

      {/* Config / parameter values */}
      {full && configEntries.length > 0 && (
        <div style={{ borderTop: '1px solid #2a2a4a', padding: '4px 0' }}>
          {configEntries.slice(0, SETTINGS_SHOWN).map(([k, v]) => (
            <ConfigRow key={k} name={k} label={nameOfSetting(k)} value={v} />
          ))}
          {configEntries.length > SETTINGS_SHOWN && (
            <div
              title={configEntries
                .slice(SETTINGS_SHOWN)
                .map(([k]) => nameOfSetting(k))
                .join(', ')}
              style={{ fontSize: 9, color: '#555', padding: '1px 10px' }}
            >
              {t('nodeCard.moreSettings', {
                count: configEntries.length - SETTINGS_SHOWN,
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
