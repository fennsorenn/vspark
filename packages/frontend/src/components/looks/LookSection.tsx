/**
 * An element's look in its properties: the look picker, the look's variables
 * with their source icons, and — for Custom — the element's own template and
 * CSS. Frames use it (and, from phase 3 of the themes plan, every element
 * that carries a frame).
 */
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type {
  Look,
  LookRef,
  ResolvedVar,
  VarValue,
} from '@vspark/shared/looks';
import { LookPicker, useLookName, type LookPickerFromLook } from './LookPicker';
import { LookVarsEditor } from './LookVarsEditor';
import { useEffectiveLook } from './LookView';
import { HelpButton } from '../../help/HelpButton';
import { useFold } from '../../lib/folds';
import { useConfirm } from '../DialogProvider';
import { useLookEditStore, type LookOrigin } from '../../store/lookEditStore';

const area: React.CSSProperties = {
  width: '100%',
  minHeight: 70,
  fontFamily: 'monospace',
  fontSize: 11,
  background: '#1a1a1a',
  color: '#ddd',
  border: '1px solid #333',
  borderRadius: 4,
  padding: 6,
  boxSizing: 'border-box',
  resize: 'vertical',
};

/** A code field committing on blur (half-typed CSS would flash broken
 *  frames). */
function CodeArea({
  className,
  value,
  onCommit,
  placeholder,
}: {
  className: string;
  value: string;
  onCommit: (v: string) => void;
  placeholder?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <textarea
      className={`vs-look-code ${className}`}
      value={draft ?? value}
      placeholder={placeholder}
      spellCheck={false}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== null && draft !== value) onCommit(draft);
        setDraft(null);
      }}
      style={area}
    />
  );
}

