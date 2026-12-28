/**
 * A text layer's look (themes plan phase 7): none (drawn as before looks), a
 * text look with its values, or its own code. The layer's own font, colour
 * and weight fields are its values of the look's `font`, `color` and
 * `weight` (`TEXT_FIELD_VARS`), so writes to those go to the fields.
 */
import { useTranslation } from 'react-i18next';
import {
  TEXT_FIELD_VARS,
  textLookPath,
  textLookRef,
  type Look,
  type LookRef,
} from '@vspark/shared/looks';
import type { ComposeLayerRecord } from '../../store/editorStore';
import { HelpButton } from '../../help/HelpButton';
import { LookSection } from '../looks/LookSection';
import { useLooks } from '../../mesh/looks';
import { saveAsLook } from '../../mesh/lookActions';
import { previewLayerPath } from '../../mesh/layerWrites';
import { commitLayerPath } from '../../mesh/multiEdit';
import { meshBatch } from '../../mesh/peer';
import { pickedLook } from './composeFrame';
import { sectionHeader } from './composePropStyles';

type TextLayerLike = Pick<ComposeLayerRecord, 'id' | 'config'>;

const str = (v: unknown) => (typeof v === 'string' ? v : '');

/** The layer's own code (Custom). */
export function textOwnCode(layer: TextLayerLike) {
  return { template: str(layer.config.template), css: str(layer.config.css) };
}

/** Switch a text layer to look `id` (null: Custom). Its own font, colour
 *  and weight stay its values. */
export function pickTextLook(
  layer: TextLayerLike,
  id: string | null,
  looks: readonly Look[]
): void {
  const raw = layer.config.look;
  const cur = raw && typeof raw === 'object' ? (raw as LookRef) : undefined;
  const r = pickedLook(cur, textOwnCode(layer), id, looks);
  meshBatch(() => {
    commitLayerPath(layer.id, 'config.look', r.ref);
    if (r.template !== undefined) {
      commitLayerPath(layer.id, 'config.template', r.template);
      commitLayerPath(layer.id, 'config.css', r.css ?? '');
    }
  });
}

export function writeTextLook(
  layer: TextLayerLike,
  path: string,
  value: unknown
): void {
  commitLayerPath(layer.id, `config.${textLookPath(path)}`, value);
}

export function previewTextLook(
  layer: TextLayerLike,
  path: string,
  value: unknown
): void {
  previewLayerPath(layer.id, `config.${textLookPath(path)}`, value);
}

export function TextLookSection({ layer }: { layer: ComposeLayerRecord }) {
  const { t } = useTranslation('compose');
  const { t: tl } = useTranslation('looks');
  const looks = useLooks();
  const ref = textLookRef(layer.config);
  const own = textOwnCode(layer);
  return (
    <>
      <div style={{ ...sectionHeader, display: 'flex', alignItems: 'center' }}>
        <span style={{ flex: 1 }}>{t('properties.sectionTextLook')}</span>
        <HelpButton
          topic="compose"
          anchor="text-looks"
          tip={t('help.textLook')}
        />
      </div>
      <LookSection
        kind="text"
        lookRef={ref}
        own={own}
        name={layer.name}
        vsPrefix="vs-text"
        origin={{ kind: 'compose_layer', id: layer.id }}
        onPick={(id) => pickTextLook(layer, id, looks)}
        onNone={() => commitLayerPath(layer.id, 'config.look', null)}
        onWrite={(path, v) => writeTextLook(layer, path, v)}
        onPreview={(path, v) => previewTextLook(layer, path, v)}
        onSaveAsLook={async () => {
          const id = await saveAsLook({
            kind: 'text',
            name: layer.name,
            ref,
            own,
            ownThemeName: tl('dock.ownThemeName'),
          });
          // The values went into the look.
          meshBatch(() => {
            commitLayerPath(layer.id, 'config.look', { id, vars: {} });
            for (const field of Object.values(TEXT_FIELD_VARS))
              commitLayerPath(layer.id, `config.${field}`, null);
          });
        }}
      />
    </>
  );
}
