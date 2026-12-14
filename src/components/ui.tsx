import {
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type Ref,
  type ReactNode,
  type SelectHTMLAttributes,
} from 'react';
import { IconChevronDown, IconSearch, IconX } from './icons';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

/* ───────────────────────── Buttons ───────────────────────── */

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'success' | 'dangerGhost' | 'subtle' | 'destructive';
const VARIANTS: Record<Variant, string> = {
  primary:
    'bg-brand-600 text-white shadow-xs hover:bg-brand-700 active:bg-brand-800 disabled:bg-brand-300 disabled:shadow-none',
  secondary:
    'bg-white text-slate-800 shadow-xs ring-1 ring-inset ring-slate-300/90 hover:bg-slate-50 active:bg-slate-100 disabled:bg-slate-50 disabled:text-slate-400 disabled:ring-slate-200',
  subtle: 'bg-brand-50 text-brand-700 hover:bg-brand-100 active:bg-brand-200 disabled:bg-slate-50 disabled:text-slate-400',
  danger:
    'bg-white text-red-600 shadow-xs ring-1 ring-inset ring-red-200 hover:bg-red-50 active:bg-red-100 disabled:text-red-300 disabled:ring-red-100',
  destructive: 'bg-red-600 text-white shadow-xs hover:bg-red-700 active:bg-red-800 disabled:bg-red-300',
  dangerGhost: 'text-red-600 hover:bg-red-50 active:bg-red-100 disabled:text-red-300',
  ghost: 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 active:bg-slate-200 disabled:text-slate-300',
  success:
    'bg-emerald-600 text-white shadow-xs hover:bg-emerald-700 active:bg-emerald-800 disabled:bg-emerald-300 disabled:shadow-none',
};
const SIZES = {
  sm: 'h-8 px-2.5 text-xs gap-1.5 rounded-md',
  md: 'h-9 px-3.5 text-sm gap-2 rounded-lg',
  lg: 'h-11 px-4 text-[15px] gap-2 rounded-lg',
  xl: 'min-h-14 px-6 py-3 text-lg gap-2.5 rounded-xl',
};

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  size?: keyof typeof SIZES;
  loading?: boolean;
  icon?: ReactNode;
};

export function Button({ variant = 'secondary', size = 'md', className, loading, icon, children, disabled, ...props }: ButtonProps) {
  return (
    <button
      type="button"
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cx(
        'inline-flex select-none items-center justify-center whitespace-nowrap font-medium transition-[background-color,color,box-shadow] duration-100 disabled:cursor-not-allowed',
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...props}
    >
      {loading ? <Spinner className={size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4'} /> : icon}
      {children}
    </button>
  );
}

/** Square icon-only button; `label` is its accessible name and tooltip. */
export function IconButton({
  label,
  children,
  className,
  variant = 'ghost',
  size = 'md',
  ...props
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> & { label: string; variant?: Variant; size?: 'sm' | 'md' | 'lg' }) {
  const box = { sm: 'h-8 w-8 rounded-md', md: 'h-9 w-9 rounded-lg', lg: 'h-11 w-11 rounded-lg' }[size];
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cx('inline-flex shrink-0 items-center justify-center transition-colors disabled:cursor-not-allowed', VARIANTS[variant], box, className)}
      {...props}
    >
      {children}
    </button>
  );
}

export function Spinner({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cx('anim-spin', className ?? 'h-4 w-4')} aria-hidden="true">
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

/* ───────────────────────── Form controls ───────────────────────── */

const FIELD =
  'h-9 rounded-lg border border-slate-300/90 bg-white px-2.5 text-sm text-slate-900 shadow-xs placeholder:text-slate-400 transition-[border-color,box-shadow] hover:border-slate-400/80 focus:border-brand-500 focus:outline-none focus:ring-[3px] focus:ring-brand-500/15 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400';

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> }) {
  return <input className={cx(FIELD, 'min-w-0', className)} {...props} />;
}

/** Search box with a leading icon and a clear button. `className` sizes the wrapper. */
export function SearchInput({
  value,
  onValueChange,
  className,
  inputClassName,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> & {
  value: string;
  onValueChange: (v: string) => void;
  inputClassName?: string;
}) {
  return (
    <div className={cx('relative', className)}>
      <IconSearch size={16} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
      <input
        type="search"
        value={value}
        onChange={(e) => onValueChange(e.target.value)}
        className={cx(FIELD, 'w-full pl-8 pr-8 [&::-webkit-search-cancel-button]:hidden', inputClassName)}
        {...props}
      />
      {value && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => onValueChange('')}
          className="absolute right-1.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700"
        >
          <IconX size={14} />
        </button>
      )}
    </div>
  );
}

