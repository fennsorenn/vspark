import type { GraphDescriptor } from '@vspark/shared/signal';
import { defaultEmotions } from '@vspark/shared/emotionDetection';

/**
 * Emotion detection pipeline.
 *
 * Two chains that meet in node state. The first runs at the tracker's rate, on
 * the raw ARKit shapes (before the mappers):
 *
 *   On ARKit Shapes ─▶ Emotion Detect ◀─ Emotion Profile ◀─ settings: profileId
 *                  └─▶ Emotion Capture ◀─ settings: captureRequest
 *
 * The second splices into the avatar's merged blendshape stream:
 *
 *   Intercept Blendshapes → Emotion Apply → Send Intercepted Blendshapes
 *
 * Emotion Apply pulls the latest measurement from Emotion Detect and replaces
 * the expressions the configured emotions target.
 *
 * The raw-shapes tap and the blendshape interceptor nodes bind themselves to
 * the behavior's scene node (the graph's host).
 *
 * Priority 10: above Expression Limits (5), so the limiter still has the last
 * word on what the detected emotions add to the face.
 */
export const EMOTION_DETECTION_TEMPLATE: Omit<GraphDescriptor, 'id'> = {
  label: 'Emotion Detection',
  readonly: false,
  nodes: [
    { id: 'entity', kind: 'scene_entity', position: { x: -540, y: 0 } },
    { id: 'arkit_in', kind: 'on_arkit_shapes', position: { x: -300, y: -260 } },
    {
      id: 'cfg_profile',
      kind: 'settings',
      position: { x: -300, y: -100 },
      defaultConfig: { field: 'profileId', defaultValue: '' },
    },
    { id: 'profile', kind: 'emotion_profile', position: { x: -60, y: -100 } },
    {
      id: 'cfg_emotions',
      kind: 'settings',
      position: { x: -300, y: 40 },
      defaultConfig: { field: 'emotions', defaultValue: defaultEmotions() },
    },
    { id: 'detect', kind: 'emotion_detect', position: { x: 200, y: -260 } },
    {
      id: 'cfg_capture',
      kind: 'settings',
      position: { x: -300, y: -420 },
      defaultConfig: { field: 'captureRequest', defaultValue: null },
    },
    { id: 'capture', kind: 'emotion_capture', position: { x: 200, y: -460 } },
    {
      id: 'intercept',
      kind: 'on_blendshapes_broadcast',
      position: { x: -300, y: 260 },
      defaultConfig: { priority: 10 },
    },
    {
      id: 'cfg_hold',
      kind: 'settings',
      position: { x: -300, y: 420 },
      defaultConfig: { field: 'hold', defaultValue: {} },
    },
    { id: 'apply', kind: 'emotion_apply', position: { x: 460, y: 260 } },
    {
      id: 'send',
      kind: 'blendshapes_interceptor_broadcast',
      position: { x: 760, y: 260 },
    },
  ],
  edges: [
    // The scene node it taps: explicit, from This Entity.
    {
      fromNodeId: 'entity',
      fromPort: 'nodeId',
      toNodeId: 'arkit_in',
      toPort: 'node',
      kind: 'value',
    },
    // The scene node it taps: explicit, from This Entity.
    {
      fromNodeId: 'entity',
      fromPort: 'nodeId',
      toNodeId: 'intercept',
      toPort: 'node',
      kind: 'value',
    },
    // Raw ARKit shapes → detect
    {
      fromNodeId: 'arkit_in',
      fromPort: 'trigger',
      toNodeId: 'detect',
      toPort: 'trigger',
    },
    {
      fromNodeId: 'arkit_in',
      fromPort: 'arkit',
      toNodeId: 'detect',
      toPort: 'arkit',
      kind: 'value',
    },
    {
      fromNodeId: 'arkit_in',
      fromPort: 'behaviorId',
      toNodeId: 'detect',
      toPort: 'source',
      kind: 'value',
    },
    {
      fromNodeId: 'cfg_emotions',
      fromPort: 'value',
      toNodeId: 'detect',
      toPort: 'emotions',
      kind: 'value',
    },
    {
      fromNodeId: 'cfg_profile',
      fromPort: 'value',
      toNodeId: 'profile',
      toPort: 'profileId',
      kind: 'value',
    },
    {
      fromNodeId: 'profile',
      fromPort: 'profile',
      toNodeId: 'detect',
      toPort: 'profile',
      kind: 'value',
    },
    // Raw ARKit shapes → capture
    {
      fromNodeId: 'arkit_in',
      fromPort: 'trigger',
      toNodeId: 'capture',
      toPort: 'trigger',
    },
    {
      fromNodeId: 'arkit_in',
      fromPort: 'arkit',
      toNodeId: 'capture',
      toPort: 'arkit',
      kind: 'value',
    },
    {
      fromNodeId: 'arkit_in',
      fromPort: 'behaviorId',
      toNodeId: 'capture',
      toPort: 'source',
      kind: 'value',
    },
    {
      fromNodeId: 'cfg_capture',
      fromPort: 'value',
      toNodeId: 'capture',
      toPort: 'request',
      kind: 'value',
    },
    {
      fromNodeId: 'cfg_profile',
      fromPort: 'value',
      toNodeId: 'capture',
      toPort: 'profileId',
      kind: 'value',
    },
    // Merged blendshapes: intercept → apply → terminal
    {
      fromNodeId: 'intercept',
      fromPort: 'trigger',
      toNodeId: 'send',
      toPort: 'trigger',
    },
    {
      fromNodeId: 'intercept',
      fromPort: 'frame',
      toNodeId: 'send',
      toPort: 'frame',
      kind: 'value',
    },
    {
      fromNodeId: 'intercept',
      fromPort: 'blendshapes',
      toNodeId: 'apply',
      toPort: 'blendshapes',
      kind: 'value',
    },
    {
      fromNodeId: 'detect',
      fromPort: 'measurement',
      toNodeId: 'apply',
      toPort: 'measurement',
      kind: 'value',
    },
    {
      fromNodeId: 'cfg_emotions',
      fromPort: 'value',
      toNodeId: 'apply',
      toPort: 'emotions',
      kind: 'value',
    },
    {
      fromNodeId: 'cfg_hold',
      fromPort: 'value',
      toNodeId: 'apply',
      toPort: 'hold',
      kind: 'value',
    },
    {
      fromNodeId: 'apply',
      fromPort: 'blendshapes',
      toNodeId: 'send',
      toPort: 'blendshapes',
      kind: 'value',
    },
  ],
};

export function makeEmotionDetectionGraphDescriptor(
  behaviorId: string
): GraphDescriptor {
  return {
    ...EMOTION_DETECTION_TEMPLATE,
    id: `emotion_detection:${behaviorId}`,
  };
}
