// The pick-order list: products in the order they sit in the warehouse (walking order),
// optionally grouped into categories that move as one block. Pure functions; every change
// returns a NEW layout.
//
// A product appears once. A category's products are always contiguous (they live inside it).
// The pick order used for sorting documents is pickOrder(layout): a flat list of barcodes.

export interface PoItem {
  /** Barcode: documents are matched on their barcode column. */
  b: string;
  /** Product name. */
  n: string;
}
export interface PoProduct extends PoItem {
  t: 'p';
}
export interface PoCategory {
  t: 'g';
  id: string;
  n: string;
  /** Collapsed in the list. */
  c: boolean;
  items: PoItem[];
}
export type PoEntry = PoProduct | PoCategory;
export type PoLayout = PoEntry[];
/** One product in pick order; g is its category id or null. */
export interface PoFlat extends PoItem {
  g: string | null;
}

export const RX_L = /1\.5\s*l(?![a-zа-яөү])|pet 1\.5$/i; // auto category "L"
export const RX_ML = /(180|250|340)\s*(ml|㎖)/i; // auto category "ml"

let seq = 0;
export const newId = () => 'g' + Date.now().toString(36) + seq++;
const copy = (L: PoLayout): PoLayout => L.map((e) => (e.t === 'g' ? { ...e, items: e.items.map((x) => ({ ...x })) } : { ...e }));

export const flatOf = (L: PoLayout): PoFlat[] =>
  L.flatMap((e): PoFlat[] => (e.t === 'g' ? e.items.map((x) => ({ b: x.b, n: x.n, g: e.id })) : [{ b: e.b, n: e.n, g: null }]));
export const pickOrder = (L: PoLayout) => flatOf(L).map((x) => x.b);
export const groups = (L: PoLayout) => L.filter((e): e is PoCategory => e.t === 'g');

/** Normalise untrusted data (from storage or a file) into a layout. */
export const clean = (L: readonly any[]): PoLayout =>
  L.map((e) =>
    e.t === 'g'
      ? {
          t: 'g',
          id: String(e.id),
          n: String(e.n ?? ''),
          c: !!e.c,
          items: (e.items || []).map((x: any) => ({ b: String(x.b), n: String(x.n ?? '') })),
        }
      : { t: 'p', b: String(e.b), n: String(e.n ?? '') },
  );
export const isLayout = (L: unknown): L is PoLayout =>
  Array.isArray(L) &&
  L.length > 0 &&
  L.every((e) => e && (e.t === 'p' ? e.b != null : e.t === 'g' && e.id != null && Array.isArray(e.items)));

/** Build a layout from a flat product list, putting 1.5L into "L" and 180/250/340ml into "ml".
 *  Each category is placed where its first member was. */
export function autoGroup(
  flat: PoItem[],
  rules = [
    { id: 'gL', n: 'L', rx: RX_L },
    { id: 'gml', n: 'ml', rx: RX_ML },
  ],
): PoLayout {
  const out: PoLayout = [];
  const G: Record<string, PoCategory> = {};
  flat.forEach((x) => {
    const r = rules.find((r) => r.rx.test(x.n));
    if (!r) {
      out.push({ t: 'p', b: String(x.b), n: String(x.n ?? '') });
      return;
    }
    if (!G[r.id]) {
      G[r.id] = { t: 'g', id: r.id, n: r.n, c: false, items: [] };
      out.push(G[r.id]);
    }
    G[r.id].items.push({ b: String(x.b), n: String(x.n ?? '') });
  });
  return out;
}

/** Rebuild a layout from a flat list (with g), keeping each category in one block and keeping
 *  categories that became empty near where they were. `prev` supplies category names/flags. */
export function fromFlat(f: PoFlat[], prev: PoLayout): PoLayout {
  const meta = new Map(groups(prev).map((e) => [e.id, e]));
  const out: PoLayout = [];
  const seen = new Map<string, PoCategory>();
  f.forEach((x) => {
    if (!x.g || !meta.has(x.g)) {
      out.push({ t: 'p', b: x.b, n: x.n });
      return;
    }
    let g = seen.get(x.g);
    if (!g) {
      g = { ...meta.get(x.g)!, items: [] };
      seen.set(x.g, g);
      out.push(g);
    }
    g.items.push({ b: x.b, n: x.n });
  });
  prev.forEach((e, k) => {
    if (e.t === 'g' && !seen.has(e.id)) out.splice(Math.min(k, out.length), 0, { ...e, items: [] });
  });
  return out;
}

/** Move the product at flat index `from` to flat index `to`. It joins a category if dropped
 *  between two of its products, stays in its own if still touching it, otherwise leaves it. */