/**
 * Whole-number input that keeps what is typed as text, so clearing it does not turn into "0"
 * (and typing then into "01"). The value is committed on blur or Enter; empty or invalid input
 * reverts to the last good value. Focusing selects the number so typing replaces it.
 */
export function NumberInput({
  value,
  onCommit,
  min,
  max,
  className,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type' | 'min' | 'max'> & {
  value: number;
  onCommit: (n: number) => void;
  min?: number;
  max?: number;
}) {
  const [text, setText] = useState(String(value));
  const [prev, setPrev] = useState(value);
  if (prev !== value) {
    setPrev(value);
    setText(String(value));
  }
  const commit = () => {
    const t = text.trim();
    const n = Number(t);
    if (!t || !Number.isInteger(n) || (min !== undefined && n < min) || (max !== undefined && n > max)) {
      setText(String(value));
      return;
    }
    setText(String(n));
    if (n !== value) onCommit(n);
  };
  return (
    <Input
      type="text"
      inputMode="numeric"
      autoComplete="off"
      value={text}
      onChange={(e) => setText(e.target.value.replace(/[^\d-]/g, ''))}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') {
          setText(String(value));
          (e.target as HTMLInputElement).blur();
        }
      }}
      className={cx('num', className)}
      {...props}
    />
  );
}

/** Whole-number text field for forms: holds its text as typed; parse with `parseIntOr`. */
export function parseIntOr(text: string, fallback: number) {
  const n = Number(text.trim());
  return text.trim() && Number.isInteger(n) ? n : fallback;
}

export function Select({ className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className={cx('relative inline-flex min-w-0 max-w-full', className?.includes('w-full') && 'w-full')}>
      <select className={cx(FIELD, 'min-w-0 flex-auto cursor-pointer appearance-none pr-8', className)} {...props}>
        {children}
      </select>
      <IconChevronDown size={16} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
    </div>
  );
}

export function Field({
  label,
  hint,
  children,
  className,
}: {
  label: ReactNode;
  hint?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={cx('flex min-w-0 flex-col gap-1.5 text-xs font-medium text-slate-600', className)}>
      <span>{label}</span>
      {children}
      {hint && <span className="text-[11px] font-normal leading-snug text-slate-500">{hint}</span>}
    </label>
  );
}

export function Checkbox({
  checked,
  onChange,
  label,
  description,
  className,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: ReactNode;
  description?: ReactNode;
  className?: string;
}) {
  return (
    <label className={cx('flex cursor-pointer items-start gap-3 text-sm', className)}>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-slate-300 accent-brand-600"
      />
      <span className="min-w-0">
        <span className="font-medium text-slate-900">{label}</span>
        {description && <span className="mt-0.5 block text-[13px] leading-snug text-slate-500">{description}</span>}
      </span>
    </label>
  );
}

/** Segmented control / tabs. */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  className,
  size = 'md',
  ariaLabel,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { id: T; label: ReactNode; count?: number; icon?: ReactNode }[];
  className?: string;
  size?: 'sm' | 'md';
  ariaLabel?: string;
}) {
  return (
    <div role="tablist" aria-label={ariaLabel} className={cx('inline-flex rounded-lg bg-slate-100 p-0.5 ring-1 ring-inset ring-slate-200/70', className)}>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="tab"
          aria-selected={value === o.id}
          onClick={() => onChange(o.id)}
          className={cx(
            'inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-md font-medium transition-colors',
            size === 'sm' ? 'h-7 px-2.5 text-xs' : 'h-8 px-3 text-sm',
            value === o.id ? 'bg-white text-slate-900 shadow-xs ring-1 ring-slate-200' : 'text-slate-500 hover:text-slate-800',
          )}
        >
          {o.icon}
          {o.label}
          {o.count !== undefined && (
            <span className={cx('num rounded px-1 text-[11px]', value === o.id ? 'bg-slate-100 text-slate-600' : 'text-slate-400')}>{o.count}</span>
          )}
        </button>
      ))}
    </div>
  );
}

/* ───────────────────────── Surfaces ───────────────────────── */

