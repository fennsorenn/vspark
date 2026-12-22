/**
 * Editor clipboard.
 *
 * Single slot, mirrored in two places:
 *  - OS clipboard via navigator.clipboard — survives reloads and crosses
 *    windows / tabs. Read asynchronously on paste; written eagerly on copy.
 *  - In-memory Zustand slice (`clipboardPayload`) — synchronous read used by
 *    context menus to decide which Paste items to render without an
 *    async-permission round-trip on every right-click.
 *
 * Both surfaces hold a discriminated `ClipboardPayload` union plus a wrapper
 * tag so foreign clipboard contents are ignored cleanly.
 *
 * Several copied items of one kind (multi-select step 9: graphs, behaviors,
 * effects) travel as `{ kind: 'many', items }`; paste sites read either form
 * through `clipboardItems`.
 *
 * A bare preset JSON (`vspark.preset.v1` / `v2`, e.g. text copied by an
 * older version or from a preset file) is read as a `scene-node` /
 * `compose-layer` item, so every preset paste accepts it.
 */
import type {
  GraphDescriptor,
  GraphNodeDescriptor,
  GraphEdgeDescriptor,
} from '@vspark/shared/signal';
import type { PresetPayloadInput } from '@vspark/shared/schema';
import type {
  CameraEffectRecord,
  BehaviorRecord,
  TrackClipRecord,
} from './api/client';

export type OwnerKind = 'project' | 'scene_node' | 'compose_layer';

export type ClipboardPayload =
  | {
      kind: 'graph-nodes';
      nodes: GraphNodeDescriptor[];
      edges: GraphEdgeDescriptor[];
    }
  | {
      kind: 'graph';
      name: string;
      descriptor: GraphDescriptor;
      sourceOwnerKind: OwnerKind;
    }
  | { kind: 'scene-node'; preset: PresetPayloadInput }
  | { kind: 'compose-layer'; preset: PresetPayloadInput }
  | {
      kind: 'camera-effect';
      effect: Omit<CameraEffectRecord, 'id' | 'nodeId'>;
    }
  | {
      kind: 'node-component';
      component: Omit<BehaviorRecord, 'id' | 'nodeId'>;
    }
  | {
      kind: 'track-clip';
      /** Snapshot of the source clip's top-level fields + lanes + keyframes.
       *  Ids inside (lane.id, kf.id, lane.clipId) are NOT carried — paste
       *  re-mints them. lane.targetId is preserved so the paste-side can
       *  rewrite it conditionally (see ClipsSection.handlePasteClip). */
      clip: Omit<TrackClipRecord, 'id' | 'ownerNodeId' | 'ownerLayerId'>;
      /** Owner id at the time of copy. Used by paste to decide which lane
       *  targets to retarget to the destination owner. */
      sourceOwnerId: string;
      sourceOwnerKind: 'scene_node' | 'compose_layer';
    };

/** What the clipboard holds: one item, or several items of one kind. */
export type ClipboardContent =
  | ClipboardPayload
  | { kind: 'many'; items: ClipboardPayload[] };

export type ClipboardKind = ClipboardPayload['kind'];

/** The items of `kind` on the clipboard — one, several, or none. */
export function clipboardItems<K extends ClipboardKind>(
  p: ClipboardContent | null | undefined,
  kind: K
): Extract<ClipboardPayload, { kind: K }>[] {
  if (!p) return [];
  const all = p.kind === 'many' ? p.items : [p];
  return all.filter(
    (x): x is Extract<ClipboardPayload, { kind: K }> => x.kind === kind
  );
}

/** One item as it is, several as a `many` entry. */
export function clipboardOf(items: ClipboardPayload[]): ClipboardContent {
  return items.length === 1 ? items[0]! : { kind: 'many', items };
}

/** A copied preset as a clipboard item: `compose-layer` for a compose-layer
 *  preset, `scene-node` otherwise. */
export function presetClipboardItem(preset: unknown): ClipboardPayload {
  const p = preset as PresetPayloadInput;
  return p.rootKind === 'compose_layer'
    ? { kind: 'compose-layer', preset: p }
    : { kind: 'scene-node', preset: p };
}

/** The first preset (scene node or compose layer) on the clipboard, or null. */
export function clipboardPreset(
  p: ClipboardContent | null | undefined
): PresetPayloadInput | null {
  if (!p) return null;
  const all = p.kind === 'many' ? p.items : [p];
  for (const x of all) {
    if (x.kind === 'scene-node' || x.kind === 'compose-layer') return x.preset;
  }
  return null;
}

