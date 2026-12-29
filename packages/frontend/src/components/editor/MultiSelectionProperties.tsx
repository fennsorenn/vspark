/**
 * The Properties panel for several selected scene nodes or compose layers
 * (multi-select step 8, user design 2026-12-18): the basic fields every item
 * has (nodes: position, rotation, scale; layers: position, size, rotation),
 * then the kinds in the selection with their counts ("3 Images · 4 Feeds").
 * Clicking a kind opens that kind's ordinary panel, filled from one of its
 * items, where every edit goes to all items of the kind (mesh/multiEdit.ts).
 * With one kind it is open from the start. Fields where the items differ
 * show "mixed" (mixedValues.tsx).
 */
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelectionStore } from '../../store/selectionStore';
import { useSceneNodes } from '../../mesh/nodes';
import { useComposeLayers } from '../../mesh/compose';
import {
  commitAll,
  setMultiEditScope,
  type MultiRtype,
} from '../../mesh/multiEdit';
import { MixedValuesProvider } from './mixedValues';
import { NumInput } from './numericInputs';
import { VectorRow } from './properties/VectorRow';
import { ComposeLayerProperties } from './ComposeLayerProperties';
import { PropertiesPanel } from './PropertiesPanel';
import { HelpButton } from '../../help/HelpButton';

const RAD = Math.PI / 180;

type Doc = { id: string; kind: string; [k: string]: unknown };

const sectionHeader: CSSProperties = {
  fontSize: 11,
  fontWeight: 600,
  color: '#888',
  textTransform: 'uppercase',
  letterSpacing: 0.5,
  margin: '14px 0 6px',
};

/** A vector row in place of a section header keeps its spacing. */
const vectorGap: CSSProperties = { marginTop: 10 };

/** The kinds in a selection, in the order they first appear, with ids. */
export function kindGroups(
  docs: readonly { id: string; kind: string }[]
): { kind: string; ids: string[] }[] {
  const out = new Map<string, string[]>();
  for (const d of docs) {
    const g = out.get(d.kind);
    if (g) g.push(d.id);
    else out.set(d.kind, [d.id]);
  }
  return [...out].map(([kind, ids]) => ({ kind, ids }));
}

