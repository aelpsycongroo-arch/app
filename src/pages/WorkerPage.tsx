import { formatPacks, packSizeOf } from '../domain/packs';
import { useMemo, useState } from 'react';
import { Blueprint, BlueprintLegend, type BlueprintPath } from '../components/Blueprint';
import { askConfirm } from '../components/confirm';
import {
  IconAlert,
  IconBox,
  IconCheck,
  IconCheckCircle,
  IconChevronLeft,
  IconChevronRight,
  IconExit,
  IconMap,
  IconPause,
  IconRoute,
  IconSkip,
  IconUndo,
  IconWalk,
  IconWorker,
} from '../components/icons';
import { ZoomPan } from '../components/ZoomPan';
import { Badge, Button, Card, EmptyState, PageHeader, Segmented, cx, useMediaQuery } from '../components/ui';

const CELL_PX = 32;
import { formatDistance } from '../domain/format';
import type { PickSession, PickStatus, StopPick } from '../domain/types';
import { useStore } from '../store/useStore';
import { useUi } from '../store/ui';

export function WorkerPage() {
  const sessions = useStore((s) => s.sessions);
  const activeId = useUi((s) => s.activeSessionId);
  const session = sessions.find((s) => s.id === activeId && s.status === 'active');
  return session ? <PickingView session={session} /> : <SessionList />;
}

function ProgressBar({ value, total, className }: { value: number; total: number; className?: string }) {
  return (
    <div
      className={cx('h-2 w-full overflow-hidden rounded-full bg-slate-200/80', className)}
      role="progressbar"
      aria-valuenow={value}
      aria-valuemax={total}
      aria-label="Picking progress"
    >
      <div className="h-full rounded-full bg-emerald-500 transition-[width] duration-300" style={{ width: `${total ? (value / total) * 100 : 0}%` }} />
    </div>
  );
}

