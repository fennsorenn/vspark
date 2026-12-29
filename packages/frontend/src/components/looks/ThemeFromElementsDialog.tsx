/**
 * "Theme from elements": pick customized elements (grouped by how far they
 * went: own code, another look, own values), name the theme, and each picked
 * element's look becomes a look of the new theme (themeFromElements.ts).
 */
import { useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import { HelpButton } from '../../help/HelpButton';
import { useLookEditStore } from '../../store/lookEditStore';
import { useLooks } from '../../mesh/looks';
import { useKindLabel } from './LookPicker';
import {
  customizedElements,
  DEGREES,
  themeFromElements,
  type Degree,
} from './themeFromElements';

const btn: CSSProperties = {
  background: '#2a2a2a',
  border: '1px solid #3a3a3a',
  borderRadius: 3,
  color: '#ccc',
  fontSize: 12,
  padding: '4px 10px',
  cursor: 'pointer',
};

export function ThemeFromElementsDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation('looks');
  const looks = useLooks();
  const kindLabel = useKindLabel();
  const editLook = useLookEditStore((s) => s.editLook);
  // Scanned once when the dialog opens: what the user sees is what is made.
  const [elements] = useState(() => customizedElements(looks));
  const [picked, setPicked] = useState<Set<string>>(
    () => new Set(elements.map((e) => e.key))
  );
  const [name, setName] = useState(t('fromElements.defaultName'));
  const [busy, setBusy] = useState(false);
  useEscapeKey(onClose);

  const toggle = (keys: string[], on: boolean) =>
    setPicked((cur) => {
      const next = new Set(cur);
      for (const k of keys)
        if (on) next.add(k);
        else next.delete(k);
      return next;
    });

  const create = async () => {
    if (!name.trim() || picked.size === 0) return;
    setBusy(true);
    try {
      const theme = await themeFromElements(
        name.trim(),
        elements.filter((e) => picked.has(e.key))
      );
      editLook({ kind: 'theme', id: theme.id });
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.55)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 10000,
      }}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-label={t('fromElements.title')}
        style={{
          background: '#1e1e1e',
          border: '1px solid #333',
          borderRadius: 6,
          padding: 16,
          width: 460,
          maxHeight: '80vh',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
          fontSize: 12,
          color: '#ccc',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{ fontSize: 14, fontWeight: 600, flex: 1 }}>
            {t('fromElements.title')}
          </div>
          <HelpButton
            topic="looks"
            anchor="from-elements"
            tip={t('fromElements.help')}
          />
        </div>
        <div style={{ color: '#888' }}>{t('fromElements.hint')}</div>
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
          {elements.length === 0 && (
            <div style={{ color: '#777' }}>{t('fromElements.none')}</div>
          )}
          {DEGREES.map((d: Degree) => {
            const group = elements.filter((e) => e.degree === d);
            if (group.length === 0) return null;
            const keys = group.map((e) => e.key);
            const all = keys.every((k) => picked.has(k));
            return (
              <div key={d} style={{ marginBottom: 8 }}>
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    fontWeight: 600,
                    color: '#aaa',
                    margin: '4px 0',
                  }}
                  title={t(`fromElements.degreeTip.${d}`)}
                >
                  <input
                    type="checkbox"
                    className={`vs-theme-from-group vs-theme-from-group-${d}`}
                    checked={all}
                    onChange={() => toggle(keys, !all)}
                  />
                  {t(`fromElements.degree.${d}`)} ({group.length})
                </label>
                {group.map((e) => (
                  <label
                    key={e.key}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '2px 0 2px 18px',
                    }}
                  >
                    <input
                      type="checkbox"
                      className="vs-theme-from-pick"
                      checked={picked.has(e.key)}
                      onChange={() => toggle([e.key], !picked.has(e.key))}
                    />
                    <span>{e.name}</span>
                    <span style={{ color: '#777' }}>{kindLabel(e.kind)}</span>
                  </label>
                ))}
              </div>
            );
          })}
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {t('editor.name')}
          <input
            className="vs-theme-from-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            style={{ flex: 1 }}
          />
        </label>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button
            type="button"
            className="vs-theme-from-cancel"
            style={btn}
            onClick={onClose}
          >
            {t('fromElements.cancel')}
          </button>
          <button
            type="button"
            className="vs-theme-from-create"
            style={{ ...btn, background: '#1a3a5a', color: '#9cf' }}
            disabled={busy || picked.size === 0 || !name.trim()}
            onClick={create}
          >
            {t('fromElements.create', { count: picked.size })}
          </button>
        </div>
      </div>
    </div>
  );
}
