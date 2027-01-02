/**
 * The node inspector (plan ux-layout-b-bundles B18, LOGIC-9): the logic node
 * selected on the canvas, in Properties — its name and help, description,
 * kind id and categories, a full-size field for every unwired typed input,
 * its other settings, and what feeds its wired inputs.
 *
 * Bound to the documents, no copy: the graph from the replica
 * (`useLogicRecord`), and for a behavior's graph the behavior's
 * `config.nodeConfig.<node>` laid over the node's `defaultConfig` (as the
 * managers do). The fields are the card's own editors (nodeInputs.tsx) and
 * write through the same `commitNodeSetting`, so card and inspector stay in
 * step.
 */
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useMeshDoc } from '@fennsorenn/mesh-react';
import { useCollection } from '../../../mesh/useCollection';
import type { NodePortMeta } from '@vspark/shared/signal';
import type { LogicOwnerKind } from '@vspark/shared/types';
import { useLogicViewStore } from '../../../store/logicViewStore';
import { useCatalogStore } from '../../../store/catalogStore';
import { type Behavior } from '../../../store/editorTypes';
import { useLogicRecord } from '../../../mesh/logicReads';
import { commitNodeSetting } from '../../../mesh/logicWrites';
import { meshBatch } from '../../../mesh/peer';
import { HelpButton } from '../../../help/HelpButton';
import { buildMirror, buildNodes, nodeConfigOverridesOf } from './graphModel';
import { behaviorIdOfGraph } from './logicHeaderModel';
import { nodeHelpAnchor } from './nodeHelp';
import {
  FIELDS_EDITOR_KINDS,
  Inert,
  PackFieldsEditor,
  STATIC_INPUT_TYPES,
  StaticInput,
  nameCtxOf,
  settingEntriesOf,
  settingText,
} from './nodeInputs';
import { portLabel, settingLabel, type LabelT } from './portLabel';
import { parentOf } from '../../../mesh/tree';

const labelStyle: React.CSSProperties = {
  fontSize: 11,
  color: '#999',
};

const rowStyle: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: '96px minmax(0, 1fr)',
  alignItems: 'center',
  gap: 8,
};

/** The inspector for one node; null when the graph or node is not in the
 *  replica (Properties then keeps its "select nodes" text). */