export function Card({
  title,
  description,
  actions,
  children,
  className,
  bodyClassName,
  icon,
  flush,
}: {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  icon?: ReactNode;
  flush?: boolean;
}) {
  return (
    <section className={cx('rounded-xl border border-slate-200/90 bg-white shadow-xs', className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-slate-100 px-4 py-3 sm:px-5">
          {icon && <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-50 text-brand-700">{icon}</span>}
          <div className="min-w-0 flex-1">
            <h2 className="text-[15px] font-semibold tracking-tight text-slate-900">{title}</h2>
            {description && <p className="mt-0.5 text-[13px] leading-snug text-slate-500">{description}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={cx(!flush && 'p-4 sm:p-5', bodyClassName)}>{children}</div>
    </section>
  );
}

/** A collapsible group inside panels. Content is only mounted while open. */
export function Section({
  title,
  icon,
  meta,
  open,
  defaultOpen = true,
  onOpenChange,
  children,
  testId,
  className,
}: {
  title: ReactNode;
  icon?: ReactNode;
  meta?: ReactNode;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
  testId?: string;
  className?: string;
}) {
  const [inner, setInner] = useState(defaultOpen);
  const isOpen = open ?? inner;
  const id = useId();
  return (
    <section className={cx('border-b border-slate-100', className)} data-testid={testId}>
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={id}
        onClick={() => {
          setInner(!isOpen);
          onOpenChange?.(!isOpen);
        }}
        className="flex w-full items-center gap-2 px-4 py-3 text-left hover:bg-slate-50/70"
      >
        {icon && <span className="text-slate-400">{icon}</span>}
        <span className="text-[13px] font-semibold tracking-tight text-slate-800">{title}</span>
        {meta && <span className="ml-auto truncate pl-2 text-xs text-slate-500">{meta}</span>}
        <IconChevronDown size={16} className={cx('text-slate-400 transition-transform', !meta && 'ml-auto', !isOpen && '-rotate-90')} />
      </button>
      {isOpen && (
        <div id={id} className="px-4 pb-4">
          {children}
        </div>
      )}
    </section>
  );
}

export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  eyebrow?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cx('mb-5 flex flex-wrap items-end gap-x-6 gap-y-3', className)}>
      <div className="min-w-[min(100%,18rem)] flex-1">
        {eyebrow && <div className="mb-1 text-xs font-medium text-brand-700">{eyebrow}</div>}
        <h1 className="text-xl font-semibold tracking-tight text-slate-900 sm:text-[22px]">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-500">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Stat({
  label,
  value,
  sub,
  testId,
  icon,
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  sub?: ReactNode;
  testId?: string;
  icon?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cx('min-w-0 rounded-xl border border-slate-200/90 bg-white px-3.5 py-3 shadow-xs', className)}>
      <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
        {icon && <span className="text-slate-400">{icon}</span>}
        <span className="truncate">{label}</span>
      </div>
      <div className="num mt-1 truncate text-xl font-semibold tracking-tight text-slate-900" data-testid={testId}>
        {value}
      </div>
      {sub && <div className="mt-0.5 truncate text-xs text-slate-500">{sub}</div>}
    </div>
  );
}

const BADGE: Record<string, string> = {
  slate: 'bg-slate-100 text-slate-700 ring-slate-200/80',
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-200/80',
  amber: 'bg-amber-50 text-amber-800 ring-amber-200/80',
  red: 'bg-red-50 text-red-700 ring-red-200/80',
  blue: 'bg-sky-50 text-sky-700 ring-sky-200/80',
  indigo: 'bg-brand-50 text-brand-700 ring-brand-200/80',
  brand: 'bg-brand-50 text-brand-700 ring-brand-200/80',
  solid: 'bg-slate-900 text-white ring-slate-900',
};

