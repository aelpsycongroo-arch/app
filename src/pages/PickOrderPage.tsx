import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { askConfirm } from '../components/confirm';
import { IconAlert, IconBox, IconCalendar, IconDownload, IconFile, IconListOrder, IconReturn, IconPlus, IconRestore, IconTrash, IconUndo, IconUpload, IconX } from '../components/icons';
import { PickOrderList } from '../components/PickOrderList';
import { Badge, Button, Callout, Card, Checkbox, Dialog, Field, IconButton, Input, PageHeader, SearchInput, Segmented, Select, Spinner, cx } from '../components/ui';
import type { SortedDocument } from '../domain/pickOrder/documents';
import * as M from '../domain/pickOrder/model';
import { saveBinaryFile } from '../platform';
import { savePickOrder, seedLayout, usePickOrderLayout } from '../store/pickOrder';
import { useStore } from '../store/useStore';
import { useUi } from '../store/ui';
import { DayReportTab } from './dispatch/DayReportTab';
import { DispatchCard } from './dispatch/DispatchCard';
import { ReturnsTab } from './dispatch/ReturnsTab';

type Tab = 'list' | 'doc' | 'returns' | 'day';
const PDF_MIME = 'application/pdf';
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const FIT_KEY = 'pickorder.fit';
const HISTORY = 40;

const docs = () => import('../domain/pickOrder/documents');
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
type Toast = (t: string, tone?: 'info' | 'error' | 'success') => void;

/** Saves a file and says where it went (on Android: the Documents folder). */
async function saveFile(name: string, bytes: Uint8Array, mime: string, toast: Toast) {
  try {
    const { savedTo } = await saveBinaryFile(name, bytes, mime);
    if (savedTo) toast(`Saved to ${savedTo}`, 'success');
  } catch (e) {
    toast(`Could not save ${name}: ${errText(e)}`, 'error');
  }
}

export function PickOrderPage() {
  const layout = usePickOrderLayout();
  const toast = useUi((s) => s.toast);
  const [tab, setTab] = useState<Tab>('list');
  const [history, setHistory] = useState<M.PoLayout[]>([]);
  const flat = useMemo(() => M.flatOf(layout), [layout]);
  const cats = useMemo(() => M.groups(layout), [layout]);

  /** Every change goes through here: it can be undone and is saved with the app's data. */
  const commit = useCallback(
    (next: M.PoLayout) => {
      setHistory((h) => [...h.slice(-(HISTORY - 1)), layout]);
      savePickOrder(next);
    },
    [layout],
  );
  const undo = () => {
    const prev = history.at(-1);
    if (!prev) return;
    setHistory(history.slice(0, -1));
    savePickOrder(prev);
  };

  return (
    <div className="mx-auto max-w-3xl px-4 py-5 sm:px-6 sm:py-6">
      <PageHeader
        title="Pick Order"
        description="Products in shelf order. Movement documents are sorted into this order, confirmed documents are dispatched from the outgoing blocks, and returns go back to them."
      />
      <div className="-mx-4 mb-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <Segmented
          className="flex min-w-max sm:min-w-0"
          ariaLabel="Pick order"
          value={tab}
          onChange={setTab}
          options={[
            { id: 'list', label: <Label short="Order" long="Product order" />, count: flat.length, icon: <TabIcon icon={<IconListOrder size={16} />} /> },
            { id: 'doc', label: <Label short="Document" long="Sort a document" />, icon: <TabIcon icon={<IconFile size={16} />} /> },
            { id: 'returns', label: 'Returns', icon: <TabIcon icon={<IconReturn size={16} />} /> },
            { id: 'day', label: <Label short="Day" long="Day report" />, icon: <TabIcon icon={<IconCalendar size={16} />} /> },
          ]}
        />
      </div>
      <div hidden={tab !== 'list'}>
        <OrderTab layout={layout} flat={flat} cats={cats} commit={commit} undo={undo} canUndo={history.length > 0} toast={toast} />
      </div>
      <div hidden={tab !== 'doc'}>
        <DocumentTab active={tab === 'doc'} flat={flat} layout={layout} commit={commit} toast={toast} />
      </div>
      {tab === 'returns' && <ReturnsTab toast={toast} />}
      {tab === 'day' && <DayReportTab toast={toast} />}
    </div>
  );
}

