/**
 * The slim bar above the logic canvas (plan ux-layout-b-bundles B16,
 * LOGIC-1/2): the open graph's name, who owns it, and its on/off switch.
 *
 * - Graphs the user owns (project, node, layer): the name renames in place
 *   (its own rename key, so the list row and the header never edit at once)
 *   and the switch writes the same `enabled` the list rows toggle.
 * - An action's graph: the action's name as plain text, and a switch that
 *   mirrors the list row (on = action on AND graph on).
 * - A behavior's graph: plain title, the badges and Reset graph of the
 *   behavior's Properties (which keep theirs), and the behaviors help.
 * - Any read-only graph: a grey "Read-only" badge.
 * - Every graph: the Detailed / Compact switch of the cards (B18, LOGIC-8), a
 *   view preference of this browser — not part of the graph.
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMeshDoc } from '@fennsorenn/mesh-react';
import { useBehavior } from '../../../mesh/behaviorReads';
import { useCollection } from '../../../mesh/useCollection';
import { EditableName } from '../../EditableName';
import { Switch } from '../../Switch';
import { HelpButton } from '../../../help/HelpButton';
import {
  renameKey,
  useRenameStore,
  useRenaming,
} from '../../../store/renameStore';
import { useProjectStore } from '../../../store/projectStore';
import { useLogicViewStore } from '../../../store/logicViewStore';
import { useCatalogStore } from '../../../store/catalogStore';
import { type Behavior } from '../../../store/editorTypes';
import { commitLogicPatch } from '../../../mesh/logicWrites';
import { commitActionPatch, type ActionRecord } from '../../../mesh/actions';
import { api, type LogicRecord } from '../../../api/client';
import {
  Badge,
  BehaviorGraphBadges,
  buttonStyle,
  useBehaviorGraphControls,
} from '../BehaviorGraphBar';
import { headerOwnerOf, ownGraph, type HeaderOwner } from './logicHeaderModel';
import { parentIdOf } from '../../../mesh/tree';

interface Props {
  graphId: string;
  /** The stored graph; undefined for a behavior's read-only running graph. */
  record: LogicRecord | undefined;
  /** Name of the loaded descriptor (the read-only fallback has no record). */
  descriptorLabel?: string;
  writable: boolean;
  /** The descriptor has loaded (read-only is only known then). */
  loaded: boolean;
}

const barStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '0 12px',
  height: 34,
  flexShrink: 0,
  background: '#121218',
  borderBottom: '1px solid #23233a',
  fontSize: 12,
  minWidth: 0,
};

const titleStyle: React.CSSProperties = {
  fontWeight: 600,
  color: '#e0e0e0',
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  minWidth: 0,
};

const viewButtonStyle = (on: boolean): React.CSSProperties => ({
  border: 0,
  borderRadius: 0,
  height: 22,
  padding: '0 8px',
  fontSize: 11,
  cursor: 'pointer',
  background: on ? '#2a3a5a' : '#1a1a24',
  color: on ? '#e0e0e0' : '#888',
});

/** Detailed | Compact: how the canvas draws the nodes that are not selected. */
function ViewSwitch() {
  const { t } = useTranslation('signalGraph');
  const compact = useLogicViewStore((s) => s.logicCompact);
  const setCompact = useLogicViewStore((s) => s.setLogicCompact);
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
      <span
        role="group"
        aria-label={t('header.view')}
        style={{
          display: 'inline-flex',
          border: '1px solid #3a3a4a',
          borderRadius: 5,
          overflow: 'hidden',
          flexShrink: 0,
        }}
      >
        <button
          type="button"
          className="vs-logic-view-detailed"
          aria-pressed={!compact}
          title={t('header.detailedTip')}
          onClick={() => setCompact(false)}
          style={viewButtonStyle(!compact)}
        >
          {t('header.detailed')}
        </button>
        <button
          type="button"
          className="vs-logic-view-compact"
          aria-pressed={compact}
          title={t('header.compactTip')}
          onClick={() => setCompact(true)}
          style={viewButtonStyle(compact)}
        >
          {t('header.compact')}
        </button>
      </span>
      <HelpButton topic="logic" anchor="compact" tip={t('help.compact')} />
    </span>
  );
}