export function Badge({
  tone = 'slate',
  children,
  className,
  dot,
}: {
  tone?: keyof typeof BADGE;
  children: ReactNode;
  className?: string;
  dot?: boolean;
}) {
  return (
    <span className={cx('inline-flex h-5 items-center gap-1 whitespace-nowrap rounded-md px-1.5 text-[11px] font-medium ring-1 ring-inset', BADGE[tone], className)}>
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}

/** Monospace location / SKU code chip. */
export function Code({ children, className, tone = 'brand' }: { children: ReactNode; className?: string; tone?: 'brand' | 'slate' }) {
  return (
    <span
      className={cx(
        'num inline-flex h-5 items-center whitespace-nowrap rounded-md px-1.5 font-mono text-[11px] font-semibold ring-1 ring-inset',
        tone === 'brand' ? 'bg-brand-50 text-brand-800 ring-brand-200/80' : 'bg-slate-50 text-slate-700 ring-slate-200',
        className,
      )}
    >
      {children}
    </span>
  );
}

export function EmptyState({
  title,
  children,
  icon,
  className,
}: {
  title: string;
  children?: ReactNode;
  icon?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cx('flex flex-col items-center rounded-xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center', className)}>
      {icon && <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-brand-600">{icon}</div>}
      <p className="font-semibold text-slate-800">{title}</p>
      {children && <div className="mt-1.5 max-w-md text-sm text-slate-500">{children}</div>}
    </div>
  );
}

/** Alert / callout strip. */
export function Callout({
  tone = 'info',
  icon,
  title,
  children,
  className,
  role,
}: {
  tone?: 'info' | 'warning' | 'danger' | 'success';
  icon?: ReactNode;
  title?: ReactNode;
  children?: ReactNode;
  className?: string;
  role?: string;
}) {
  const tones = {
    info: 'border-brand-200 bg-brand-50/70 text-brand-900',
    warning: 'border-amber-200 bg-amber-50 text-amber-900',
    danger: 'border-red-200 bg-red-50 text-red-800',
    success: 'border-emerald-200 bg-emerald-50 text-emerald-900',
  };
  return (
    <div role={role} className={cx('flex gap-2.5 rounded-lg border px-3.5 py-2.5 text-sm', tones[tone], className)}>
      {icon && <span className="mt-0.5 opacity-80">{icon}</span>}
      <div className="min-w-0 flex-1">
        {title && <div className="font-semibold">{title}</div>}
        {children}
      </div>
    </div>
  );
}

/* ───────────────────────── Dialog / sheet ───────────────────────── */

/**
 * Modal dialog: centred on wide screens, a bottom sheet on phones. Escape and the backdrop close it.
 */
export function Dialog({
  title,
  description,
  onClose,
  children,
  footer,
  size = 'md',
  ariaLabel,
  testId,
  role = 'dialog',
}: {
  title?: ReactNode;
  description?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  ariaLabel?: string;
  testId?: string;
  role?: 'dialog' | 'alertdialog';
}) {
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    const prev = document.activeElement as HTMLElement | null;
    // Focus the dialog itself unless something inside asked for focus.
    if (panel.current && !panel.current.contains(document.activeElement)) panel.current.focus();
    return () => {
      window.removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
  }, [onClose]);
  const width = { sm: 'sm:max-w-sm', md: 'sm:max-w-md', lg: 'sm:max-w-xl', xl: 'sm:max-w-3xl' }[size];
  return (
    <div className="anim-fade fixed inset-0 z-50 flex items-end justify-center bg-slate-950/40 backdrop-blur-[2px] sm:items-center sm:p-4" onClick={onClose}>
      <div
        ref={panel}
        tabIndex={-1}
        role={role}
        aria-modal="true"
        aria-label={ariaLabel}
        aria-labelledby={!ariaLabel && title ? titleId : undefined}
        data-testid={testId}
        onClick={(e) => e.stopPropagation()}
        className={cx(
          'anim-sheet flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl bg-white shadow-pop outline-none sm:rounded-2xl',
          width,
        )}
      >
        <div className="mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-slate-300 sm:hidden" />
        {title && (
          <header className="flex items-start gap-3 px-5 pb-3 pt-4">
            <div className="min-w-0 flex-1">
              <h2 id={titleId} className="text-base font-semibold tracking-tight text-slate-900">
                {title}
              </h2>
              {description && <p className="mt-1 text-sm leading-relaxed text-slate-500">{description}</p>}
            </div>
            <IconButton label="Close" size="sm" onClick={onClose} className="-mr-1.5 -mt-0.5">
              <IconX size={18} />
            </IconButton>
          </header>
        )}
        <div className={cx('min-h-0 flex-1 overflow-y-auto', title ? 'px-5 pb-5' : '')}>{children}</div>
        {footer && (
          <footer className="flex flex-col-reverse gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-end">
            {footer}
          </footer>
        )}
      </div>
    </div>
  );
}

/** Tracks a CSS media query. */
export function useMediaQuery(query: string) {
  const [match, setMatch] = useState(() => typeof matchMedia !== 'undefined' && matchMedia(query).matches);
  useEffect(() => {
    const mq = matchMedia(query);
    const on = () => setMatch(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [query]);
  return match;
}

export { cx };
