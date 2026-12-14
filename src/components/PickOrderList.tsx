import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Sortable from 'sortablejs';
import { flatOf, groups, type PoCategory, type PoFlat, type PoLayout } from '../domain/pickOrder/model';
import { IconChevronDown, IconGrip } from './icons';
import { Badge, cx } from './ui';

/**
 * The pick-order list. Products and categories are dragged by their handle (SortableJS, with
 * its own touch handling so it works on phones). Sortable moves the DOM nodes itself; when a
 * drag ends the new order is read from the DOM and the list is rebuilt from that state.
 */
export function PickOrderList({
  layout,
  query,
  onChange,
  onOpenItem,
  onOpenGroup,
  onToggleGroup,
  flashBarcode,
}: {
  layout: PoLayout;
  query: string;
  onChange: (next: PoLayout) => void;
  onOpenItem: (flatIndex: number) => void;
  onOpenGroup: (entryIndex: number) => void;
  onToggleGroup: (id: string) => void;
  flashBarcode: { b: string; at: number } | null;
}) {
  const rootRef = useRef<HTMLOListElement>(null);
  const [domKey, setDomKey] = useState(0);
  const latest = useRef({ layout, onChange });
  latest.current = { layout, onChange };
  const flat = useMemo(() => flatOf(layout), [layout]);
  const groupName = useMemo(() => new Map(groups(layout).map((g) => [g.id, g.n])), [layout]);
  const q = query.trim().toLowerCase();

  // Drag and drop (not while searching: the list is filtered then)
  useEffect(() => {
    const root = rootRef.current;
    if (q || !root) return;
    const opts: Sortable.Options = {
      handle: '[data-handle]',
      animation: 150,
      forceFallback: true,
      fallbackTolerance: 3,
      fallbackOnBody: true,
      fallbackClass: 'po-fallback',
      ghostClass: 'po-ghost',
      swapThreshold: 0.6,
      scroll: true,
      scrollSensitivity: 90,
      scrollSpeed: 14,
      bubbleScroll: true,
      onStart: () => document.body.classList.add('po-dragging'),
      onEnd: () => {
        document.body.classList.remove('po-dragging');
        setTimeout(() => {
          const next = readDom(root, latest.current.layout);
          // Rebuild the list from state: Sortable has moved nodes React rendered
          setDomKey((k) => k + 1);
          if (next && JSON.stringify(next) !== JSON.stringify(latest.current.layout)) latest.current.onChange(next);
        }, 0);
      },
    };
    const sorts = [Sortable.create(root, { ...opts, group: { name: 'po', pull: true, put: true } })];
    root.querySelectorAll<HTMLElement>('ol[data-sub]').forEach((ol) =>
      sorts.push(Sortable.create(ol, { ...opts, group: { name: 'po', pull: true, put: (_to, _from, el) => !el.hasAttribute('data-g') } })),
    );
    return () => {
      sorts.forEach((s) => s.destroy());
      document.body.classList.remove('po-dragging');
    };
  }, [q, domKey, layout]);

  // Scroll to and highlight a product that was just moved
  useLayoutEffect(() => {
    if (!flashBarcode) return;
    const el = rootRef.current?.querySelector<HTMLElement>(`[data-b="${CSS.escape(flashBarcode.b)}"]`);
    if (!el) return;
    el.classList.remove('po-flash');
    void el.offsetWidth;
    el.classList.add('po-flash');
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [flashBarcode]);

  if (q) {
    const rows = flat
      .map((x, i) => ({ x, i }))
      .filter(({ x }) => x.n.toLowerCase().includes(q) || x.b.includes(q) || (x.g != null && (groupName.get(x.g) ?? '').toLowerCase().includes(q)));
    return (
      <ol ref={rootRef} className="divide-y divide-slate-100" data-testid="po-list">
        {rows.length ? (
          rows.map(({ x, i }) => <ItemRow key={x.b} x={x} i={i} tag={x.g ? groupName.get(x.g) : undefined} onOpen={onOpenItem} draggable={false} />)
        ) : (
          <li className="px-4 py-10 text-center text-sm text-slate-500">No products match “{query.trim()}”.</li>
        )}
      </ol>
    );
  }

  let i = 0;
  return (
    <ol ref={rootRef} key={domKey} className="divide-y divide-slate-100" data-testid="po-list">
      {layout.map((e, k) => {
        if (e.t === 'p') {
          const idx = i++;
          return <ItemRow key={'p' + e.b} x={{ ...e, g: null }} i={idx} onOpen={onOpenItem} draggable />;
        }
        const from = i + 1;
        const rows = e.items.map((x) => {
          const idx = i++;
          return <ItemRow key={'p' + x.b} x={{ ...x, g: e.id }} i={idx} onOpen={onOpenItem} draggable />;
        });
        return (
          <GroupRow key={'g' + e.id} g={e} k={k} from={from} to={i} onOpen={onOpenGroup} onToggle={onToggleGroup}>
            {rows}
          </GroupRow>
        );
      })}
      {!layout.length && <li className="px-4 py-10 text-center text-sm text-slate-500">The list is empty.</li>}
    </ol>
  );
}

/** Rebuild the layout from the DOM after a drag. */
function readDom(root: HTMLElement, layout: PoLayout): PoLayout | null {
  const byB = new Map(flatOf(layout).map((x) => [x.b, x]));
  const byG = new Map(groups(layout).map((g) => [g.id, g]));
  const out: PoLayout = [];
  for (const li of Array.from(root.children) as HTMLElement[]) {
    const gid = li.dataset.g;
    if (gid != null) {
      const g = byG.get(gid);
      if (!g) continue;
      const items = (Array.from(li.querySelectorAll(':scope > ol[data-sub] > li[data-b]')) as HTMLElement[])
        .map((x) => byB.get(x.dataset.b!))
        .filter((x): x is PoFlat => !!x)
        .map(({ b, n }) => ({ b, n }));
      out.push({ ...g, items });
    } else if (li.dataset.b != null) {
      const x = byB.get(li.dataset.b);
      if (x) out.push({ t: 'p', b: x.b, n: x.n });
    }
  }
  // Never lose a product: a DOM read that does not hold every product is ignored
  return flatOf(out).length === byB.size ? out : null;
}

function Handle({ label }: { label: string }) {
  return (
    <span
      data-handle
      aria-hidden="true"
      title={label}
      className="flex h-11 w-10 shrink-0 cursor-grab touch-none items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600 active:cursor-grabbing"
    >
      <IconGrip size={20} />
    </span>
  );
}

function ItemRow({ x, i, tag, onOpen, draggable }: { x: PoFlat; i: number; tag?: string; onOpen: (i: number) => void; draggable: boolean }) {
  return (
    <li data-b={x.b} className="flex items-center gap-3 bg-white py-1.5 pl-3 pr-1.5 sm:pl-4">
      <button
        type="button"
        onClick={() => onOpen(i)}
        aria-label={`Position ${i + 1}: ${x.n}. Actions`}
        className="num flex h-9 min-w-11 shrink-0 items-center justify-center rounded-lg bg-brand-50 px-1.5 text-[15px] font-semibold text-brand-800 ring-1 ring-inset ring-brand-200/80 transition-colors hover:bg-brand-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
      >
        {i + 1}
      </button>
      <div className="min-w-0 flex-1 py-1">
        <div className="text-sm font-medium leading-snug text-slate-900 [overflow-wrap:anywhere]">{x.n}</div>
        <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-slate-500">
          {tag && <Badge tone="brand">{tag}</Badge>}
          <span className="num truncate">{x.b}</span>
        </div>
      </div>
      {draggable && <Handle label="Drag to reorder" />}
    </li>
  );
}

function GroupRow({
  g,
  k,
  from,
  to,
  onOpen,
  onToggle,
  children,
}: {
  g: PoCategory;
  k: number;
  from: number;
  to: number;
  onOpen: (k: number) => void;
  onToggle: (id: string) => void;
  children: React.ReactNode;
}) {
  return (
    <li data-g={g.id} className="bg-white">
      <div className="flex items-center gap-1 bg-slate-50/90 py-1 pl-1.5 pr-1.5 sm:pl-2.5">
        <button
          type="button"
          onClick={() => onToggle(g.id)}
          aria-expanded={!g.c}
          aria-label={`${g.c ? 'Expand' : 'Collapse'} category ${g.n}`}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200/60"
        >
          <IconChevronDown size={18} className={cx('transition-transform', g.c && '-rotate-90')} />
        </button>
        <button
          type="button"
          onClick={() => onOpen(k)}
          aria-label={`Category ${g.n}. Actions`}
          className="flex min-w-0 flex-1 items-baseline gap-2 rounded-lg px-1.5 py-2 text-left hover:bg-slate-200/50"
        >
          <span className="truncate text-sm font-semibold text-slate-900">{g.n}</span>
          <span className="num shrink-0 text-xs text-slate-500">
            {g.items.length} {g.items.length === 1 ? 'product' : 'products'}
            {g.items.length ? ` · ${from}–${to}` : ' · drag products here'}
          </span>
        </button>
        <Handle label="Drag to move the whole category" />
      </div>
      <ol
        data-sub
        className={cx(
          'ml-3 divide-y divide-slate-100 border-l-[3px] border-brand-300 sm:ml-4 [&:empty]:m-2 [&:empty]:ml-5 [&:empty]:min-h-11 [&:empty]:rounded-lg [&:empty]:border-2 [&:empty]:border-dashed [&:empty]:border-slate-200',
          g.c && 'hidden',
        )}
      >
        {children}
      </ol>
    </li>
  );
}
