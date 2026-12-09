import { useMemo, useState } from 'react';
import { Blueprint, BlueprintLegend, type BlueprintPath } from '../components/Blueprint';
import { askConfirm } from '../components/confirm';
import { IconAlert, IconBlock, IconBox, IconEntrance, IconLayers, IconRoute, IconTrash, IconUpload, IconWalk, IconWorker } from '../components/icons';
import { ZoomPan } from '../components/ZoomPan';
import { Button, Callout, EmptyState, Field, PageHeader, Select, Stat, cx } from '../components/ui';

const CELL_PX = 32;
import { formatDistance } from '../domain/format';
import { planRoute } from '../domain/routing';
import type { AccessPoint, PickList, RoutePlan, StopPick, Warehouse } from '../domain/types';
import { useActiveWarehouse, useStore } from '../store/useStore';
import { useUi } from '../store/ui';

export function RoutePage() {
  const warehouse = useActiveWarehouse();
  const allLists = useStore((s) => s.pickLists);
  const selectedId = useUi((s) => s.selectedPickListId);
  const lists = useMemo(
    () => allLists.filter((l) => l.warehouseId === warehouse?.id).sort((a, b) => b.createdAt - a.createdAt),
    [allLists, warehouse?.id],
  );
  if (!warehouse)
    return (
      <div className="mx-auto max-w-3xl px-4 py-8">
        <EmptyState title="No warehouse layout yet" icon={<IconRoute size={22} />}>
          Create a layout on the Warehouse Map first.
        </EmptyState>
      </div>
    );
  const list = lists.find((l) => l.id === selectedId) ?? lists[0];
  if (!list)
    return (
      <div className="mx-auto max-w-3xl px-4 py-8">
        <EmptyState title="No picking lists yet" icon={<IconRoute size={22} />}>
          <p className="mb-4">Import a spreadsheet to create a picking list for {warehouse.name}.</p>
          <Button variant="primary" icon={<IconUpload size={16} />} onClick={() => useUi.getState().navigate('import')}>
            Import picking list
          </Button>
        </EmptyState>
      </div>
    );
  return <RouteView key={list.id} warehouse={warehouse} list={list} lists={lists} />;
}

export function usePointChoice(warehouse: Warehouse) {
  const entrances = warehouse.points.filter((p) => p.kind === 'entrance');
  const exits = warehouse.points.filter((p) => p.kind === 'exit');
  const [startId, setStartId] = useState(entrances[0]?.id ?? warehouse.points[0]?.id ?? '');
  const [endId, setEndId] = useState(exits[0]?.id ?? entrances[0]?.id ?? '');
  const start = warehouse.points.find((p) => p.id === startId) ?? entrances[0] ?? warehouse.points[0];
  const end = warehouse.points.find((p) => p.id === endId) ?? exits[0] ?? start;
  return { entrances, exits, start, end, setStartId, setEndId };
}

