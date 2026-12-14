import { useMemo, useState } from 'react';
import { askConfirm } from '../../components/confirm';
import { IconCalendar, IconFile, IconReturn, IconTruck, IconUndo } from '../../components/icons';
import { Badge, Button, Card, EmptyState, Input, Stat, cx } from '../../components/ui';
import { daySummary, localDay, personLabel, type PersonTotal, type ProductTotal } from '../../domain/dispatch';
import type { Movement } from '../../domain/types';
import { useStore } from '../../store/useStore';
import { formatDay, formatTime, fmt, plural, units, type Toast } from './shared';

const KIND: Record<Movement['kind'], { label: string; tone: 'amber' | 'green' | 'blue' }> = {
  dispatch: { label: 'Dispatch', tone: 'amber' },
  return: { label: 'Return', tone: 'green' },
  repReturn: { label: 'Sales rep return', tone: 'blue' },
};

/** What left the warehouse on a day, what came back, and what was loaded on each employee. */
export function DayReportTab({ toast }: { toast: Toast }) {
  const movements = useStore((s) => s.movements);
  const [day, setDay] = useState(localDay);
  const sum = useMemo(() => daySummary(movements, day), [movements, day]);
  const today = localDay();
  const days = useMemo(() => [...new Set(movements.map((m) => m.day))].sort(), [movements]);
  const prev = days.filter((d) => d < day).at(-1);
  const next = days.find((d) => d > day);

  const undo = async (m: Movement) => {
    const ok = await askConfirm({
      title: `Undo this ${KIND[m.kind].label.toLowerCase()}?`,
      message:
        m.kind === 'dispatch'
          ? 'The goods go back to the outgoing blocks they were taken from.'
          : 'The returned goods are taken off the outgoing blocks again (never below 0).',
      confirmLabel: 'Undo',
    });
    if (!ok) return;
    const err = useStore.getState().undoMovement(m.id);
    toast(err ?? 'Undone.', err ? 'error' : 'success');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" size="sm" disabled={!prev} onClick={() => prev && setDay(prev)} aria-label="Previous day with records">
          ‹
        </Button>
        <Input type="date" aria-label="Day" value={day} max={today} onChange={(e) => e.target.value && setDay(e.target.value)} className="w-auto" />
        <Button variant="secondary" size="sm" disabled={!next} onClick={() => next && setDay(next)} aria-label="Next day with records">
          ›
        </Button>
        {day !== today && (
          <Button variant="ghost" size="sm" onClick={() => setDay(today)}>
            Today
          </Button>
        )}
        <span className="ml-auto text-sm font-medium text-slate-600">{formatDay(day)}</span>
      </div>

      {!sum.movements.length ? (
        <EmptyState title="Nothing recorded on this day" icon={<IconCalendar size={20} />}>
          Dispatches are recorded when a document is confirmed in the Document tab; returns in the Returns tab.
        </EmptyState>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label="Dispatched" value={fmt(sum.dispatched)} testId="day-dispatched" icon={<IconTruck size={14} />} />
            <Stat label="Returned" value={fmt(sum.returned)} testId="day-returned" icon={<IconReturn size={14} />} />
            <Stat label="Net out" value={fmt(sum.dispatched - sum.returned)} testId="day-net" />
            <Stat label="Short" value={fmt(sum.short)} sub="not in outgoing blocks" className={sum.short ? 'border-red-200' : undefined} />
          </div>

          <Card title="By employee" description="Goods loaded on each distribution employee, and returns." icon={<IconTruck size={18} />} flush>
            <ul className="divide-y divide-slate-100" data-testid="day-people">
              {sum.people.map((p) => (
                <PersonRow key={p.key} p={p} open={sum.people.length === 1} />
              ))}
            </ul>
          </Card>

          <Card title="All products" description={`${plural(sum.products.length, 'product')} moved on this day.`} icon={<IconFile size={18} />} flush>
            <ProductTable rows={sum.products} showShort />
          </Card>

          <Card title="Records" description="Every confirmed dispatch and return. Undo reverses its stock changes." icon={<IconCalendar size={18} />} flush>
            <ul className="divide-y divide-slate-100" data-testid="day-records">
              {sum.movements.map((m) => {
                const total = m.lines.reduce((a, l) => a + l.quantity, 0);
                return (
                  <li key={m.id} className={cx('flex items-center gap-3 px-4 py-2.5', !!m.undoneAt && 'opacity-55')}>
                    <span className="num shrink-0 whitespace-nowrap text-xs text-slate-500">{formatTime(m.createdAt)}</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-sm">
                        <Badge tone={KIND[m.kind].tone}>{KIND[m.kind].label}</Badge>
                        <span className={cx('font-medium text-slate-900', !!m.undoneAt && 'line-through')}>{personLabel(m.person)}</span>
                        {m.undoneAt && <Badge>undone</Badge>}
                      </div>
                      <div className="mt-0.5 truncate text-xs text-slate-500">
                        {[m.fileName, m.docNo && `№ ${m.docNo}`, plural(m.lines.length, 'product'), units(total)].filter(Boolean).join(' · ')}
                      </div>
                    </div>
                    {!m.undoneAt && (
                      <Button size="sm" variant="ghost" icon={<IconUndo size={14} />} onClick={() => void undo(m)}>
                        Undo
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          </Card>
        </>
      )}
    </div>
  );
}

function PersonRow({ p, open }: { p: PersonTotal; open: boolean }) {
  return (
    <li>
      <details open={open} className="group">
        <summary className="flex cursor-pointer select-none items-center gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-semibold text-slate-900">{personLabel(p.person)}</span>
              {p.kind === 'rep' && <Badge tone="blue">Sales rep</Badge>}
            </div>
            <div className="text-xs text-slate-500">
              {plural(p.documents, 'record')} · {plural(p.products.length, 'product')}
            </div>
          </div>
          <div className="num shrink-0 text-right text-sm">
            {p.kind === 'distributor' && <div className="font-semibold text-slate-900">{fmt(p.dispatched - p.returned)} net</div>}
            <div className="text-xs text-slate-500">
              {p.kind === 'distributor' && `${fmt(p.dispatched)} out · `}
              {fmt(p.returned)} back
            </div>
          </div>
        </summary>
        <div className="border-t border-slate-100 bg-slate-50/50">
          <ProductTable rows={p.products} showOut={p.kind === 'distributor'} />
        </div>
      </details>
    </li>
  );
}

function ProductTable({ rows, showShort, showOut = true }: { rows: ProductTotal[]; showShort?: boolean; showOut?: boolean }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-[11px] uppercase tracking-wider text-slate-400">
            <th className="px-4 py-2 font-medium">Product</th>
            {showOut && <th className="px-2 py-2 text-right font-medium">Out</th>}
            <th className="px-2 py-2 text-right font-medium">Back</th>
            {showOut && <th className="px-2 py-2 text-right font-medium">Net</th>}
            {showShort && <th className="px-4 py-2 text-right font-medium">Short</th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((r) => (
            <tr key={r.key}>
              <td className="px-4 py-1.5 leading-snug text-slate-800 [overflow-wrap:anywhere]">{r.name}</td>
              {showOut && <td className="num px-2 py-1.5 text-right">{fmt(r.dispatched)}</td>}
              <td className="num px-2 py-1.5 text-right text-emerald-700">{r.returned ? fmt(r.returned) : '–'}</td>
              {showOut && <td className="num px-2 py-1.5 text-right font-semibold">{fmt(r.dispatched - r.returned)}</td>}
              {showShort && <td className={cx('num px-4 py-1.5 text-right', r.short ? 'text-red-600' : 'text-slate-300')}>{r.short ? fmt(r.short) : '–'}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
