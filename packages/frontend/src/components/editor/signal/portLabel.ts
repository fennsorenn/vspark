/**
 * Plain names for port and setting ids on the logic canvas, until real labels
 * exist (plan ux-layout-b-bundles B17): the id humanized — `minRank` →
 * "Min rank", `scene_entity` → "Scene entity". The raw id stays reachable as
 * the element's tooltip wherever a label is shown.
 */
export function humanizeId(id: string): string {
  const words = id
    .replace(/[_\-.]+/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return id;
  const text = words
    .map((w) => (w.length > 1 && /^[A-Z0-9]+$/.test(w) ? w : w.toLowerCase()))
    .join(' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}
