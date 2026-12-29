/**
 * A colour set in the look editor (colour sets plan, user decisions
 * 2026-12-21). Explicit: its colours, one by one. Harmonic: a picker in the
 * manner of Paletton — a harmony, a base hue and spread on a colour wheel,
 * intensity presets and a lightness / strength slider per part — with an
 * optional source (the element's picture) that then turns the wheel by
 * itself; while it has no picture the set's fallback is used.
 */
import { useMemo, useSyncExternalStore, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import {
  COLOURS_FALLBACK,
  COLOUR_ROLES,
  COLOUR_SET_MODES,
  ELEMENT_PICTURE,
  isDynamicSet,
  HARMONIES,
  INTENSITIES,
  colourSetColours,
  colourSetSettingDecls,
  colourSetSettings,
  harmonyHasSpread,
  harmonyHues,
  intensityLevels,
  isColourSetSetting,
  resolveThemeVars,
  themeColourSetId,
  type ColourRole,
  type ColourSetSettings,
  type Look,
  type VarDecls,
  type VarValue,
} from '@vspark/shared/looks';
import {
  PICTURE_SOURCES,
  onPictureSourcesChange,
  pictureSourcesSnapshot,
} from '@vspark/shared/composites';
import { HelpButton } from '../../help/HelpButton';
import { previewLookField, setLookField, useThemes } from '../../mesh/looks';
import { LookVarsEditor } from './LookVarsEditor';
import { LookChooser } from './LookChooser';
import {
  SET_INHERITED,
  useColourSetItems,
  useInheritedItem,
  useNewColourSetAction,
} from './ColourSetSection';

const btn: CSSProperties = {
  background: '#2a2a2a',
  border: '1px solid #444',
  color: '#ccc',
  borderRadius: 3,
  padding: '2px 8px',
  fontSize: 12,
  cursor: 'pointer',
};
const on: CSSProperties = { ...btn, background: '#1a3a5a', color: '#9cf' };
const row: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  marginBottom: 6,
};
const lbl: CSSProperties = { width: 86, flexShrink: 0, color: '#aaa' };
const modeButtons: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: 4,
  flex: 1,
  minWidth: 0,
};
const sel: CSSProperties = {
  background: '#1e1e1e',
  border: '1px solid #444',
  color: '#ddd',
  borderRadius: 3,
  padding: '2px 4px',
  fontSize: 12,
  minWidth: 0,
  flex: 1,
};
const section: CSSProperties = {
  fontSize: 11,
  fontWeight: 600,
  color: '#8a9',
  margin: '12px 0 6px',
};

/** The keys a palette shows, in order. */
export const PALETTE = [
  'backdrop',
  'surface',
  'frame',
  'line',
  'text',
  'accent',
  'accent-2',
  'accent-3',
];

/** A row of swatches. */
export function Palette({
  colours,
  size = 18,
}: {
  colours: Record<string, string>;
  size?: number;
}) {
  return (
    <div style={{ display: 'flex', gap: 3, flexWrap: 'wrap' }}>
      {PALETTE.map((k) => (
        <span
          key={k}
          title={k}
          style={{
            width: size,
            height: size,
            borderRadius: 3,
            border: '1px solid #0006',
            background: colours[k] ?? 'transparent',
          }}
        />
      ))}
    </div>
  );
}

/** The base hue and the harmony's other hues on a colour wheel. */
function HueWheel({
  s,
  onHue,
}: {
  s: ColourSetSettings;
  onHue?: (h: number) => void;
}) {
  const hues = harmonyHues(s.harmony, s.hue, s.spread);
  const R = 56;
  const at = (h: number, r: number) => {
    // OKLCH hues roughly on a CSS hsl wheel; 0° at the top.
    const a = ((h - 90) * Math.PI) / 180;
    return { x: R + r * Math.cos(a), y: R + r * Math.sin(a) };
  };
  return (
    <div
      className="vs-colour-set-wheel"
      onClick={(e) => {
        if (!onHue) return;
        const b = e.currentTarget.getBoundingClientRect();
        const dx = e.clientX - b.left - R;
        const dy = e.clientY - b.top - R;
        onHue(Math.round(((Math.atan2(dy, dx) * 180) / Math.PI + 450) % 360));
      }}
      style={{
        position: 'relative',
        width: 2 * R,
        height: 2 * R,
        borderRadius: '50%',
        flexShrink: 0,
        cursor: onHue ? 'crosshair' : 'default',
        background:
          'radial-gradient(circle, #1a1a1a 0 38%, transparent 39%), conic-gradient(in oklch longer hue, oklch(0.7 0.15 0), oklch(0.7 0.15 360))',
      }}
    >
      {hues.map((h, i) => {
        const p = at(h, R - 9);
        return (
          <span
            key={i}
            style={{
              position: 'absolute',
              left: p.x - (i ? 5 : 7),
              top: p.y - (i ? 5 : 7),
              width: i ? 10 : 14,
              height: i ? 10 : 14,
              borderRadius: '50%',
              border: '2px solid #fff',
              boxShadow: '0 0 2px #000',
              background: `oklch(0.7 0.15 ${h})`,
              boxSizing: 'border-box',
            }}
          />
        );
      })}
    </div>
  );
}

