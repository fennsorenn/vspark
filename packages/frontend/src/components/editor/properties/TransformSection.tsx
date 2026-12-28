import { useTranslation } from 'react-i18next';
import { HelpButton } from '../../../help/HelpButton';
import { useEditorStore } from '../../../store/editorStore';
import type { StageObject } from '../../../store/editorStore';
import { previewNodeTransform } from '../../../mesh/writes';
import { commitNodePatch } from '../../../mesh/multiEdit';
import { useTrackClipRecorder } from '../../../hooks/useTrackClipRecorder';
import { VecInput, SliderInput } from '../numericInputs';
import { MixedMark } from '../mixedValues';
import { LiveMark } from '../liveMark';
import { sectionHeader } from './styles';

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

/** Transform (position / rotation / scale with keyframes and live marks),
 *  opacity and the shadow flags of a scene node. The vectors are hidden when
 *  embedded in the multi-selection panel, which has its own. */
export function TransformSection({
  node,
  embedded,
}: {
  node: StageObject;
  embedded: boolean;
}) {
  const { t } = useTranslation('properties');
  const { canRecord, recordKeyframe, recordKeyframes } = useTrackClipRecorder();
  // The transform fields show the node as it is drawn: the document with a
  // running gesture or tween laid over it (useSceneNode). A drag previews its
  // fields; the commit writes only those fields.
  const transform = getTransform(node);
  const commitTransform = (fields: Partial<Transform>) =>
    commitNodePatch(node.id, {
      components: { transform: fields },
    } as Partial<StageObject>);
  return (
    <>
      {/* Transform — the multi-selection panel has its own. */}
      {!embedded && (
        <>
          <div
            style={{
              ...sectionHeader,
              display: 'flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            {t('transform.header')}
            <HelpButton topic="transform" tip={t('help.transform')} />
          </div>

          <VecInput
            className="vs-transform-position"
            groupLabel={t('transform.position')}
            labels={['X', 'Y', 'Z']}
            values={[transform.x, transform.y, transform.z]}
            onChange={(next, axis) => {
              // Live feedback while dragging: fan the in-flight value out on the
              // mesh preview channel so the 3D viewport and every watching tab
              // track the gesture. Committed on release by commitTransform.
              // Only the axis being edited: the others keep following the
              // document.
              previewNodeTransform(node.id, {
                [(['x', 'y', 'z'] as const)[axis]!]: next[axis]!,
              });
              // Suppress any active clip override for this axis so the user sees
              // their typed value land; cleared on the next clip event.
              const path =
                axis === 0
                  ? 'position.x'
                  : axis === 1
                    ? 'position.y'
                    : 'position.z';
              useEditorStore
                .getState()
                .suppressOverride('scene_node', node.id, path);
            }}
            onCommit={(next, axis) =>
              commitTransform({
                [(['x', 'y', 'z'] as const)[axis]!]: next[axis],
              })
            }
            canRecord={canRecord}
            onSetAxisKeyframe={(axis, value) => {
              const path =
                axis === 0
                  ? 'position.x'
                  : axis === 1
                    ? 'position.y'
                    : 'position.z';
              return recordKeyframe({
                targetKind: 'scene_node',
                targetId: node.id,
                paramPath: path,
                value,
              });
            }}
            onSetGroupKeyframe={() =>
              recordKeyframes([
                {
                  targetKind: 'scene_node',
                  targetId: node.id,
                  paramPath: 'position.x',
                  value: transform.x,
                },
                {
                  targetKind: 'scene_node',
                  targetId: node.id,
                  paramPath: 'position.y',
                  value: transform.y,
                },
                {
                  targetKind: 'scene_node',
                  targetId: node.id,
                  paramPath: 'position.z',
                  value: transform.z,
                },
              ])
            }
            style={{ marginBottom: 8 }}
          />
          <LiveMark
            kind="scene_node"
            id={node.id}
            paths={['position.x', 'position.y', 'position.z']}
            labels={['X', 'Y', 'Z']}
          />

          {/* Rotation is stored in radians on the transform component but edited in degrees;
            convert at the UI boundary so VecInput stays unit-agnostic. */}
          <VecInput
            className="vs-transform-rotation"
            groupLabel={t('transform.rotation')}
            labels={['X', 'Y', 'Z']}
            values={[
              transform.rx / RAD,
              transform.ry / RAD,
              transform.rz / RAD,
            ]}
            step={1}
            precision={2}
            onChange={(next, axis) => {
              // Live feedback while dragging: fan the in-flight value out on the
              // mesh preview channel so the 3D viewport and every watching tab
              // track the gesture. Committed on release by commitTransform.
              previewNodeTransform(node.id, {
                [(['rx', 'ry', 'rz'] as const)[axis]!]: next[axis]! * RAD,
              });
              const path =
                axis === 0
                  ? 'rotation.x'
                  : axis === 1
                    ? 'rotation.y'
                    : 'rotation.z';
              useEditorStore
                .getState()
                .suppressOverride('scene_node', node.id, path);
            }}
            onCommit={(next, axis) =>
              commitTransform({
                [(['rx', 'ry', 'rz'] as const)[axis]!]: next[axis]! * RAD,
              })
            }
            canRecord={canRecord}
            onSetAxisKeyframe={(axis) => {
              const [path, rad] =
                axis === 0
                  ? (['rotation.x', transform.rx] as const)
                  : axis === 1
                    ? (['rotation.y', transform.ry] as const)
                    : (['rotation.z', transform.rz] as const);
              return recordKeyframe({
                targetKind: 'scene_node',
                targetId: node.id,
                paramPath: path,
                value: rad,
              });
            }}
            onSetGroupKeyframe={() =>
              recordKeyframes([
                {
                  targetKind: 'scene_node',
                  targetId: node.id,
                  paramPath: 'rotation.x',
                  value: transform.rx,
                },
                {
                  targetKind: 'scene_node',
                  targetId: node.id,
                  paramPath: 'rotation.y',
                  value: transform.ry,
                },
                {
                  targetKind: 'scene_node',
                  targetId: node.id,
                  paramPath: 'rotation.z',
                  value: transform.rz,
                },
              ])
            }
            style={{ marginBottom: 8 }}
          />
          <LiveMark
            kind="scene_node"
            id={node.id}
            paths={['rotation.x', 'rotation.y', 'rotation.z']}
            labels={['X', 'Y', 'Z']}
          />

          <VecInput
            className="vs-transform-scale"
            groupLabel={t('transform.scale')}
            labels={['X', 'Y', 'Z']}
            values={[transform.sx, transform.sy, transform.sz]}
            onChange={(next, axis) => {
              // Live feedback while dragging: fan the in-flight value out on the
              // mesh preview channel so the 3D viewport and every watching tab
              // track the gesture. Committed on release by commitTransform.
              previewNodeTransform(node.id, {
                [(['sx', 'sy', 'sz'] as const)[axis]!]: next[axis]!,
              });
              const path =
                axis === 0 ? 'scale.x' : axis === 1 ? 'scale.y' : 'scale.z';
              useEditorStore
                .getState()
                .suppressOverride('scene_node', node.id, path);
            }}
            onCommit={(next, axis) =>
              commitTransform({
                [(['sx', 'sy', 'sz'] as const)[axis]!]: next[axis],
              })
            }
            canRecord={canRecord}
            onSetAxisKeyframe={(axis, value) => {
              const path =
                axis === 0 ? 'scale.x' : axis === 1 ? 'scale.y' : 'scale.z';
              return recordKeyframe({
                targetKind: 'scene_node',
                targetId: node.id,
                paramPath: path,
                value,
              });
            }}
            onSetGroupKeyframe={() =>
              recordKeyframes([
                {
                  targetKind: 'scene_node',
                  targetId: node.id,
                  paramPath: 'scale.x',
                  value: transform.sx,
                },
                {
                  targetKind: 'scene_node',
                  targetId: node.id,
                  paramPath: 'scale.y',
                  value: transform.sy,
                },
                {
                  targetKind: 'scene_node',
                  targetId: node.id,
                  paramPath: 'scale.z',
                  value: transform.sz,
                },
              ])
            }
          />
          <LiveMark
            kind="scene_node"
            id={node.id}
            paths={['scale.x', 'scale.y', 'scale.z']}
            labels={['X', 'Y', 'Z']}
          />
        </>
      )}

      {/* Opacity — walked across descendant materials by the viewport. */}
      <MixedMark path="components.transform.opacity" />
      <SliderInput
        className="vs-transform-opacity"
        label={t('transform.opacity')}
        value={transform.opacity}
        min={0}
        max={1}
        step={0.01}
        onChange={(next) => {
          // Live feedback while dragging: fan the in-flight value out on the
          // mesh preview channel so the 3D viewport and every watching tab
          // track the gesture. Committed on release by commitTransform.
          previewNodeTransform(node.id, { opacity: next });
          useEditorStore
            .getState()
            .suppressOverride('scene_node', node.id, 'opacity');
        }}
        onCommit={(v) => commitTransform({ opacity: v })}
        canRecord={canRecord}
        onSetKeyframe={(value) =>
          recordKeyframe({
            targetKind: 'scene_node',
            targetId: node.id,
            paramPath: 'opacity',
            value,
          })
        }
      />
      <LiveMark kind="scene_node" id={node.id} paths={['opacity']} />

      {/* Shadow flags — only meaningful for mesh-bearing kinds. Visible only
            when some camera has shadows enabled. */}
      {(node.kind === 'avatar' ||
        node.kind === 'model' ||
        node.kind === 'prop' ||
        node.kind === 'scene_instance' ||
        node.kind === 'group') && (
        <div
          style={{
            display: 'flex',
            gap: 16,
            marginTop: 8,
            fontSize: 12,
            color: '#aaa',
          }}
        >
          {(['castShadow', 'receiveShadow'] as const).map((key) => (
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
              {key === 'castShadow'
                ? t('transform.castShadow')
                : t('transform.receiveShadow')}
            </label>
          ))}
        </div>
      )}
    </>
  );
}
