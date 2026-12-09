import { useMemo, useRef, useState, type ReactNode } from 'react';
import { ProductPicker } from '../components/ProductPicker';
import {
  IconAlert,
  IconCheck,
  IconCheckCircle,
  IconDownload,
  IconFile,
  IconMap,
  IconRoute,
  IconSparkle,
  IconUpload,
  IconX,
  IconXCircle,
} from '../components/icons';
import { Badge, Button, Callout, Code, Checkbox, EmptyState, Field, IconButton, Input, PageHeader, Segmented, Select, cx } from '../components/ui';
import { newId } from '../domain/ids';
import { floorLabel, locationCode, sortFloors } from '../domain/location';
import {
  autoAllocate,
  buildPickLines,
  extractRows,
  guessMapping,
  ISSUE_TEXT,
  matchRow,
  type ColumnMapping,
  type MatchedRow,
  type RowIssue,
} from '../domain/matching';
import { SAMPLE_PICKING_CSV } from '../domain/sample';
import { parseCsvText, parseSpreadsheetFile, type ParsedSheet } from '../domain/spreadsheet';
import type { Block } from '../domain/types';
import { saveTextFile } from '../platform';
import { useImportDraft } from '../store/importDraft';
import { useActiveWarehouse, useStore } from '../store/useStore';
import { useUi } from '../store/ui';

const STEPS = ['Upload', 'Preview', 'Map columns', 'Resolve products', 'Validate', 'Create'] as const;
const PRODUCT_ISSUES = new Set(['unmatched-product', 'ambiguous-product']);
type RowFilter = 'all' | 'attention' | 'warnings' | 'ready' | 'excluded';