function RouteView({ warehouse, list, lists }: { warehouse: Warehouse; list: PickList; lists: PickList[] }) {
  const allBlocks = useStore((s) => s.blocks);
  const settings = useStore((s) => s.settings);
  const inventory = useStore((s) => s.inventory);
  const ui = useUi();
  const blocks = useMemo(() => allBlocks.filter((b) => b.warehouseId === warehouse.id), [allBlocks, warehouse.id]);
  const { entrances, exits, start, end, setStartId, setEndId } = usePointChoice(warehouse);
  const [focus, setFocus] = useState<number | null>(null);

  const plan = useMemo(
    () => (start && end ? planRoute({ warehouse, blocks, lines: list.lines, start, end, aisleOnly: settings.aisleOnly }) : null),
    [warehouse, blocks, list.lines, start, end, settings.aisleOnly],
  );

  if (!start || !end) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-8">
        <EmptyState title="This layout has no entrance" icon={<IconEntrance size={22} />}>
          Add an entrance (and optionally an exit) on the Warehouse Map.
        </EmptyState>
      </div>
    );
  }

  const m = (cells: number) => formatDistance(cells, settings.cellSizeMeters);
  const units = list.lines.reduce((s, l) => s + l.quantity, 0);
  const floorsTouched = plan ? new Set(plan.stops.flatMap((s) => s.picks.map((p) => p.floorId))).size : 0;
  const stockShort = list.lines.filter((l) => {
    const inv = inventory.find((r) => r.productId === l.productId && r.blockId === l.blockId && r.floorId === l.floorId);
    return !inv || inv.quantity < l.quantity;
  });

  const paths: BlueprintPath[] = plan
    ? [
        ...plan.stops.map((s, i) => ({ points: s.path, variant: (focus === i ? 'active' : 'route') as BlueprintPath['variant'] })),
        { points: plan.finalLeg.path, variant: focus === plan.stops.length ? 'active' : 'route' },
      ]
    : [];

  const startSession = () => {
    if (!plan) return;
    const id = useStore.getState().startSession(list, plan);
    ui.setActiveSession(id);
    ui.navigate('worker');
  };
  const blockAt = (px: number, py: number) => {
    const x = Math.floor(px / CELL_PX);
    const y = Math.floor(py / CELL_PX);
    return blocks.some((b) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h);
  };

  return (
    <div className="mx-auto max-w-[1600px] px-4 py-5 sm:px-6 sm:py-6">
      <PageHeader
        title="Picking route"
        description={`${list.name} · created ${new Date(list.createdAt).toLocaleString()}${list.sourceFileName ? ` from ${list.sourceFileName}` : ''}`}
        actions={
          <Button
            variant="dangerGhost"
            icon={<IconTrash size={16} />}
            onClick={async () => {
              const ok = await askConfirm({
                title: `Delete picking list “${list.name}”?`,
                message: 'The list and its planned route are removed. Picking sessions already started are kept.',
                confirmLabel: 'Delete list',
              });
              if (ok) {
                useStore.getState().deletePickList(list.id);
                ui.setSelectedPickList(null);
              }
            }}
          >
            Delete list
          </Button>
        }
      />

      <div className="mb-4 grid gap-3 rounded-xl border border-slate-200/90 bg-white p-3 shadow-xs sm:grid-cols-3">
        <Field label="Picking list">
          <Select value={list.id} onChange={(e) => ui.setSelectedPickList(e.target.value)} aria-label="Picking list" className="w-full">
            {lists.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name} — {new Date(l.createdAt).toLocaleString()}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Start at (entrance)">
          <Select value={start.id} onChange={(e) => setStartId(e.target.value)} aria-label="Entrance" className="w-full">
            {(entrances.length ? entrances : warehouse.points).map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Finish at (exit)">
          <Select value={end.id} onChange={(e) => setEndId(e.target.value)} aria-label="Exit" className="w-full">
            {[...exits, ...entrances].map((p: AccessPoint) => (
              <option key={p.id} value={p.id}>
                {p.kind === 'entrance' ? `Back to ${p.label}` : p.label}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      {plan && (
        <div className="mb-4 grid grid-cols-2 gap-2.5 lg:grid-cols-4" data-testid="route-summary">
          <Stat label="Total walking distance" icon={<IconWalk size={15} />} value={m(plan.totalDistance)} testId="total-distance" />
          <Stat label="Blocks to visit" icon={<IconBlock size={15} />} value={String(plan.stops.length)} testId="block-count" />
          <Stat label="Floors to pick from" icon={<IconLayers size={15} />} value={String(floorsTouched)} />
          <Stat label="Items / units" icon={<IconBox size={15} />} value={`${list.lines.length} / ${units.toLocaleString()}`} />
        </div>
      )}

      <Warnings plan={plan} stockShortCount={stockShort.length} />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_440px]">
        <div className="min-w-0">
          <div className="overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-xs">
            {plan && (
              <ZoomPan
                className="h-[52dvh] min-h-72 xl:h-[calc(100dvh-20rem)] xl:min-h-[420px]"
                contentWidth={warehouse.width * CELL_PX}
                contentHeight={warehouse.height * CELL_PX}
                fitKey={warehouse.id}
                canPanAt={(px, py) => !blockAt(px, py)}
                onPanTap={() => setFocus(null)}
              >
                <div className="rounded-[3px] bg-white shadow-pop ring-1 ring-slate-300/70">
                  <Blueprint
                    warehouse={warehouse}
                    blocks={blocks}
                    routeBlockIds={new Set(plan.stops.map((s) => s.blockId))}
                    currentBlockId={focus !== null ? plan.stops[focus]?.blockId : null}
                    stopNumbers={new Map(plan.stops.map((s, i) => [s.blockId, i + 1]))}
                    paths={paths}
                    activePointIds={new Set([start.id, end.id])}
                    onBlockClick={(b) => {
                      const i = plan.stops.findIndex((s) => s.blockId === b.id);
                      setFocus(i >= 0 ? i : null);
                    }}
                    cellPx={CELL_PX}
                  />
                </div>
              </ZoomPan>
            )}
            <div className="border-t border-slate-100 px-4 py-2">
              <BlueprintLegend items={['route', 'current', 'empty', 'aisle', 'wall', 'points']} />
            </div>
          </div>
        </div>

        <aside className="min-w-0">
          {plan && (
            <section className="rounded-xl border border-slate-200/90 bg-white shadow-xs">
              <header className="flex items-center gap-3 border-b border-slate-100 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <h2 className="text-[15px] font-semibold tracking-tight text-slate-900">Route & picking instructions</h2>
                  <p className="text-[13px] text-slate-500">Tap a stop to highlight its path.</p>
                </div>
                <Button variant="success" onClick={startSession} disabled={plan.stops.length === 0} data-testid="start-picking" icon={<IconWorker size={16} />}>
                  Start picking
                </Button>
              </header>
              <ol className="relative px-4 py-4" data-testid="stop-list">
                <span className="absolute bottom-8 left-[31px] top-8 w-0.5 bg-gradient-to-b from-emerald-300 via-brand-200 to-red-300" aria-hidden="true" />
                <TimelineNode tone="start" title={`Start at ${start.label}`} sub="Entrance" />
                {plan.stops.map((s, i) => (
                  <li key={s.blockId} className="relative">
                    <WalkLeg text={`Walk ${m(s.distance)} to Block ${s.blockCode}`} />
                    <div className="flex gap-3">
                      <span
                        className={cx(
                          'num relative z-[1] mt-2.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white ring-4 ring-white',
                          focus === i ? 'bg-emerald-600' : 'bg-brand-700',
                        )}
                      >
                        {i + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => setFocus(focus === i ? null : i)}
                        className={cx(
                          'min-w-0 flex-1 rounded-xl border p-3 text-left transition-colors',
                          focus === i ? 'border-emerald-400 bg-emerald-50/60 ring-2 ring-emerald-500/15' : 'border-slate-200 bg-white hover:border-brand-200 hover:bg-brand-50/30',
                        )}
                        data-testid={`stop-${i + 1}`}
                        aria-pressed={focus === i}
                      >
                        <div className="mb-2 flex items-center gap-2">
                          <span className="text-sm font-bold tracking-wide text-slate-900">BLOCK {s.blockCode}</span>
                          <span className="num ml-auto text-xs text-slate-500">
                            {s.picks.length} item(s) · {new Set(s.picks.map((p) => p.floorId)).size} floor(s)
                          </span>
                        </div>
                        <PickTable picks={s.picks} />
                      </button>
                    </div>
                  </li>
                ))}
                <li className="relative">
                  <WalkLeg text={`Walk ${m(plan.finalLeg.distance)} to ${end.label}`} />
                </li>
                <TimelineNode tone="end" title={`Finish at ${end.label}`} sub={end.kind === 'exit' ? 'Exit' : 'Back to entrance'} />
              </ol>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}

function TimelineNode({ tone, title, sub }: { tone: 'start' | 'end'; title: string; sub: string }) {
  return (
    <li className="relative flex items-center gap-3">
      <span
        className={cx(
          'relative z-[1] flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[10px] font-extrabold text-white ring-4 ring-white',
          tone === 'start' ? 'bg-emerald-600' : 'bg-red-600',
        )}
      >
        {tone === 'start' ? 'IN' : 'OUT'}
      </span>
      <div className="min-w-0">
        <div className="text-sm font-semibold text-slate-900">{title}</div>
        <div className="text-xs text-slate-500">{sub}</div>
      </div>
    </li>
  );
}

function WalkLeg({ text }: { text: string }) {
  return (
    <div className="flex items-center gap-2 py-2 pl-11 text-xs font-medium text-slate-500">
      <IconWalk size={14} className="text-slate-400" />
      {text}
    </div>
  );
}

/** Picks grouped floor by floor. */
export function PickTable({ picks }: { picks: StopPick[] }) {
  const byFloor = new Map<number, StopPick[]>();
  for (const p of picks) byFloor.set(p.floorLevel, [...(byFloor.get(p.floorLevel) ?? []), p]);
  return (
    <div className="flex flex-col gap-1.5">
      {[...byFloor.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([level, items]) => (
          <div key={level} className="overflow-hidden rounded-lg bg-slate-50/80 ring-1 ring-inset ring-slate-200/70">
            <div className="flex items-center gap-1.5 border-b border-slate-200/60 px-2.5 py-1 text-[11px] font-semibold text-brand-800">
              <IconLayers size={13} className="text-brand-500" />
              Floor {level}
            </div>
            <ul className="divide-y divide-slate-200/60">
              {items.map((p) => (
                <li key={p.lineId} className="flex items-baseline gap-2 px-2.5 py-1.5 text-sm">
                  <span className="min-w-0 flex-1 text-slate-800">
                    {p.productName} <span className="num font-mono text-[11px] text-slate-400">({p.sku})</span>
                  </span>
                  <span className="num whitespace-nowrap font-semibold text-slate-900">× {p.quantity}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
    </div>
  );
}

function Warnings({ plan, stockShortCount }: { plan: RoutePlan | null; stockShortCount: number }) {
  if (!plan) return null;
  const items: string[] = [];
  for (const u of plan.unreachable) {
    items.push(`Block ${u.blockCode} cannot be reached from the chosen entrance (${u.picks.length} item(s) left out). Check walls/aisles around it.`);
  }
  if (plan.endUnreachable) items.push('The chosen exit cannot be reached from the last stop.');
  if (plan.invalidLines.length) {
    items.push(`${plan.invalidLines.length} line(s) point to a block or floor that no longer exists: ${plan.invalidLines.map((l) => l.sku).join(', ')}. Re-import the list.`);
  }
  if (stockShortCount) items.push(`${stockShortCount} line(s) request more than the recorded stock at their location.`);
  if (!items.length) return null;
  return (
    <Callout tone="warning" icon={<IconAlert size={16} />} title="Check before picking" role="alert" className="mb-4">
      <ul className="mt-1 list-disc pl-4">
        {items.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
    </Callout>
  );
}
