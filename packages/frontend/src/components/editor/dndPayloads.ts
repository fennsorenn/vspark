/**
 * Drag-and-drop payload types shared by the editor's drag sources and drop
 * targets. Kept free of store and API imports so any drop target can use them;
 * `dnd.ts` re-exports everything here next to its drop handlers.
 */
import type React from 'react';

/** True if the drag carries OS files (an image dropped from the desktop). */
export function isFileDrag(e: React.DragEvent): boolean {
  return Array.from(e.dataTransfer.types).includes('Files');
}

// MIME types used to drag-create entities from the bottom dock onto the scene
// tree / compose tree / viewport. Custom types so they never collide with the
// existing internal scene-tree reparent drag (`text/compose-layer`, etc.).
export const DND_CREATE_NODE = 'application/x-vspark-create-node';
export const DND_CREATE_LAYER = 'application/x-vspark-create-layer';
export const DND_ASSET = 'application/x-vspark-asset';
/** With `DND_ASSET` when files are dragged from the Assets dock: JSON of every
 *  dragged file's id (the selection). Targets that take one file read
 *  `DND_ASSET` (the card under the pointer). */
export const DND_ASSETS = 'application/x-vspark-assets';
/** A preset dragged in the preset library (theme assets plan): JSON of
 *  `PresetSource` (mesh/themeAssets.ts). */
export const DND_PRESET = 'application/x-vspark-preset';
/** A look chip from the Looks dock (payload: the look id); dropped onto an
 *  element it becomes the element's look or frame. */
export const DND_LOOK = 'application/x-vspark-look';

/** The asset tile being dragged, while a drag is in flight. A drop target can
 *  read the payload only on drop, not while hovering — this lets it show what
 *  the drop would do (replace a matching layer vs add) during the hover. */
export const assetDrag: { current: { id: string; kind: string } | null } = {
  current: null,
};