/** Tab icons are left out on phones so the four tabs fit. */
function TabIcon({ icon }: { icon: React.ReactNode }) {
  return <span className="max-sm:hidden">{icon}</span>;
}

/** A tab label that is shorter on phones. */
function Label({ short, long }: { short: string; long: string }) {
  return (
    <>
      <span className="sm:hidden">{short}</span>
      <span className="max-sm:hidden">{long}</span>
    </>
  );
}

/* ───────────────────────── Tab 1: the order list ───────────────────────── */

function OrderTab({
  layout,
  flat,
  cats,
  commit,
  undo,
  canUndo,
  toast,
}: {
  layout: M.PoLayout;
  flat: M.PoFlat[];
  cats: M.PoCategory[];
  commit: (next: M.PoLayout) => void;
  undo: () => void;
  canUndo: boolean;
  toast: (t: string, tone?: 'info' | 'error' | 'success') => void;
}) {
  const products = useStore((s) => s.products);
  const [query, setQuery] = useState('');
  const [item, setItem] = useState<number | null>(null);
  const [group, setGroup] = useState<{ id: string; rename?: boolean } | null>(null);
  const [flash, setFlash] = useState<{ b: string; at: number } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const after = (next: M.PoLayout, b?: string) => {
    commit(next);
    setQuery('');
    if (b) setFlash({ b, at: Date.now() });
  };
  const groupName = () => new Map(cats.map((g) => [g.id, g.n]));

  const addFromCatalog = () => {
    const { layout: next, added } = M.mergeCatalog(layout, products);
    if (!added) {
      toast(products.length ? 'Every catalog product is already in the list.' : 'The product catalog is empty.');
      return;
    }
    commit(next);
    toast(`Added ${added} product${added === 1 ? '' : 's'} from the catalog to the end of the list.`, 'success');
  };
  const exportList = async (kind: 'pdf' | 'xlsx') => {
    setBusy(kind);
    try {
      const d = await docs();
      if (kind === 'pdf') await saveFile('Барааны_дараалал.pdf', await d.listPdf(flat, groupName()), PDF_MIME, toast);
      else await saveFile('Авах_дараалал.xlsx', await d.listXlsx(flat, groupName()), XLSX_MIME, toast);
    } catch (e) {
      toast(`Could not make the list file: ${errText(e)}`, 'error');
    } finally {
      setBusy(null);
    }
  };
  const restore = async () => {
    const ok = await askConfirm({
      title: 'Restore the saved order?',
      message: 'The list goes back to the built-in saved order (with the Dog, L and ml categories). You can undo this.',
      confirmLabel: 'Restore',
    });
    if (ok) after(seedLayout());
  };
  const newCategory = () => {
    const next = M.addEmptyCategory(layout, 'New category');
    after(next);
    setGroup({ id: (next[0] as M.PoCategory).id, rename: true });
  };

  const current = item != null ? flat[item] : undefined;
  const currentGroup = group ? cats.find((g) => g.id === group.id) : undefined;

  return (
    <>
      <div className="mb-3 flex items-center gap-2">
        <SearchInput
          className="min-w-0 flex-1"
          value={query}
          onValueChange={setQuery}
          placeholder="Search name, barcode or category"
          aria-label="Search the order list"
        />
        <Button onClick={undo} disabled={!canUndo} icon={<IconUndo size={16} />} aria-label="Undo" title="Undo" className="max-sm:w-9 max-sm:px-0">
          <span className="max-sm:hidden">Undo</span>
        </Button>
        <Button onClick={newCategory} icon={<IconPlus size={16} />} aria-label="New category" title="New category" className="max-sm:w-9 max-sm:px-0">
          <span className="max-sm:hidden">Category</span>
        </Button>
      </div>
      <p className={cx('mb-3 text-[13px] leading-snug', query.trim() ? 'text-amber-700' : 'text-slate-500')}>
        {query.trim()
          ? 'Dragging is off while searching. Tap a number to move a product.'
          : `${flat.length} products, ${cats.length} categories. Drag the handle to reorder; dragging a category header moves all its products. Tap a number for more actions.`}
      </p>
      <Card flush className="overflow-hidden">
        <PickOrderList
          layout={layout}
          query={query}
          onChange={(next) => commit(next)}
          onOpenItem={setItem}
          onOpenGroup={(k) => setGroup({ id: (layout[k] as M.PoCategory).id })}
          onToggleGroup={(id) => commit(M.toggleCategory(layout, id))}
          flashBarcode={flash}
        />
      </Card>

      <div className="mt-4 flex flex-wrap gap-2">
        <Button onClick={addFromCatalog} icon={<IconBox size={16} />}>
          Add from catalog
        </Button>
        <Button onClick={() => void exportList('pdf')} loading={busy === 'pdf'} icon={<IconDownload size={16} />}>
          List PDF
        </Button>
        <Button onClick={() => void exportList('xlsx')} loading={busy === 'xlsx'} icon={<IconDownload size={16} />}>
          List Excel
        </Button>
        <Button variant="ghost" onClick={() => void restore()} icon={<IconRestore size={16} />}>
          Restore saved order
        </Button>
      </div>

      {current && item != null && (
        <ItemDialog
          key={current.b}
          x={current}
          index={item}
          count={flat.length}
          cats={cats}
          onClose={() => setItem(null)}
          onMove={(to) => {
            setItem(null);
            if (to !== item) after(M.moveProduct(layout, item, to), current.b);
          }}
          onCategory={(gid) => {
            setItem(null);
            if ((current.g ?? null) !== gid) after(M.setCategory(layout, current.b, gid), current.b);
          }}
          onNewCategory={(name) => {
            setItem(null);
            after(M.createCategoryWith(layout, current.b, name), current.b);
          }}
          onRemove={() => {
            setItem(null);
            after(M.removeProduct(layout, current.b));
            toast(`Removed “${current.n}” from the list. Undo brings it back.`);
          }}
        />
      )}
      {currentGroup && (
        <GroupDialog
          key={currentGroup.id}
          g={currentGroup}
          selectName={!!group?.rename}
          onClose={() => setGroup(null)}
          onRename={(name) => {
            setGroup(null);
            if (name !== currentGroup.n) commit(M.renameCategory(layout, currentGroup.id, name));
          }}
          onMove={(top) => {
            setGroup(null);
            const k = layout.indexOf(currentGroup);
            commit(M.moveEntry(layout, k, top ? 0 : -1));
          }}
          onToggle={() => {
            setGroup(null);
            commit(M.toggleCategory(layout, currentGroup.id));
          }}
          onDelete={() => {
            setGroup(null);
            commit(M.deleteCategory(layout, currentGroup.id));
            toast(`Category “${currentGroup.n}” deleted; its products stay where they were.`);
          }}
        />
      )}
    </>
  );
}

