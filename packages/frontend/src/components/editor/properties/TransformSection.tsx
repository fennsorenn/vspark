import { useTranslation } from 'react-i18next';
import { HelpButton } from '../../../help/HelpButton';
import { useOverridesStore } from '../../../store/overridesStore';
import type { StageObject } from '../../../store/editorTypes';
import { previewNodeTransform } from '../../../mesh/writes';
import { commitNodePatch } from '../../../mesh/multiEdit';
import { useTrackClipRecorder } from '../../../hooks/useTrackClipRecorder';
import { SliderInput } from '../numericInputs';
import { MixedMark } from '../mixedValues';
import { LiveMark } from '../liveMark';
import { PropSection } from './PropSection';
import { LabelRow, UnderControl } from './LabelRow';
import { VectorRow } from './VectorRow';
import { AttachedToRow } from './AttachedToRow';

export interface Transform {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
  sx: number;
  sy: number;
  sz: number;
  /** Uniform descendant-mesh opacity. Persisted on components.transform; the
   *  viewport's per-frame material walk reads it and adjusts material.opacity. */
  opacity: number;
  /** Whether descendant meshes cast shadows (when the camera has shadows on). */
  castShadow: boolean;
  /** Whether descendant meshes receive shadows. */
  receiveShadow: boolean;
}

export const RAD = Math.PI / 180;

export function getTransform(node: StageObject): Transform {
  const t = node.components?.transform as Partial<Transform> | undefined;
  return {
    x: t?.x ?? 0,
    y: t?.y ?? 0,
    z: t?.z ?? 0,
    rx: t?.rx ?? 0,
    ry: t?.ry ?? 0,
    rz: t?.rz ?? 0,
    sx: t?.sx ?? 1,
    sy: t?.sy ?? 1,
    sz: t?.sz ?? 1,
    opacity: t?.opacity ?? 1,
    castShadow: t?.castShadow ?? true,
    receiveShadow: t?.receiveShadow ?? true,
  };
}

/** The transform vectors: their transform fields, param paths and the
 *  factor from the shown value to the stored one (rotation is stored in
 *  radians and edited in degrees). */
const VECTORS = [
  {
    key: 'position',
    className: 'vs-transform-position',
    fields: ['x', 'y', 'z'],
    factor: 1,
  },
  {
    key: 'rotation',
    className: 'vs-transform-rotation',
    fields: ['rx', 'ry', 'rz'],
    factor: RAD,
    step: 1,
    precision: 2,
  },
  {
    key: 'scale',
    className: 'vs-transform-scale',
    fields: ['sx', 'sy', 'sz'],
    factor: 1,
  },
] as const;

/** The Transform section: position / rotation / scale with keyframes and
 *  live marks, opacity and the shadow flags of a scene node, laid out the
 *  same for every kind. Embedded in the multi-selection panel (which has its
 *  own position / rotation / scale) it holds only opacity and the shadow
 *  flags. */
export function TransformSection({
  node,
  embedded,
}: {
  node: StageObject;
  embedded: boolean;
}) {
  const { t } = useTranslation('properties');
  const { canRecord, recordKeyframe } = useTrackClipRecorder();
  // The transform fields show the node as it is drawn: the document with a
  // running gesture or tween laid over it (useSceneNode). A drag previews its
  // fields; the commit writes only those fields.
  const transform = getTransform(node);
  const commitTransform = (fields: Partial<Transform>) =>
    commitNodePatch(node.id, {
      components: { transform: fields },
    } as Partial<StageObject>);
  const shadowKinds =
    node.kind === 'avatar' ||
    node.kind === 'model' ||
    node.kind === 'prop' ||
    node.kind === 'scene_instance' ||
    node.kind === 'group';
  const shadowBox = (key: 'castShadow' | 'receiveShadow', text: string) => (
    <label
      key={key}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        cursor: 'pointer',
      }}
    >
      <input
        type="checkbox"
        className={
          key === 'castShadow'
            ? 'vs-transform-cast-shadow'
            : 'vs-transform-receive-shadow'
        }
        checked={transform[key]}
        onChange={(e) => commitTransform({ [key]: e.target.checked })}
      />
      {text}
    </label>
  );
  return (
    <PropSection
      fold="transform"
      title={t('transform.header')}
      help={<HelpButton topic="transform" tip={t('help.transform')} />}
    >
      {/* Position / rotation / scale — the multi-selection panel has its own. */}
      {!embedded && (
        <>
          {/* A node on a bone: which bone, re-attach and detach. Its
              position below is measured from that bone. */}
          <AttachedToRow node={node} />
          {VECTORS.map((vec, i) => (
            <VectorRow
              key={vec.key}
              className={vec.className}
              label={t(`transform.${vec.key}`)}
              values={vec.fields.map((f) => transform[f] / vec.factor)}
              target={{ kind: 'scene_node', id: node.id }}
              paths={['x', 'y', 'z'].map((a) => `${vec.key}.${a}`)}
              toStored={(v) => v * vec.factor}
              step={'step' in vec ? vec.step : undefined}
              precision={'precision' in vec ? vec.precision : undefined}
              onChange={(next, axis) =>
                // Live feedback while dragging: fan the in-flight value out
                // on the mesh preview channel so the 3D viewport and every
                // watching tab track the gesture. Only the axis being edited:
                // the others keep following the document.
                previewNodeTransform(node.id, {
                  [vec.fields[axis]!]: next[axis]! * vec.factor,
                })
              }
              onCommit={(next, axis) =>
                commitTransform({
                  [vec.fields[axis]!]: next[axis]! * vec.factor,
                })
              }
              style={i < VECTORS.length - 1 ? { marginBottom: 4 } : undefined}
            />
          ))}
        </>
      )}

      {/* Opacity — walked across descendant materials by the viewport. */}
      <MixedMark path="components.transform.opacity" />
      <LabelRow label={t('transform.opacity')}>
        <SliderInput
          className="vs-transform-opacity"
          value={transform.opacity}
          min={0}
          max={1}
          step={0.01}
          onChange={(next) => {
            // Live feedback while dragging: fan the in-flight value out on the
            // mesh preview channel so the 3D viewport and every watching tab
            // track the gesture. Committed on release by commitTransform.
            previewNodeTransform(node.id, { opacity: next });
            useOverridesStore
              .getState()
              .suppressOverride('scene_node', node.id, 'opacity');
          }}
          onCommit={(v) => commitTransform({ opacity: v })}
          canRecord={canRecord}
          style={{ flex: 1, minWidth: 0 }}
          onSetKeyframe={(value) =>
            recordKeyframe({
              targetKind: 'scene_node',
              targetId: node.id,
              paramPath: 'opacity',
              value,
            })
          }
        />
      </LabelRow>
      <UnderControl>
        <LiveMark kind="scene_node" id={node.id} paths={['opacity']} />
      </UnderControl>

      {/* Shadow flags — only meaningful for mesh-bearing kinds. Visible only
          when some camera has shadows enabled. */}
      {shadowKinds && (
        <LabelRow label={t('transform.shadows')}>
          <div
            style={{ display: 'flex', gap: 12, fontSize: 12, color: '#aaa' }}
          >
            {shadowBox('castShadow', t('transform.cast'))}
            {shadowBox('receiveShadow', t('transform.receive'))}
          </div>
        </LabelRow>
      )}
    </PropSection>
  );
}