const captionStyle: React.CSSProperties = {
  color: '#777',
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  minWidth: 0,
};

type Named = { name?: string; kind?: string };

/** The name of a node or layer that owns a graph. Only the open scene's are
 *  in the replica; for others the existing scoped-logic join supplies it. */
function useOwnerEntityName(
  owner: HeaderOwner,
  graphId: string
): string | undefined {
  const nodeId = owner.kind === 'scene_node' ? owner.id : undefined;
  const layerId = owner.kind === 'compose_layer' ? owner.id : undefined;
  const node = useMeshDoc(useCollection<Named>('scene_node'), nodeId ?? '');
  const layer = useMeshDoc(
    useCollection<Named>('compose_layer'),
    layerId ?? ''
  );
  const local = nodeId ? node?.name : layerId ? layer?.name : undefined;
  const projectId = useProjectStore((s) => s.projectId);
  const [fetched, setFetched] = useState<{ id: string; name: string } | null>(
    null
  );
  const needsJoin = !!(nodeId || layerId) && !local;
  useEffect(() => {
    if (!needsJoin || !projectId) return;
    let cancelled = false;
    void api
      .getProjectScopedLogic(projectId)
      .then((rows) => {
        const row = rows.find((r) => r.id === graphId);
        if (row && !cancelled) setFetched({ id: graphId, name: row.ownerName });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [needsJoin, projectId, graphId]);
  return local || (fetched?.id === graphId ? fetched.name : undefined);
}

export function LogicGraphHeader({
  graphId,
  record,
  descriptorLabel,
  writable,
  loaded,
}: Props) {
  const { t } = useTranslation('signalGraph');
  const owner = headerOwnerOf(graphId, record);
  const ownerName = useOwnerEntityName(owner, graphId);
  const readOnly = loaded && !writable;

  let caption: string;
  switch (owner.kind) {
    case 'project':
      caption = t('header.ownerProject');
      break;
    case 'scene_node':
      caption = ownerName
        ? t('header.ownerNode', { name: ownerName })
        : t('header.ownerNodeUnknown');
      break;
    case 'compose_layer':
      caption = ownerName
        ? t('header.ownerLayer', { name: ownerName })
        : t('header.ownerLayerUnknown');
      break;
    case 'action':
      caption = t('header.ownerAction');
      break;
    default:
      caption = '';
  }

  const extra = readOnly ? (
    <Badge
      className="vs-logic-header-badge-readonly"
      label={t('header.readOnly')}
      tip={t('header.readOnlyTip')}
      color="#777"
    />
  ) : null;

  return (
    <div className="vs-logic-header" style={barStyle}>
      {ownGraph(owner) && record ? (
        <OwnTitle record={record} caption={caption} extra={extra} />
      ) : owner.kind === 'action' ? (
        <ActionTitle
          actionId={owner.actionId}
          record={record}
          caption={caption}
          extra={extra}
        />
      ) : owner.kind === 'behavior' ? (
        <BehaviorTitle
          behaviorId={owner.behaviorId}
          title={record?.name ?? descriptorLabel ?? graphId}
          extra={extra}
        />
      ) : (
        <>
          <span style={titleStyle}>
            {record?.name ?? descriptorLabel ?? graphId}
          </span>
          {extra}
          <div style={{ flex: 1 }} />
          <ViewSwitch />
        </>
      )}
    </div>
  );
}

function OwnTitle({
  record,
  caption,
  extra,
}: {
  record: LogicRecord;
  caption: string;
  extra: React.ReactNode;
}) {
  const { t } = useTranslation('signalGraph');
  const key = renameKey.logicHeader(record.id);
  const editing = useRenaming(key);
  return (
    <>
      <EditableName
        value={record.name}
        editing={editing}
        onCommit={(next) => commitLogicPatch(record.id, { name: next })}
        onDone={() => useRenameStore.getState().stop()}
        ariaLabel={t('header.nameLabel')}
        className="vs-logic-header-name"
        inputClassName="vs-logic-header-name-input"
        style={{ ...titleStyle, cursor: 'text', maxWidth: 320 }}
        onTextClick={(e) => {
          if (e.detail > 1) return;
          useRenameStore.getState().start(key);
        }}
        title={t('header.renameHint')}
      />
      <span style={captionStyle}>· {caption}</span>
      {extra}
      <HelpButton
        topic="logic"
        anchor="graph-header"
        tip={t('help.graphHeader')}
      />
      <div style={{ flex: 1 }} />
      <ViewSwitch />
      <Switch
        className="vs-logic-header-enable"
        checked={record.enabled}
        onChange={(enabled) => commitLogicPatch(record.id, { enabled })}
        label={record.enabled ? t('header.on') : t('header.off')}
        labelFirst
        title={record.enabled ? t('logic.disable') : t('logic.enable')}
      />
    </>
  );
}

function ActionTitle({
  actionId,
  record,
  caption,
  extra,
}: {
  actionId: string;
  record: LogicRecord | undefined;
  caption: string;
  extra: React.ReactNode;
}) {
  const { t } = useTranslation('signalGraph');
  const action = useMeshDoc(useCollection<ActionRecord>('action'), actionId);
  const on = !!action?.enabled && !!record?.enabled;
  return (
    <>
      <span style={titleStyle}>{action?.name ?? record?.name ?? ''}</span>
      <span style={captionStyle}>· {caption}</span>
      {extra}
      <HelpButton
        topic="logic"
        anchor="graph-header"
        tip={t('help.graphHeader')}
      />
      <div style={{ flex: 1 }} />
      <ViewSwitch />
      {action && record && (
        <Switch
          className="vs-logic-header-enable"
          checked={on}
          onChange={() => {
            // Same as the list row: the action's own switch decides.
            if (!record.enabled) commitLogicPatch(record.id, { enabled: true });
            commitActionPatch(action.id, { enabled: !on });
          }}
          label={on ? t('header.on') : t('header.off')}
          labelFirst
          title={on ? t('logic.disable') : t('logic.enable')}
        />
      )}
    </>
  );
}

function BehaviorTitle({
  behaviorId,
  title,
  extra,
}: {
  behaviorId: string;
  title: string;
  extra: React.ReactNode;
}) {
  const { t } = useTranslation('signalGraph');
  const behavior = useBehavior(behaviorId);
  const node = useMeshDoc(
    useCollection<Named>('scene_node'),
    parentIdOf(behavior)
  );
  const caption = node?.name
    ? t('header.ownerBehavior', { name: node.name })
    : t('header.ownerBehaviorUnknown');
  return (
    <>
      <span style={titleStyle}>{title}</span>
      <span style={captionStyle}>· {caption}</span>
      {behavior ? (
        <BehaviorControls behavior={behavior} extra={extra} />
      ) : (
        <>
          {extra}
          <div style={{ flex: 1 }} />
          <ViewSwitch />
        </>
      )}
    </>
  );
}

function BehaviorControls({
  behavior,
  extra,
}: {
  behavior: Behavior;
  extra: React.ReactNode;
}) {
  const { t } = useTranslation('properties');
  const kinds = useCatalogStore((s) => s.behaviorKinds);
  const meta = kinds.find((k) => k.kind === behavior.kind);
  const label = t(`kinds:behavior.${behavior.kind}.label`, {
    defaultValue: meta?.label ?? behavior.kind,
  });
  const { status, canReset, onReset } = useBehaviorGraphControls(
    behavior,
    label
  );
  return (
    <>
      <BehaviorGraphBadges
        status={status}
        classPrefix="vs-logic-header-badge"
      />
      {extra}
      <div style={{ flex: 1 }} />
      <button
        className="vs-logic-header-reset"
        onClick={() => void onReset()}
        disabled={!canReset}
        title={t('behaviorGraph.resetTip')}
        style={{ ...buttonStyle, opacity: canReset ? 1 : 0.5 }}
      >
        {t('behaviorGraph.reset')}
      </button>
      <HelpButton
        topic="behaviors"
        anchor="graph"
        tip={t('help.behaviorGraph')}
      />
      <ViewSwitch />
    </>
  );
}