function ItemDialog({
  x,
  index,
  count,
  cats,
  onClose,
  onMove,
  onCategory,
  onNewCategory,
  onRemove,
}: {
  x: M.PoFlat;
  index: number;
  count: number;
  cats: M.PoCategory[];
  onClose: () => void;
  onMove: (to: number) => void;
  onCategory: (gid: string | null) => void;
  onNewCategory: (name: string) => void;
  onRemove: () => void;
}) {
  const [pos, setPos] = useState('');
  const [name, setName] = useState('');
  const posRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const go = () => {
    const v = parseInt(pos, 10);
    if (v >= 1) onMove(Math.min(v, count) - 1);
    else posRef.current?.focus();
  };
  const create = () => {
    if (name.trim()) onNewCategory(name.trim());
    else nameRef.current?.focus();
  };
  return (
    <Dialog
      title={`${index + 1}. ${x.n}`}
      description={<span className="num">Barcode {x.b}</span>}
      onClose={onClose}
      testId="po-item-dialog"
      footer={
        <>
          <Button variant="dangerGhost" icon={<IconTrash size={16} />} onClick={onRemove} className="sm:mr-auto">
            Remove from list
          </Button>
          <Button onClick={onClose}>Close</Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2">
          <Button onClick={() => onMove(0)} disabled={index === 0}>
            Move to top
          </Button>
          <Button onClick={() => onMove(count - 1)} disabled={index === count - 1}>
            Move to bottom
          </Button>
        </div>
        <Field label={`Move to position (1–${count})`}>
          <div className="flex gap-2">
            <Input
              ref={posRef}
              type="number"
              inputMode="numeric"
              min={1}
              max={count}
              value={pos}
              onChange={(e) => setPos(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && go()}
              placeholder={String(index + 1)}
              className="num flex-1"
              aria-label="New position"
            />
            <Button variant="primary" onClick={go}>
              Move
            </Button>
          </div>
        </Field>
        <Field label="Category">
          <Select value={x.g ?? ''} onChange={(e) => onCategory(e.target.value || null)} className="w-full" aria-label="Category">
            <option value="">— No category —</option>
            {cats.map((g) => (
              <option key={g.id} value={g.id}>
                {g.n} ({g.items.length})
              </option>
            ))}
          </Select>
        </Field>
        <Field label="New category with this product">
          <div className="flex gap-2">
            <Input
              ref={nameRef}
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && create()}
              placeholder="Category name"
              autoComplete="off"
              className="flex-1"
            />
            <Button onClick={create} icon={<IconPlus size={16} />}>
              Create
            </Button>
          </div>
        </Field>
      </div>
    </Dialog>
  );
}

function GroupDialog({
  g,
  selectName,
  onClose,
  onRename,
  onMove,
  onToggle,
  onDelete,
}: {
  g: M.PoCategory;
  selectName: boolean;
  onClose: () => void;
  onRename: (name: string) => void;
  onMove: (top: boolean) => void;
  onToggle: () => void;
  onDelete: () => void;
}) {
  const [name, setName] = useState(g.n);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (selectName) ref.current?.select();
  }, [selectName]);
  const save = () => (name.trim() ? onRename(name.trim()) : ref.current?.focus());
  return (
    <Dialog
      title={`Category: ${g.n}`}
      description={`${g.items.length} ${g.items.length === 1 ? 'product' : 'products'}. They always stay together and move as one block.`}
      onClose={onClose}
      testId="po-group-dialog"
      footer={
        <>
          <Button variant="dangerGhost" icon={<IconTrash size={16} />} onClick={onDelete} className="sm:mr-auto">
            Delete category
          </Button>
          <Button onClick={onClose}>Close</Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Name">
          <div className="flex gap-2">
            <Input
              ref={ref}
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && save()}
              autoComplete="off"
              className="flex-1"
              aria-label="Category name"
            />
            <Button variant="primary" onClick={save}>
              Save name
            </Button>
          </div>
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Button onClick={() => onMove(true)}>Move to top</Button>
          <Button onClick={() => onMove(false)}>Move to bottom</Button>
        </div>
        <Button className="w-full" onClick={onToggle}>
          {g.c ? 'Expand' : 'Collapse'}
        </Button>
        <p className="text-[13px] text-slate-500">Deleting the category keeps its products in place, without a category.</p>
      </div>
    </Dialog>
  );
}