/** Preset payload formats a paste accepts. */
export const PRESET_FORMATS = ['vspark.preset.v1', 'vspark.preset.v2'];

const WRAPPER_TAG = 'vspark.clipboard.v1';

interface Wrapper {
  vspark: typeof WRAPPER_TAG;
  payload: ClipboardContent;
}

/** Serialise a payload and best-effort write to the OS clipboard.
 *  Returns the JSON so the caller can also stash it in memory.
 *  OS-clipboard failures are non-fatal: the in-memory mirror still works. */
export async function writeClipboard(
  payload: ClipboardContent
): Promise<string> {
  const wrapper: Wrapper = { vspark: WRAPPER_TAG, payload };
  const json = JSON.stringify(wrapper);
  try {
    await navigator.clipboard.writeText(json);
    lastOsWriteFailed = false;
  } catch {
    /* Permission denied / unsupported — in-memory mirror is the fallback. */
    lastOsWriteFailed = true;
  }
  return json;
}

/** Whether the last `writeClipboard` could not reach the OS clipboard (the
 *  OS clipboard then holds something older than the in-memory slot). */
let lastOsWriteFailed = false;

/** Read + parse the OS clipboard. Returns null when the clipboard is empty,
 *  unreadable, or holds something that isn't a vspark payload. */
export async function readClipboard(): Promise<ClipboardContent | null> {
  try {
    const text = await navigator.clipboard.readText();
    return parseClipboardJson(text);
  } catch {
    return null;
  }
}

/** Convenience: write to OS clipboard AND mirror into the Zustand slice.
 *  Returns the parsed payload echoed back. Callers can ignore the return
 *  value; it's there to make optimistic UI ("you copied 3 nodes") trivial. */
export async function copyToClipboard(
  payload: ClipboardContent,
  setMemoryClipboard: (p: ClipboardContent | null) => void
): Promise<ClipboardContent> {
  await writeClipboard(payload);
  setMemoryClipboard(payload);
  return payload;
}

/** Convenience: prefer the in-memory mirror (synchronous, always current)
 *  but fall back to an async OS-clipboard read so paste works across page
 *  reloads. Returns null when neither has anything usable. */
export async function pasteFromClipboard(
  memoryClipboard: ClipboardContent | null
): Promise<ClipboardContent | null> {
  if (memoryClipboard) return memoryClipboard;
  return readClipboard();
}

/** Paste that prefers the OS clipboard: what was copied last anywhere — this
 *  tab, another tab or window, or a preset file's text — wins over this tab's
 *  in-memory slot. The slot is used only when the OS clipboard can't be read
 *  or the last copy here could not be written to it. Returns null when the
 *  OS clipboard holds something that isn't a vspark payload. */
export async function pasteLatestFromClipboard(
  memoryClipboard: ClipboardContent | null
): Promise<ClipboardContent | null> {
  if (lastOsWriteFailed) return memoryClipboard;
  let text: string;
  try {
    text = await navigator.clipboard.readText();
  } catch {
    return memoryClipboard;
  }
  return parseClipboardJson(text);
}

/** Class on elements whose own keydown handler does Cmd/Ctrl+C / V (the
 *  signal-graph canvas); the editor-wide shortcut leaves keys inside them
 *  alone. */
export const OWN_CLIPBOARD_KEYS_CLASS = 'vspark-own-clipboard-keys';

/** True when `target` is inside an element with its own Cmd/Ctrl+C / V. */
export function hasOwnClipboardKeys(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest(`.${OWN_CLIPBOARD_KEYS_CLASS}`) !== null
  );
}

/** Parse the OS-clipboard text. Accepts the wrapped form and a bare preset
 *  JSON (read as a `scene-node` / `compose-layer` item). Exposed for
 *  testing / fallbacks. */
export function parseClipboardJson(text: string): ClipboardContent | null {
  if (!text) return null;
  try {
    const obj = JSON.parse(text) as Partial<Wrapper> & { format?: unknown };
    if (
      obj &&
      typeof obj === 'object' &&
      typeof obj.format === 'string' &&
      PRESET_FORMATS.includes(obj.format)
    )
      return presetClipboardItem(obj);
    if (obj?.vspark !== WRAPPER_TAG) return null;
    const p = obj.payload as ClipboardContent | undefined;
    if (!p || typeof p !== 'object' || !('kind' in p)) return null;
    return p;
  } catch {
    return null;
  }
}