export function LookSection({
  kind,
  lookRef,
  own,
  name,
  vsPrefix,
  onPick,
  onWrite,
  onPreview,
  extra,
  onNone,
  onSaveAsLook,
  fromLook,
  lookOverride,
  origin,
}: {
  kind: string;
  lookRef: LookRef | undefined;
  own: { template?: string; css?: string };
  name: string;
  /** `vs-` handle prefix (`vs-frame` → `vs-frame-look`, `vs-frame-css`). */
  vsPrefix: string;
  onPick: (id: string | null) => void;
  /** Write a field inside the element's look config: `look.vars.<key>`,
   *  `template`, `css`. */
  onWrite: (path: string, value: unknown) => void;
  onPreview: (path: string, value: unknown) => void;
  extra?: (r: ResolvedVar) => ReactNode;
  /** The look is optional (an element's frame): the picker offers None,
   *  and `lookRef` undefined means none. */
  onNone?: () => void;
  /** Save what the element shows as a new look (in the project's own theme)
   *  and switch the element to it. */
  onSaveAsLook?: () => void;
  /** Offer "From look" (an element's frame; LookPicker). */
  fromLook?: LookPickerFromLook;
  /** Draw `lookRef` with this look (a frame carrying its element's look's
   *  values). */
  lookOverride?: Look;
  /** The element this section belongs to: "Edit look" opens the look
   *  editor with it as the start of the trail (LOOKS-1). */
  origin?: LookOrigin;
}) {
  const { t } = useTranslation('looks');
  const eff = useEffectiveLook(lookRef, own, name, lookOverride);
  const none = !!onNone && !lookRef;
  const custom = !eff.look && !none;
  const [codeOpen, setCodeOpen] = useFold('lookSection.code', false);
  const setVar = (key: string, v: VarValue) => onWrite(`look.vars.${key}`, v);
  const confirm = useConfirm();
  const lookName = useLookName();
  const editLook = useLookEditStore((s) => s.editLook);
  /** Switch to own code (Custom) and open it. Leaving a look asks first:
   *  the element stops following it. */
  const detach = async () => {
    if (
      eff.look &&
      !(await confirm({
        title: t('detach.title'),
        message: t('detach.message', { look: lookName(eff.look) }),
        confirmLabel: t('detach.confirm'),
      }))
    )
      return;
    onPick(null);
    setCodeOpen(true);
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <span style={{ width: 86, flexShrink: 0, fontSize: 12, color: '#aaa' }}>
          {t('look')}
        </span>
        <LookPicker
          kind={kind}
          className={`${vsPrefix}-look`}
          value={lookRef?.id ?? null}
          onPick={(id) => (id === null ? void detach() : onPick(id))}
          none={none}
          onNone={onNone}
          fromLook={fromLook}
        />
        {/* Not for Custom (own code) or None: there is no look to edit.
            A built-in look opens read-only, with Duplicate. */}
        {eff.look && (
          <button
            type="button"
            className={`vs-look-edit-look ${vsPrefix}-edit-look`}
            title={t('editLookTip', { look: lookName(eff.look) })}
            onClick={() =>
              editLook({ kind: 'look', id: eff.look!.id }, origin ?? null)
            }
            style={{
              flexShrink: 0,
              background: '#2a2a2a',
              border: '1px solid #3a3a3a',
              color: '#bbb',
              borderRadius: 4,
              padding: '2px 6px',
              fontSize: 11,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            {t('editLook')}
          </button>
        )}
        <HelpButton topic="looks" anchor="sources" tip={t('help')} />
      </div>
      {!none && (
        <LookVarsEditor
          resolved={eff.resolved}
          level="element"
          onSet={setVar}
          onReset={(key) => setVar(key, null)}
          onPreview={(key, v) => onPreview(`look.vars.${key}`, v)}
          extra={extra}
        />
      )}
      {!custom && !none && (
        <button
          type="button"
          className={`vs-look-edit-code ${vsPrefix}-edit-code`}
          title={t('editCodeTip')}
          onClick={() => void detach()}
          style={{
            alignSelf: 'flex-start',
            background: '#2a2a2a',
            border: '1px solid #3a3a3a',
            color: '#bbb',
            borderRadius: 4,
            padding: '2px 8px',
            fontSize: 11,
            cursor: 'pointer',
          }}
        >
          {t('editCode')}
        </button>
      )}
      {onSaveAsLook &&
        !none &&
        (custom || eff.resolved.some((r) => r.source === 'element')) && (
          <button
            type="button"
            className="vs-look-save-as"
            title={t('saveAsLookTip')}
            onClick={onSaveAsLook}
            style={{
              alignSelf: 'flex-start',
              background: '#1a3a5a',
              border: 'none',
              color: '#9cf',
              borderRadius: 4,
              padding: '2px 8px',
              fontSize: 11,
              cursor: 'pointer',
            }}
          >
            {t('saveAsLook')}
          </button>
        )}
      {custom && (
        <>
          <button
            type="button"
            className={`vs-look-code-toggle ${vsPrefix}-code-toggle`}
            onClick={() => setCodeOpen((o) => !o)}
            style={{
              alignSelf: 'flex-start',
              background: 'none',
              border: 'none',
              color: '#8ab',
              padding: 0,
              fontSize: 11,
              cursor: 'pointer',
            }}
          >
            {codeOpen ? t('hideCode') : t('showCode')}
          </button>
          {codeOpen && (
            <>
              <div style={{ fontSize: 11, color: '#999' }}>{t('cssLabel')}</div>
              <CodeArea
                className={`vs-look-css ${vsPrefix}-css`}
                value={own.css ?? ''}
                placeholder=":scope { border: 4px solid var(--color); }"
                onCommit={(v) => onWrite('css', v)}
              />
              <div style={{ fontSize: 11, color: '#999' }}>
                {t('templateLabel')}
              </div>
              <CodeArea
                className={`vs-look-template ${vsPrefix}-template`}
                value={own.template ?? ''}
                placeholder={
                  '<div className="bar">${vars.title}</div><${Content} />'
                }
                onCommit={(v) => onWrite('template', v)}
              />
              <div style={{ fontSize: 11, color: '#888' }}>{t('codeHint')}</div>
            </>
          )}
        </>
      )}
    </div>
  );
}
