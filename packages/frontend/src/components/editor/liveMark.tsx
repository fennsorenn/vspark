/**
 * "Live" marker: a field's value set while running (a graph's Set Object /
 * Set Layer Property, a spawned copy), shown under the field. The field
 * itself keeps showing — and editing — the saved value, which is used again
 * when the live one goes away.
 *
 * Reads the runtime overrides by their param path (`position.x`,
 * `light.color`, …; packages/shared/src/paramPaths.ts). When live values
 * become layers over document paths (dev-notes/plans/runtime-value-layers.md)
 * this reads the layer instead; the fields name their paths the same way.
 */
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useCollection, useMeshSelector } from '@vspark/mesh-react';
import { HelpButton } from '../../help/HelpButton';

type Kind = 'scene_node' | 'compose_layer';
interface OverrideDoc {
  id: string;
  targetKind: Kind;
  targetId: string;
  paramPath: string;
  value: unknown;
}

/** How often a value driven every frame is redrawn here. */
const REFRESH_MS = 250;

/** The override values of `paths` on one entity right now (absent: none). */
function useOverrideValues(
  kind: Kind,
  id: string,
  paths: readonly string[]
): Record<string, unknown> | undefined {
  const key = paths.join('|');
  return useMeshSelector(
    useCollection<OverrideDoc>('runtime_override'),
    { subtree: id },
    (c) => {
      let out: Record<string, unknown> | undefined;
      for (const p of key.split('|')) {
        const d = c.get(`${kind}:${id}:${p}`);
        if (d && d.value !== undefined) (out ??= {})[p] = d.value;
      }
      return out;
    },
    { deps: [kind, id, key] }
  );
}

/** `value`, updated at most every `ms` (the latest one always lands). */
function useThrottled<T>(value: T, ms: number): T {
  const [shown, setShown] = useState(value);
  const last = useRef(0);
  const latest = useRef(value);
  latest.current = value;
  const shownRef = useRef(shown);
  shownRef.current = shown;
  useEffect(() => {
    // Nothing new (the first render): no update to space the next one from.
    if (Object.is(value, shownRef.current)) return;
    const wait = last.current + ms - Date.now();
    if (wait <= 0) {
      last.current = Date.now();
      setShown(value);
      return;
    }
    const t = setTimeout(() => {
      last.current = Date.now();
      setShown(latest.current);
    }, wait);
    return () => clearTimeout(t);
  }, [value, ms]);
  return shown;
}

const isColour = (v: unknown): v is string =>
  typeof v === 'string' && /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(v);

function formatValue(v: unknown, onOff: [string, string]): string {
  if (typeof v === 'number')
    return Number.isInteger(v) ? String(v) : v.toFixed(2);
  if (typeof v === 'boolean') return v ? onOff[0] : onOff[1];
  const s = String(v);
  return s.length > 40 ? `${s.slice(0, 39)}…` : s;
}

/**
 * Shows the live values of `paths` on entity `id`, when any is set. Several
 * paths (a vector's axes) are labelled with `labels`, e.g. "x 1.20 · z 0.50".
 */
export function LiveMark({
  kind,
  id,
  paths,
  labels,
}: {
  kind: Kind;
  id: string;
  paths: readonly string[];
  labels?: readonly string[];
}) {
  const { t } = useTranslation('misc');
  const values = useThrottled(useOverrideValues(kind, id, paths), REFRESH_MS);
  if (!values) return null;
  const onOff: [string, string] = [t('liveMark.on'), t('liveMark.off')];
  const parts = paths
    .map((p, i) => [p, labels?.[i]] as const)
    .filter(([p]) => p in values);
  return (
    <div
      className="vs-live-mark"
      title={t('liveMark.title')}
      style={{
        display: 'flex',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 6,
        fontSize: 10,
        color: '#7ac0a0',
        margin: '2px 0 4px',
      }}
    >
      <span
        style={{
          border: '1px solid #2a5a4a',
          borderRadius: 3,
          padding: '0 4px',
        }}
      >
        {t('liveMark.label')}
      </span>
      {parts.map(([p, label], i) => {
        const v = values[p];
        return (
          <span
            key={p}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
          >
            {i > 0 && <span style={{ color: '#456' }}>·</span>}
            {label && <span style={{ color: '#789' }}>{label}</span>}
            {isColour(v) && (
              <span
                style={{
                  width: 10,
                  height: 10,
                  borderRadius: 2,
                  background: v,
                  border: '1px solid #0006',
                }}
              />
            )}
            <span style={{ fontFamily: 'monospace' }}>
              {formatValue(v, onOff)}
            </span>
          </span>
        );
      })}
      <HelpButton topic="logic" anchor="live-values" size={11} />
    </div>
  );
}