export function MultiSelectionProperties({ rtype }: { rtype: MultiRtype }) {
  const { t } = useTranslation('common');
  const tk = useTranslation('kinds').t;
  const ids = useSelectionStore((s) => s.selections[rtype]?.ids ?? []);
  const primary = useSelectionStore((s) =>
    rtype === 'scene_node' ? s.selectedNodeId : s.selectedComposeLayerId
  );
  const nodes = useSceneNodes();
  const layers = useComposeLayers();
  const docs = useMemo(() => {
    const all = (rtype === 'scene_node' ? nodes : layers) as unknown as Doc[];
    const byId = new Map(all.map((d) => [d.id, d]));
    return ids.map((id) => byId.get(id)).filter((d): d is Doc => !!d);
  }, [rtype, ids, nodes, layers]);
  const groups = useMemo(() => kindGroups(docs), [docs]);

  const [picked, setPicked] = useState<string | null>(null);
  const openKind =
    groups.length === 1
      ? groups[0]!.kind
      : groups.some((g) => g.kind === picked)
        ? picked
        : null;
  const group = groups.find((g) => g.kind === openKind) ?? null;
  // The kind's panel is filled from the primary when it is of that kind.
  const representative = group
    ? group.ids.includes(primary ?? '')
      ? primary!
      : group.ids[0]!
    : null;

  // While a kind's panel is open, its writes go to every item of the kind.
  const groupKey = group?.ids.join(',') ?? '';
  useEffect(() => {
    if (!group || !representative) return;
    setMultiEditScope({
      rtype,
      ids: group.ids,
      representativeId: representative,
    });
    return () => setMultiEditScope(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rtype, groupKey, representative]);

  // Kept free of createKinds (it pulls in the remote-edit wiring).
  const kindNs = rtype === 'compose_layer' ? 'layer' : 'node';
  const kindLabel = (kind: string) =>
    tk(`${kindNs}.${kind}`, { defaultValue: kind });
  /** "3 Cameras" — the count with the kind's plural form. */
  const kindCount = (kind: string, count: number) =>
    tk(`count.${kindNs}.${kind}`, {
      count,
      defaultValue: `${count} ${kindLabel(kind)}`,
    });

  const shown = docs.find((d) => d.id === primary) ?? docs[0];
  const num = (path: string, fallback: number) => {
    const v = path
      .split('.')
      .reduce<unknown>(
        (o, k) => (o as Record<string, unknown> | undefined)?.[k],
        shown
      );
    return typeof v === 'number' ? v : fallback;
  };
  const setAll = (path: string, value: unknown) =>
    commitAll(
      rtype,
      docs.map((d) => d.id),
      path,
      value
    );

  return (
    <div className="vs-multi-props">
      <div
        role="status"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          fontSize: 12,
          color: '#9cc4ee',
        }}
      >
        <span style={{ flex: 1 }}>
          {t('selection.count', { count: docs.length })}
        </span>
        <HelpButton
          topic={rtype === 'scene_node' ? 'scene' : 'compose'}
          anchor={rtype === 'scene_node' ? 'select-nodes' : 'select-layers'}
          tip={t('selection.help')}
          size={12}
        />
      </div>

      <MixedValuesProvider docs={docs}>
        {rtype === 'scene_node' ? (
          <>
            <VectorRow
              className="vs-multi-position"
              label={t('selection.position')}
              style={vectorGap}
              values={['x', 'y', 'z'].map((a) =>
                num(`components.transform.${a}`, 0)
              )}
              mixedPaths={['x', 'y', 'z'].map(
                (a) => `components.transform.${a}`
              )}
              onCommit={(next, i) =>
                setAll(`components.transform.${'xyz'[i]}`, next[i])
              }
            />
            <VectorRow
              className="vs-multi-rotation"
              label={t('selection.rotation')}
              style={vectorGap}
              suffix="°"
              step={1}
              values={['rx', 'ry', 'rz'].map(
                (a) => num(`components.transform.${a}`, 0) / RAD
              )}
              mixedPaths={['rx', 'ry', 'rz'].map(
                (a) => `components.transform.${a}`
              )}
              onCommit={(next, i) =>
                setAll(
                  `components.transform.${['rx', 'ry', 'rz'][i]}`,
                  next[i]! * RAD
                )
              }
            />
            <VectorRow
              className="vs-multi-scale"
              label={t('selection.scale')}
              style={vectorGap}
              values={['sx', 'sy', 'sz'].map((a) =>
                num(`components.transform.${a}`, 1)
              )}
              mixedPaths={['sx', 'sy', 'sz'].map(
                (a) => `components.transform.${a}`
              )}
              onCommit={(next, i) =>
                setAll(`components.transform.${['sx', 'sy', 'sz'][i]}`, next[i])
              }
            />
          </>
        ) : (
          <>
            <VectorRow
              className="vs-multi-position"
              label={t('selection.position')}
              style={vectorGap}
              step={1}
              values={[num('x', 0), num('y', 0)]}
              mixedPaths={['x', 'y']}
              onCommit={(next, i) => setAll(i === 0 ? 'x' : 'y', next[i])}
            />
            <VectorRow
              className="vs-multi-size"
              label={t('selection.size')}
              style={vectorGap}
              axisLabels={['W', 'H']}
              step={1}
              min={[0, 0]}
              values={[num('width', 0), num('height', 0)]}
              mixedPaths={['width', 'height']}
              onCommit={(next, i) =>
                setAll(i === 0 ? 'width' : 'height', next[i])
              }
            />
            <div style={sectionHeader}>{t('selection.rotation')}</div>
            <NumInput
              className="vs-multi-rotation"
              value={num('rotation', 0)}
              mixedPath="rotation"
              step={1}
              prefix="∠"
              suffix="°"
              onCommit={(v) => setAll('rotation', v)}
              style={{ width: 110 }}
            />
          </>
        )}
      </MixedValuesProvider>

      <div style={sectionHeader}>{t('selection.kinds')}</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {groups.map((g) => {
          const active = g.kind === openKind;
          return (
            <button
              key={g.kind}
              className="vs-multi-kind"
              aria-pressed={active}
              onClick={() => setPicked(active ? null : g.kind)}
              style={{
                background: active ? '#1a3a5a' : '#1e1e1e',
                border: `1px solid ${active ? '#4a9eff' : '#333'}`,
                borderRadius: 12,
                color: active ? '#fff' : '#bbb',
                fontSize: 11,
                padding: '3px 10px',
                cursor: 'pointer',
              }}
            >
              {kindCount(g.kind, g.ids.length)}
            </button>
          );
        })}
      </div>
      {groups.length > 1 && !group && (
        <div style={{ fontSize: 11, color: '#666', marginTop: 8 }}>
          {t('selection.pickKind')}
        </div>
      )}

      {group && representative && (
        <MixedValuesProvider
          docs={docs.filter((d) => group.ids.includes(d.id))}
        >
          <div
            style={{
              borderTop: '1px solid #2a2a2a',
              marginTop: 12,
              paddingTop: 4,
            }}
          >
            <div style={{ fontSize: 11, color: '#9cc4ee', margin: '6px 0' }}>
              {t('selection.editingKind', {
                count: group.ids.length,
                items: kindCount(group.kind, group.ids.length),
              })}
            </div>
            {rtype === 'scene_node' ? (
              <PropertiesPanel embeddedNodeId={representative} />
            ) : (
              <MultiLayerPanel id={representative} />
            )}
          </div>
        </MixedValuesProvider>
      )}
    </div>
  );
}

function MultiLayerPanel({ id }: { id: string }) {
  const layer = useComposeLayers().find((l) => l.id === id);
  return layer ? (
    <ComposeLayerProperties key={layer.id} layer={layer} multi />
  ) : null;
}
