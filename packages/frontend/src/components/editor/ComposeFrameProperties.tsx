import { type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { ComposeLayerRecord } from '../../store/editorStore';
import { HelpButton } from '../../help/HelpButton';
import { LookSection } from '../looks/LookSection';
import { useLooks } from '../../mesh/looks';
import { saveAsLook } from '../../mesh/lookActions';
import {
  frameLookOf,
  pickFrameLook,
  previewFrame,
  writeFrame,
} from './composeFrame';
import { sectionHeader } from './composePropStyles';

/** Settings of a frame layer: its frame look and the look's values, or its
 *  own code (Custom). */
export function ComposeFrameProperties({
  layer,
  pickButton,
}: {
  layer: ComposeLayerRecord;
  /** The "Pick…" button that opens the image assets in the drawer. */
  pickButton: ReactNode;
}) {
  const { t } = useTranslation('compose');
  const { t: tl } = useTranslation('looks');
  const looks = useLooks();
  const { ref, own } = frameLookOf(layer);
  return (
    <>
      <div style={{ ...sectionHeader, display: 'flex', alignItems: 'center' }}>
        <span style={{ flex: 1 }}>{t('properties.sectionFrame')}</span>
        <HelpButton topic="compose" anchor="frames" tip={t('help.frame')} />
      </div>
      <LookSection
        kind="frame"
        lookRef={ref}
        own={own}
        name={layer.name}
        vsPrefix="vs-frame"
        origin={{ kind: 'compose_layer', id: layer.id }}
        onPick={(id) => pickFrameLook(layer, id, looks)}
        onWrite={(path, v) => writeFrame(layer, path, v)}
        onPreview={(path, v) => previewFrame(layer, path, v)}
        extra={(r) => (r.decl.type === 'image' ? pickButton : null)}
        onSaveAsLook={async () => {
          const id = await saveAsLook({
            kind: 'frame',
            name: layer.name,
            ref,
            own,
            ownThemeName: tl('dock.ownThemeName'),
          });
          writeFrame(layer, 'look', { id, vars: {} });
        }}
      />
    </>
  );
}
