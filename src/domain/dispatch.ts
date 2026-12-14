// Dispatch (goods loaded for a distribution employee), returns and the day report.
// Pure functions: the store applies the stock changes they plan.
import type { TextTable } from './pickOrder/sortExcel';
import type { Block, InventoryRecord, Movement, MovementLine, MovementPerson, Product } from './types';

/* ----------------------------- documents ----------------------------- */

export interface DocInfo {
  person: MovementPerson | null;
  docNo?: string;
  docDate?: string;
}

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();

/** Text lines above and below the table of a sorted document. */
export function metaLines(tables: TextTable[]): string[] {
  const out: string[] = [];
  for (const t of tables) {
    out.push(...(t.title ?? []), ...(t.heading ?? []), ...(t.left ?? []), ...(t.right ?? []));
    for (const f of t.foot) out.push(typeof f === 'string' ? f : f.text);
  }
  return out.filter(Boolean);
}

/**
 * The distribution employee, number and date of a movement document. The employee comes from
 * "Түгээгч: 1020 - Энхбат", or else from a receiving warehouse named like "1020~Энхбат".
 */
export function docInfo(lines: string[]): DocInfo {
  const text = lines.join('\n');
  let person: MovementPerson | null = null;
  const t = /Түгээгч\s*[:：]\s*(?:(\d+)\s*[-–~]\s*)?([^,;\n]+)/i.exec(text);
  if (t && clean(t[2])) person = { ...(t[1] ? { code: t[1] } : {}), name: clean(t[2]) };
  if (!person) {
    const w = /Хүлээн\s+авсан\s+агуулах\s*[:：]\s*(\d+)\s*~\s*(.+?)(?:\s{2,}|[,;\n]|$)/i.exec(text);
    if (w && clean(w[2])) person = { code: w[1], name: clean(w[2]) };
  }
  const no = /№\s*([\w/-]+)/.exec(text)?.[1];
  const date =
    /Огноо\s*[:：]\s*(\d{4}[./-]\d{1,2}[./-]\d{1,2})/i.exec(text)?.[1] ??
    lines.map((l) => l.trim()).find((l) => /^\d{4}[./-]\d{1,2}[./-]\d{1,2}$/.test(l));
  return { person, ...(no ? { docNo: no } : {}), ...(date ? { docDate: date } : {}) };
}

/** One key per employee: the code when there is one, otherwise the name. */
export const personKey = (p: MovementPerson | null) => (p ? (p.code ? `#${p.code}` : clean(p.name).toLowerCase()) : '');
export const personLabel = (p: MovementPerson | null) => (p ? (p.code ? `${p.code} · ${p.name}` : p.name) : 'No employee');

/** Parses "1,200", "68", "12.00". Null when there is no number. */
export function parseQty(s: string): number | null {
  const v = String(s ?? '').replace(/[\s,]/g, '');
  if (!/^-?\d+(\.\d+)?$/.test(v)) return null;
  return Math.round(+v);
}

export interface DocLine {
  barcode: string;
  name: string;
  productId: string | null;
  quantity: number;
}

/** Finds a catalog product by barcode, or by SKU when no barcode matches. */
export function productFinder(products: Product[]) {
  const byBarcode = new Map<string, Product>();
  const bySku = new Map<string, Product>();
  for (const p of products) {
    if (p.barcode.trim()) byBarcode.set(p.barcode.trim(), p);
    bySku.set(p.sku.trim().toLowerCase(), p);
  }
  return (code: string) => byBarcode.get(code.trim()) ?? bySku.get(code.trim().toLowerCase()) ?? null;
}

/**
 * The document's rows, one line per barcode (a product with several expiry dates has several
 * rows). Rows without a quantity are counted in `noQty`.
 */
