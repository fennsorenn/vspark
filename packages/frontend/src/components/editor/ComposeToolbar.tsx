import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useProjectStore } from '../../store/projectStore';
import { useComposeViewStore } from '../../store/composeViewStore';
import { type ComposeLayerRecord } from '../../api/client';
import {
  ComposeToolbarPopover,
  blurPopoverFocus,
} from './ComposeToolbarPopover';
import { ComposeSceneProperties } from './ComposeLayerProperties';
import { AddToObsSection } from './AddToObsSection';
import { sectionHeader } from './composePropStyles';
import { HelpButton } from '../../help/HelpButton';
import { zoomPercent } from './composeZoom';
import './composeToolbar.css';

type Open = { kind: 'settings' | 'obs'; anchor: HTMLElement } | null;

/** The compose canvas toolbar: the scene name, its resolution (a button that
 *  opens the scene settings) and layer count, Scene settings and Add to OBS
 *  (popovers, so the layer selection stays), the Snap and Attach to bone
 *  toggles, zoom − / % / + / Fit, and a link to the scene's viewer. */
export function ComposeToolbar({
  scene,
  canonW,
  canonH,
  layerCount,
  scale,
  onZoomOut,
  onZoomIn,
  onZoom100,
  onFit,
}: {
  scene: ComposeLayerRecord;
  canonW: number;
  canonH: number;
  layerCount: number;
  /** The stage's scale on screen (fit or zoom). */
  scale: number;
  onZoomOut: () => void;
  onZoomIn: () => void;
  onZoom100: () => void;
  onFit: () => void;
}) {
  const { t } = useTranslation('compose');
  const projectId = useProjectStore((s) => s.projectId);
  const snapEnabled = useComposeViewStore((s) => s.composeSnapEnabled);
  const setSnapEnabled = useComposeViewStore((s) => s.setComposeSnapEnabled);
  const attachEnabled = useComposeViewStore((s) => s.composeAttachEnabled);
  const setAttachEnabled = useComposeViewStore(
    (s) => s.setComposeAttachEnabled
  );
  const [open, setOpen] = useState<Open>(null);

  /** Open the popover of `kind` under the clicked button, or close it. */
  const toggle = (kind: 'settings' | 'obs') => (e: React.MouseEvent) => {
    const anchor = e.currentTarget as HTMLElement;
    // Commit a field being edited in the open popover before it unmounts.
    blurPopoverFocus();
    setOpen((cur) =>
      cur && cur.kind === kind && cur.anchor === anchor
        ? null
        : { kind, anchor }
    );
  };
  const isOpen = (kind: 'settings' | 'obs') => open?.kind === kind;

  return (
    <div
      className="compose-toolbar"
      role="toolbar"
      aria-label={t('view.toolbar')}
    >
      <span className="compose-tb-name" title={scene.name}>
        {scene.name}
      </span>
      <button
        type="button"
        className="compose-tb-btn compose-tb-small vs-compose-resolution-button"
        title={t('view.resolutionHint')}
        aria-haspopup="dialog"
        onClick={toggle('settings')}
      >
        {canonW} × {canonH}
      </button>
      <span className="compose-tb-note">
        {t('view.layerCount', { count: layerCount })}
      </span>
      <button
        type="button"
        className="compose-tb-btn vs-compose-scene-settings"
        aria-haspopup="dialog"
        aria-expanded={isOpen('settings')}
        onClick={toggle('settings')}
      >
        {t('view.sceneSettings')}
      </button>
      <button
        type="button"
        className="compose-tb-btn compose-tb-primary vs-compose-toolbar-add-to-obs"
        aria-haspopup="dialog"
        aria-expanded={isOpen('obs')}
        onClick={toggle('obs')}
      >
        {t('addToObs.button')}
      </button>
      <span className="compose-tb-spacer" />
      <button
        type="button"
        className="compose-tb-btn vs-compose-snap-toggle"
        aria-pressed={snapEnabled}
        onClick={() => setSnapEnabled(!snapEnabled)}
        title={snapEnabled ? t('view.snapOn') : t('view.snapOff')}
      >
        {t('view.snap')}
      </button>
      <button
        type="button"
        className="compose-tb-btn vs-compose-attach-toggle"
        aria-pressed={attachEnabled}
        onClick={() => setAttachEnabled(!attachEnabled)}
        title={attachEnabled ? t('view.attachOn') : t('view.attachOff')}
      >
        {t('view.attach')}
      </button>
      <span className="compose-tb-sep" />
      <button
        type="button"
        className="compose-tb-btn compose-tb-square vs-compose-zoom-out"
        aria-label={t('view.zoomOut')}
        title={t('view.zoomOut')}
        onClick={onZoomOut}
      >
        −
      </button>
      <button
        type="button"
        className="compose-tb-btn compose-tb-zoom vs-compose-zoom-reset"
        title={t('view.zoom100')}
        aria-label={t('view.zoomLevel', { percent: zoomPercent(scale) })}
        onClick={onZoom100}
      >
        {zoomPercent(scale)}%
      </button>
      <button
        type="button"
        className="compose-tb-btn compose-tb-square vs-compose-zoom-in"
        aria-label={t('view.zoomIn')}
        title={t('view.zoomIn')}
        onClick={onZoomIn}
      >
        +
      </button>
      <button
        type="button"
        className="compose-tb-btn vs-compose-zoom-fit"
        title={t('view.fitHint')}
        onClick={onFit}
      >
        {t('view.fit')}
      </button>
      <HelpButton
        topic="compose"
        anchor="canvas-view"
        tip={t('help.canvasView')}
      />
      {projectId && (
        <>
          <span className="compose-tb-sep" />
          <a
            className="compose-tb-btn vs-compose-open-viewer"
            href={`/viewer/${projectId}/compose/${scene.id}`}
            target="_blank"
            rel="noreferrer"
            title={t('tree.openBroadcastViewer')}
          >
            ↗ {t('view.viewer')}
          </a>
        </>
      )}
      {open && (
        <ComposeToolbarPopover
          anchor={open.anchor}
          label={
            open.kind === 'settings'
              ? t('view.sceneSettings')
              : t('addToObs.header')
          }
          className={
            open.kind === 'settings'
              ? 'vs-compose-scene-settings-popover'
              : 'vs-compose-add-to-obs-popover'
          }
          onClose={() => setOpen(null)}
        >
          {open.kind === 'settings' ? (
            <ComposeSceneProperties scene={scene} />
          ) : (
            <AddToObsSection scene={scene} headerStyle={sectionHeader} />
          )}
        </ComposeToolbarPopover>
      )}
    </div>
  );
}
