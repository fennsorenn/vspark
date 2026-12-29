import { create } from 'zustand';
import type { SkeletonBone } from '../rig/rigSkeleton';

/** What the loaded rigs expose per node (bones, skeleton, expressions, morph
 *  targets, Live2D params, materials), and the bone hover / body map view
 *  state. */
export interface RigState {
  vrmBonesByNode: Record<string, string[]>; // nodeId → VRM humanoid bone names
  /** nodeId → the loaded rig's whole skeleton (avatars and models, VRM or
   *  not; rig/rigSkeleton.ts). Set while any canvas has the model loaded. */
  skeletonByNode: Record<string, SkeletonBone[]>;
  vrmExpressionsByNode: Record<string, string[]>; // nodeId → VRM expression names
  vrmMorphTargetsByNode: Record<string, string[]>; // nodeId → mesh morph target names
  live2dParamsByNode: Record<string, string[]>; // nodeId → Live2D parameter ids
  vrmMaterialsByNode: Record<string, string[]>; // nodeId → VRM material (surface) names
  hoveredBoneName: string | null;
  /** The avatar whose bone `hoveredBoneName` is; null highlights that bone
   *  on every avatar. */
  hoveredBoneNodeId: string | null;
  /** The avatar whose body map (BoneBodyMap) is open, in the scene tree or
   *  in Properties; the viewport shows its skeleton meanwhile. */
  bodyMapNodeId: string | null;
  fbxDebugVisible: Record<string, boolean>; // nodeId → FBX debug model shown
  setVrmBonesForNode: (nodeId: string, bones: string[]) => void;
  clearVrmBonesForNode: (nodeId: string) => void;
  setSkeletonForNode: (nodeId: string, bones: SkeletonBone[] | null) => void;
  setVrmExpressionsForNode: (nodeId: string, expressions: string[]) => void;
  clearVrmExpressionsForNode: (nodeId: string) => void;
  setVrmMorphTargetsForNode: (nodeId: string, names: string[]) => void;
  clearVrmMorphTargetsForNode: (nodeId: string) => void;
  setLive2dParamsForNode: (nodeId: string, paramIds: string[]) => void;
  clearLive2dParamsForNode: (nodeId: string) => void;
  setVrmMaterialsForNode: (nodeId: string, names: string[]) => void;
  clearVrmMaterialsForNode: (nodeId: string) => void;
  setHoveredBone: (name: string | null, nodeId?: string | null) => void;
  setBodyMapNode: (nodeId: string | null) => void;
  setFbxDebugVisible: (nodeId: string, visible: boolean) => void;
}

export const useRigStore = create<RigState>((set) => ({
  vrmBonesByNode: {},
  skeletonByNode: {},
  vrmExpressionsByNode: {},
  live2dParamsByNode: {},
  vrmMorphTargetsByNode: {},
  vrmMaterialsByNode: {},
  hoveredBoneName: null,
  hoveredBoneNodeId: null,
  // Remembered per node in this browser (lib/folds.ts).
  bodyMapNodeId: null,
  fbxDebugVisible: {},

  setVrmBonesForNode: (nodeId, bones) =>
    set((s) => ({ vrmBonesByNode: { ...s.vrmBonesByNode, [nodeId]: bones } })),
  setSkeletonForNode: (nodeId, bones) =>
    set((s) => {
      const next = { ...s.skeletonByNode };
      if (bones) next[nodeId] = bones;
      else delete next[nodeId];
      return { skeletonByNode: next };
    }),
  clearVrmBonesForNode: (nodeId) =>
    set((s) => {
      const next = { ...s.vrmBonesByNode };
      delete next[nodeId];
      return { vrmBonesByNode: next };
    }),
  setVrmExpressionsForNode: (nodeId, expressions) =>
    set((s) => ({
      vrmExpressionsByNode: {
        ...s.vrmExpressionsByNode,
        [nodeId]: expressions,
      },
    })),
  clearVrmExpressionsForNode: (nodeId) =>
    set((s) => {
      const next = { ...s.vrmExpressionsByNode };
      delete next[nodeId];
      return { vrmExpressionsByNode: next };
    }),
  setVrmMorphTargetsForNode: (nodeId, names) =>
    set((s) => ({
      vrmMorphTargetsByNode: { ...s.vrmMorphTargetsByNode, [nodeId]: names },
    })),
  clearVrmMorphTargetsForNode: (nodeId) =>
    set((s) => {
      const next = { ...s.vrmMorphTargetsByNode };
      delete next[nodeId];
      return { vrmMorphTargetsByNode: next };
    }),
  setLive2dParamsForNode: (nodeId, paramIds) =>
    set((s) => ({
      live2dParamsByNode: { ...s.live2dParamsByNode, [nodeId]: paramIds },
    })),
  clearLive2dParamsForNode: (nodeId) =>
    set((s) => {
      const next = { ...s.live2dParamsByNode };
      delete next[nodeId];
      return { live2dParamsByNode: next };
    }),
  setVrmMaterialsForNode: (nodeId, names) =>
    set((s) => ({
      vrmMaterialsByNode: { ...s.vrmMaterialsByNode, [nodeId]: names },
    })),
  clearVrmMaterialsForNode: (nodeId) =>
    set((s) => {
      const next = { ...s.vrmMaterialsByNode };
      delete next[nodeId];
      return { vrmMaterialsByNode: next };
    }),
  setHoveredBone: (name, nodeId = null) =>
    set({ hoveredBoneName: name, hoveredBoneNodeId: name ? nodeId : null }),
  setBodyMapNode: (nodeId) => set({ bodyMapNodeId: nodeId }),
  setFbxDebugVisible: (nodeId, visible) =>
    set((s) => ({
      fbxDebugVisible: { ...s.fbxDebugVisible, [nodeId]: visible },
    })),
}));
