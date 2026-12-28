/** The help page (topic and section) the `?` beside a node's name opens, per
 *  node kind (decided 2026-12-28: the ? opens the kind's help). Kinds
 *  without a page of their own open the scene page's section on objects. */
export const NODE_KIND_HELP: Record<
  string,
  { topic: string; anchor?: string }
> = {
  avatar: { topic: 'avatar' },
  model: { topic: 'scene', anchor: 'nodes' },
  light: { topic: 'lighting' },
  camera: { topic: 'camera' },
  group: { topic: 'scene', anchor: 'hierarchy' },
  particle: { topic: 'particles' },
  billboard: { topic: 'props', anchor: 'image' },
  video: { topic: 'props', anchor: 'video' },
  audio: { topic: 'props', anchor: 'audio' },
  feed: { topic: 'props', anchor: 'feed' },
  text_troika: { topic: 'props', anchor: 'text' },
  text_canvas: { topic: 'props', anchor: 'text' },
  live2d: { topic: 'live2d' },
  remote_object: { topic: 'multiplayer' },
};

export function nodeKindHelp(kind: string): { topic: string; anchor?: string } {
  return NODE_KIND_HELP[kind] ?? { topic: 'scene', anchor: 'nodes' };
}
