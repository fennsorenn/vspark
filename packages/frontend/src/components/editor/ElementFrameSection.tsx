import { useTranslation } from 'react-i18next';
import {
  canHaveFrame,
  findLook,
  fromLookFrame,
  lookFrameOf,
} from '@vspark/shared/looks';
import type { ComposeLayerRecord } from '../../store/editorStore';
import { HelpButton } from '../../help/HelpButton';
import { LookSection } from '../looks/LookSection';
import { useLooks } from '../../mesh/looks';
import { saveAsLook } from '../../mesh/lookActions';
import {
  contentLookOf,
  drawnElementFrame,
  elementFrameOf,
  pickElementFrame,
  shownElementFrame,
  previewElementFrame,
  setElementFrame,
  writeElementFrame,
} from './elementFrame';
import { sectionHeader } from './composePropStyles';

/** LookSection writes inside a look config (`look.vars.x`, `css`); an
 *  element's frame is the reference itself (`vars.x`, `css`). */
const framePath = (p: string) => (p.startsWith('look.') ? p.slice(5) : p);

/** The frame an element carries (image, video, camera view, browser, feed):
 *  none, a frame look with its values, or its own code. */
export function ElementFrameSection({ layer }: { layer: ComposeLayerRecord }) {
  const { t } = useTranslation('compose');
  const { t: tl } = useTranslation('looks');
  const looks = useLooks();
  if (!canHaveFrame(layer.kind)) return null;
  const set = elementFrameOf(layer);
  // A "From look" frame shows what it draws: the frame the look names, the
  // look's values for it as the look's, the element's own over them.
  const drawn = drawnElementFrame(layer, looks);
  const frame = drawn?.frame ?? null;
  const contentLook = contentLookOf(layer);
  return (
    <>
      <div style={{ ...sectionHeader, display: 'flex', alignItems: 'center' }}>
        <span style={{ flex: 1 }}>{t('properties.sectionFrame')}</span>
        <HelpButton
          topic="compose"
          anchor="element-frames"
          tip={t('help.elementFrame')}
        />
      </div>
      <LookSection
        kind="frame"
        lookRef={frame ?? undefined}
        lookOverride={drawn?.look}
        fromLook={{
          selected: !!set?.fromLook,
          frame: contentLook
            ? lookFrameOf(findLook(contentLook.id, looks), looks)
            : undefined,
          onPick: () => setElementFrame(layer.id, fromLookFrame()),
        }}
        own={frame ?? {}}
        name={layer.name}
        vsPrefix="vs-element-frame"
        origin={{ kind: 'compose_layer', id: layer.id }}
        onPick={(id) => pickElementFrame(layer, id, looks)}
        onNone={() => setElementFrame(layer.id, null)}
        onWrite={(path, v) => writeElementFrame(layer, framePath(path), v)}
        onPreview={(path, v) => previewElementFrame(layer, framePath(path), v)}
        onSaveAsLook={async () => {
          const id = await saveAsLook({
            kind: 'frame',
            name: layer.name,
            ref: shownElementFrame(layer, looks) ?? undefined,
            own: frame ?? {},
            ownThemeName: tl('dock.ownThemeName'),
          });
          setElementFrame(layer.id, { id, vars: {} });
        }}
      />
    </>
  );
}
