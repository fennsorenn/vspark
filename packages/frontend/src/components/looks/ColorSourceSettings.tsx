/**
 * The colour source settings (colour-sources plan step 4): in the Looks dock,
 * which element's picture the project's theme colours follow, and how
 * (scheme); in an element's properties, whether it follows the project,
 * keeps the theme's colours, or follows its own picture.
 */
import { useTranslation } from 'react-i18next';
import { useCollection } from '@vspark/mesh-react';
import {
  COLOR_SCHEMES,
  elementColoursOf,
  type ColorScheme,
  type ColourFollow,
  type ElementColours,
  type LookSettingsDoc,
} from '@vspark/shared/looks';
import type { ComposeLayerRecord } from '../../api/client';
import { HelpButton } from '../../help/HelpButton';
import { useComposeLayers, useComposeScenes } from '../../mesh/compose';
import { hasPicture, useLookSettings } from './pictureColors';
import { label, row, sectionHeader } from '../editor/composePropStyles';

const select = {
  background: '#1e1e1e',
  border: '1px solid #444',
  color: '#ddd',
  borderRadius: 3,
  padding: '2px 4px',
  fontSize: 12,
  minWidth: 0,
  flex: 1,
} as const;

function SchemeSelect({
  value,
  className,
  onChange,
}: {
  value: ColorScheme;
  className: string;
  onChange: (s: ColorScheme) => void;
}) {
  const { t } = useTranslation('looks');
  return (
    <select
      className={className}
      value={value}
      title={t(`colorSource.schemeTip.${value}`)}
      onChange={(e) => onChange(e.target.value as ColorScheme)}
      style={select}
    >
      {COLOR_SCHEMES.map((s) => (
        <option key={s} value={s}>
          {t(`colorSource.scheme.${s}`)}
        </option>
      ))}
    </select>
  );
}

/** Looks dock: "Theme colours follow: <element> · <scheme>". */
export function ProjectColorSource() {
  const { t } = useTranslation('looks');
  const settings = useLookSettings();
  const col = useCollection<LookSettingsDoc>('look_settings');
  const layers = useComposeLayers();
  const scenes = useComposeScenes();
  const sceneName = new Map(scenes.map((s) => [s.id, s.name]));
  const sources = layers.filter(hasPicture);
  const write = (patch: Partial<LookSettingsDoc>) => {
    if (!settings.projectId) return;
    const next = { ...settings, ...patch };
    col.set(next.id, '', next);
  };
  const missing =
    settings.colourSource &&
    !sources.some((l) => l.id === settings.colourSource);
  return (
    <div
      className="vs-looks-colour-source"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 4,
        padding: '6px 8px',
        background: '#1a1a1a',
        border: '1px solid #2c2c2c',
        borderRadius: 4,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <span style={{ color: '#aaa', flexShrink: 0 }}>
          {t('colorSource.follow')}
        </span>
        <select
          className="vs-looks-colour-source-element"
          value={settings.colourSource ?? ''}
          onChange={(e) => write({ colourSource: e.target.value || null })}
          style={select}
        >
          <option value="">{t('colorSource.none')}</option>
          {missing && (
            <option value={settings.colourSource!}>
              {t('colorSource.missing')}
            </option>
          )}
          {sources.map((l) => (
            <option key={l.id} value={l.id}>
              {sceneOf(l, layers, sceneName)
                ? `${l.name} (${sceneOf(l, layers, sceneName)})`
                : l.name}
            </option>
          ))}
        </select>
        <HelpButton
          topic="looks"
          anchor="colour-sources"
          tip={t('colorSource.help')}
        />
      </div>
      {settings.colourSource && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ color: '#aaa', flexShrink: 0 }}>
            {t('colorSource.schemeLabel')}
          </span>
          <SchemeSelect
            className="vs-looks-colour-source-scheme"
            value={settings.colourScheme}
            onChange={(s) => write({ colourScheme: s })}
          />
        </div>
      )}
      {!sources.length && (
        <div style={{ color: '#777', fontSize: 11 }}>
          {t('colorSource.noSources')}
        </div>
      )}
    </div>
  );
}

/** The compose scene a layer sits in (its name), for telling sources apart. */
function sceneOf(
  layer: ComposeLayerRecord,
  layers: readonly ComposeLayerRecord[],
  sceneName: Map<string, string>
): string | undefined {
  const byId = new Map(layers.map((l) => [l.id, l]));
  let p = layer.parentId;
  for (let i = 0; p && i < 64; i++) {
    const name = sceneName.get(p);
    if (name !== undefined) return name;
    p = byId.get(p)?.parentId ?? null;
  }
  return undefined;
}

/** An element's Colours in its properties. */
export function ElementColorsSection({
  layer,
  commit,
}: {
  layer: ComposeLayerRecord;
  commit: (c: ElementColours) => void;
}) {
  const { t } = useTranslation('compose');
  const c = elementColoursOf(layer.config);
  const own = hasPicture(layer);
  const options: ColourFollow[] = own
    ? ['project', 'theme', 'own']
    : ['project', 'theme'];
  return (
    <>
      <div style={{ ...sectionHeader, display: 'flex', alignItems: 'center' }}>
        <span style={{ flex: 1 }}>{t('properties.sectionColours')}</span>
        <HelpButton
          topic="looks"
          anchor="colour-sources"
          tip={t('help.colours')}
        />
      </div>
      <div style={row}>
        <span style={label}>{t('properties.coloursFollow')}</span>
        <select
          className="vs-layer-colours-follow"
          value={c.follow}
          onChange={(e) =>
            commit({ ...c, follow: e.target.value as ColourFollow })
          }
          style={select}
        >
          {options.map((o) => (
            <option key={o} value={o}>
              {t(`properties.coloursFollowOption.${o}`)}
            </option>
          ))}
        </select>
      </div>
      {c.follow === 'own' && (
        <div style={row}>
          <span style={label}>{t('properties.coloursScheme')}</span>
          <SchemeSelect
            className="vs-layer-colours-scheme"
            value={c.scheme}
            onChange={(s) => commit({ ...c, scheme: s })}
          />
        </div>
      )}
    </>
  );
}