/* ───────────────────────── Tab 2: sort a document ───────────────────────── */

function readFit() {
  try {
    return localStorage.getItem(FIT_KEY) !== '0';
  } catch {
    return true;
  }
}

function DocumentTab({
  active,
  flat,
  layout,
  commit,
  toast,
}: {
  active: boolean;
  flat: M.PoFlat[];
  layout: M.PoLayout;
  commit: (next: M.PoLayout) => void;
  toast: (t: string, tone?: 'info' | 'error' | 'success') => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<{ buf: ArrayBuffer; name: string } | null>(null);
  const [result, setResult] = useState<{ doc: SortedDocument; order: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'read' | 'pdf' | 'xlsx' | null>(null);
  const [fit, setFitState] = useState(readFit);
  const [over, setOver] = useState(false);
  const order = useMemo(() => flat.map((x) => x.b), [flat]);
  const orderKey = order.join('\n');
  const position = useMemo(() => new Map(order.map((b, i) => [b, i + 1])), [order]);

  const run = useCallback(
    async (f: { buf: ArrayBuffer; name: string }) => {
      setBusy('read');
      setError(null);
      try {
        const doc = await (await docs()).sortDocument(f.buf, f.name, order);
        setResult({ doc, order: orderKey });
      } catch (e) {
        setResult(null);
        setError(errText(e));
      } finally {
        setBusy(null);
      }
    },
    [order, orderKey],
  );

  // Coming back after the order changed: sort the same file again
  useEffect(() => {
    if (active && file && result && result.order !== orderKey && !busy) void run(file);
  }, [active, file, result, orderKey, busy, run]);

  const open = async (f: File | undefined) => {
    if (!f) return;
    const next = { buf: await f.arrayBuffer(), name: f.name };
    setFile(next);
    await run(next);
  };
  const setFit = (v: boolean) => {
    setFitState(v);
    try {
      localStorage.setItem(FIT_KEY, v ? '1' : '0');
    } catch {
      /* private mode */
    }
  };
  const downloadPdf = async () => {
    if (!result) return;
    setBusy('pdf');
    try {
      const r = await (await docs()).documentPdf(result.doc, fit);
      if (fit && !r.fs) toast(`Too many rows for one page: the PDF has ${r.pages} pages.`, 'error');
      await saveFile(result.doc.base + '.pdf', r.bytes, PDF_MIME, toast);
    } catch (e) {
      toast(`Could not make the PDF: ${errText(e)}`, 'error');
    } finally {
      setBusy(null);
    }
  };
  const downloadXlsx = async () => {
    if (!result) return;
    setBusy('xlsx');
    try {
      await saveFile(result.doc.base + '.xlsx', result.doc.xlsx, XLSX_MIME, toast);
    } finally {
      setBusy(null);
    }
  };

  const doc = result?.doc;
  const rows = doc ? doc.sheets.reduce((a, s) => a + s.rows.length, 0) : 0;
  const unknown = useMemo(() => {
    const m = new Map<string, string>();
    doc?.sheets.forEach((s) => s.rows.forEach((r) => !r.known && !m.has(r.bc) && m.set(r.bc, r.name)));
    return m;
  }, [doc]);

  return (
    <div className="space-y-4">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          void open(e.dataTransfer.files[0]);
        }}
        className={cx(
          'flex items-center gap-3 rounded-xl border-2 border-dashed transition-colors',
          file ? 'flex-wrap px-4 py-3' : 'flex-col px-4 py-7 text-center',
          over ? 'border-brand-400 bg-brand-50/70' : 'border-slate-300 bg-slate-50/60',
        )}
      >
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white text-brand-600 shadow-xs ring-1 ring-slate-200">
          {busy === 'read' ? <Spinner className="h-5 w-5" /> : <IconUpload size={22} />}
        </span>
        <div className={cx(file && 'min-w-0 flex-1')}>
          <p className="text-sm font-medium text-slate-800">{file ? 'Another document?' : 'Drop a movement document here'}</p>
          <p className="text-xs text-slate-500">
            {file ? 'Drop it here or choose it.' : "Excel (.xlsx, .xls) or the ERP's PDF. Scanned PDFs have no text and cannot be read."}
          </p>
        </div>
        <Button variant={file ? 'secondary' : 'primary'} onClick={() => fileRef.current?.click()} loading={busy === 'read'} icon={<IconUpload size={16} />}>
          {busy === 'read' ? 'Reading…' : 'Choose file'}
        </Button>
        <input
          ref={fileRef}
          type="file"
          hidden
          data-testid="po-file-input"
          accept=".xlsx,.xls,.xlsm,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
          onChange={(e) => {
            void open(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </div>

      {error && (
        <Callout tone="danger" icon={<IconAlert size={16} />} role="alert">
          {error}
        </Callout>
      )}

      {doc && <DispatchCard doc={doc} toast={toast} />}

      {doc && (
        <Card
          title={doc.fileName}
          description={`${rows} rows sorted into the pick order${doc.sheets.length > 1 ? ` (${doc.sheets.length} sheets)` : ''}. A product with several expiry dates keeps its rows together, in their original order.`}
          icon={<IconFile size={18} />}
          actions={
            <IconButton
              label="Clear document"
              onClick={() => {
                setFile(null);
                setResult(null);
              }}
            >
              <IconX size={18} />
            </IconButton>
          }
        >
          <Checkbox
            checked={fit}
            onChange={setFit}
            label="Fit the PDF on one A4 page"
            description="Shrinks the text step by step until the sheet fits."
            className="mb-4"
          />
          <div className="grid grid-cols-2 gap-2 sm:flex">
            <Button variant="primary" onClick={() => void downloadPdf()} loading={busy === 'pdf'} icon={<IconDownload size={16} />}>
              Download PDF
            </Button>
            <Button variant="primary" onClick={() => void downloadXlsx()} loading={busy === 'xlsx'} icon={<IconDownload size={16} />}>
              Download Excel
            </Button>
          </div>

          {unknown.size > 0 && (
            <Callout tone="warning" icon={<IconAlert size={16} />} className="mt-4" title={`${unknown.size} product${unknown.size === 1 ? ' is' : 's are'} not in the list`}>
              <p className="mt-0.5">
                {unknown.size === 1 ? 'It was' : 'They were'} put at the end:{' '}
                {[...unknown.values()]
                  .slice(0, 4)
                  .map((s) => s || '—')
                  .join(', ')}
                {unknown.size > 4 ? '…' : ''}
              </p>
              <Button
                size="sm"
                className="mt-2"
                icon={<IconPlus size={14} />}
                onClick={() => commit(M.appendProducts(layout, [...unknown].map(([b, n]) => ({ b, n }))))}
              >
                Add to the end of the list
              </Button>
            </Callout>
          )}

          <ol className="mt-4 divide-y divide-slate-100 rounded-lg border border-slate-200" data-testid="po-preview">
            {doc.sheets.map((s) => (
              <li key={s.sheet}>
                {doc.sheets.length > 1 && <div className="bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-600">{s.sheet}</div>}
                <ol className="divide-y divide-slate-100">
                  {s.rows.map((r, i) => (
                    <li key={i} className="flex items-start gap-3 px-3 py-2">
                      <span className="num w-7 shrink-0 pt-px text-right text-sm font-semibold text-slate-400">{i + 1}</span>
                      <div className="min-w-0 flex-1 text-sm leading-snug text-slate-900 [overflow-wrap:anywhere]">
                        {r.name || r.bc}
                        {!r.known && (
                          <Badge tone="amber" className="ml-1.5 align-middle">
                            not in list
                          </Badge>
                        )}
                      </div>
                      <div className="num shrink-0 text-right text-xs leading-relaxed text-slate-500">
                        {[r.exp, r.qty && `${r.qty} pcs`].filter(Boolean).join(' · ')}
                        {r.known && <div className="text-brand-700">position {position.get(r.bc)}</div>}
                      </div>
                    </li>
                  ))}
                </ol>
              </li>
            ))}
          </ol>
        </Card>
      )}
    </div>
  );
}
