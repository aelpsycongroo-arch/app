import { useEffect, useMemo } from 'react';
import { askConfirm } from '../../components/confirm';
import { IconAlert, IconCheckCircle, IconTruck, IconUndo, IconWorker } from '../../components/icons';
import { Badge, Button, Callout, Card } from '../../components/ui';
import { docInfo, documentLines, metaLines, personKey, personLabel, planDispatch } from '../../domain/dispatch';
import type { SortedDocument } from '../../domain/pickOrder/documents';
import { useStore } from '../../store/useStore';
import { NoOutgoing, formatTime, fmt, plural, units, useOutgoing, type Toast } from './shared';

/**
 * Dispatch of an uploaded movement document: its goods are taken from the outgoing blocks when
 * it is confirmed, and recorded for the employee named in it.
 */
export function DispatchCard({ doc, toast }: { doc: SortedDocument; toast: Toast }) {
  const products = useStore((s) => s.products);
  const inventory = useStore((s) => s.inventory);
  const blocks = useStore((s) => s.blocks);
  const movements = useStore((s) => s.movements);
  const { warehouseId, locations } = useOutgoing();

  const info = useMemo(() => docInfo(metaLines(doc.tables)), [doc]);
  const { lines, noQty } = useMemo(
    () =>
      documentLines(
        doc.sheets.flatMap((s) => s.rows),
        products,
      ),
    [doc, products],
  );
  const plan = useMemo(() => planDispatch(lines, locations, inventory), [lines, locations, inventory]);
  const label = useMemo(() => {
    const code = new Map(blocks.map((b) => [b.id, b]));
    return (blockId: string, floorId: string) => {
      const b = code.get(blockId);
      const f = b?.floors.find((x) => x.id === floorId);
      return b && f ? `${b.code}-F${f.level}` : '?';
    };
  }, [blocks]);

  // The employee named in the document joins the list of distribution employees
  useEffect(() => {
    if (info.person) useStore.getState().noteEmployee(info.person);
  }, [info.person]);

  const done = movements.find(
    (m) =>
      m.kind === 'dispatch' &&
      !m.undoneAt &&
      m.fileName === doc.fileName &&
      m.docNo === info.docNo &&
      m.docDate === info.docDate &&
      personKey(m.person) === personKey(info.person),
  );

  const total = plan.reduce((a, l) => a + l.quantity, 0);
  const short = plan.reduce((a, l) => a + l.short, 0);
  const unknown = plan.filter((l) => !l.productId).length;
  const who = personLabel(info.person);

  const confirm = async () => {
    if (!warehouseId) return;
    const ok = await askConfirm({
      title: 'Confirm the dispatch?',
      message: (
        <>
          <p>
            {units(total - short)} of {plural(plan.length, 'product')} will be taken from the outgoing blocks
            {info.person ? ` and recorded as loaded for ${who}` : ''}.
          </p>
          {short > 0 && <p className="mt-2 text-amber-800">{units(short)} are not in the outgoing blocks; they are recorded as short.</p>}
          {!info.person && <p className="mt-2 text-amber-800">No employee (Түгээгч) was found in the document.</p>}
        </>
      ),
      confirmLabel: 'Confirm dispatch',
      tone: 'primary',
    });
    if (!ok) return;
    const r = useStore.getState().confirmDispatch({
      warehouseId,
      person: info.person,
      fileName: doc.fileName,
      docNo: info.docNo,
      docDate: info.docDate,
      lines,
    });
    if (r.error) toast(r.error, 'error');
    else toast(`Dispatched ${units(total - short)}${info.person ? ` for ${info.person.name}` : ''}.`, 'success');
  };

  const undo = async () => {
    if (!done) return;
    const ok = await askConfirm({
      title: 'Undo this dispatch?',
      message: 'The goods go back to the outgoing blocks they were taken from, and the record is marked as undone.',
      confirmLabel: 'Undo dispatch',
    });
    if (!ok) return;
    const err = useStore.getState().undoMovement(done.id);
    if (err) toast(err, 'error');
    else toast('Dispatch undone.', 'success');
  };

  return (
    <Card
      title="Dispatch"
      description="Confirming takes the document's goods from the outgoing blocks and records who they were loaded for."
      icon={<IconTruck size={18} />}
    >
      <div data-testid="dispatch-card">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
              <IconWorker size={18} />
            </span>
            <div className="min-w-0">
              <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">Distribution employee</div>
              <div className={info.person ? 'truncate font-semibold text-slate-900' : 'text-sm text-amber-700'} data-testid="dispatch-person">
                {info.person ? who : 'Not found in the document'}
              </div>
            </div>
          </div>
          {(info.docNo || info.docDate) && (
            <div className="text-xs text-slate-500">
              {info.docNo && <>№ {info.docNo}</>}
              {info.docNo && info.docDate && ' · '}
              {info.docDate}
            </div>
          )}
        </div>

        <div className="mt-3 grid grid-cols-3 gap-2 text-center">
          <Mini label="Products" value={fmt(plan.length)} />
          <Mini label="Units" value={fmt(total)} />
          <Mini label="Short" value={fmt(short)} warn={short > 0} />
        </div>

        {(unknown > 0 || noQty > 0) && (
          <p className="mt-2 text-xs text-slate-500">
            {unknown > 0 && `${unknown} product${unknown === 1 ? ' is' : 's are'} not in the catalog (counted as short). `}
            {noQty > 0 && `${noQty} row${noQty === 1 ? ' has' : 's have'} no quantity and ${noQty === 1 ? 'is' : 'are'} left out.`}
          </p>
        )}

        <details className="group mt-3 rounded-lg border border-slate-200">
          <summary className="cursor-pointer select-none px-3 py-2 text-sm font-medium text-slate-700">Where each product is taken from</summary>
          <ul className="divide-y divide-slate-100 border-t border-slate-100" data-testid="dispatch-lines">
            {plan.map((l) => (
              <li key={l.barcode} className="flex items-start gap-3 px-3 py-2 text-sm">
                <div className="min-w-0 flex-1 leading-snug [overflow-wrap:anywhere]">
                  {l.name}
                  <div className="mt-0.5 flex flex-wrap gap-1">
                    {l.moves.map((m) => (
                      <Badge key={m.floorId} tone="amber">
                        {label(m.blockId, m.floorId)} × {fmt(m.quantity)}
                      </Badge>
                    ))}
                    {!l.productId && <Badge tone="slate">not in catalog</Badge>}
                    {l.productId && l.short > 0 && <Badge tone="red">{fmt(l.short)} short</Badge>}
                  </div>
                </div>
                <span className="num shrink-0 font-semibold text-slate-700">{fmt(l.quantity)}</span>
              </li>
            ))}
          </ul>
        </details>

        {!locations.length && !done ? (
          <NoOutgoing warehouseId={warehouseId} className="mt-4" />
        ) : done ? (
          <Callout tone="success" icon={<IconCheckCircle size={16} />} className="mt-4" title="Dispatched" role="status">
            <p className="mt-0.5">
              Confirmed at {formatTime(done.createdAt)}
              {done.person ? ` for ${personLabel(done.person)}` : ''}. See it in the Day report.
            </p>
            <Button size="sm" variant="secondary" className="mt-2" icon={<IconUndo size={14} />} onClick={() => void undo()}>
              Undo dispatch
            </Button>
          </Callout>
        ) : (
          <>
            {short > 0 && (
              <Callout tone="warning" icon={<IconAlert size={16} />} className="mt-4">
                {units(short)} {short === 1 ? 'is' : 'are'} not in the outgoing blocks. Confirming takes what is there and records the rest as short.
              </Callout>
            )}
            <Button variant="primary" className="mt-4 w-full sm:w-auto" icon={<IconTruck size={16} />} onClick={() => void confirm()} disabled={!plan.length}>
              Confirm dispatch
            </Button>
          </>
        )}
      </div>
    </Card>
  );
}

function Mini({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div className={warn ? 'rounded-lg bg-red-50 px-2 py-1.5' : 'rounded-lg bg-slate-50 px-2 py-1.5'}>
      <div className={warn ? 'num text-base font-semibold text-red-700' : 'num text-base font-semibold text-slate-900'}>{value}</div>
      <div className="text-[11px] text-slate-500">{label}</div>
    </div>
  );
}
