import { useTranslation } from 'react-i18next';
import { useHelpStore } from './helpStore';
import { DocViewer } from './DocViewer';
import { FloatingWindow } from '../components/FloatingWindow';
import { windowPlace } from '../lib/windowPlaces';

/**
 * Floating, draggable in-app documentation window. Mounted once near the root
 * of a page; it renders only while `open` is true in the help store.
 *
 * The header carries a pop-out button that opens the same page as a standalone
 * `/docs/:topic#anchor` route in a new browser tab. Its place and size are
 * remembered across closing and reopening (`lib/windowPlaces`).
 */
const WINDOW_ID = 'help';
const MIN_W = 380;
const MIN_H = 280;

const defaultSize = (vw: number, vh: number) => ({
  w: Math.min(640, vw - 32),
  h: Math.min(480, vh - 32),
});

export function HelpWindow() {
  const { t } = useTranslation('help');
  const { open, topic, anchor, goTo, closeHelp } = useHelpStore();

  if (!open || !topic) return null;

  const popOut = () => {
    const url = `/docs/${topic}${anchor ? `#${anchor}` : ''}`;
    const saved = windowPlace(WINDOW_ID);
    const size = defaultSize(window.innerWidth, window.innerHeight);
    const w = Math.round(saved?.w ?? size.w);
    const h = Math.round(saved?.h ?? size.h);
    // Prefer a real popup window; if the browser routes it to a tab, that's fine too.
    const features = `popup=yes,width=${w},height=${h + 60},left=120,top=120`;
    const win = window.open(url, 'vsparkHelp', features);
    if (win) {
      win.focus();
      closeHelp();
    } else {
      // Popup blocked — fall back to a new tab.
      window.open(url, '_blank');
    }
  };

  return (
    <FloatingWindow
      id={WINDOW_ID}
      title={t('window.title')}
      onClose={closeHelp}
      // As before: Escape closes it whenever it is the topmost overlay.
      escape="global"
      onPopOut={popOut}
      popOutLabel={t('window.popOut')}
      zIndex={9500}
      className="vs-help-window"
      closeClassName="vs-help-close"
      popOutClassName="vs-help-popout"
      resizeClassName="vs-help-resize"
      defaultPlace={(vw, vh) => {
        const { w, h } = defaultSize(vw, vh);
        return {
          x: Math.max(16, vw - w - 40),
          y: Math.max(16, (vh - h) / 2),
        };
      }}
      resizable={{ minW: MIN_W, minH: MIN_H, defaultSize }}
      bodyStyle={{ overflow: 'hidden' }}
    >
      <DocViewer
        topic={topic}
        anchor={anchor}
        onNavigate={goTo}
        variant="window"
      />
    </FloatingWindow>
  );
}