export function moveProduct(L: PoLayout, from: number, to: number): PoLayout {
  const f = flatOf(L);
  to = Math.max(0, Math.min(f.length - 1, to));
  if (from === to || !f[from]) return L;
  const [m] = f.splice(from, 1);
  f.splice(to, 0, m);
  const prev = f[to - 1],
    next = f[to + 1];
  m.g =
    prev && next && prev.g && prev.g === next.g
      ? prev.g
      : m.g && ((prev && prev.g === m.g) || (next && next.g === m.g))
        ? m.g
        : null;
  return fromFlat(f, L);
}

function takeOut(L: PoLayout, b: string) {
  for (let k = 0; k < L.length; k++) {
    const e = L[k];
    if (e.t === 'p' && e.b === b) {
      const x = L.splice(k, 1)[0] as PoProduct;
      return { k, inGroup: false, x: { b: x.b, n: x.n } };
    }
    if (e.t === 'g') {
      const j = e.items.findIndex((x) => x.b === b);
      if (j >= 0) return { k, inGroup: true, x: e.items.splice(j, 1)[0] };
    }
  }
  return null;
}
/** Put product `b` into category `gid` (appended), or take it out of any category (gid = null):
 *  it is then placed right after the category it left. */
export function setCategory(L: PoLayout, b: string, gid: string | null): PoLayout {
  L = copy(L);
  const at = takeOut(L, b);
  if (!at) return L;
  const g = gid ? L.find((e): e is PoCategory => e.t === 'g' && e.id === gid) : undefined;
  if (g) g.items.push(at.x);
  else L.splice(at.inGroup ? at.k + 1 : at.k, 0, { t: 'p', ...at.x });
  return L;
}
/** New category named `name` holding product `b`, placed where the product was. */
export function createCategoryWith(L: PoLayout, b: string, name: string, id = newId()): PoLayout {
  L = copy(L);
  const at = takeOut(L, b);
  if (!at) return L;
  L.splice(at.inGroup ? at.k + 1 : at.k, 0, { t: 'g', id, n: name, c: false, items: [at.x] });
  return L;
}
export const addEmptyCategory = (L: PoLayout, name = 'New category', id = newId()): PoLayout => [
  { t: 'g', id, n: name, c: false, items: [] },
  ...copy(L),
];
export const renameCategory = (L: PoLayout, id: string, name: string): PoLayout =>
  L.map((e) => (e.t === 'g' && e.id === id ? { ...e, n: name } : e));
export const toggleCategory = (L: PoLayout, id: string): PoLayout =>
  L.map((e) => (e.t === 'g' && e.id === id ? { ...e, c: !e.c } : e));
/** Delete a category; its products stay where they are, uncategorised. */
export function deleteCategory(L: PoLayout, id: string): PoLayout {
  const k = L.findIndex((e) => e.t === 'g' && e.id === id);
  if (k < 0) return L;
  const out = copy(L);
  out.splice(k, 1, ...(L[k] as PoCategory).items.map((x): PoProduct => ({ t: 'p', b: x.b, n: x.n })));
  return out;
}
/** Move a whole top-level entry (product or category) to top-level index `to` (-1 = end). */
export function moveEntry(L: PoLayout, from: number, to: number): PoLayout {
  const out = copy(L);
  const [e] = out.splice(from, 1);
  out.splice(to < 0 || to > out.length ? out.length : to, 0, e);
  return out;
}
export function removeProduct(L: PoLayout, b: string): PoLayout {
  const out = copy(L);
  takeOut(out, b);
  return out;
}
/** Append products (barcode + name) that are not in the list yet. */
export function appendProducts(L: PoLayout, add: PoItem[]): PoLayout {
  const out = copy(L);
  const have = new Set(pickOrder(out));
  add.forEach((x) => {
    if (!x.b || have.has(x.b)) return;
    have.add(x.b);
    out.push({ t: 'p', b: x.b, n: x.n || x.b });
  });
  return out;
}

/** Add catalog products that are missing (matched by barcode, falling back to sku).
 *  A product with a category goes into the category of that name (created at the end if
 *  needed); others go to the end. */
export function mergeCatalog(
  L: PoLayout,
  products: { sku?: string; name?: string; barcode?: string; category?: string }[],
): { layout: PoLayout; added: number } {
  const out = copy(L);
  const have = new Set(pickOrder(out));
  let added = 0;
  products.forEach((p) => {
    const b = String(p.barcode || p.sku || '').trim();
    if (!b || have.has(b)) return;
    have.add(b);
    added++;
    const x = { b, n: String(p.name || b) };
    const cat = String(p.category || '').trim();
    if (!cat) {
      out.push({ t: 'p', ...x });
      return;
    }
    let g = out.find((e): e is PoCategory => e.t === 'g' && e.n.toLowerCase() === cat.toLowerCase());
    if (!g) {
      g = { t: 'g', id: newId(), n: cat, c: false, items: [] };
      out.push(g);
    }
    g.items.push(x);
  });
  return { layout: out, added };
}