function SessionList() {
  const sessions = useStore((s) => s.sessions);
  const warehouses = useStore((s) => s.warehouses);
  const ui = useUi();
  const active = sessions.filter((s) => s.status === 'active').sort((a, b) => b.updatedAt - a.updatedAt);
  const done = sessions.filter((s) => s.status === 'completed').sort((a, b) => b.updatedAt - a.updatedAt);
  const counts = (s: PickSession) => {
    const all = Object.values(s.itemStatus);
    return { collected: all.filter((x) => x === 'collected').length, total: all.length };
  };
  const progress = (s: PickSession) => {
    const c = counts(s);
    return `${c.collected}/${c.total} items`;
  };
  const whName = (id: string) => warehouses.find((w) => w.id === id)?.name ?? '?';

  return (
    <div className="mx-auto max-w-3xl px-4 py-5 sm:px-6 sm:py-6">
      <PageHeader title="Worker mode" description="Step-by-step picking: one block at a time, floor by floor." />
      {active.length === 0 && done.length === 0 && (
        <EmptyState title="No picking sessions" icon={<IconWorker size={22} />}>
          <p className="mb-4">Open a picking list on the Picking Route page and press “Start picking”.</p>
          <Button variant="primary" size="lg" icon={<IconRoute size={18} />} onClick={() => ui.navigate('route')}>
            Go to Picking Route
          </Button>
        </EmptyState>
      )}
      {active.length > 0 && (
        <Card title="Unfinished sessions" description="Pick up where you left off." className="mb-4" flush>
          <ul className="divide-y divide-slate-100">
            {active.map((s) => {
              const c = counts(s);
              return (
                <li key={s.id} className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:px-5">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-base font-semibold text-slate-900">{s.name}</div>
                    <div className="num mt-0.5 text-[13px] text-slate-500">
                      {whName(s.warehouseId)} · stop {Math.min(s.currentStop + 1, s.route.stops.length)} of {s.route.stops.length} · {progress(s)}
                    </div>
                    <ProgressBar value={c.collected} total={c.total} className="mt-2 h-1.5 max-w-xs" />
                    <div className="mt-1 text-xs text-slate-400">Last activity {new Date(s.updatedAt).toLocaleString()}</div>
                  </div>
                  <div className="flex gap-2">
                    <Button variant="success" size="lg" className="flex-1 sm:flex-none" icon={<IconWorker size={18} />} onClick={() => ui.setActiveSession(s.id)}>
                      Resume
                    </Button>
                    <Button
                      variant="dangerGhost"
                      size="lg"
                      onClick={async () => {
                        const ok = await askConfirm({
                          title: 'Discard this picking session?',
                          message: `Progress on “${s.name}” (${progress(s)}) will be lost. The picking list itself is kept.`,
                          confirmLabel: 'Discard session',
                        });
                        if (ok) useStore.getState().deleteSession(s.id);
                      }}
                    >
                      Discard
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
      {done.length > 0 && (
        <Card title="Completed sessions" flush>
          <ul className="divide-y divide-slate-100">
            {done.map((s) => (
              <li key={s.id} className="flex items-center gap-3 px-4 py-2.5 text-sm sm:px-5">
                <IconCheckCircle size={18} className="text-emerald-500" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-slate-900">{s.name}</span>
                  <span className="num text-xs text-slate-500">
                    {progress(s)} · {new Date(s.updatedAt).toLocaleString()}
                  </span>
                </span>
                <Button size="sm" variant="ghost" onClick={() => useStore.getState().deleteSession(s.id)}>
                  Delete
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

function PickingView({ session }: { session: PickSession }) {
  const warehouse = useStore((s) => s.warehouses.find((w) => w.id === session.warehouseId));
  const allBlocks = useStore((s) => s.blocks);
  const cellSize = useStore((s) => s.settings.cellSizeMeters);
  const ui = useUi();
  const wide = useMediaQuery('(min-width: 1024px)');
  const [tab, setTab] = useState<'pick' | 'map'>('pick');
  const blocks = useMemo(() => allBlocks.filter((b) => b.warehouseId === session.warehouseId), [allBlocks, session.warehouseId]);
  const { route, itemStatus } = session;
  const stops = route.stops;
  const idx = Math.min(session.currentStop, stops.length);
  const atEnd = idx >= stops.length;
  const stop = stops[idx];
  const m = (c: number) => formatDistance(c, cellSize);

  const statuses = Object.values(itemStatus);
  const collected = statuses.filter((s) => s === 'collected').length;
  const total = statuses.length;
  const stopDone = (i: number) => stops[i].picks.every((p) => itemStatus[p.lineId] === 'collected');
  const completedBlocks = new Set(stops.filter((_, i) => stopDone(i)).map((s) => s.blockId));

  const update = (patch: Partial<PickSession>) => useStore.getState().updateSession(session.id, patch);
  const setStatus = (lineId: string, status: PickStatus) => update({ itemStatus: { ...itemStatus, [lineId]: status } });
  const goTo = (i: number) => {
    update({ currentStop: Math.max(0, Math.min(stops.length, i)) });
    setTab('pick');
  };

  const completeBlock = () => {
    const next = { ...itemStatus };
    stop.picks.forEach((p) => {
      if (next[p.lineId] === 'pending') next[p.lineId] = 'collected';
    });
    update({ itemStatus: next, currentStop: idx + 1 });
  };

  const paths: BlueprintPath[] = [
    ...stops.map((s, i) => ({ points: s.path, variant: (i < idx ? 'done' : i === idx ? 'active' : 'route') as BlueprintPath['variant'] })),
    { points: route.finalLeg.path, variant: atEnd ? 'active' : 'route' },
  ];
  const outstanding = stops.flatMap((s, i) =>
    s.picks.filter((p) => itemStatus[p.lineId] !== 'collected').map((p) => ({ pick: p, stopIndex: i, blockCode: s.blockCode })),
  );
  const stopCollected = stop ? stop.picks.filter((p) => itemStatus[p.lineId] === 'collected').length : 0;

  const mapPanel = (
    <div className="flex flex-col gap-3">
      <div className="overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-xs">
        {warehouse ? (
          <ZoomPan
            className="h-[46dvh] min-h-64 lg:h-[min(52dvh,520px)]"
            contentWidth={warehouse.width * CELL_PX}
            contentHeight={warehouse.height * CELL_PX}
            fitKey={`${warehouse.id}-${wide ? 'w' : 'n'}-${tab}`}
            canPanAt={() => true}
          >
            <div className="rounded-[3px] bg-white shadow-pop ring-1 ring-slate-300/70">
              <Blueprint
                warehouse={warehouse}
                blocks={blocks}
                routeBlockIds={new Set(stops.map((s) => s.blockId))}
                completedBlockIds={completedBlocks}
                currentBlockId={stop?.blockId ?? null}
                stopNumbers={new Map(stops.map((s, i) => [s.blockId, i + 1]))}
                paths={paths}
                cellPx={CELL_PX}
              />
            </div>
          </ZoomPan>
        ) : (
          <p className="p-4 text-sm text-slate-500">The layout for this session was deleted.</p>
        )}
        <div className="border-t border-slate-100 px-3 py-2">
          <BlueprintLegend items={['current', 'route', 'done', 'points']} />
        </div>
      </div>
      <Card title="All stops" flush>
        <ol className="flex flex-col p-1.5">
          {stops.map((s, i) => (
            <li key={s.blockId}>
              <button
                type="button"
                onClick={() => goTo(i)}
                className={cx(
                  'flex min-h-11 w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-sm transition-colors',
                  i === idx ? 'bg-emerald-50 font-semibold text-emerald-900 ring-1 ring-inset ring-emerald-200' : 'hover:bg-slate-50',
                )}
              >
                <span
                  className={cx(
                    'num flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold',
                    stopDone(i) ? 'bg-emerald-500 text-white' : i === idx ? 'bg-emerald-600 text-white' : 'bg-brand-100 text-brand-800',
                  )}
                >
                  {stopDone(i) ? <IconCheck size={14} strokeWidth={2.6} /> : i + 1}
                </span>
                Block {s.blockCode}
                <span className="ml-auto">
                  {stopDone(i) ? (
                    <Badge tone="green">done</Badge>
                  ) : s.picks.some((p) => itemStatus[p.lineId] === 'skipped') ? (
                    <Badge tone="amber">skipped items</Badge>
                  ) : (
                    <Badge>
                      {s.picks.filter((p) => itemStatus[p.lineId] === 'collected').length}/{s.picks.length}
                    </Badge>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ol>
      </Card>
    </div>
  );

  return (
    <div className="mx-auto max-w-[1400px] px-3 pb-28 pt-3 sm:px-5 lg:pb-8 lg:pt-5">
      {/* Session header: progress always visible */}
      <div className="sticky top-[var(--header-h,0px)] z-10 -mx-3 mb-3 border-b border-slate-200/80 bg-canvas/95 px-3 pb-3 pt-1 backdrop-blur sm:-mx-5 sm:px-5 lg:static lg:mx-0 lg:border-0 lg:bg-transparent lg:px-0 lg:pt-0 lg:backdrop-blur-none">
        <div className="flex items-center gap-3">
          <Button variant="secondary" onClick={() => ui.setActiveSession(null)} icon={<IconPause size={16} />}>
            Pause
          </Button>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13px] font-medium text-slate-600">{session.name}</div>
            <ProgressBar value={collected} total={total} className="mt-1" />
          </div>
          <div className="text-right" data-testid="progress-text">
            <span className="num text-base font-semibold text-slate-900">
              {collected}/{total} items
            </span>
            <div className="num text-xs text-slate-500">
              stop {Math.min(idx + 1, stops.length)} of {stops.length}
            </div>
          </div>
        </div>
        {!wide && (
          <Segmented
            className="mt-3 w-full"
            value={tab}
            onChange={setTab}
            ariaLabel="Worker view"
            options={[
              { id: 'pick', label: 'Pick list', icon: <IconBox size={15} /> },
              { id: 'map', label: 'Live map', icon: <IconMap size={15} /> },
            ]}
          />
        )}
      </div>

      <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
        <div className={cx('min-w-0 flex-1', !wide && tab !== 'pick' && 'hidden')}>
          {!atEnd ? (
            <div className="overflow-hidden rounded-2xl border border-emerald-200 bg-white shadow-xs" data-testid="current-stop">
              <div className="flex items-center gap-4 bg-emerald-600 px-4 py-4 text-white sm:px-6 sm:py-5">
                <div className="min-w-0 flex-1">
                  <div className="num text-xs font-semibold uppercase tracking-[0.12em] text-emerald-100">
                    STOP {idx + 1} <span className="text-emerald-200/80">of {stops.length}</span>
                  </div>
                  <h2 className="mt-0.5 text-[34px] font-extrabold leading-none tracking-tight sm:text-5xl">BLOCK {stop.blockCode}</h2>
                  <div className="mt-2 flex items-center gap-1.5 text-sm text-emerald-50">
                    <IconWalk size={16} />
                    Walk {m(stop.distance)} along the green path
                  </div>
                </div>
                <div className="num shrink-0 rounded-xl bg-white/15 px-3 py-2 text-center ring-1 ring-white/25">
                  <div className="text-2xl font-bold leading-none">
                    {stopCollected}/{stop.picks.length}
                  </div>
                  <div className="mt-1 text-[11px] font-medium text-emerald-100">here</div>
                </div>
              </div>
              <ul className="divide-y divide-slate-100">
                {stop.picks.map((p) => (
                  <PickRow key={p.lineId} pick={p} status={itemStatus[p.lineId]} onSet={(s) => setStatus(p.lineId, s)} />
                ))}
              </ul>
              <div className="border-t border-slate-100 bg-slate-50/70 px-4 py-3 text-[15px] text-slate-600 sm:px-6">
                {idx + 1 < stops.length ? (
                  <>
                    Next: <strong className="font-semibold text-slate-900">Block {stops[idx + 1].blockCode}</strong> · {m(stops[idx + 1].distance)} ·{' '}
                    {stops[idx + 1].picks.length} item(s)
                  </>
                ) : (
                  <>
                    Next: <strong className="font-semibold text-slate-900">exit</strong> · {m(route.finalLeg.distance)}
                  </>
                )}
              </div>
              {/* Block navigation: a bar at the bottom of the screen on phones */}
              <div className="fixed inset-x-0 bottom-0 z-20 flex gap-2 border-t border-slate-200 bg-white/95 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur lg:static lg:border-t lg:bg-white lg:px-6 lg:pb-4 lg:pt-4 lg:backdrop-blur-none">
                <Button size="lg" variant="secondary" disabled={idx === 0} onClick={() => goTo(idx - 1)} aria-label="Previous block" className="px-3.5">
                  <IconChevronLeft size={20} />
                  <span className="hidden sm:inline">Previous</span>
                </Button>
                <Button size="lg" variant="success" className="flex-1" onClick={completeBlock} data-testid="complete-block" icon={<IconCheck size={18} />}>
                  Complete block {stop.blockCode}
                </Button>
                <Button size="lg" variant="primary" onClick={() => goTo(idx + 1)} data-testid="next-block" aria-label="Next block" className="px-3.5">
                  <span className="hidden sm:inline">Next</span>
                  <IconChevronRight size={20} />
                </Button>
              </div>
            </div>
          ) : (
            <FinishCard
              outstanding={outstanding}
              exitDistance={m(route.finalLeg.distance)}
              onBack={() => goTo(stops.length - 1)}
              onGoTo={goTo}
              onFinish={() => {
                update({ status: 'completed' });
                ui.setActiveSession(null);
                ui.toast('Picking session completed.', 'success');
              }}
            />
          )}
        </div>

        <aside className={cx('w-full shrink-0 lg:sticky lg:top-5 lg:w-[440px]', !wide && tab !== 'map' && 'hidden')}>{mapPanel}</aside>
      </div>
    </div>
  );
}

function PickRow({ pick, status, onSet }: { pick: StopPick; status: PickStatus; onSet: (s: PickStatus) => void }) {
  const packSize = useStore((s) => packSizeOf(s.products.find((p) => p.id === pick.productId)));
  return (
    <li
      className={cx(
        'grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-3 px-4 py-4 transition-colors sm:px-6',
        status === 'collected' && 'bg-emerald-50/70',
        status === 'skipped' && 'bg-amber-50/70',
      )}
      data-testid={`pick-${pick.sku}`}
      data-status={status}
    >
      <div
        className={cx(
          'flex h-[72px] w-[72px] flex-col items-center justify-center rounded-xl text-white',
          status === 'collected' ? 'bg-emerald-600' : 'bg-brand-700',
        )}
      >
        <span className="text-[10px] font-semibold uppercase tracking-wider opacity-80">Floor</span>
        <span className="num text-[34px] font-extrabold leading-none">{pick.floorLevel}</span>
      </div>
      <div className="min-w-0">
        <div className={cx('text-lg font-semibold leading-snug text-slate-900 sm:text-xl', status === 'collected' && 'text-emerald-800 line-through decoration-2')}>
          {pick.productName}
        </div>
        <div className="mt-0.5 text-sm text-slate-500">
          SKU <span className="num font-mono">{pick.sku}</span>
          {pick.floorName && pick.floorName !== `Floor ${pick.floorLevel}` && ` · ${pick.floorName}`}
        </div>
        {status === 'skipped' && (
          <div className="mt-1">
            <Badge tone="amber">Skipped</Badge>
          </div>
        )}
      </div>
      <div className="text-right">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Collect</div>
        <div className="num text-[40px] font-extrabold leading-none tracking-tight text-slate-900">{pick.quantity}</div>
        {packSize > 1 && <div className="num mt-1 whitespace-nowrap text-sm font-semibold text-brand-700">{formatPacks(pick.quantity, packSize)}</div>}
      </div>
      <div className="col-span-3 flex gap-2 sm:col-span-2 sm:col-start-2">
        {status === 'collected' ? (
          <Button size="lg" variant="secondary" className="flex-1 sm:flex-none" onClick={() => onSet('pending')} icon={<IconUndo size={18} />}>
            Undo
          </Button>
        ) : (
          <>
            <Button size="xl" variant="success" className="flex-1" onClick={() => onSet('collected')} aria-label={`Collected ${pick.sku}`} icon={<IconCheck size={22} />}>
              Collected
            </Button>
            {status === 'skipped' ? (
              <Button size="xl" variant="secondary" onClick={() => onSet('pending')} icon={<IconUndo size={20} />}>
                Unskip
              </Button>
            ) : (
              <Button size="xl" variant="secondary" onClick={() => onSet('skipped')} aria-label={`Skip ${pick.sku}`} icon={<IconSkip size={20} />}>
                Skip
              </Button>
            )}
          </>
        )}
      </div>
    </li>
  );
}

function FinishCard({
  outstanding,
  exitDistance,
  onBack,
  onGoTo,
  onFinish,
}: {
  outstanding: { pick: StopPick; stopIndex: number; blockCode: string }[];
  exitDistance: string;
  onBack: () => void;
  onGoTo: (i: number) => void;
  onFinish: () => void;
}) {
  const allDone = outstanding.length === 0;
  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs" data-testid="finish-card">
      <div className={cx('flex items-center gap-4 px-5 py-5 sm:px-6', allDone ? 'bg-emerald-600 text-white' : 'bg-amber-50 text-amber-950')}>
        <span className={cx('flex h-12 w-12 shrink-0 items-center justify-center rounded-full', allDone ? 'bg-white/20' : 'bg-amber-100 text-amber-700')}>
          {allDone ? <IconCheck size={26} strokeWidth={2.4} /> : <IconAlert size={24} />}
        </span>
        <div className="min-w-0">
          <h2 className="text-2xl font-extrabold tracking-tight sm:text-3xl">{allDone ? 'All items collected' : 'Almost done'}</h2>
          <p className={cx('mt-1 flex items-center gap-1.5 text-[15px]', allDone ? 'text-emerald-50' : 'text-amber-800')}>
            <IconExit size={16} /> Walk {exitDistance} to the exit along the green path.
          </p>
        </div>
      </div>
      <div className="p-5 sm:p-6">
        {!allDone && (
          <div className="mb-5">
            <h3 className="mb-2 font-semibold text-amber-800">{outstanding.length} item(s) not collected yet</h3>
            <ul className="flex flex-col gap-2">
              {outstanding.map(({ pick, stopIndex, blockCode }) => (
                <li key={pick.lineId} className="flex flex-wrap items-center gap-3 rounded-xl bg-amber-50 px-4 py-3 ring-1 ring-inset ring-amber-200/70">
                  <span className="num font-semibold text-slate-900">
                    Block {blockCode} · Floor {pick.floorLevel}
                  </span>
                  <span className="min-w-0 flex-1 text-slate-700">
                    {pick.productName} × {pick.quantity}
                  </span>
                  <Button onClick={() => onGoTo(stopIndex)}>Go back to Block {blockCode}</Button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button size="lg" onClick={onBack} icon={<IconChevronLeft size={18} />}>
            Back to last block
          </Button>
          <Button size="xl" variant="success" className="flex-1" onClick={onFinish} data-testid="finish-session" icon={<IconCheck size={22} />}>
            {allDone ? 'Finish picking' : 'Finish with missing items'}
          </Button>
        </div>
      </div>
    </div>
  );
}
