/**
 * The small "composite" tag shown on a composite in the create palette and on
 * its root row in the scene tree. Composites sit with the base 3D objects and
 * 2D layers; this tag is what tells them apart (decided, user 2026-11-08).
 * The layer list shows no tag (decided, user 2026-12-21: it takes too much
 * space, and most users don't care about the difference).
 */
import { useTranslation } from 'react-i18next';

/** `block`: the tag on its own line under a label (the create palette),
 *  instead of pushed to the end of the row. */
export function CompositeTag({ block = false }: { block?: boolean } = {}) {
  const { t } = useTranslation('composites');
  return (
    <span
      title={t('tagTip')}
      style={{
        fontSize: 9,
        lineHeight: 1,
        padding: '2px 4px',
        borderRadius: 3,
        border: '1px solid #3d5a80',
        color: '#8fb3e0',
        background: '#1a2636',
        textTransform: 'uppercase',
        letterSpacing: 0.4,
        flexShrink: 0,
        ...(block ? {} : { marginLeft: 'auto' }),
      }}
    >
      {t('tag')}
    </span>
  );
}
