import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';

/**
 * App-wide styled replacements for the jarring native `window.confirm` /
 * `window.prompt`, exposed as promise-returning hooks so call sites read almost
 * exactly like the blocking originals:
 *
 *   if (await confirm({ message })) { … }
 *   const name = await prompt({ message, defaultValue });
 *
 * A single dialog is shown at a time; the provider is mounted once near the app
 * root so every page/editor surface shares it.
 *
 * While a dialog is open it is modal for the keyboard too: Tab stays inside it,
 * Escape cancels only the dialog, and no key reaches the page behind it, so
 * editor shortcuts (Delete, Ctrl+Z, …) are paused. A `danger` confirm (or a
 * choice list with a danger choice) focuses Cancel, so a stray Enter does not
 * run the destructive action.
 */

const FOCUSABLE =
  'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface ConfirmOptions {
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Style the confirm button as a destructive action. */
  danger?: boolean;
}

interface PromptOptions {
  title?: string;
  message?: string;
  defaultValue?: string;
  placeholder?: string;
  confirmLabel?: string;
  cancelLabel?: string;
}

/** One selectable action in a `choose` dialog. */
interface ChoiceOption {
  value: string;
  label: string;
  /** Style as a destructive action. */
  danger?: boolean;
}

interface ChooseOptions {
  title?: string;
  message?: string;
  choices: ChoiceOption[];
  cancelLabel?: string;
}

type DialogState =
  | { kind: 'confirm'; opts: ConfirmOptions; resolve: (v: boolean) => void }
  | { kind: 'prompt'; opts: PromptOptions; resolve: (v: string | null) => void }
  | { kind: 'choose'; opts: ChooseOptions; resolve: (v: string | null) => void }
  | null;

interface DialogApi {
  confirm: (opts: ConfirmOptions) => Promise<boolean>;
  prompt: (opts: PromptOptions) => Promise<string | null>;
  /** Present several actions; resolves the chosen value, or null if cancelled. */
  choose: (opts: ChooseOptions) => Promise<string | null>;
}

const DialogContext = createContext<DialogApi | null>(null);

function useDialogApi(): DialogApi {
  const ctx = useContext(DialogContext);
  if (!ctx)
    throw new Error(
      'useConfirm/usePrompt must be used within a DialogProvider'
    );
  return ctx;
}

export function useConfirm() {
  return useDialogApi().confirm;
}

export function usePrompt() {
  return useDialogApi().prompt;
}

export function useChoose() {
  return useDialogApi().choose;
}

export function DialogProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<DialogState>(null);
  // Each dialog gets a fresh host (focus, prompt value), even when one opens
  // in the same render that closes the previous one.
  const [hostKey, setHostKey] = useState(0);

  const open = useCallback((next: NonNullable<DialogState>) => {
    setHostKey((k) => k + 1);
    setState(next);
  }, []);

  const confirm = useCallback(
    (opts: ConfirmOptions) =>
      new Promise<boolean>((resolve) =>
        open({ kind: 'confirm', opts, resolve })
      ),
    [open]
  );
  const prompt = useCallback(
    (opts: PromptOptions) =>
      new Promise<string | null>((resolve) =>
        open({ kind: 'prompt', opts, resolve })
      ),
    [open]
  );
  const choose = useCallback(
    (opts: ChooseOptions) =>
      new Promise<string | null>((resolve) =>
        open({ kind: 'choose', opts, resolve })
      ),
    [open]
  );

  const close = useCallback((value: boolean | string | null) => {
    setState((cur) => {
      cur?.resolve(value as never);
      return null;
    });
  }, []);

  return (
    <DialogContext.Provider value={{ confirm, prompt, choose }}>
      {children}
      {state && <DialogHost key={hostKey} state={state} onClose={close} />}
    </DialogContext.Provider>
  );
}

