import { useMemo, useState } from 'react';
import { askConfirm } from '../../components/confirm';
import { IconReturn, IconTrash, IconWorker } from '../../components/icons';
import { ProductPicker } from '../../components/ProductPicker';
import { Badge, Button, Card, EmptyState, Field, IconButton, Input, NumberInput, Segmented, Select } from '../../components/ui';
import { formatDay, fmt, NoOutgoing, plural, units, useOutgoing, type Toast } from './shared';
import { loadedGoods, mergeEmployees, personKey, personLabel, returnTarget } from '../../domain/dispatch';
import type { MovementPerson, Product } from '../../domain/types';
import { useStore } from '../../store/useStore';

type Mode = 'return' | 'repReturn';
interface Draft {
  qty: number;
  /** `${blockId}|${floorId}` */
  loc: string;
}

/**
 * Returns: a distribution employee (chosen from the names found in uploaded documents) or a sales
 * representative (name typed) brings goods back; confirming puts them on the outgoing blocks.
 */
export function ReturnsTab({ toast }: { toast: Toast }) {
  const products = useStore((s) => s.products);
  const inventory = useStore((s) => s.inventory);
  const movements = useStore((s) => s.movements);
  const saved = useStore((s) => s.settings.employees);
  const { warehouseId, locations } = useOutgoing();

  const [mode, setModeState] = useState<Mode>('return');
  const [employee, setEmployee] = useState('');
  const [repName, setRepName] = useState('');
  const [draft, setDraft] = useState<Record<string, Draft>>({});
  const [extra, setExtra] = useState<string[]>([]);
  const [picking, setPicking] = useState(false);

  // Employees come only from documents: the saved list plus anyone already dispatched to
  const employees = useMemo(() => {
    let list: MovementPerson[] = saved ?? [];
    for (const m of movements) if (m.kind === 'dispatch' && m.person) list = mergeEmployees(list, m.person);
    return list;
  }, [saved, movements]);
  const repNames = useMemo(
    () => [...new Set(movements.filter((m) => m.kind === 'repReturn' && m.person).map((m) => m.person!.name))].sort((a, b) => a.localeCompare(b)),
    [movements],
  );
  const person: MovementPerson | null =
    mode === 'return' ? (employees.find((p) => personKey(p) === employee) ?? null) : repName.trim() ? { name: repName.trim() } : null;

  const loaded = useMemo(() => (mode === 'return' && person ? loadedGoods(movements, person) : { day: null, products: [] }), [mode, person, movements]);
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  const reset = () => {
    setDraft({});
    setExtra([]);
    setPicking(false);
  };
  const setMode = (m: Mode) => {
    setModeState(m);
    reset();
  };

  const defaultLoc = (productId: string) => {
    const t = returnTarget(productId, locations, inventory);
    return t ? `${t.blockId}|${t.floorId}` : '';
  };
  const lineOf = (productId: string): Draft => draft[productId] ?? { qty: 0, loc: defaultLoc(productId) };
  const update = (productId: string, patch: Partial<Draft>) => setDraft((d) => ({ ...d, [productId]: { ...lineOf(productId), ...patch } }));

  const loadedIds = loaded.products.flatMap((p) => (p.productId && byId.has(p.productId) ? [p.productId] : []));
  const notInCatalog = loaded.products.length - loadedIds.length;
  const rows = [...loadedIds, ...extra.filter((id) => !loadedIds.includes(id))];
  const chosen = rows.map((id) => ({ id, ...lineOf(id) })).filter((l) => l.qty > 0);
  const total = chosen.reduce((a, l) => a + l.qty, 0);

  const add = (p: Product | null) => {
    if (!p) return;
    if (!rows.includes(p.id)) setExtra((x) => [...x, p.id]);
    if (!lineOf(p.id).qty) update(p.id, { qty: 1 });
    setPicking(false);
  };

  const confirm = async () => {
    if (!warehouseId || !person) return;
    const ok = await askConfirm({
      title: 'Confirm the return?',
      message: `${units(total)} of ${plural(chosen.length, 'product')} from ${personLabel(person)} will be put back on the outgoing blocks.`,
      confirmLabel: 'Confirm return',
      tone: 'primary',
    });
    if (!ok) return;
    const r = useStore.getState().confirmReturn({
      kind: mode,
      warehouseId,
      person,
      lines: chosen.map((l) => {
        const [blockId, floorId] = l.loc.split('|');
        return { productId: l.id, quantity: l.qty, blockId, floorId };
      }),
    });
    if (r.error) return toast(r.error, 'error');
    toast(`Return recorded: ${units(total)} back on the outgoing blocks.`, 'success');
    reset();
    if (mode === 'repReturn') setRepName('');
  };

  return (
    <div className="space-y-4">
      <Segmented
        className="flex w-full sm:w-auto"
        ariaLabel="Return type"
        value={mode}
        onChange={setMode}
        options={[
          { id: 'return', label: 'Distributor return' },
          { id: 'repReturn', label: 'Sales rep return' },
        ]}
      />

      {!locations.length && <NoOutgoing warehouseId={warehouseId} />}

      <Card
        title={mode === 'return' ? 'Distributor return' : 'Sales representative return'}
        description={
          mode === 'return'
            ? 'Goods a distribution employee brings back. Employees are added only from the names in uploaded movement documents (Түгээгч).'
            : 'Goods a sales representative brings back. Type their name.'
        }
        icon={<IconReturn size={18} />}
      >
        {mode === 'return' ? (
          employees.length ? (
            <Field label="Distribution employee">
              <Select
                className="w-full"
                aria-label="Distribution employee"
                value={employee}
                onChange={(e) => {
                  setEmployee(e.target.value);
                  reset();
                }}
              >
                <option value="">Choose an employee…</option>
                {employees.map((p) => (
                  <option key={personKey(p)} value={personKey(p)}>
                    {personLabel(p)}
                  </option>
                ))}
              </Select>
            </Field>
          ) : (
            <EmptyState title="No employees yet" icon={<IconWorker size={20} />}>
              Upload a movement document in the Document tab. The employee named in it (Түгээгч) is added here automatically.
            </EmptyState>
          )
        ) : (
          <Field label="Sales representative">
            <Input
              aria-label="Sales representative"
              placeholder="Name"
              value={repName}
              list="rep-names"
              autoComplete="off"
              onChange={(e) => setRepName(e.target.value)}
            />
            <datalist id="rep-names">
              {repNames.map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
          </Field>
        )}

        {person && (
          <div className="mt-4">
            {mode === 'return' && (
              <p className="mb-2 text-xs text-slate-500">
                {loaded.day
                  ? `Loaded on ${formatDay(loaded.day)}, less what was already returned. Enter what came back.`
                  : 'Nothing was dispatched to this employee yet. Add the returned products below.'}
                {notInCatalog > 0 && ` ${notInCatalog} loaded product${notInCatalog === 1 ? ' is' : 's are'} not in the catalog and cannot be returned to stock.`}
              </p>
            )}
            {rows.length > 0 && (
              <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200" data-testid="return-lines">
                {rows.map((id) => {
                  const p = byId.get(id)!;
                  const l = lineOf(id);
                  const info = loaded.products.find((x) => x.productId === id);
                  return (
                    <li key={id} className="px-3 py-2.5" data-testid="return-line">
                      <div className="flex items-start gap-2">
                        <div className="min-w-0 flex-1 text-sm leading-snug text-slate-900 [overflow-wrap:anywhere]">
                          {p.name}
                          {info && (
                            <div className="text-xs text-slate-500">
                              loaded {fmt(info.dispatched)}
                              {info.returned > 0 && ` · returned ${fmt(info.returned)}`}
                            </div>
                          )}
                        </div>
                        {!info && (
                          <IconButton label={`Remove ${p.name}`} onClick={() => setExtra((x) => x.filter((v) => v !== id))}>
                            <IconTrash size={16} />
                          </IconButton>
                        )}
                      </div>
                      <div className="mt-2 grid grid-cols-[6rem_1fr] gap-2">
                        <NumberInput aria-label={`Returned quantity of ${p.name}`} value={l.qty} min={0} onCommit={(qty) => update(id, { qty })} />
                        <Select
                          className="w-full"
                          aria-label={`Put ${p.name} on`}
                          value={l.loc}
                          onChange={(e) => update(id, { loc: e.target.value })}
                          disabled={!locations.length}
                        >
                          {locations.map((x) => (
                            <option key={x.floorId} value={`${x.blockId}|${x.floorId}`}>
                              {x.label}
                            </option>
                          ))}
                        </Select>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            <div className="mt-3">
              {picking ? (
                <ProductPicker products={products} value={null} onChange={add} ariaLabel="Returned product" autoFocus />
              ) : (
                <Button size="sm" variant="secondary" icon={<IconReturn size={14} />} onClick={() => setPicking(true)}>
                  Add a product
                </Button>
              )}
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4">
              <Button variant="primary" icon={<IconReturn size={16} />} disabled={!total || !locations.length} onClick={() => void confirm()}>
                Confirm return
              </Button>
              {total > 0 && (
                <Badge tone="brand">
                  {units(total)} · {plural(chosen.length, 'product')}
                </Badge>
              )}
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
