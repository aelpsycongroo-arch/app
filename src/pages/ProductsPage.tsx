import { Fragment, useCallback, useMemo, useRef, useState } from 'react';
import { PackQtyInput } from '../components/BlockPanel';
import { askConfirm } from '../components/confirm';
import { IconBox, IconCheck, IconPencil, IconPin, IconPlus, IconTrash, IconUpload } from '../components/icons';
import {
  Badge,
  Button,
  Code,
  Dialog,
  EmptyState,
  Field,
  IconButton,
  Input,
  PageHeader,
  SearchInput,
  Segmented,
  Select,
  cx,
  useMediaQuery,
} from '../components/ui';
import { floorLabel, locationCode, sortFloors } from '../domain/location';
import { formatPacks, packSizeOf, packTotal } from '../domain/packs';
import type { Block, Floor, InventoryRecord, Product } from '../domain/types';
import { useActiveWarehouse, useStore } from '../store/useStore';
import { useUi } from '../store/ui';

const EMPTY = { sku: '', barcode: '', name: '', category: '', packSize: 1 };

type Loc = { record: InventoryRecord; block?: Block; floor?: Floor; code: string };
type StockFilter = 'all' | 'stocked' | 'unplaced';

export function ProductsPage() {
  const warehouse = useActiveWarehouse();
  const products = useStore((s) => s.products);
  const inventory = useStore((s) => s.inventory);
  const allBlocks = useStore((s) => s.blocks);
  const store = useStore.getState;
  const toast = useUi((s) => s.toast);
  const wide = useMediaQuery('(min-width: 768px)');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [stockFilter, setStockFilter] = useState<StockFilter>('all');
  const [editing, setEditing] = useState<(Omit<Product, 'id'> & { id?: string }) | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [packText, setPackText] = useState('1');
  const importRef = useRef<HTMLInputElement>(null);

  const importJson = async (file: File) => {
    try {
      const data = JSON.parse(await file.text());
      const list = Array.isArray(data) ? data : data?.products;
      if (!Array.isArray(list)) throw new Error('The file has no "products" list.');
      const res = store().importProducts(list);
      toast(
        `Imported ${res.added} new product(s)` +
          (res.existing ? `, ${res.existing} already existed` : '') +
          (res.invalid ? `, ${res.invalid} skipped (no SKU or name)` : '') +
          '.',
        res.added ? 'success' : 'info',
      );
    } catch (e) {
      toast(`Could not import products: ${e instanceof Error ? e.message : e}`, 'error');
    }
  };
  const startEdit = (p: Omit<Product, 'id'> & { id?: string }) => {
    setEditing({ ...p });
    setPackText(String(packSizeOf(p)));
  };

  const blocks = useMemo(() => allBlocks.filter((b) => b.warehouseId === warehouse?.id), [allBlocks, warehouse?.id]);
  const categories = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of products) if (p.category) m.set(p.category, (m.get(p.category) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [products]);

  const locationsOf = (productId: string): Loc[] =>
    inventory
      .filter((r) => r.productId === productId && r.warehouseId === warehouse?.id)
      .map((r) => {
        const block = blocks.find((b) => b.id === r.blockId);
        const floor = block?.floors.find((f) => f.id === r.floorId);
        return { record: r, block, floor, code: block && floor ? locationCode(block, floor) : '?' };
      })
      .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));

  const q = search.trim().toLowerCase();
  const rows = products
    .filter((p) => (!category || p.category === category) && (!q || [p.sku, p.barcode, p.name, p.category].some((v) => v.toLowerCase().includes(q))))
    .sort((a, b) => a.sku.localeCompare(b.sku, undefined, { numeric: true }))
    .map((p) => {
      const locs = locationsOf(p.id);
      return { p, locs, total: locs.reduce((s, l) => s + l.record.quantity, 0) };
    });
  const counts = { all: rows.length, stocked: rows.filter((r) => r.locs.length > 0).length, unplaced: rows.filter((r) => r.locs.length === 0).length };
  const filtered = rows.filter((r) => stockFilter === 'all' || (stockFilter === 'stocked') === r.locs.length > 0);

  const save = () => {
    if (!editing) return;
    const packSize = Number(packText || 1);
    const res = store().saveProduct({ ...editing, packSize: packSize || 1 });
    if (res.error) return toast(res.error, 'error');
    toast(`Saved ${res.product!.sku}.`, 'success');
    if (!editing.id) setExpanded(res.product!.id);
    setEditing(null);
  };
  const remove = async (p: Product) => {
    const ok = await askConfirm({
      title: `Delete ${p.sku}?`,
      message: `“${p.name}” and all of its stock records will be permanently removed.`,
      confirmLabel: 'Delete product',
    });
    if (ok) store().deleteProduct(p.id);
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-5 sm:px-6 sm:py-6">
      <PageHeader
        title="Products"
        description={
          <>
            {products.length} products in the catalog · stock and locations shown for <strong className="font-medium text-slate-700">{warehouse?.name ?? '—'}</strong>
          </>
        }
        actions={
          <>
            <Button icon={<IconUpload size={16} />} onClick={() => importRef.current?.click()}>
              Import products (.json)
            </Button>
            <input
              ref={importRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              aria-label="Import products file"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void importJson(f);
              }}
            />
            <Button variant="primary" icon={<IconPlus size={16} />} onClick={() => startEdit({ ...EMPTY })}>
              Add product
            </Button>
          </>
        }
      />

      {editing && (
        <ProductDialog
          editing={editing}
          setEditing={setEditing}
          packText={packText}
          setPackText={setPackText}
          categories={categories.map(([c]) => c)}
          onSave={save}
        />
      )}

      {products.length === 0 ? (
        <EmptyState title="No products yet" icon={<IconBox size={22} />}>
          Add products here, import a product list (.json), or assign them directly from a block on the Warehouse Map.
        </EmptyState>
      ) : (
        <>
          <div className="mb-3 flex flex-col gap-2.5">
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
              <SearchInput
                placeholder="Search SKU, name, barcode…"
                aria-label="Search products"
                value={search}
                onValueChange={setSearch}
                className="w-full sm:w-80"
              />
              <Segmented
                value={stockFilter}
                onChange={setStockFilter}
                ariaLabel="Filter by stock"
                className="self-start sm:self-auto"
                options={[
                  { id: 'all', label: 'All', count: counts.all },
                  { id: 'stocked', label: 'Placed', count: counts.stocked },
                  { id: 'unplaced', label: 'No location', count: counts.unplaced },
                ]}
              />
              <span className="num whitespace-nowrap text-xs text-slate-500 sm:ml-auto">
                Showing {filtered.length} of {products.length}
              </span>
            </div>
            {categories.length > 0 && (
              <div className="-mx-4 flex min-w-0 items-center gap-1.5 overflow-x-auto px-4 scrollbar-none sm:mx-0 sm:flex-wrap sm:px-0" role="group" aria-label="Filter by category">
                {[['', products.length] as [string, number], ...categories].map(([c, n]) => (
                  <button
                    key={c || '__all'}
                    type="button"
                    aria-pressed={category === c}
                    onClick={() => setCategory(c)}
                    className={cx(
                      'flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium ring-1 ring-inset transition-colors',
                      category === c ? 'bg-slate-900 text-white ring-slate-900' : 'bg-white text-slate-600 ring-slate-200 hover:bg-slate-50 hover:text-slate-900',
                    )}
                  >
                    {c || 'All categories'}
                    <span className={cx('num text-[11px]', category === c ? 'text-slate-300' : 'text-slate-400')}>{n}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {wide ? (
            <div className="overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-xs">
              <table className="w-full text-sm">
                <thead className="border-b border-slate-200/80 bg-slate-50/80 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="py-2.5 pl-4 pr-3">Product</th>
                    <th className="px-3 py-2.5">SKU / barcode</th>
                    <th className="hidden px-3 py-2.5 xl:table-cell">Category</th>
                    <th className="px-3 py-2.5 text-right">In stock</th>
                    <th className="px-3 py-2.5">Locations</th>
                    <th className="py-2.5 pl-3 pr-4 text-right">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered.map(({ p, locs, total }) => {
                    const open = expanded === p.id;
                    const pack = packSizeOf(p);
                    return (
                      <Fragment key={p.id}>
                        <tr className={cx('align-top transition-colors', open ? 'bg-brand-50/40' : 'hover:bg-slate-50/70')} data-testid={`product-row-${p.sku}`}>
                          <td className="py-3 pl-4 pr-3">
                            <div className="font-medium text-slate-900">{p.name}</div>
                            <div className="mt-0.5 flex flex-wrap gap-1.5 text-xs text-slate-500">
                              {pack > 1 ? <span>{pack} units / pack</span> : <span className="text-slate-400">Single units</span>}
                              {p.category && <span className="xl:hidden">· {p.category}</span>}
                            </div>
                          </td>
                          <td className="px-3 py-3">
                            <div className="num font-mono text-[13px] font-medium text-slate-800">{p.sku}</div>
                            {p.barcode && <div className="num font-mono text-xs text-slate-400">{p.barcode}</div>}
                          </td>
                          <td className="hidden px-3 py-3 text-slate-600 xl:table-cell">{p.category || <span className="text-slate-300">—</span>}</td>
                          <td className="px-3 py-3 text-right">
                            <div className={cx('num font-semibold', total ? 'text-slate-900' : 'text-slate-400')}>{total.toLocaleString()}</div>
                            {pack > 1 && total > 0 && <div className="num whitespace-nowrap text-xs text-slate-500">{formatPacks(total, pack)}</div>}
                          </td>
                          <td className="px-3 py-3">
                            <LocationChips locs={locs} pack={pack} />
                          </td>
                          <td className="whitespace-nowrap py-2.5 pl-3 pr-4 text-right">
                            <div className="flex items-center justify-end gap-1">
                              <Button
                                size="sm"
                                variant={open ? 'subtle' : 'secondary'}
                                icon={<IconPin size={14} />}
                                onClick={() => setExpanded(open ? null : p.id)}
                                aria-expanded={open}
                              >
                                Locations
                              </Button>
                              <IconButton size="sm" label={`Edit ${p.sku}`} onClick={() => startEdit(p)}>
                                <IconPencil size={15} />
                              </IconButton>
                              <IconButton size="sm" variant="dangerGhost" label={`Delete ${p.sku}`} onClick={() => void remove(p)}>
                                <IconTrash size={15} />
                              </IconButton>
                            </div>
                          </td>
                        </tr>
                        {open && (
                          <tr className="bg-brand-50/40">
                            <td colSpan={6} className="px-4 pb-4 pt-0">
                              <LocationEditor productId={p.id} packSize={pack} locs={locs} />
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
              {filtered.length === 0 && <p className="p-6 text-center text-sm text-slate-500">No products match the filter.</p>}
            </div>
          ) : (
            <ul className="flex flex-col gap-2">
              {filtered.map(({ p, locs, total }) => {
                const open = expanded === p.id;
                const pack = packSizeOf(p);
                return (
                  <li
                    key={p.id}
                    data-testid={`product-row-${p.sku}`}
                    className={cx('rounded-xl border bg-white shadow-xs', open ? 'border-brand-200' : 'border-slate-200/90')}
                  >
                    <div className="flex items-start gap-3 px-3.5 pt-3">
                      <div className="min-w-0 flex-1">
                        <div className="font-medium leading-snug text-slate-900">{p.name}</div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                          <span className="num font-mono font-medium text-slate-700">{p.sku}</span>
                          {p.barcode && <span className="num font-mono text-slate-400">{p.barcode}</span>}
                          {p.category && <span>· {p.category}</span>}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className={cx('num text-lg font-semibold leading-tight', total ? 'text-slate-900' : 'text-slate-400')}>{total.toLocaleString()}</div>
                        <div className="num whitespace-nowrap text-[11px] text-slate-500">{pack > 1 && total ? formatPacks(total, pack) : 'units'}</div>
                      </div>
                    </div>
                    <div className="px-3.5 py-2.5">
                      <LocationChips locs={locs} pack={pack} />
                    </div>
                    <div className="flex items-center gap-1 border-t border-slate-100 px-2 py-1.5">
                      <Button size="sm" variant={open ? 'subtle' : 'ghost'} icon={<IconPin size={14} />} onClick={() => setExpanded(open ? null : p.id)} aria-expanded={open}>
                        Locations
                      </Button>
                      {pack > 1 && <span className="ml-1 text-[11px] text-slate-400">{pack}/pack</span>}
                      <IconButton size="sm" className="ml-auto" label={`Edit ${p.sku}`} onClick={() => startEdit(p)}>
                        <IconPencil size={15} />
                      </IconButton>
                      <IconButton size="sm" variant="dangerGhost" label={`Delete ${p.sku}`} onClick={() => void remove(p)}>
                        <IconTrash size={15} />
                      </IconButton>
                    </div>
                    {open && (
                      <div className="border-t border-brand-100 bg-brand-50/40 px-3.5 py-3">
                        <LocationEditor productId={p.id} packSize={pack} locs={locs} />
                      </div>
                    )}
                  </li>
                );
              })}
              {filtered.length === 0 && <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">No products match the filter.</p>}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

function LocationChips({ locs, pack }: { locs: Loc[]; pack: number }) {
  if (locs.length === 0)
    return (
      <Badge tone="amber" dot>
        No location
      </Badge>
    );
  return (
    <div className="flex flex-wrap gap-1">
      {locs.map((l) => (
        <span
          key={l.record.id}
          className="num inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-md bg-white px-1.5 text-xs ring-1 ring-inset ring-slate-200"
          title={l.block && l.floor ? `Block ${l.block.code} · ${floorLabel(l.floor)}` : undefined}
        >
          <span className="font-mono font-semibold text-brand-700">{l.code}</span>{' '}
          <span className="text-slate-600">× {l.record.quantity}</span>
          {pack > 1 && <span className="text-slate-400"> ({formatPacks(l.record.quantity, pack)})</span>}
        </span>
      ))}
    </div>
  );
}

function ProductDialog({
  editing,
  setEditing,
  packText,
  setPackText,
  categories,
  onSave,
}: {
  editing: Omit<Product, 'id'> & { id?: string };
  setEditing: (p: (Omit<Product, 'id'> & { id?: string }) | null) => void;
  packText: string;
  setPackText: (v: string) => void;
  categories: string[];
  onSave: () => void;
}) {
  const close = useCallback(() => setEditing(null), [setEditing]);
  const pack = Number(packText || 1);
  return (
    <Dialog
      title={editing.id ? `Edit ${editing.sku}` : 'New product'}
      description={editing.id ? 'Changes apply to every location that holds this product.' : 'SKU and name are required; the rest is optional.'}
      onClose={close}
      size="lg"
      footer={
        <>
          <Button onClick={close}>Cancel</Button>
          <Button type="submit" form="product-form" variant="primary" icon={<IconCheck size={16} />}>
            Save product
          </Button>
        </>
      }
    >
      <form
        id="product-form"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          onSave();
        }}
      >
        <Field label="SKU *">
          <Input value={editing.sku} onChange={(e) => setEditing({ ...editing, sku: e.target.value })} autoFocus aria-label="SKU" className="font-mono" />
        </Field>
        <Field label="Barcode">
          <Input value={editing.barcode} onChange={(e) => setEditing({ ...editing, barcode: e.target.value })} aria-label="Barcode" className="font-mono" />
        </Field>
        <Field label="Product name *" className="sm:col-span-2">
          <Input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} aria-label="Product name" />
        </Field>
        <Field label="Category">
          <Input list="categories" value={editing.category} onChange={(e) => setEditing({ ...editing, category: e.target.value })} aria-label="Category" />
          <datalist id="categories">
            {categories.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </Field>
        <Field label="Units per pack" hint={pack > 1 ? `Stock is entered as packs + loose units, e.g. 56 packs + 6 = ${packTotal(56, 6, pack).toLocaleString()}.` : 'Use 1 if the product is not packed.'}>
          <Input
            type="text"
            inputMode="numeric"
            value={packText}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => setPackText(e.target.value.replace(/[^\d]/g, '').slice(0, 6))}
            className="num"
            aria-label="Units per pack"
          />
        </Field>
      </form>
    </Dialog>
  );
}

function LocationEditor({
  productId,
  packSize,
  locs,
}: {
  productId: string;
  packSize: number;
  locs: { record: InventoryRecord; code: string; block?: Block; floor?: Floor }[];
}) {
  const warehouse = useActiveWarehouse();
  const allBlocks = useStore((s) => s.blocks);
  const store = useStore.getState;
  const toast = useUi((s) => s.toast);
  const blocks = allBlocks
    .filter((b) => b.warehouseId === warehouse?.id)
    .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
  const [blockId, setBlockId] = useState('');
  const [floorId, setFloorId] = useState('');
  const [qty, setQty] = useState('1');
  const [packs, setPacks] = useState('0');
  const block = blocks.find((b) => b.id === blockId);

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-slate-200/90 bg-white p-3 shadow-xs">
      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Stock locations</div>
      {locs.length > 0 ? (
        <ul className="flex flex-col divide-y divide-slate-100 rounded-lg ring-1 ring-slate-200/80">
          {locs.map((l) => (
            <li key={l.record.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
              <Code className="min-w-14 justify-center">{l.code}</Code>
              <span className="min-w-0 flex-1 text-sm text-slate-600">
                Block {l.block?.code} · {l.floor ? floorLabel(l.floor) : '?'}
              </span>
              <PackQtyInput
                packSize={packSize}
                value={l.record.quantity}
                label={`Quantity at ${l.code}`}
                onCommit={(q) => {
                  const err = store().setStockQuantity(l.record.id, q);
                  if (err) toast(err, 'error');
                }}
              />
              <Button size="sm" variant="dangerGhost" onClick={() => store().removeStock(l.record.id)}>
                Remove
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-slate-500">Not stored anywhere in this layout yet.</p>
      )}
      {blocks.length === 0 ? (
        <p className="text-sm text-slate-500">Create blocks on the Warehouse Map before assigning locations.</p>
      ) : (
        <form
          className="flex flex-wrap items-end gap-2.5 border-t border-slate-100 pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            const err = store().assignStock(productId, blockId, floorId, packTotal(Number(packs || 0), Number(qty || 0), packSize));
            if (err) toast(err, 'error');
            else {
              toast('Location assigned.', 'success');
              setQty('1');
              setPacks('0');
            }
          }}
        >
          <Field label="Block">
            <Select
              value={blockId}
              aria-label="Block"
              onChange={(e) => {
                setBlockId(e.target.value);
                setFloorId(blocks.find((b) => b.id === e.target.value)?.floors[0]?.id ?? '');
              }}
            >
              <option value="">Choose…</option>
              {blocks.map((b) => (
                <option key={b.id} value={b.id}>
                  Block {b.code}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Floor">
            <Select value={floorId} onChange={(e) => setFloorId(e.target.value)} disabled={!block} aria-label="Floor">
              {block &&
                sortFloors(block.floors).map((f) => (
                  <option key={f.id} value={f.id}>
                    {floorLabel(f)} ({locationCode(block, f)})
                  </option>
                ))}
            </Select>
          </Field>
          {packSize > 1 && (
            <Field label={`Packs (×${packSize})`}>
              <Input
                inputMode="numeric"
                value={packs}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => setPacks(e.target.value.replace(/[^\d]/g, ''))}
                className="num w-20"
                aria-label="Location packs"
              />
            </Field>
          )}
          <Field label={packSize > 1 ? 'Loose units' : 'Quantity'}>
            <Input
              inputMode="numeric"
              value={qty}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => setQty(e.target.value.replace(/[^\d]/g, ''))}
              className="num w-24"
              aria-label="Location quantity"
            />
          </Field>
          {packSize > 1 && (
            <span className="pb-2 text-sm text-slate-600">
              = <strong className="num text-slate-900">{packTotal(Number(packs || 0), Number(qty || 0), packSize)}</strong> units
            </span>
          )}
          <Button type="submit" variant="primary" icon={<IconPlus size={16} />} disabled={!block || !floorId}>
            Add location
          </Button>
        </form>
      )}
    </div>
  );
}
