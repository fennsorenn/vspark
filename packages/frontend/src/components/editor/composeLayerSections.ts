/** The Clips and Logic sections of a compose layer's Properties
 *  (ComposeLayerProperties), and the compose tree's links to them. */

export type LayerSection = 'clips' | 'logic';

/** Class of each section's wrapper in the Properties panel. */
export const LAYER_SECTION_CLASS: Record<LayerSection, string> = {
  clips: 'compose-layer-clips',
  logic: 'compose-layer-logic',
};

/** Scroll the Properties panel to the selected layer's Clips or Logic
 *  section. Runs on the next frame, so a panel that is still switching to
 *  the layer has rendered it first. */
export function scrollToLayerSection(section: LayerSection): void {
  requestAnimationFrame(() => {
    const el = document.querySelector<HTMLElement>(
      `.${LAYER_SECTION_CLASS[section]}`
    );
    el?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
  });
}