function Slider({
  className,
  value,
  min,
  max,
  step,
  onChange,
  onCommit,
}: {
  className: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  onCommit: (v: number) => void;
}) {
  return (
    <input
      type="range"
      className={className}
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      onPointerUp={(e) =>
        onCommit(Number((e.target as HTMLInputElement).value))
      }
      onKeyUp={(e) => onCommit(Number((e.target as HTMLInputElement).value))}
      style={{ flex: 1, minWidth: 0 }}
    />
  );
}

export function ColourSetEditor({ look }: { look: Look }) {
  const { t } = useTranslation('looks');
  const s = colourSetSettings(look.vars);
  const decls = useMemo(() => colourSetSettingDecls(), []);
  /** Writes a setting (its declaration first, when the set lacks it). */
  const write = (key: string, v: VarValue, preview = false) => {
    if (!look.vars[key]) {
      if (preview) return;
      setLookField(look.id, `vars.${key}`, { ...decls[key]!, default: v });
      return;
    }
    (preview ? previewLookField : setLookField)(
      look.id,
      `vars.${key}.default`,
      v
    );
  };
  const colours = useMemo(
    () =>
      colourSetColours(look, undefined, null, { asStatic: true })?.colours ??
      {},
    [look]
  );
  const fallbackItems = useColourSetItems(look.id);
  const themes = useThemes();
  const inheritedItem = useInheritedItem();
  const newSet = useNewColourSetAction();
  const dark = s.levels.background.light < 0.5;
  const applyPreset = (preset: (typeof INTENSITIES)[number], d = dark) => {
    const lv = intensityLevels(preset, d);
    for (const r of COLOUR_ROLES) {
      write(`${r}-light`, lv[r].light);
      write(`${r}-strength`, lv[r].strength);
    }
  };
  // The explicit colours as editor rows (slots the set leaves out show their
  // default formula).
  const colourRows = useMemo(() => {
    const vars: VarDecls = {};
    for (const [k, d] of Object.entries(look.vars ?? {}))
      if (d && d.type === 'color' && !isColourSetSetting(k)) vars[k] = d;
    return resolveThemeVars({
      id: look.id,
      projectId: '',
      name: look.name,
      sourceId: '',
      version: '',
      order: '',
      own: false,
      vars,
      defaults: {},
    });
  }, [look]);
  const dynamic = isDynamicSet(s);
  const setMode = (m: string) => {
    // A set from before the dynamic mode: its source becomes a plain value.
    if (look.vars.source?.type === 'enum')
      setLookField(look.id, 'vars.source', {
        ...decls.source!,
        default: s.source,
      });
    write('mode', m);
  };
  return (
    <div className="vs-colour-set-editor">
      <div style={{ ...row, marginTop: 8 }}>
        <Palette colours={colours} size={22} />
      </div>
      <div style={row}>
        <span style={lbl}>{t('colourSet.mode')}</span>
        {/* The buttons wrap onto a second line in the narrow panel rather
            than widening it. */}
        <div style={modeButtons}>
          {COLOUR_SET_MODES.map((m) => (
            <button
              key={m}
              type="button"
              className={`vs-colour-set-mode vs-colour-set-mode-${m}`}
              title={t(`colourSet.modeTips.${m}`)}
              onClick={() => setMode(m)}
              style={{ ...(s.mode === m ? on : btn), whiteSpace: 'nowrap' }}
            >
              {t(`colourSet.modes.${m}`)}
            </button>
          ))}
          <HelpButton
            topic="looks"
            anchor="colour-sets"
            tip={t('colourSet.help')}
          />
        </div>
      </div>

      {s.mode === 'explicit' ? (
        <LookVarsEditor
          resolved={colourRows}
          level="theme"
          onSet={(k, v) =>
            look.vars[k]
              ? setLookField(look.id, `vars.${k}.default`, v)
              : setLookField(look.id, `vars.${k}`, {
                  type: 'color',
                  alpha: true,
                  group: 'colours',
                  default: v,
                })
          }
          onReset={(k) => setLookField(look.id, `vars.${k}`, null)}
          onPreview={(k, v) =>
            look.vars[k] && previewLookField(look.id, `vars.${k}.default`, v)
          }
        />
      ) : (
        <>
          {dynamic && (
            <div style={row}>
              <span style={lbl}>{t('colourSet.source')}</span>
              <SourceSelect
                value={s.source}
                onChange={(v) => write('source', v)}
              />
            </div>
          )}
          {dynamic && (
            <div style={row}>
              <span style={lbl} title={t('colourSet.fallbackTip')}>
                {t('colourSet.fallback')}
              </span>
              <LookChooser
                className="vs-colour-set-fallback"
                title={t('colourSet.fallback')}
                value={s.fallback || SET_INHERITED}
                sets
                items={[
                  inheritedItem({
                    key: SET_INHERITED,
                    label: t('colourSet.themeFallback'),
                    hint: t('colourSet.fallbackTip'),
                    resolvesTo: themeColourSetId(
                      themes,
                      COLOURS_FALLBACK,
                      look.themeId
                    ),
                  }),
                  ...fallbackItems,
                ]}
                actions={[
                  newSet({
                    themeId: look.themeId,
                    assign: (id) => write('fallback', id),
                  }),
                ]}
                onPick={(k) => write('fallback', k === SET_INHERITED ? '' : k)}
              />
            </div>
          )}
          <div style={row}>
            <span style={lbl}>{t('colourSet.harmony')}</span>
            <select
              className="vs-colour-set-harmony"
              value={s.harmony}
              onChange={(e) => write('harmony', e.target.value)}
              style={sel}
            >
              {HARMONIES.map((h) => (
                <option key={h} value={h}>
                  {t(`colourSet.harmonies.${h}`)}
                </option>
              ))}
            </select>
          </div>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            <HueWheel
              s={s}
              onHue={dynamic ? undefined : (h) => write('hue', h)}
            />
            <div style={{ flex: 1, minWidth: 0 }}>
              {dynamic ? (
                <div style={{ color: '#888' }}>{t('colourSet.autoHint')}</div>
              ) : (
                <>
                  <div style={row}>
                    <span style={{ ...lbl, width: 52 }}>
                      {t('colourSet.hue')}
                    </span>
                    <Slider
                      className="vs-colour-set-hue"
                      value={s.hue}
                      min={0}
                      max={360}
                      step={1}
                      onChange={(v) => write('hue', v, true)}
                      onCommit={(v) => write('hue', v)}
                    />
                  </div>
                  {harmonyHasSpread(s.harmony) && (
                    <div style={row}>
                      <span style={{ ...lbl, width: 52 }}>
                        {t('colourSet.spread')}
                      </span>
                      <Slider
                        className="vs-colour-set-spread"
                        value={s.spread}
                        min={10}
                        max={90}
                        step={1}
                        onChange={(v) => write('spread', v, true)}
                        onCommit={(v) => write('spread', v)}
                      />
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          <div style={section}>{t('colourSet.levels')}</div>
          <div style={{ ...row, flexWrap: 'wrap' }}>
            {INTENSITIES.map((i) => (
              <button
                key={i}
                type="button"
                className={`vs-colour-set-preset vs-colour-set-preset-${i}`}
                title={t(`colourSet.intensityTips.${i}`)}
                onClick={() => applyPreset(i)}
                style={btn}
              >
                {t(`colourSet.intensities.${i}`)}
              </button>
            ))}
            <button
              type="button"
              className="vs-colour-set-dark"
              onClick={() => applyPreset('balanced', !dark)}
              style={btn}
            >
              {dark ? t('colourSet.toLight') : t('colourSet.toDark')}
            </button>
          </div>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '78px 1fr 1fr',
              gap: '4px 8px',
              alignItems: 'center',
            }}
          >
            <span />
            <span style={{ color: '#777', fontSize: 11 }}>
              {t('colourSet.light')}
            </span>
            <span style={{ color: '#777', fontSize: 11 }}>
              {t('colourSet.strength')}
            </span>
            {COLOUR_ROLES.map((r: ColourRole) => (
              <RoleRow key={r} role={r} s={s} write={write} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/** A dynamic set's source: the element's picture, or a plugin's picture
 *  source (one whose plugin is gone stays listed, marked). */
function SourceSelect({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  const { t } = useTranslation('looks');
  useSyncExternalStore(onPictureSourcesChange, pictureSourcesSnapshot);
  const sources = Object.values(PICTURE_SOURCES);
  const known = value === ELEMENT_PICTURE || !!PICTURE_SOURCES[value];
  return (
    <select
      className="vs-colour-set-source"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      style={sel}
    >
      <option value={ELEMENT_PICTURE}>{t('colourSet.sources.picture')}</option>
      {sources.map((d) => (
        <option key={d.id} value={d.id}>
          {t(`plugin-${d.plugin}:${d.name}`, { defaultValue: d.id })}
        </option>
      ))}
      {!known && (
        <option value={value}>
          {t('colourSet.sources.missing', { id: value })}
        </option>
      )}
    </select>
  );
}

function RoleRow({
  role,
  s,
  write,
}: {
  role: ColourRole;
  s: ColourSetSettings;
  write: (key: string, v: VarValue, preview?: boolean) => void;
}) {
  const { t } = useTranslation('looks');
  const lv = s.levels[role];
  return (
    <>
      <span style={{ color: '#aaa' }}>{t(`colourSet.roles.${role}`)}</span>
      <Slider
        className={`vs-colour-set-light vs-colour-set-light-${role}`}
        value={lv.light}
        min={0}
        max={1}
        step={0.01}
        onChange={(v) => write(`${role}-light`, v, true)}
        onCommit={(v) => write(`${role}-light`, v)}
      />
      <Slider
        className={`vs-colour-set-strength vs-colour-set-strength-${role}`}
        value={lv.strength}
        min={0}
        max={0.3}
        step={0.005}
        onChange={(v) => write(`${role}-strength`, v, true)}
        onCommit={(v) => write(`${role}-strength`, v)}
      />
    </>
  );
}