export function documentLines(rows: { bc: string; name: string; qty: string }[], products: Product[]): { lines: DocLine[]; noQty: number } {
  const find = productFinder(products);
  const byCode = new Map<string, DocLine>();
  let noQty = 0;
  for (const r of rows) {
    const bc = String(r.bc ?? '').trim();
    if (!bc) continue;
    const q = parseQty(r.qty);
    if (q === null || q <= 0) {
      noQty++;
      continue;
    }
    const line = byCode.get(bc);
    if (line) line.quantity += q;
    else {
      const p = find(bc);
      byCode.set(bc, { barcode: bc, name: clean(r.name) || p?.name || bc, productId: p?.id ?? null, quantity: q });
    }
  }
  return { lines: [...byCode.values()], noQty };
}

/* ----------------------------- locations ----------------------------- */

export interface OutLocation {
  blockId: string;
  floorId: string;
  blockCode: string;
  level: number;
  /** e.g. "A-F1" */
  label: string;
}

const byCode = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });

/** Every floor of the outgoing blocks of a warehouse, by block code then floor level. */
export function outgoingLocations(blocks: Block[], warehouseId: string): OutLocation[] {
  return blocks
    .filter((b) => b.warehouseId === warehouseId && b.outgoing)
    .sort((a, b) => byCode(a.code, b.code))
    .flatMap((b) =>
      [...b.floors]
        .sort((x, y) => x.level - y.level)
        .map((f) => ({ blockId: b.id, floorId: f.id, blockCode: b.code, level: f.level, label: `${b.code}-F${f.level}` })),
    );
}

/** Takes each line's quantity from the outgoing locations, in location order. */
export function planDispatch(lines: DocLine[], locations: OutLocation[], inventory: InventoryRecord[]): MovementLine[] {
  const left = new Map<string, number>();
  const key = (productId: string, blockId: string, floorId: string) => `${productId}|${blockId}|${floorId}`;
  for (const r of inventory) left.set(key(r.productId, r.blockId, r.floorId), (left.get(key(r.productId, r.blockId, r.floorId)) ?? 0) + r.quantity);
  return lines.map((l) => {
    const moves: MovementLine['moves'] = [];
    let need = l.quantity;
    if (l.productId) {
      for (const loc of locations) {
        if (need <= 0) break;
        const k = key(l.productId, loc.blockId, loc.floorId);
        const have = left.get(k) ?? 0;
        if (have <= 0) continue;
        const take = Math.min(have, need);
        left.set(k, have - take);
        need -= take;
        moves.push({ blockId: loc.blockId, floorId: loc.floorId, quantity: take });
      }
    }
    return { barcode: l.barcode, name: l.name, productId: l.productId, quantity: l.quantity, moves, short: need };
  });
}

/**
 * Where a returned product goes by default: the outgoing location that already holds it (the one
 * with the most), otherwise the first outgoing location.
 */
export function returnTarget(productId: string, locations: OutLocation[], inventory: InventoryRecord[]): OutLocation | null {
  let best: OutLocation | null = null;
  let most = -1;
  for (const loc of locations) {
    const r = inventory.find((x) => x.productId === productId && x.blockId === loc.blockId && x.floorId === loc.floorId);
    if (r && r.quantity > most) {
      best = loc;
      most = r.quantity;
    }
  }
  return best ?? locations[0] ?? null;
}

/* ------------------------------- days -------------------------------- */

const pad = (n: number) => String(n).padStart(2, '0');
/** Local calendar day, YYYY-MM-DD. */
export const localDay = (t: number | Date = Date.now()) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

export interface ProductTotal {
  key: string;
  barcode: string;
  name: string;
  productId: string | null;
  dispatched: number;
  returned: number;
  /** Units that were on a dispatch document but not in the outgoing blocks. */
  short: number;
}

export interface PersonTotal {
  key: string;
  person: MovementPerson | null;
  kind: 'distributor' | 'rep';
  documents: number;
  products: ProductTotal[];
  dispatched: number;
  returned: number;
}

