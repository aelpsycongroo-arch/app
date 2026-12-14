import { lazy, Suspense, useEffect, useRef, useState, type ComponentType } from 'react';
import { ConfirmHost } from './components/confirm';
import {
  IconAlert,
  IconBox,
  IconCheckCircle,
  IconInfo,
  IconListOrder,
  IconMap,
  IconRoute,
  IconSettings,
  IconUpload,
  IconWorker,
} from './components/icons';
import { cx, Spinner } from './components/ui';
import { ImportPage } from './pages/ImportPage';
import { MapPage } from './pages/MapPage';
import { ProductsPage } from './pages/ProductsPage';
import { RoutePage } from './pages/RoutePage';
import { SettingsPage } from './pages/SettingsPage';
import { WorkerPage } from './pages/WorkerPage';
import { useActiveWarehouse, useStore } from './store/useStore';
import { PAGES, useUi, type Page } from './store/ui';

// Loaded on first visit: it brings drag-and-drop and its own seed list
const PickOrderPage = lazy(() => import('./pages/PickOrderPage').then((m) => ({ default: m.PickOrderPage })));

const ICONS: Record<Page, ComponentType<{ size?: number; className?: string }>> = {
  map: IconMap,
  products: IconBox,
  import: IconUpload,
  route: IconRoute,
  order: IconListOrder,
  worker: IconWorker,
  settings: IconSettings,
};

/** Publishes an element's height as a CSS variable (0 while it is hidden). */
function useHeightVar(name: string) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current;
    const set = () => document.documentElement.style.setProperty(name, `${el ? el.offsetHeight : 0}px`);
    set();
    if (!el) return;
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => {
      ro.disconnect();
      document.documentElement.style.setProperty(name, '0px');
    };
  });
  return ref;
}

/** True while a text field has focus on a touch device, i.e. the on-screen keyboard is likely open. */
function useTyping() {
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const coarse = matchMedia('(pointer: coarse)');
    const isText = (el: Element | null) =>
      el instanceof HTMLTextAreaElement ||
      (el instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'submit', 'file', 'range', 'color'].includes(el.type));
    const update = () => setTyping(coarse.matches && isText(document.activeElement));
    const onOut = () => setTimeout(update, 0);
    document.addEventListener('focusin', update);
    document.addEventListener('focusout', onOut);
    return () => {
      document.removeEventListener('focusin', update);
      document.removeEventListener('focusout', onOut);
    };
  }, []);
  return typing;
}

function Logo({ className }: { className?: string }) {
  return <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" className={cx('rounded-lg', className)} />;
}

function SaveState({ compact }: { compact?: boolean }) {
  const saveState = useStore((s) => s.saveState);
  const text = saveState === 'error' ? 'Save failed' : saveState === 'saving' ? 'Saving…' : 'All changes saved';
  return (
    <span
      data-testid={compact ? undefined : 'save-state'}
      title={text}
      role={saveState === 'error' ? 'status' : undefined}
      className={cx(
        'flex items-center gap-1.5 text-xs font-medium',
        saveState === 'error' ? 'text-red-600' : saveState === 'saving' ? 'text-amber-600' : 'text-slate-500',
      )}
    >
      <span
        className={cx(
          'h-2 w-2 shrink-0 rounded-full',
          saveState === 'error' ? 'bg-red-500' : saveState === 'saving' ? 'bg-amber-500' : 'bg-emerald-500',
        )}
      />
      <span className={compact && saveState !== 'error' ? 'sr-only' : ''}>{text}</span>
    </span>
  );
}

