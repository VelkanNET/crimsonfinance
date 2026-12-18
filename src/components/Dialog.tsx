import { useEffect, useState, type ReactNode } from 'react';
import { btnDanger, btnGhost, btnPrimary, inputCls } from './ui';

/**
 * Diálogos próprios no lugar de window.confirm/prompt:
 * ficam com a cara do app e funcionam onde o navegador bloqueia os nativos.
 */
export interface AskOptions {
  title: string;
  message?: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
  /** Exige digitar este texto exato para liberar o botão. */
  requireText?: string;
}

type Pending = AskOptions & { resolve: (ok: boolean) => void };
let open: ((p: Pending) => void) | null = null;

export function ask(opts: AskOptions): Promise<boolean> {
  return new Promise((resolve) => {
    if (open) open({ ...opts, resolve });
    else resolve(window.confirm(opts.title));
  });
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-zinc-700 bg-zinc-900 p-6 shadow-2xl"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <h3 className="mb-3 text-lg font-semibold text-zinc-100">{title}</h3>
        {children}
      </div>
    </div>
  );
}

export function DialogHost() {
  const [pending, setPending] = useState<Pending | null>(null);
  const [typed, setTyped] = useState('');

  useEffect(() => {
    open = (p) => {
      setTyped('');
      setPending(p);
    };
    return () => {
      open = null;
    };
  }, []);

  if (!pending) return null;

  const close = (ok: boolean) => {
    pending.resolve(ok);
    setPending(null);
  };
  const locked = !!pending.requireText && typed !== pending.requireText;

  return (
    <Modal title={pending.title} onClose={() => close(false)}>
      {pending.message && <p className="mb-4 whitespace-pre-line text-sm text-zinc-400">{pending.message}</p>}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!locked) close(true);
        }}
      >
        {pending.requireText && (
          <input
            autoFocus
            className={`${inputCls} mb-4`}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder={`Digite ${pending.requireText}`}
            aria-label={`Digite ${pending.requireText} para confirmar`}
          />
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className={btnGhost} onClick={() => close(false)}>
            {pending.cancelText ?? 'Cancelar'}
          </button>
          <button autoFocus={!pending.requireText} disabled={locked} className={pending.danger ? `${btnDanger} disabled:opacity-40` : btnPrimary}>
            {pending.confirmText ?? 'Confirmar'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