export interface DaySummary {
  day: string;
  movements: Movement[];
  products: ProductTotal[];
  people: PersonTotal[];
  dispatched: number;
  returned: number;
  short: number;
}

const lineKey = (l: MovementLine) => l.productId ?? `bc:${l.barcode}`;

function addLine(map: Map<string, ProductTotal>, l: MovementLine, kind: Movement['kind']) {
  const k = lineKey(l);
  let t = map.get(k);
  if (!t) map.set(k, (t = { key: k, barcode: l.barcode, name: l.name, productId: l.productId, dispatched: 0, returned: 0, short: 0 }));
  if (kind === 'dispatch') {
    t.dispatched += l.quantity;
    t.short += l.short;
  } else t.returned += l.quantity;
}

const sortTotals = (m: Map<string, ProductTotal>) => [...m.values()].sort((a, b) => b.dispatched - a.dispatched || b.returned - a.returned || a.name.localeCompare(b.name));

/** Everything dispatched and returned on one day, in total and per employee. Undone movements are left out. */
export function daySummary(movements: Movement[], day: string): DaySummary {
  const list = movements.filter((m) => m.day === day).sort((a, b) => a.createdAt - b.createdAt);
  const live = list.filter((m) => !m.undoneAt);
  const all = new Map<string, ProductTotal>();
  const people = new Map<string, { t: PersonTotal; map: Map<string, ProductTotal> }>();
  for (const m of live) {
    const kind = m.kind === 'repReturn' ? 'rep' : 'distributor';
    const k = `${kind}:${personKey(m.person)}`;
    let p = people.get(k);
    if (!p) people.set(k, (p = { t: { key: k, person: m.person, kind, documents: 0, products: [], dispatched: 0, returned: 0 }, map: new Map() }));
    p.t.documents++;
    for (const l of m.lines) {
      addLine(all, l, m.kind);
      addLine(p.map, l, m.kind);
      if (m.kind === 'dispatch') p.t.dispatched += l.quantity;
      else p.t.returned += l.quantity;
    }
  }
  const products = sortTotals(all);
  return {
    day,
    movements: list,
    products,
    people: [...people.values()]
      .map(({ t, map }) => ({ ...t, products: sortTotals(map) }))
      .sort((a, b) => (a.kind === b.kind ? personLabel(a.person).localeCompare(personLabel(b.person)) : a.kind === 'distributor' ? -1 : 1)),
    dispatched: products.reduce((a, p) => a + p.dispatched, 0),
    returned: products.reduce((a, p) => a + p.returned, 0),
    short: products.reduce((a, p) => a + p.short, 0),
  };
}

/** Distribution employees: only ever added from the documents (never typed). */
export function mergeEmployees(list: MovementPerson[], add: MovementPerson): MovementPerson[] {
  const k = personKey(add);
  const i = list.findIndex((p) => personKey(p) === k);
  if (i < 0) return [...list, add].sort((a, b) => a.name.localeCompare(b.name));
  if (list[i].name === add.name) return list;
  return list.map((p, j) => (j === i ? add : p));
}

/**
 * Goods an employee has on the truck: what was loaded on their latest day with a dispatch,
 * less what they already returned since then.
 */
export function loadedGoods(movements: Movement[], person: MovementPerson): { day: string | null; products: ProductTotal[] } {
  const k = personKey(person);
  const mine = movements.filter((m) => !m.undoneAt && m.kind !== 'repReturn' && personKey(m.person) === k);
  const day = mine
    .filter((m) => m.kind === 'dispatch')
    .map((m) => m.day)
    .sort()
    .at(-1);
  if (!day) return { day: null, products: [] };
  const map = new Map<string, ProductTotal>();
  for (const m of mine) if (m.day >= day) for (const l of m.lines) addLine(map, l, m.kind);
  return { day, products: sortTotals(map).filter((p) => p.dispatched > 0) };
}