function DialogHost({
  state,
  onClose,
}: {
  state: NonNullable<DialogState>;
  onClose: (value: boolean | string | null) => void;
}) {
  const { t } = useTranslation('common');
  const isPrompt = state.kind === 'prompt';
  const isChoose = state.kind === 'choose';
  const opts = state.opts;
  const [value, setValue] = useState(
    isPrompt ? ((opts as PromptOptions).defaultValue ?? '') : ''
  );
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const messageId = useId();

  const cancel = () => onClose(isPrompt || isChoose ? null : false);
  const accept = () => onClose(isPrompt ? value : true);

  const danger = state.kind === 'confirm' && state.opts.danger;
  const chooseHasDanger =
    isChoose && (opts as ChooseOptions).choices.some((c) => c.danger);
  // Destructive dialogs start on Cancel so Enter does not confirm them.
  const focusCancel = danger || chooseHasDanger;

  // Keyboard modality, in the capture phase so it runs before page listeners:
  // Esc cancels (and stops there, so an underlying panel does not close too),
  // Tab wraps inside the dialog, and keys aimed outside it are swallowed.
  const cancelRef = useRef(cancel);
  cancelRef.current = cancel;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const panel = panelRef.current;
      if (!panel) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        cancelRef.current();
        return;
      }
      const inside = panel.contains(e.target as Node);
      if (e.key === 'Tab') {
        const items = Array.from(
          panel.querySelectorAll<HTMLElement>(FOCUSABLE)
        );
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        const active = document.activeElement;
        if (!inside || (e.shiftKey && active === first)) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus();
        }
        return;
      }
      if (!inside) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  // Give focus back to whatever had it when the dialog closes.
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    return () => {
      if (previous?.isConnected) previous.focus();
    };
  }, []);

  useEffect(() => {
    if (isPrompt) {
      inputRef.current?.focus();
      inputRef.current?.select();
      return;
    }
    const panel = panelRef.current;
    if (!panel) return;
    const target = focusCancel
      ? panel.querySelector<HTMLElement>('.vs-dialog-cancel')
      : panel.querySelector<HTMLElement>(
          isChoose ? '.vs-dialog-choices button' : '.vs-dialog-confirm'
        );
    target?.focus();
  }, [isPrompt, isChoose, focusCancel]);
  const confirmLabel =
    (state.kind === 'confirm' || state.kind === 'prompt'
      ? state.opts.confirmLabel
      : undefined) ?? t('actions.ok');
  const cancelLabel = opts.cancelLabel ?? t('actions.cancel');

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) cancel();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.5)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 10000,
        fontFamily: 'system-ui, sans-serif',
      }}
    >
      <div
        ref={panelRef}
        role={state.kind === 'prompt' ? 'dialog' : 'alertdialog'}
        aria-modal="true"
        aria-labelledby={opts.title ? titleId : undefined}
        aria-describedby={opts.message ? messageId : undefined}
        // Keys pressed inside the dialog stop here, so document-level editor
        // shortcuts (e.g. Delete on a focused button) never see them.
        onKeyDown={(e) => e.stopPropagation()}
        style={{
          background: '#1e1e1e',
          border: '1px solid #333',
          borderRadius: 8,
          boxShadow: '0 8px 32px rgba(0,0,0,.6)',
          width: 'min(420px, calc(100vw - 32px))',
          padding: 20,
          color: '#e0e0e0',
        }}
      >
        {opts.title && (
          <div
            id={titleId}
            style={{ fontWeight: 600, fontSize: 15, marginBottom: 10 }}
          >
            {opts.title}
          </div>
        )}
        {opts.message && (
          <div
            id={messageId}
            style={{
              fontSize: 13,
              lineHeight: 1.5,
              color: '#bbb',
              marginBottom: isPrompt ? 12 : 18,
              whiteSpace: 'pre-line',
            }}
          >
            {opts.message}
          </div>
        )}
        {isPrompt && (
          <input
            ref={inputRef}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') accept();
            }}
            placeholder={(opts as PromptOptions).placeholder}
            style={{
              width: '100%',
              boxSizing: 'border-box',
              background: '#2a2a2a',
              border: '1px solid #3a3a3a',
              borderRadius: 6,
              color: '#fff',
              padding: '8px 12px',
              fontSize: 14,
              outline: 'none',
              marginBottom: 18,
            }}
          />
        )}
        {isChoose ? (
          <div
            style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
            className="vs-dialog-choices"
          >
            {(opts as ChooseOptions).choices.map((c) => (
              <button
                key={c.value}
                className={`vs-dialog-choice-${c.value}`}
                onClick={() => onClose(c.value)}
                style={{
                  background: c.danger ? '#7a2a2a' : '#2563eb',
                  color: c.danger ? '#f88' : '#fff',
                  border: 'none',
                  borderRadius: 6,
                  padding: '8px 14px',
                  cursor: 'pointer',
                  fontSize: 13,
                  fontWeight: 500,
                  textAlign: 'left',
                }}
              >
                {c.label}
              </button>
            ))}
            <button
              className="vs-dialog-cancel"
              onClick={cancel}
              style={{
                background: '#2a2a2a',
                color: '#ccc',
                border: '1px solid #3a3a3a',
                borderRadius: 6,
                padding: '8px 14px',
                cursor: 'pointer',
                fontSize: 13,
                marginTop: 2,
              }}
            >
              {cancelLabel}
            </button>
          </div>
        ) : (
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button
              className="vs-dialog-cancel"
              onClick={cancel}
              style={{
                background: '#2a2a2a',
                color: '#ccc',
                border: '1px solid #3a3a3a',
                borderRadius: 6,
                padding: '6px 14px',
                cursor: 'pointer',
                fontSize: 13,
              }}
            >
              {cancelLabel}
            </button>
            <button
              className="vs-dialog-confirm"
              onClick={accept}
              style={{
                background: danger ? '#7a2a2a' : '#2563eb',
                color: danger ? '#f88' : '#fff',
                border: 'none',
                borderRadius: 6,
                padding: '6px 14px',
                cursor: 'pointer',
                fontSize: 13,
                fontWeight: 500,
              }}
            >
              {confirmLabel}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
