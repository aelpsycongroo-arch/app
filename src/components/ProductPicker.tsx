import { useMemo, useState, type ReactNode } from 'react';
import { packSizeOf } from '../domain/packs';
import type { Product } from '../domain/types';
import { Input, cx } from './ui';

/** Fewer characters than this show no results (an exact SKU/barcode match is still shown). */
export const MIN_SEARCH_CHARS = 2;
const MAX_RESULTS = 40;

/**
 * Search products by SKU, barcode and name at once. Every word typed must appear somewhere
 * (anywhere inside the name, not only at its start): "cheese" finds "Cheese Ball 42g" and
 * "Ham & Cheese Toast"; "ball 42" finds "Cheese Ball 42g".
 */
export function searchProducts(products: Product[], query: string): { results: Product[]; total: number; tooShort: boolean } {
  const q = query.trim().toLowerCase();
  if (!q) return { results: [], total: 0, tooShort: true };
  const exact = products.filter((p) => p.sku.toLowerCase() === q || (p.barcode && p.barcode.toLowerCase() === q));
  if (q.replace(/\s/g, '').length < MIN_SEARCH_CHARS) return { results: exact, total: exact.length, tooShort: exact.length === 0 };
  const words = q.split(/\s+/);
  const rank = (p: Product) => {
    const sku = p.sku.toLowerCase();
    const name = p.name.toLowerCase();
    if (sku === q || p.barcode.toLowerCase() === q) return 0;
    if (sku.startsWith(q)) return 1;
    if (name.startsWith(q)) return 2;
    if (new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(q)}`, 'u').test(name)) return 3; // a word starts with it
    if (name.includes(q)) return 4;
    return 5;
  };
  const matches = products
    .filter((p) => {
      const hay = `${p.sku} ${p.barcode} ${p.name}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    })
    .map((p) => ({ p, r: rank(p) }))
    .sort((a, b) => a.r - b.r || a.p.name.localeCompare(b.p.name, undefined, { numeric: true }))
    .map((x) => x.p);
  return { results: matches.slice(0, MAX_RESULTS), total: matches.length, tooShort: false };
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Wrap every searched word found in `text` in a highlight. */
function highlight(text: string, query: string): ReactNode {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return text;
  const re = new RegExp(`(${words.map(escapeRe).sort((a, b) => b.length - a.length).join('|')})`, 'gi');
  return text.split(re).map((part, i) =>
    i % 2 === 1 ? (
      <mark key={i} className="rounded-sm bg-amber-200/80 px-0 text-inherit">
        {part}
      </mark>
    ) : (
      part
    ),
  );
}

export function ProductPicker({
  products,
  value,
  onChange,
  ariaLabel = 'Product',
  autoFocus,
  compact,
}: {
  products: Product[];
  value: Product | null;
  onChange: (p: Product | null) => void;
  ariaLabel?: string;
  autoFocus?: boolean;
  /** Smaller result list (for table cells). */
  compact?: boolean;
}) {
  const [query, setQuery] = useState('');
  const { results, total, tooShort } = useMemo(() => searchProducts(products, query), [products, query]);

  if (value) {
    const pack = packSizeOf(value);
    return (
      <div className="flex items-center gap-2 rounded-lg border border-brand-300 bg-white px-2 py-1.5" data-testid="picked-product">
        <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-700">{value.sku}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-slate-900">{value.name}</span>
          {pack > 1 && <span className="block text-[11px] text-slate-500">{pack} per pack</span>}
        </span>
        <button
          type="button"
          onClick={() => {
            onChange(null);
            setQuery('');
          }}
          className="shrink-0 rounded px-2 py-1 text-xs font-semibold text-brand-700 hover:bg-brand-50"
        >
          Change
        </button>
      </div>
    );
  }

  const pick = (p: Product) => {
    onChange(p);
    setQuery('');
  };

  return (
    <div className="flex flex-col gap-1">
      <Input
        type="search"
        value={query}
        autoFocus={autoFocus}
        autoComplete="off"
        enterKeyHint="search"
        placeholder="Search SKU or name…"
        aria-label={ariaLabel}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return;
          e.preventDefault(); // never submit the surrounding form from the search box
          // A barcode scanner types the code and presses Enter: pick an exact or single match.
          const q = query.trim().toLowerCase();
          const exact = results.find((p) => p.sku.toLowerCase() === q || p.barcode.toLowerCase() === q);
          if (exact) pick(exact);
          else if (results.length === 1) pick(results[0]);
        }}
      />
      {query.trim() && tooShort ? (
        <p className="px-1 text-xs text-slate-500">Type at least {MIN_SEARCH_CHARS} letters or digits…</p>
      ) : !query.trim() ? (
        <p className="px-1 text-xs text-slate-500">Type part of the name (e.g. “cheese”) or the SKU.</p>
      ) : results.length === 0 ? (
        <p className="px-1 text-xs text-slate-500">No product matches “{query.trim()}”.</p>
      ) : (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div className="flex bg-slate-50 px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            <span className={compact ? 'w-24' : 'w-32'}>SKU</span>
            <span className="flex-1">Product name</span>
          </div>
          {/* Keep the focus in the search box while a result is tapped: otherwise the phone keyboard
              closes first, the sheet resizes, and the tap lands on the wrong spot (or nothing). */}
          <ul
            className={cx('overflow-y-auto overscroll-contain', compact ? 'max-h-48' : 'max-h-64')}
            role="listbox"
            aria-label="Matching products"
            onMouseDown={(e) => e.preventDefault()}
          >
            {results.map((p) => (
              <li key={p.id} role="option" aria-selected={false}>
                <button
                  type="button"
                  onClick={() => pick(p)}
                  className="flex w-full items-center border-t border-slate-100 px-2 py-2 text-left text-sm hover:bg-brand-50 active:bg-brand-100"
                >
                  <span className={cx('shrink-0 truncate pr-2 font-mono text-xs text-slate-600', compact ? 'w-24' : 'w-32')}>{highlight(p.sku, query)}</span>
                  <span className="min-w-0 flex-1 text-slate-900">{highlight(p.name, query)}</span>
                </button>
              </li>
            ))}
          </ul>
          {total > results.length && (
            <p className="border-t border-slate-100 px-2 py-1 text-[11px] text-slate-500">
              Showing {results.length} of {total} — type more to narrow down.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