function LayoutSwitcher({ className }: { className?: string }) {
  const warehouses = useStore((s) => s.warehouses);
  const updateSettings = useStore((s) => s.updateSettings);
  const active = useActiveWarehouse();
  if (!warehouses.length) return null;
  return (
    <label className={cx('relative flex min-w-0 items-center', className)}>
      <span className="sr-only">Layout</span>
      <IconMap size={15} className="pointer-events-none absolute left-2.5 text-slate-400" />
      <select
        aria-label="Active warehouse layout"
        className="h-9 w-full min-w-0 cursor-pointer appearance-none truncate rounded-lg border border-slate-200 bg-white pl-8 pr-7 text-sm font-medium text-slate-800 shadow-xs hover:border-slate-300 focus:border-brand-500 focus:outline-none focus:ring-[3px] focus:ring-brand-500/15"
        value={active?.id ?? ''}
        onChange={(e) => updateSettings({ activeWarehouseId: e.target.value })}
      >
        {warehouses.map((w) => (
          <option key={w.id} value={w.id}>
            {w.name}
          </option>
        ))}
      </select>
      <svg viewBox="0 0 24 24" className="pointer-events-none absolute right-2 h-4 w-4 text-slate-400" fill="none" stroke="currentColor" strokeWidth={2}>
        <path d="m7 10 5 5 5-5" />
      </svg>
    </label>
  );
}

