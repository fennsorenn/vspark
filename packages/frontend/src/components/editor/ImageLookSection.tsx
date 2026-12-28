/**
 * An image layer's look: none (the image as before looks), an image look with
 * its values, or its own code. The look gets the image as `--image`, so the
 * built-in Mask look fills the image's shape with a (theme) colour.
 */
import { useTranslation } from 'react-i18next';
import { imageLookRef, type Look, type LookRef } from '@vspark/shared/looks';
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

type ImageLayerLike = Pick<ComposeLayerRecord, 'id' | 'config'>;

const str = (v: unknown) => (typeof v === 'string' ? v : '');

/** The layer's own code (Custom). */
export function imageOwnCode(layer: ImageLayerLike) {
  return { template: str(layer.config.template), css: str(layer.config.css) };
}

/** Switch an image layer to look `id` (null: Custom). */
export function pickImageLook(
  layer: ImageLayerLike,
  id: string | null,
  looks: readonly Look[]
): void {
  const raw = layer.config.look;
  const cur = raw && typeof raw === 'object' ? (raw as LookRef) : undefined;
  const r = pickedLook(cur, imageOwnCode(layer), id, looks);
  meshBatch(() => {
    commitLayerPath(layer.id, 'config.look', r.ref);
    if (r.template !== undefined) {
      commitLayerPath(layer.id, 'config.template', r.template);
      commitLayerPath(layer.id, 'config.css', r.css ?? '');
    }
  });
}

export function ImageLookSection({ layer }: { layer: ComposeLayerRecord }) {
  const { t } = useTranslation('compose');
  const { t: tl } = useTranslation('looks');
  const looks = useLooks();
  const ref = imageLookRef(layer.config);
  const own = imageOwnCode(layer);
  return (
    <>
      <div style={{ ...sectionHeader, display: 'flex', alignItems: 'center' }}>
        <span style={{ flex: 1 }}>{t('properties.sectionImageLook')}</span>
        <HelpButton
          topic="compose"
          anchor="image-looks"
          tip={t('help.imageLook')}
        />
      </div>
      <LookSection
        kind="image"
        lookRef={ref}
        own={own}
        name={layer.name}
        vsPrefix="vs-image"
        origin={{ kind: 'compose_layer', id: layer.id }}
        onPick={(id) => pickImageLook(layer, id, looks)}
        onNone={() => commitLayerPath(layer.id, 'config.look', null)}
        onWrite={(path, v) => commitLayerPath(layer.id, `config.${path}`, v)}
        onPreview={(path, v) => previewLayerPath(layer.id, `config.${path}`, v)}
        onSaveAsLook={async () => {
          const id = await saveAsLook({
            kind: 'image',
            name: layer.name,
            ref,
            own,
            ownThemeName: tl('dock.ownThemeName'),
          });
          // The values went into the look.
          commitLayerPath(layer.id, 'config.look', { id, vars: {} });
        }}
      />
    </>
  );
}
