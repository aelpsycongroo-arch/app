import type { ReactNode } from 'react';
import { create } from 'zustand';
import { IconAlert, IconInfo } from './icons';
import { Button, Dialog } from './ui';

interface ConfirmOptions {
  title: string;
  message?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
}

interface ConfirmState {
  current: (ConfirmOptions & { resolve: (ok: boolean) => void }) | null;
}

const useConfirmStore = create<ConfirmState>()(() => ({ current: null }));

/** In-app replacement for window.confirm(): resolves true when the user confirms. */
export function askConfirm(opts: ConfirmOptions): Promise<boolean> {
  const prev = useConfirmStore.getState().current;
  prev?.resolve(false);
  return new Promise((resolve) => useConfirmStore.setState({ current: { ...opts, resolve } }));
}

export function ConfirmHost() {
  const current = useConfirmStore((s) => s.current);
  if (!current) return null;
  const close = (ok: boolean) => {
    useConfirmStore.setState({ current: null });
    current.resolve(ok);
  };
  const danger = (current.tone ?? 'danger') === 'danger';
  return (
    <Dialog
      onClose={() => close(false)}
      size="sm"
      role="alertdialog"
      ariaLabel={current.title}
      testId="confirm-dialog"
      footer={
        <>
          <Button onClick={() => close(false)} size="md">
            {current.cancelLabel ?? 'Cancel'}
          </Button>
          <Button variant={danger ? 'destructive' : 'primary'} onClick={() => close(true)} autoFocus>
            {current.confirmLabel ?? 'Confirm'}
          </Button>
        </>
      }
    >
      <div className="flex gap-3.5 px-5 pb-1 pt-5">
        <span
          className={
            danger
              ? 'flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600 ring-1 ring-red-100'
              : 'flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-600 ring-1 ring-brand-100'
          }
        >
          {danger ? <IconAlert size={20} /> : <IconInfo size={20} />}
        </span>
        <div className="min-w-0 pb-3">
          <h2 className="text-base font-semibold tracking-tight text-slate-900">{current.title}</h2>
          {current.message && <div className="mt-1.5 text-sm leading-relaxed text-slate-600">{current.message}</div>}
        </div>
      </div>
    </Dialog>
  );
}