export default function App() {
  const loaded = useStore((s) => s.loaded);
  const page = useUi((s) => s.page);
  const navigate = useUi((s) => s.navigate);
  const toasts = useUi((s) => s.toasts);
  const activeSessions = useStore((s) => s.sessions.filter((x) => x.status === 'active').length);
  const typing = useTyping();
  // Worker mode hides the app navigation while picking, for a distraction-free screen with its own action bar.
  const activeSessionId = useUi((s) => s.activeSessionId);
  const picking = useStore((s) => page === 'worker' && s.sessions.some((x) => x.id === activeSessionId && x.status === 'active'));
  const headerRef = useHeightVar('--header-h');
  const bottomRef = useHeightVar('--bottomnav-h');

  // A new page starts at the top, not at the previous page's scroll position.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [page]);

  useEffect(() => {
    useStore.getState().init().catch((e) => useUi.getState().toast(`Could not open local database: ${e}`, 'error'));
  }, []);

  if (!loaded)
    return (
      <div className="flex min-h-dvh items-center justify-center gap-3 text-sm text-slate-500">
        <Logo className="h-8 w-8 animate-pulse" />
        Loading warehouse data…
      </div>
    );

  const current = PAGES.find((p) => p.id === page)!;
  const badge = (id: Page) =>
    id === 'worker' && activeSessions > 0 ? (
      <span className="num ml-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-emerald-500 px-1.5 text-[11px] font-semibold text-white">
        {activeSessions}
      </span>
    ) : null;

  return (
    <div className="min-h-dvh md:flex">
      {/* Sidebar: icon rail on tablets, full navigation on desktops */}
      <aside className="sticky top-0 z-30 hidden h-dvh w-[76px] shrink-0 flex-col border-r border-slate-200/90 bg-white md:flex lg:w-60">
        <div className="flex h-14 items-center justify-center gap-2.5 px-3 lg:justify-start lg:px-4">
          <Logo className="h-8 w-8" />
          <div className="hidden min-w-0 leading-tight lg:block">
            <div className="truncate text-sm font-semibold tracking-tight text-slate-900">Warehouse Blueprint</div>
            <div className="text-[11px] text-slate-500">Layout · stock · picking</div>
          </div>
        </div>
        <div className="hidden px-3 pb-2 lg:block">
          <LayoutSwitcher />
        </div>
        <nav className="flex flex-1 flex-col gap-0.5 overflow-y-auto px-2 py-2 lg:px-3" aria-label="Main">
          <div className="mb-1 hidden px-2 text-[11px] font-medium uppercase tracking-wider text-slate-400 lg:block">Workspace</div>
          {PAGES.map((p) => {
            const Icon = ICONS[p.id];
            const on = page === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => navigate(p.id)}
                aria-current={on ? 'page' : undefined}
                aria-label={p.label}
                title={p.label}
                className={cx(
                  'group relative flex flex-col items-center gap-1 rounded-lg px-1 py-2 text-[11px] font-medium transition-colors lg:flex-row lg:gap-2.5 lg:px-2.5 lg:py-2 lg:text-sm',
                  on ? 'bg-brand-50 text-brand-800' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
                )}
              >
                {on && <span className="absolute inset-y-2 left-0 hidden w-[3px] rounded-r-full bg-brand-600 lg:block" />}
                <Icon size={20} className={on ? 'text-brand-600' : 'text-slate-400 group-hover:text-slate-600'} />
                <span className="lg:hidden">{p.short}</span>
                <span className="hidden lg:inline">{p.label}</span>
                <span className="absolute right-1 top-1 lg:static lg:ml-auto">{badge(p.id)}</span>
              </button>
            );
          })}
        </nav>
        <div className="hidden border-t border-slate-100 px-4 py-3 lg:block">
          <SaveState />
        </div>
        <div className="flex justify-center border-t border-slate-100 py-3 lg:hidden">
          <SaveState compact />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top bar: phones and tablets */}
        <header
          ref={headerRef}
          className="sticky top-0 z-20 flex h-[52px] items-center gap-2.5 border-b border-slate-200/90 bg-white/95 px-3 backdrop-blur lg:hidden"
        >
          <Logo className="h-7 w-7 md:hidden" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[15px] font-semibold tracking-tight text-slate-900">{current.label}</div>
          </div>
          <LayoutSwitcher className="max-w-[46vw] md:max-w-xs" />
          <span className="md:hidden">
            <SaveState compact />
          </span>
        </header>

        <main className="flex-1 pb-[var(--bottomnav-h,0px)]">
          {page === 'map' && <MapPage />}
          {page === 'products' && <ProductsPage />}
          {page === 'import' && <ImportPage />}
          {page === 'route' && <RoutePage />}
          {page === 'order' && (
            <Suspense
              fallback={
                <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-500">
                  <Spinner /> Loading…
                </div>
              }
            >
              <PickOrderPage />
            </Suspense>
          )}
          {page === 'worker' && <WorkerPage />}
          {page === 'settings' && <SettingsPage />}
        </main>
      </div>

      {/* Bottom navigation: phones */}
      <nav
        ref={bottomRef}
        aria-label="Main"
        className={cx(
          'fixed inset-x-0 bottom-0 z-20 grid grid-cols-7 border-t border-slate-200/90 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden',
          (typing || picking) && 'hidden',
        )}
      >
        {PAGES.map((p) => {
          const Icon = ICONS[p.id];
          const on = page === p.id;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => navigate(p.id)}
              aria-current={on ? 'page' : undefined}
              aria-label={p.label}
              className={cx('relative flex h-[58px] min-w-0 flex-col items-center justify-center gap-1 text-[10.5px] font-medium', on ? 'text-brand-700' : 'text-slate-500')}
            >
              <span className={cx('flex h-7 w-11 items-center justify-center rounded-full transition-colors', on && 'bg-brand-100/80')}>
                <Icon size={20} className={on ? 'text-brand-700' : 'text-slate-500'} />
              </span>
              {p.short}
              {p.id === 'worker' && activeSessions > 0 && (
                <span className="num absolute right-[18%] top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-emerald-500 px-1 text-[10px] font-semibold text-white">
                  {activeSessions}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div
        style={{ ['--toast-extra' as string]: picking ? '84px' : '0px' }}
        className="pointer-events-none fixed inset-x-3 bottom-[calc(var(--bottomnav-h,0px)+var(--toast-extra)+12px)] z-[60] flex flex-col items-center gap-2 md:inset-x-auto md:bottom-5 md:right-5 md:items-end"
        aria-live="polite"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            role={t.tone === 'error' ? 'alert' : 'status'}
            className="anim-pop pointer-events-auto flex w-full max-w-sm items-start gap-2.5 rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-sm text-slate-800 shadow-pop"
          >
            {t.tone === 'error' ? (
              <IconAlert size={18} className="mt-px text-red-600" />
            ) : t.tone === 'success' ? (
              <IconCheckCircle size={18} className="mt-px text-emerald-600" />
            ) : (
              <IconInfo size={18} className="mt-px text-brand-600" />
            )}
            <span className="min-w-0 leading-snug">{t.text}</span>
          </div>
        ))}
      </div>
      <ConfirmHost />
    </div>
  );
}