function Stepper({ done, current, counts }: { done: boolean[]; current: number; counts: (number | null)[] }) {
  return (
    <nav aria-label="Import steps" className="sticky top-[var(--header-h,0px)] z-10 -mx-4 mb-5 border-b border-slate-200/80 bg-canvas/95 px-4 py-2.5 backdrop-blur sm:-mx-6 sm:px-6">
      <ol className="flex items-center gap-1 overflow-x-auto scrollbar-none">
        {STEPS.map((label, i) => {
          const isDone = done[i];
          const isCurrent = i === current;
          const issues = counts[i];
          return (
            <li key={label} className="flex shrink-0 items-center gap-1">
              <a
                href={`#import-step-${i + 1}`}
                onClick={(e) => {
                  e.preventDefault();
                  document.getElementById(`import-step-${i + 1}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }}
                aria-current={isCurrent ? 'step' : undefined}
                className={cx(
                  'flex h-8 items-center gap-2 rounded-full py-1 pl-1 pr-3 text-[13px] font-medium transition-colors',
                  isCurrent ? 'bg-white text-slate-900 shadow-xs ring-1 ring-brand-200' : isDone ? 'text-slate-700 hover:bg-white/70' : 'text-slate-400 hover:bg-white/70',
                )}
              >
                <span
                  className={cx(
                    'num flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-semibold',
                    isDone ? 'bg-brand-600 text-white' : isCurrent ? 'bg-brand-100 text-brand-700 ring-1 ring-brand-300' : 'bg-slate-200/80 text-slate-500',
                  )}
                >
                  {isDone ? <IconCheck size={13} strokeWidth={2.6} /> : i + 1}
                </span>
                {label}
                {issues ? <span className="num rounded-full bg-red-100 px-1.5 text-[11px] font-semibold text-red-700">{issues}</span> : null}
              </a>
              {i < STEPS.length - 1 && <span className={cx('h-px w-4 sm:w-6', done[i] ? 'bg-brand-300' : 'bg-slate-300')} />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function StepCard({ n, title, description, actions, children, muted }: { n: number; title: string; description?: ReactNode; actions?: ReactNode; children: ReactNode; muted?: boolean }) {
  return (
    <section id={`import-step-${n}`} className={cx('mb-4 scroll-mt-[calc(var(--header-h,0px)+64px)] rounded-xl border border-slate-200/90 bg-white shadow-xs', muted && 'opacity-60')}>
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-slate-100 px-4 py-3 sm:px-5">
        <span className="num flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-xs font-semibold text-slate-600">{n}</span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-semibold tracking-tight text-slate-900">{title}</h2>
          {description && <p className="text-[13px] leading-snug text-slate-500">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-1.5">{actions}</div>}
      </header>
      <div className="p-4 sm:p-5">{children}</div>
    </section>
  );
}

export function ImportPage() {
  const warehouse = useActiveWarehouse();
  const draft = useImportDraft();
  const toast = useUi((s) => s.toast);
  const [busy, setBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  if (!warehouse)
    return (
      <div className="mx-auto max-w-3xl px-4 py-8">
        <EmptyState title="No warehouse layout yet" icon={<IconMap size={22} />}>
          Create a layout on the Warehouse Map first.
        </EmptyState>
      </div>
    );

  const load = (fileName: string, sheets: ParsedSheet[]) => {
    const nonEmpty = sheets.findIndex((s) => s.rows.length > 0);
    const sheetIndex = Math.max(0, nonEmpty);
    const headers = sheets[sheetIndex]?.rows[0] ?? [];
    useImportDraft.getState().reset();
    useImportDraft.getState().patch({
      fileName,
      sheets,
      sheetIndex,
      hasHeader: true,
      mapping: guessMapping(headers),
      listName: fileName.replace(/\.[^.]+$/, ''),
    });
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      load(file.name, await parseSpreadsheetFile(file));
    } catch (e) {
      toast(`Could not read ${file.name}: ${e instanceof Error ? e.message : e}`, 'error');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };
  const loaded = draft.sheets.length > 0;

  const upload = (
    <StepCard n={1} title="Upload file" description="Excel (.xlsx, .xls) or CSV. Each row becomes one picking line.">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          void onFile(e.dataTransfer.files[0]);
        }}
        className={cx(
          'flex flex-col items-center gap-3 rounded-xl border-2 border-dashed px-4 text-center transition-colors',
          loaded ? 'py-4 sm:flex-row sm:text-left' : 'py-8',
          dragOver ? 'border-brand-400 bg-brand-50' : 'border-slate-200 bg-slate-50/60',
        )}
      >
        {loaded ? (
          <>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 ring-1 ring-emerald-200">
              <IconFile size={20} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold text-slate-900">{draft.fileName}</div>
              <div className="text-xs text-slate-500">
                {draft.sheets.length} sheet(s) · drop another file to replace it
              </div>
            </div>
          </>
        ) : (
          <>
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-white text-brand-600 shadow-xs ring-1 ring-slate-200">
              <IconUpload size={22} />
            </span>
            <div>
              <p className="text-sm font-medium text-slate-800">Drop a spreadsheet here</p>
              <p className="text-xs text-slate-500">or choose one from your device</p>
            </div>
          </>
        )}
        <div className="flex flex-wrap justify-center gap-2">
          <Button variant={loaded ? 'secondary' : 'primary'} onClick={() => fileRef.current?.click()} loading={busy} icon={<IconUpload size={16} />}>
            {busy ? 'Reading…' : loaded ? 'Replace file' : 'Choose file'}
          </Button>
          {!loaded && (
            <>
              <Button onClick={() => load('sample-picking-list.csv', parseCsvText(SAMPLE_PICKING_CSV))}>Use sample picking list</Button>
              <Button
                variant="ghost"
                icon={<IconDownload size={16} />}
                onClick={() => void saveTextFile('sample-picking-list.csv', SAMPLE_PICKING_CSV, 'text/csv').catch(() => {})}
              >
                Download sample CSV
              </Button>
            </>
          )}
          {loaded && (
            <IconButton label="Clear import" onClick={() => draft.reset()}>
              <IconX size={18} />
            </IconButton>
          )}
        </div>
        <input
          ref={fileRef}
          type="file"
          accept=".xlsx,.xls,.csv,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="hidden"
          data-testid="file-input"
          onChange={(e) => void onFile(e.target.files?.[0])}
        />
      </div>
    </StepCard>
  );

  return (
    <div className="mx-auto max-w-6xl px-4 py-5 sm:px-6 sm:py-6">
      <PageHeader
        title="Import picking list"
        description="Each row is matched to registered inventory to find its exact block and floor — locations are never guessed."
      />
      {loaded ? (
        <ImportSteps warehouseId={warehouse.id} upload={upload} />
      ) : (
        <>
          <Stepper done={[false, false, false, false, false, false]} current={0} counts={[]} />
          {upload}
        </>
      )}
    </div>
  );
}

function ImportSteps({ warehouseId, upload }: { warehouseId: string; upload: ReactNode }) {
  const draft = useImportDraft();
  const products = useStore((s) => s.products);
  const inventory = useStore((s) => s.inventory);
  const blocks = useStore((s) => s.blocks);
  const toast = useUi((s) => s.toast);
  const [filter, setFilter] = useState<RowFilter>('all');
  const sheet = draft.sheets[draft.sheetIndex];
  const headers = draft.hasHeader ? (sheet.rows[0] ?? []) : (sheet.rows[0] ?? []).map((_, i) => `Column ${i + 1}`);
  const colCount = Math.max(0, ...sheet.rows.slice(0, 50).map((r) => r.length));
  const columns = Array.from({ length: colCount }, (_, i) => headers[i] || `Column ${i + 1}`);

  const ctx = useMemo(() => ({ warehouseId, products, inventory, blocks }), [warehouseId, products, inventory, blocks]);
  const raw = useMemo(() => extractRows(sheet.rows, draft.mapping, draft.hasHeader), [sheet, draft.mapping, draft.hasHeader]);
  const rows = useMemo(() => raw.map((r) => matchRow(r, draft.overrides[r.rowNumber], ctx)), [raw, draft.overrides, ctx]);
  const mappingOk = draft.mapping.quantity !== null && (draft.mapping.sku !== null || draft.mapping.name !== null);

  const ready = rows.filter((r) => r.ready);
  const excluded = rows.filter((r) => r.excluded);
  const attention = rows.filter((r) => !r.ready && !r.excluded);
  const warned = ready.filter((r) => r.warnings.length > 0);
  const multiLocation = attention.filter((r) => r.issues.includes('choose-location') && r.quantity !== null);
  const productProblems = attention.filter((r) => r.issues.some((i) => PRODUCT_ISSUES.has(i)));
  const validationProblems = attention.filter((r) => r.issues.some((i) => !PRODUCT_ISSUES.has(i)));
  const issueCounts = new Map<RowIssue, number>();
  for (const r of attention) for (const i of r.issues) issueCounts.set(i, (issueCounts.get(i) ?? 0) + 1);

  const plannedBlocks = new Set(ready.flatMap((r) => r.allocations.map((a) => r.locations.find((l) => l.inventoryId === a.inventoryId)!.blockId)));

  const setMapping = (k: keyof ColumnMapping, v: string) => draft.patch({ mapping: { ...draft.mapping, [k]: v === '' ? null : Number(v) }, overrides: {} });

  const done = [true, true, mappingOk, mappingOk && rows.length > 0 && productProblems.length === 0, mappingOk && rows.length > 0 && attention.length === 0, false];
  const current = done.findIndex((d) => !d);
  const shown = rows.filter((r) =>
    filter === 'all'
      ? true
      : filter === 'attention'
        ? !r.ready && !r.excluded
        : filter === 'warnings'
          ? r.ready && r.warnings.length > 0
          : filter === 'ready'
            ? r.ready
            : r.excluded,
  );

  const create = () => {
    const lines = buildPickLines(rows);
    const list = {
      id: newId(),
      warehouseId,
      name: draft.listName.trim() || draft.fileName,
      sourceFileName: draft.fileName,
      createdAt: Date.now(),
      lines,
    };
    useStore.getState().savePickList(list);
    useUi.getState().setSelectedPickList(list.id);
    toast(`Picking list "${list.name}" created with ${lines.length} line(s).`, 'success');
    draft.reset();
    useUi.getState().navigate('route');
  };

  return (
    <>
      <Stepper
        done={done}
        current={current}
        counts={[null, null, null, mappingOk ? productProblems.length : null, mappingOk ? validationProblems.length : null, null]}
      />
      {upload}

      <StepCard
        n={2}
        title="Preview"
        description={`${sheet.rows.length} rows in “${sheet.name}”`}
        actions={
          <>
            {draft.sheets.length > 1 && (
              <Select
                aria-label="Sheet"
                value={draft.sheetIndex}
                onChange={(e) => {
                  const idx = Number(e.target.value);
                  draft.patch({ sheetIndex: idx, mapping: guessMapping(draft.sheets[idx].rows[0] ?? []), overrides: {} });
                }}
              >
                {draft.sheets.map((s, i) => (
                  <option key={i} value={i}>
                    {s.name} ({s.rows.length} rows)
                  </option>
                ))}
              </Select>
            )}
          </>
        }
      >
        <Checkbox
          className="mb-3"
          checked={draft.hasHeader}
          onChange={(v) => draft.patch({ hasHeader: v, overrides: {} })}
          label="First row contains column headers"
        />
        <div className="max-h-64 overflow-auto rounded-lg border border-slate-200">
          <table className="w-full text-xs" data-testid="preview-table">
            <thead className="sticky top-0 bg-slate-50 text-left text-slate-600 shadow-[0_1px_0_#e2e8f0]">
              <tr>
                <th className="num px-2.5 py-2 font-medium text-slate-400">#</th>
                {columns.map((c, i) => {
                  const role = draft.mapping.sku === i ? 'SKU' : draft.mapping.name === i ? 'Name' : draft.mapping.quantity === i ? 'Qty' : null;
                  return (
                    <th key={i} className={cx('whitespace-nowrap px-2.5 py-2 font-semibold', role && 'bg-brand-50 text-brand-800')}>
                      {c}
                      {role && <span className="ml-1.5 rounded bg-brand-600 px-1 py-px text-[9px] font-bold uppercase text-white">{role}</span>}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sheet.rows.slice(draft.hasHeader ? 1 : 0, 21).map((r, i) => (
                <tr key={i} className="hover:bg-slate-50/70">
                  <td className="num px-2.5 py-1.5 text-slate-400">{i + (draft.hasHeader ? 2 : 1)}</td>
                  {columns.map((_, c) => (
                    <td key={c} className="num whitespace-nowrap px-2.5 py-1.5 text-slate-700">
                      {r[c]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {sheet.rows.length > 21 && <p className="mt-2 text-xs text-slate-500">Showing the first 20 data rows.</p>}
      </StepCard>

      <StepCard n={3} title="Map columns" description="Tell the importer which column holds what. Guessed from the headers.">
        <div className="grid gap-3 sm:grid-cols-3">
          {(
            [
              ['sku', 'SKU / barcode column'],
              ['name', 'Product name column'],
              ['quantity', 'Requested quantity column *'],
            ] as const
          ).map(([k, label]) => (
            <Field key={k} label={label}>
              <Select value={draft.mapping[k] ?? ''} onChange={(e) => setMapping(k, e.target.value)} aria-label={label} className="w-full">
                <option value="">— not in file —</option>
                {columns.map((c, i) => (
                  <option key={i} value={i}>
                    {c}
                  </option>
                ))}
              </Select>
            </Field>
          ))}
        </div>
        {!mappingOk && (
          <Callout tone="danger" icon={<IconAlert size={16} />} className="mt-3">
            Map the quantity column and at least one of SKU or product name.
          </Callout>
        )}
      </StepCard>

      {mappingOk && (
        <StepCard
          n={4}
          title="Resolve product matches"
          description="Confirm each row's product, quantity and pick location."
          actions={
            <Segmented
              size="sm"
              value={filter}
              onChange={setFilter}
              ariaLabel="Filter rows"
              options={[
                { id: 'all', label: 'All', count: rows.length },
                { id: 'attention', label: 'Errors', count: attention.length },
                { id: 'warnings', label: 'Warnings', count: warned.length },
                { id: 'ready', label: 'Ready', count: ready.length },
                ...(excluded.length ? [{ id: 'excluded' as const, label: 'Excluded', count: excluded.length }] : []),
              ]}
            />
          }
        >
          <div className="overflow-hidden rounded-lg border border-slate-200" data-testid="match-table">
            <div className="hidden grid-cols-[2.75rem_minmax(0,1.1fr)_5.5rem_minmax(0,1.9fr)_minmax(0,1.5fr)_minmax(0,1.4fr)_5rem] gap-3 border-b border-slate-200 bg-slate-50 px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500 lg:grid">
              <span>Row</span>
              <span>From file</span>
              <span>Qty</span>
              <span>Matched product</span>
              <span>Block / floor</span>
              <span>Status</span>
              <span />
            </div>
            <div className="divide-y divide-slate-100">
              {shown.map((r) => (
                <MatchRowView key={r.raw.rowNumber} row={r} warehouseId={warehouseId} />
              ))}
            </div>
            {rows.length === 0 && <p className="p-4 text-sm text-slate-500">No data rows found with the current mapping.</p>}
            {rows.length > 0 && shown.length === 0 && <p className="p-4 text-sm text-slate-500">No rows in this group.</p>}
          </div>
        </StepCard>
      )}

      {mappingOk && rows.length > 0 && (
        <StepCard n={5} title="Validate quantities & locations" description="Everything must be resolved or excluded before the list can be created.">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <StatusTile tone="red" label="Errors" value={attention.length} onClick={() => setFilter('attention')} />
            <StatusTile tone="amber" label="Warnings" value={warned.length} onClick={() => setFilter('warnings')} />
            <StatusTile tone="green" label="Resolved" value={ready.length} onClick={() => setFilter('ready')} />
            <StatusTile tone="slate" label="Excluded" value={excluded.length} onClick={() => setFilter('excluded')} />
          </div>
          {issueCounts.size > 0 && (
            <ul className="mt-3 flex flex-col gap-1.5">
              {[...issueCounts.entries()].map(([issue, n]) => (
                <li key={issue} className="flex items-center gap-2 text-sm text-red-700">
                  <IconXCircle size={16} className="text-red-500" />
                  <span className="min-w-0 flex-1">{ISSUE_TEXT[issue]}</span>
                  <span className="num rounded-full bg-red-50 px-2 text-xs font-semibold ring-1 ring-red-200">{n}</span>
                </li>
              ))}
            </ul>
          )}
          {(multiLocation.length > 0 || attention.length > 0) && (
            <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
              {multiLocation.length > 0 && (
                <Button
                  variant="subtle"
                  icon={<IconSparkle size={16} />}
                  onClick={() => {
                    const pref = new Set(plannedBlocks);
                    for (const r of multiLocation) {
                      const alloc = autoAllocate(r.quantity!, r.locations, pref);
                      alloc.forEach((a) => pref.add(r.locations.find((l) => l.inventoryId === a.inventoryId)!.blockId));
                      draft.setOverride(r.raw.rowNumber, (o) => ({ ...o, allocations: alloc }));
                    }
                  }}
                >
                  Auto-choose locations for {multiLocation.length} multi-location row(s)
                </Button>
              )}
              {attention.length > 0 && (
                <Button
                  variant="ghost"
                  onClick={() => attention.forEach((r) => draft.setOverride(r.raw.rowNumber, (o) => ({ ...o, excluded: true })))}
                >
                  Exclude all unresolved rows
                </Button>
              )}
            </div>
          )}
          {attention.length === 0 && (
            <Callout tone="success" icon={<IconCheckCircle size={16} />} className="mt-3">
              All {ready.length} row(s) are resolved{warned.length ? `; ${warned.length} with warnings worth a look` : ''}.
            </Callout>
          )}
        </StepCard>
      )}

      {mappingOk && rows.length > 0 && (
        <StepCard n={6} title="Confirm & create" description="Creates the picking list and plans the shortest walking route.">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <Field label="Picking list name" className="sm:w-80">
              <Input value={draft.listName} onChange={(e) => draft.patch({ listName: e.target.value })} aria-label="Picking list name" />
            </Field>
            <Button
              variant="primary"
              size="lg"
              icon={<IconRoute size={18} />}
              disabled={attention.length > 0 || ready.length === 0}
              onClick={create}
            >
              Create picking list & plan route
            </Button>
          </div>
          <p className={cx('mt-2 text-sm', attention.length ? 'text-red-600' : 'text-slate-500')}>
            {attention.length
              ? `Resolve or exclude ${attention.length} row(s) first.`
              : `${ready.length} line(s), ${ready.reduce((t, r) => t + (r.quantity ?? 0), 0).toLocaleString()} units across ${plannedBlocks.size} block(s).`}
          </p>
        </StepCard>
      )}
    </>
  );
}

function StatusTile({ tone, label, value, onClick }: { tone: 'red' | 'amber' | 'green' | 'slate'; label: string; value: number; onClick: () => void }) {
  const c = {
    red: value ? 'border-red-200 bg-red-50 text-red-700' : 'border-slate-200 bg-white text-slate-400',
    amber: value ? 'border-amber-200 bg-amber-50 text-amber-800' : 'border-slate-200 bg-white text-slate-400',
    green: value ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-slate-200 bg-white text-slate-400',
    slate: 'border-slate-200 bg-white text-slate-600',
  }[tone];
  return (
    <button type="button" onClick={onClick} className={cx('rounded-xl border px-3 py-2.5 text-left transition-colors hover:brightness-[0.98]', c)}>
      <div className="num text-xl font-semibold leading-tight">{value}</div>
      <div className="text-xs font-medium">{label}</div>
    </button>
  );
}

function MatchRowView({ row, warehouseId }: { row: MatchedRow; warehouseId: string }) {
  const draft = useImportDraft();
  const products = useStore((s) => s.products);
  const set = (fn: Parameters<typeof draft.setOverride>[1]) => draft.setOverride(row.raw.rowNumber, fn);
  const tone = row.excluded ? 'slate' : row.ready ? (row.warnings.length ? 'amber' : 'green') : 'red';
  const label = (t: string) => <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-slate-400 lg:hidden">{t}</span>;

  return (
    <div
      className={cx(
        'grid grid-cols-2 gap-x-3 gap-y-3 px-3 py-3 lg:grid-cols-[2.75rem_minmax(0,1.1fr)_5.5rem_minmax(0,1.9fr)_minmax(0,1.5fr)_minmax(0,1.4fr)_5rem] lg:items-start',
        row.excluded ? 'bg-slate-50/80 opacity-60' : !row.ready && 'bg-red-50/25',
      )}
      data-testid={`match-row-${row.raw.rowNumber}`}
      data-status={row.excluded ? 'excluded' : row.ready ? 'ready' : 'attention'}
    >
      <div className="num col-span-2 flex items-center gap-2 text-xs text-slate-500 lg:col-span-1 lg:pt-2">
        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-600">{row.raw.rowNumber}</span>
        <span className="lg:hidden">
          <Badge tone={tone} dot>
            {row.excluded ? 'Excluded' : row.ready ? (row.warnings.length ? 'Warning' : 'Ready') : 'Needs attention'}
          </Badge>
        </span>
        <span className="ml-auto lg:hidden">
          <Button size="sm" variant="ghost" onClick={() => set((o) => ({ ...o, excluded: !o.excluded }))}>
            {row.excluded ? 'Include' : 'Exclude'}
          </Button>
        </span>
      </div>
      <div className="min-w-0 lg:pt-1.5">
        {label('From file')}
        <div className="num truncate font-mono text-xs font-medium text-slate-800">{row.raw.sku || '—'}</div>
        <div className="truncate text-xs text-slate-500">{row.raw.name}</div>
      </div>
      <div>
        {label('Quantity')}
        <Input
          type="number"
          min={1}
          aria-label={`Quantity for row ${row.raw.rowNumber}`}
          value={row.quantity ?? ''}
          placeholder={row.raw.quantityText}
          onChange={(e) => {
            const q = Number(e.target.value);
            set((o) => {
              const next = { ...o, quantity: Number.isInteger(q) && q > 0 ? q : undefined };
              if (o.allocations?.length === 1 && next.quantity) next.allocations = [{ ...o.allocations[0], quantity: next.quantity }];
              return next;
            });
          }}
          className={cx('num w-full', row.issues.includes('invalid-quantity') && '!border-red-400')}
        />
      </div>
      <div className="col-span-2 min-w-0 lg:col-span-1">
        {label('Matched product')}
        {row.product ? (
          <div className="flex items-start gap-2 lg:pt-1">
            <IconCheckCircle size={16} className="mt-0.5 text-emerald-500" />
            <div className="min-w-0">
              <div className="truncate text-sm font-medium text-slate-900">{row.product.name}</div>
              <div className="text-xs text-slate-500">
                <span className="num font-mono">{row.product.sku}</span> · by {row.matchedBy}
                {row.matchedBy === 'manual' && (
                  <button type="button" className="ml-1.5 font-medium text-brand-700 hover:underline" onClick={() => set((o) => ({ ...o, productId: undefined, allocations: undefined }))}>
                    undo
                  </button>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-1.5">
            {row.suggestions.map((p) => (
              <Button key={p.id} size="sm" variant="subtle" className="justify-start" onClick={() => set((o) => ({ ...o, productId: p.id, allocations: undefined }))}>
                Use {p.sku} — {p.name}?
              </Button>
            ))}
            <ProductPicker
              compact
              products={products}
              value={null}
              onChange={(p) => p && set((o) => ({ ...o, productId: p.id, allocations: undefined }))}
              ariaLabel={`Choose product for row ${row.raw.rowNumber}`}
            />
          </div>
        )}
      </div>
      <div className="col-span-2 min-w-0 lg:col-span-1">
        {label('Block / floor')}
        <LocationCell row={row} warehouseId={warehouseId} onAllocate={(a) => set((o) => ({ ...o, allocations: a }))} />
      </div>
      <div className="col-span-2 min-w-0 lg:col-span-1 lg:pt-1.5">
        <span className="hidden lg:inline-flex">
          <Badge tone={tone} dot>
            {row.excluded ? 'Excluded' : row.ready ? (row.warnings.length ? 'Warning' : 'Ready') : 'Needs attention'}
          </Badge>
        </span>
        {!row.excluded &&
          row.issues.map((i) => (
            <div key={i} className="mt-1 flex gap-1 text-xs leading-snug text-red-700">
              <IconXCircle size={13} className="mt-px" />
              {ISSUE_TEXT[i]}
            </div>
          ))}
        {!row.excluded &&
          row.warnings.map((w) => (
            <div key={w} className="mt-1 flex gap-1 text-xs leading-snug text-amber-700">
              <IconAlert size={13} className="mt-px" />
              {w}
            </div>
          ))}
      </div>
      <div className="hidden text-right lg:block">
        <Button size="sm" variant="ghost" onClick={() => set((o) => ({ ...o, excluded: !o.excluded }))}>
          {row.excluded ? 'Include' : 'Exclude'}
        </Button>
      </div>
    </div>
  );
}

function LocationCell({ row, warehouseId, onAllocate }: { row: MatchedRow; warehouseId: string; onAllocate: (a: { inventoryId: string; quantity: number }[]) => void }) {
  if (!row.product) return <span className="text-slate-400">—</span>;
  if (row.locations.length === 0) return <RegisterLocation productId={row.product.id} quantity={row.quantity ?? 0} warehouseId={warehouseId} />;
  if (row.locations.length === 1) {
    const l = row.locations[0];
    return (
      <div className="flex items-center gap-2 lg:pt-1.5">
        <Code>{l.code}</Code>
        <span className="num text-xs text-slate-500">{l.available} in stock</span>
      </div>
    );
  }
  const single = row.allocations.length === 1 ? row.allocations[0].inventoryId : row.allocations.length > 1 ? '__split' : '';
  return (
    <div className="flex flex-col gap-1">
      <Select
        value={single}
        aria-label={`Location for row ${row.raw.rowNumber}`}
        className={cx('w-full', !row.allocations.length && '!border-red-400')}
        onChange={(e) => {
          if (e.target.value && e.target.value !== '__split') onAllocate([{ inventoryId: e.target.value, quantity: row.quantity ?? 1 }]);
        }}
      >
        <option value="">Choose location…</option>
        {row.locations.map((l) => (
          <option key={l.inventoryId} value={l.inventoryId}>
            {l.code} ({l.available} in stock)
          </option>
        ))}
        {row.allocations.length > 1 && <option value="__split">Split across locations</option>}
      </Select>
      {row.allocations.length > 1 && (
        <div className="text-xs text-slate-600">
          {row.allocations.map((a) => `${row.locations.find((l) => l.inventoryId === a.inventoryId)!.code} × ${a.quantity}`).join(', ')}
        </div>
      )}
    </div>
  );
}

function RegisterLocation({ productId, quantity, warehouseId }: { productId: string; quantity: number; warehouseId: string }) {
  const allBlocks = useStore((s) => s.blocks);
  const toast = useUi((s) => s.toast);
  const blocks = allBlocks.filter((b) => b.warehouseId === warehouseId).sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
  const [blockId, setBlockId] = useState('');
  const [floorId, setFloorId] = useState('');
  const block: Block | undefined = blocks.find((b) => b.id === blockId);
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs text-red-700">No location registered — register one:</span>
      <div className="flex flex-wrap gap-1.5">
        <Select
          value={blockId}
          aria-label="Register block"
          onChange={(e) => {
            setBlockId(e.target.value);
            setFloorId(blocks.find((b) => b.id === e.target.value)?.floors[0]?.id ?? '');
          }}
        >
          <option value="">Block…</option>
          {blocks.map((b) => (
            <option key={b.id} value={b.id}>
              {b.code}
            </option>
          ))}
        </Select>
        <Select value={floorId} onChange={(e) => setFloorId(e.target.value)} disabled={!block} aria-label="Register floor">
          {block && sortFloors(block.floors).map((f) => <option key={f.id} value={f.id}>{floorLabel(f)}</option>)}
        </Select>
        <Button
          size="sm"
          disabled={!block || !floorId}
          title="Records that this product is stored here, with the requested quantity as stock"
          onClick={() => {
            const err = useStore.getState().assignStock(productId, blockId, floorId, quantity);
            if (err) toast(err, 'error');
            else toast(`Location ${locationCode(block!, block!.floors.find((f) => f.id === floorId)!)} registered.`, 'success');
          }}
        >
          Register
        </Button>
      </div>
    </div>
  );
}
