import { useEffect, useMemo, useState } from 'react';
import { floorLabel, locationCode, sortFloors } from '../domain/location';
import { formatPacks, packSizeOf } from '../domain/packs';
import type { Block, Warehouse } from '../domain/types';
import { useStore } from '../store/useStore';
import { Badge, Input, cx } from './ui';

interface Loc {
  blockId: string;
  code: string;
  floorName: string;
  quantity: number;
}

interface ProductRow {
  id: string;
  sku: string;
  name: string;
  category: string;
  packSize: number;
  total: number;
  locations: Loc[];
}

interface BlockRow {
  block: Block;
  total: number;
  floors: { code: string; name: string; items: { sku: string; name: string; quantity: number; packSize: number }[] }[];
}

const byCode = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });

/** Totals of every product stored in one warehouse layout, by product and by block. */
export function useStockSummary(warehouse: Warehouse, blocks: Block[]) {
  const inventory = useStore((s) => s.inventory);
  const products = useStore((s) => s.products);
  return useMemo(() => {
    const blockById = new Map(blocks.map((b) => [b.id, b]));
    const productById = new Map(products.map((p) => [p.id, p]));
    const recs = inventory.filter((r) => r.warehouseId === warehouse.id && blockById.has(r.blockId));
    const prodRows = new Map<string, ProductRow>();
    for (const r of recs) {
      const p = productById.get(r.productId);
      const b = blockById.get(r.blockId)!;
      const f = b.floors.find((x) => x.id === r.floorId);
      if (!p || !f) continue;
      let row = prodRows.get(p.id);
      if (!row) prodRows.set(p.id, (row = { id: p.id, sku: p.sku, name: p.name, category: p.category, packSize: packSizeOf(p), total: 0, locations: [] }));
      row.total += r.quantity;
      row.locations.push({ blockId: b.id, code: locationCode(b, f), floorName: floorLabel(f), quantity: r.quantity });
    }
    const byProduct = [...prodRows.values()]
      .map((r) => ({ ...r, locations: r.locations.sort((a, b) => byCode(a.code, b.code)) }))
      .sort((a, b) => byCode(a.sku, b.sku));

    const byBlock: BlockRow[] = [...blocks]
      .sort((a, b) => byCode(a.code, b.code))
      .map((b) => {
        const floors = sortFloors(b.floors).map((f) => {
          const items = recs
            .filter((r) => r.blockId === b.id && r.floorId === f.id)
            .map((r) => {
              const p = productById.get(r.productId);
              return { sku: p?.sku ?? '?', name: p?.name ?? 'Unknown product', quantity: r.quantity, packSize: packSizeOf(p) };
            })
            .sort((x, y) => byCode(x.sku, y.sku));
          return { code: locationCode(b, f), name: floorLabel(f), items };
        });
        return { block: b, floors, total: floors.reduce((s, f) => s + f.items.reduce((t, i) => t + i.quantity, 0), 0) };
      })
      .filter((r) => r.floors.some((f) => f.items.length));

    const units = byProduct.reduce((s, r) => s + r.total, 0);
    return { byProduct, byBlock, units, skuCount: byProduct.length, recordCount: recs.length };
  }, [inventory, products, blocks, warehouse.id]);
}

export function StockSummaryButton({
  warehouse,
  blocks,
  onPickBlock,
  className,
}: {
  warehouse: Warehouse;
  blocks: Block[];
  onPickBlock?: (blockId: string) => void;
  className?: string;
}) {
  const sum = useStockSummary(warehouse, blocks);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        data-testid="stock-total-button"
        onClick={() => setOpen(true)}
        className={cx(
          'flex items-center gap-2 rounded-xl bg-white/95 px-3 py-2 text-left shadow-lg ring-1 ring-slate-200 backdrop-blur hover:bg-white active:scale-[0.98]',
          className,
        )}
      >
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white">
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 8 12 3 3 8v8l9 5 9-5z" />
            <path d="M3 8l9 5 9-5M12 13v8" />
          </svg>
        </span>
        <span className="leading-tight">
          <span className="block text-sm font-bold tabular-nums text-slate-900">{sum.units.toLocaleString()} units</span>
          <span className="block text-[11px] text-slate-500">
            {sum.skuCount} products · Details
          </span>
        </span>
      </button>
      {open && (
        <StockSummaryDialog
          warehouse={warehouse}
          sum={sum}
          onClose={() => setOpen(false)}
          onPickBlock={
            onPickBlock &&
            ((id) => {
              setOpen(false);
              onPickBlock(id);
            })
          }
        />
      )}
    </>
  );
}