export function SignalNodeProperties({
  graphId,
  nodeId,
}: {
  graphId: string;
  nodeId: string;
}) {
  const { t } = useTranslation('signalGraph');
  const { t: tn } = useTranslation('signalNodes');
  const lt = tn as unknown as LabelT;
  const kindMeta = useCatalogStore((s) => s.signalKindMeta);
  const writable = useLogicViewStore((s) => s.activeLogicWritable);
  const record = useLogicRecord(graphId);
  const behaviorId = behaviorIdOfGraph(graphId, record);
  const behavior = useMeshDoc(
    useCollection<Behavior>('behavior'),
    behaviorId ?? ''
  );

  const kindMap = useMemo(
    () => new Map(kindMeta.map((m) => [m.kind, m])),
    [kindMeta]
  );
  const overrides = behaviorId ? nodeConfigOverridesOf(behavior) : undefined;
  const data = useMemo(() => {
    if (!record) return undefined;
    const descriptor = record.descriptor;
    // As on the canvas: a behavior's graph infers as its scene node's.
    const owner = parentOf(record)?.rtype as LogicOwnerKind | undefined;
    const ownerKind = owner === 'behavior' ? 'scene_node' : owner;
    const mirror = buildMirror(descriptor, kindMap, ownerKind);
    return buildNodes(descriptor, kindMap, mirror, {}, graphId, overrides).find(
      (n) => n.id === nodeId
    )?.data;
  }, [record, kindMap, graphId, nodeId, overrides]);

  if (!record || !data) return null;

  const { kind, display, missing, inputPorts, inputSources } = data;
  const labelKind = data.labelKind ?? { kind };
  const config: Record<string, unknown> =
    (data.config as Record<string, unknown> | null) ?? {};
  const connected = new Set(data.connectedInputPorts);
  const nameCtx = nameCtxOf({
    kind,
    display,
    graphId,
    connected,
    config,
    scopeSource: data.scopeSource,
  });
  const readonly = !writable;
  const write = (port: string, value: unknown) =>
    commitNodeSetting(graphId, nodeId, port, value);

  const name = missing
    ? t('missingKind.label', { kind })
    : (display?.label ?? kind);
  const categories = (display?.tags ?? []).map((tag) =>
    t(`palette.tags.${tag}`, { defaultValue: tag })
  );
  const fieldPorts = inputPorts.filter(
    (p: NodePortMeta) =>
      p.transport === 'value' &&
      STATIC_INPUT_TYPES.has(p.typeTag) &&
      !connected.has(p.name)
  );
  const hasFieldsEditor = FIELDS_EDITOR_KINDS.has(kind);
  const fields = Array.isArray(config.fields)
    ? (config.fields as string[])
    : [];
  const settings = settingEntriesOf(kind, config, inputPorts);
  const wired = inputPorts.filter(
    (p) => connected.has(p.name) && inputSources?.[p.name]
  );

  return (
    <div
      className="vs-signal-inspector"
      style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <strong
            style={{
              color: '#e0e0e0',
              fontSize: 13,
              flex: 1,
              minWidth: 0,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {name}
          </strong>
          <HelpButton
            topic="logic"
            anchor={nodeHelpAnchor(kind)}
            tip={t('inspector.help')}
          />
        </div>
        {missing ? (
          <span style={{ color: '#c88', fontSize: 11 }}>
            {t('missingKind.tip', { kind })}
          </span>
        ) : (
          display?.description && (
            <span style={{ color: '#999', fontSize: 11 }}>
              {display.description}
            </span>
          )
        )}
        <span
          className="vs-signal-inspector-kind"
          style={{ color: '#666', fontSize: 10, fontFamily: 'monospace' }}
        >
          {[kind, ...categories].join(' · ')}
        </span>
      </div>

      <Inert readonly={readonly}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {fieldPorts.map((p) => {
            const label = portLabel(lt, labelKind, p.name, 'input');
            return (
              <div
                key={p.name}
                className="vs-signal-inspector-field"
                style={rowStyle}
              >
                <span title={p.name} style={labelStyle}>
                  {label}
                </span>
                <span style={{ minWidth: 0, display: 'flex' }}>
                  <StaticInput
                    port={p}
                    label={label}
                    configValue={config[p.name]}
                    onChange={(v) => write(p.name, v)}
                    onChangeMany={(values) =>
                      meshBatch(() => {
                        for (const [k, v] of Object.entries(values))
                          write(k, v);
                      })
                    }
                    nameCtx={nameCtx}
                    wide
                  />
                </span>
              </div>
            );
          })}
          {hasFieldsEditor && (
            <div style={rowStyle}>
              <span style={{ ...labelStyle, alignSelf: 'start' }}>
                {t('inspector.fields')}
              </span>
              <PackFieldsEditor
                fields={fields}
                onChange={(next) => write('fields', next)}
                wide
              />
            </div>
          )}
          {settings.map(([k, v]) => (
            <div key={k} style={rowStyle}>
              <span title={k} style={labelStyle}>
                {settingLabel(lt, labelKind, k)}
              </span>
              <span
                style={{
                  color: '#bbb',
                  fontSize: 12,
                  fontFamily: 'monospace',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {settingText(v)}
              </span>
            </div>
          ))}
          {fieldPorts.length === 0 &&
            !hasFieldsEditor &&
            settings.length === 0 && (
              <span style={{ color: '#666', fontSize: 11 }}>
                {t('inspector.noSettings')}
              </span>
            )}
        </div>
      </Inert>

      {wired.length > 0 && (
        <div
          className="vs-signal-inspector-connected"
          style={{ color: '#888', fontSize: 11 }}
        >
          {t('inspector.connected', {
            list: wired
              .map((p) => {
                const src = inputSources![p.name]!;
                return t('inspector.connectedItem', {
                  input: portLabel(lt, labelKind, p.name, 'input'),
                  source: portLabel(
                    lt,
                    src.kind ?? { kind: '' },
                    src.port,
                    'output'
                  ),
                  node: src.node,
                });
              })
              .join(', '),
          })}
        </div>
      )}

      {readonly && (
        <div style={{ color: '#666', fontSize: 11 }}>{t('wire.readOnly')}</div>
      )}
    </div>
  );
}