function StockSummaryDialog({
  warehouse,
  sum,
  onClose,
  onPickBlock,
}: {
  warehouse: Warehouse;
  sum: ReturnType<typeof useStockSummary>;
  onClose: () => void;
  onPickBlock?: (blockId: string) => void;
}) {
  const [tab, setTab] = useState<'product' | 'block'>('product');
  const [q, setQ] = useState('');
  const [openIds, setOpenIds] = useState<Set<string>>(new Set());
  const query = q.trim().toLowerCase();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const products = sum.byProduct.filter(
    (p) => !query || [p.sku, p.name, p.category].some((v) => v.toLowerCase().includes(query)) || p.locations.some((l) => l.code.toLowerCase().includes(query)),
  );
  const blocks = sum.byBlock.filter(
    (b) => !query || b.block.code.toLowerCase().includes(query) || b.floors.some((f) => f.items.some((i) => `${i.sku} ${i.name}`.toLowerCase().includes(query))),
  );

  const toggle = (id: string) => {
    const next = new Set(openIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setOpenIds(next);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 sm:items-center sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Stock in this layout"
        data-testid="stock-summary"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl"
      >
        <div className="mx-auto mt-2 h-1.5 w-10 rounded-full bg-slate-300 sm:hidden" />
        <header className="flex items-start gap-3 border-b border-slate-200 px-4 py-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-bold">Total stock</h2>
            <p className="truncate text-sm text-slate-500">{warehouse.name}</p>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="rounded-lg px-2 py-1 text-xl text-slate-500 hover:bg-slate-100">
            ✕
          </button>
        </header>
        <div className="grid grid-cols-3 gap-2 px-4 pt-3">
          <Stat label="Total units" value={sum.units.toLocaleString()} />
          <Stat label="Products" value={String(sum.skuCount)} />
          <Stat label="Blocks used" value={String(sum.byBlock.length)} />
        </div>
        <div className="flex flex-col gap-2 border-b border-slate-200 px-4 py-3">
          <div className="grid grid-cols-2 rounded-lg bg-slate-100 p-1 text-sm font-medium">
            {(['product', 'block'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                className={cx('rounded-md py-1.5', tab === t ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500')}
              >
                By {t}
              </button>
            ))}
          </div>
          <Input type="search" placeholder="Search SKU, name or location…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search stock" />
        </div>
        <div className="flex-1 overflow-y-auto">
          {sum.recordCount === 0 ? (
            <p className="p-6 text-center text-sm text-slate-500">No products are stored in this layout yet.</p>
          ) : tab === 'product' ? (
            <ul className="divide-y divide-slate-100">
              {products.map((p) => {
                const open = openIds.has(p.id) || !!query;
                return (
                  <li key={p.id}>
                    <button type="button" onClick={() => toggle(p.id)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-50">
                      <span className={cx('text-slate-400 transition-transform', open && 'rotate-90')}>›</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{p.name}</span>
                        <span className="block text-xs text-slate-500">
                          {p.sku}
                          {p.category && ` · ${p.category}`} · {p.locations.length} location{p.locations.length === 1 ? '' : 's'}
                        </span>
                      </span>
                      <span className="text-right">
                        <span className="block text-base font-bold tabular-nums">{p.total.toLocaleString()}</span>
                        {p.packSize > 1 && <span className="block whitespace-nowrap text-[11px] text-slate-500">{formatPacks(p.total, p.packSize)}</span>}
                      </span>
                    </button>
                    {open && (
                      <ul className="mb-2 ml-10 mr-4 overflow-hidden rounded-lg border border-slate-200">
                        {p.locations.map((l) => (
                          <li key={l.code} className="flex items-center gap-2 border-t border-slate-100 px-3 py-2 text-sm first:border-t-0">
                            <Badge tone="indigo" className="font-mono">
                              {l.code}
                            </Badge>
                            <span className="flex-1 truncate text-slate-500">{l.floorName}</span>
                            <span className="text-right">
                              <span className="font-semibold tabular-nums">{l.quantity.toLocaleString()}</span>
                              {p.packSize > 1 && <span className="ml-1 text-[11px] text-slate-500">({formatPacks(l.quantity, p.packSize)})</span>}
                            </span>
                            {onPickBlock && (
                              <button type="button" onClick={() => onPickBlock(l.blockId)} className="rounded px-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-50">
                                Show
                              </button>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                );
              })}
              {products.length === 0 && <li className="p-6 text-center text-sm text-slate-500">No products match “{q}”.</li>}
            </ul>
          ) : (
            <ul className="divide-y divide-slate-100">
              {blocks.map((b) => (
                <li key={b.block.id} className="px-4 py-3">
                  <div className="mb-2 flex items-center gap-2">
                    <span className="font-bold">Block {b.block.code}</span>
                    <span className="flex-1 text-xs text-slate-500">{b.total.toLocaleString()} units</span>
                    {onPickBlock && (
                      <button type="button" onClick={() => onPickBlock(b.block.id)} className="rounded px-2 py-0.5 text-xs font-medium text-indigo-700 hover:bg-indigo-50">
                        Open block
                      </button>
                    )}
                  </div>
                  <div className="overflow-hidden rounded-lg border border-slate-200">
                    {b.floors
                      .filter((f) => f.items.length)
                      .map((f) => (
                        <div key={f.code} className="border-t border-slate-100 first:border-t-0">
                          <div className="flex items-center gap-2 bg-slate-50 px-3 py-1 text-xs text-slate-500">
                            <Badge tone="indigo" className="font-mono">
                              {f.code}
                            </Badge>
                            {f.name}
                          </div>
                          {f.items.map((i, idx) => (
                            <div key={idx} className="flex items-center gap-2 px-3 py-1.5 text-sm">
                              <span className="min-w-0 flex-1 truncate">
                                {i.name} <span className="text-xs text-slate-400">{i.sku}</span>
                              </span>
                              <span className="text-right">
                                <span className="font-semibold tabular-nums">{i.quantity.toLocaleString()}</span>
                                {i.packSize > 1 && <span className="ml-1 text-[11px] text-slate-500">({formatPacks(i.quantity, i.packSize)})</span>}
                              </span>
                            </div>
                          ))}
                        </div>
                      ))}
                  </div>
                </li>
              ))}
              {blocks.length === 0 && <li className="p-6 text-center text-sm text-slate-500">No blocks match “{q}”.</li>}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-slate-50 px-3 py-2 ring-1 ring-slate-200">
      <div className="text-lg font-bold tabular-nums">{value}</div>
      <div className="text-[11px] uppercase tracking-wide text-slate-500">{label}</div>
    </div>
  );
}
