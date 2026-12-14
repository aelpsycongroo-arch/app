// Reorder the product rows of a goods-movement workbook by a barcode order.
// Input: an ExcelJS Workbook. Keeps title/footer rows, styles, row heights, merged cells inside
// rows, and same-row formulas; renumbers a "№" column.
import type { Cell, CellValue, Workbook, Worksheet } from 'exceljs';

export interface SortedRow {
  bc: string;
  /** The barcode is in the pick-order list. */
  known: boolean;
  name: string;
  qty: string;
  exp: string;
}
export interface SheetReport {
  sheet: string;
  /** Header row, first and last product row (1-based, after sorting). */
  hdr: number;
  start: number;
  end: number;
  rows: SortedRow[];
}
/** Plain text table for the A4 PDF. */
export interface TextTable {
  title?: string[];
  heading?: string[];
  left?: string[];
  right?: string[];
  head: string[];
  body: string[][];
  foot: (string | { text: string; right: boolean })[];
  /** Index of the product name column, or -1. */
  name: number;
}

// ExcelJS cell values are a wide union; these helpers read them loosely.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;

export const txt = (v: Loose): string => {
  if (v == null) return '';
  if (typeof v === 'object') {
    if (v.richText) return v.richText.map((t: { text: string }) => t.text).join('');
    if ('result' in v) return v.result == null ? '' : String(v.result);
    if (v.text != null) return String(v.text);
    if (v instanceof Date) return v.toISOString().slice(0, 10);
  }
  return String(v);
};
const norm = (s: Loose) => txt(s).toLowerCase().replace(/\s+/g, ' ').trim();
const BC_HEAD = /(баар ?код|бар ?код|бааркод|barcode|штрих)/;
const TOTAL = /^(нийт|бүгд|дүн|total|итого|всего)/;
const isBc = (s: string) => /^\d{1,20}$/.test(s);
const cleanBc = (v: Loose) => txt(v).replace(/\s+/g, '').replace(/\.0+$/, '');

interface Header {
  row: number;
  col: number;
  cols: { name?: number; qty?: number; exp?: number; num?: number };
}

function findHeader(ws: Worksheet): Header | null {
  const lim = Math.min(ws.rowCount, 40);
  for (let r = 1; r <= lim; r++) {
    const row = ws.getRow(r);
    for (let c = 1; c <= Math.max(ws.columnCount, 1); c++) {
      const hv = norm(row.getCell(c).value);
      if (BC_HEAD.test(hv) && !/нэр|name/.test(hv)) {
        const cols: Header['cols'] = {};
        for (let k = 1; k <= ws.columnCount; k++) {
          const h = norm(row.getCell(k).value) + ' ' + (r < ws.rowCount ? norm(ws.getRow(r + 1).getCell(k).value) : '');
          if (cols.name == null && k !== c && /нэр|name|материал/.test(h)) cols.name = k;
          if (cols.qty == null && /^(тоо|qty|quantity|тоо ширхэг)/.test(h.trim())) cols.qty = k;
          if (cols.exp == null && /дуусах|хугацаа|expir/.test(h)) cols.exp = k;
          if (cols.num == null && /^(№|д\/д|#)/.test(h.trim())) cols.num = k;
        }
        return { row: r, col: c, cols };
      }
    }
  }
  return null;
}

function rowEmpty(ws: Worksheet, r: number, maxC: number) {
  const row = ws.getRow(r);
  for (let c = 1; c <= maxC; c++) if (txt(row.getCell(c).value).trim() !== '') return false;
  return true;
}
function rowHasTotal(ws: Worksheet, r: number, maxC: number) {
  const row = ws.getRow(r);
  for (let c = 1; c <= maxC; c++) {
    const v: Loose = row.getCell(c).value;
    if (TOTAL.test(norm(v))) return true;
    if (v && typeof v === 'object' && /SUM\(/i.test(v.formula || '')) return true;
  }
  return false;
}

interface Rec {
  rows: number[];
  bc: string;
}

/** The product block: from the first barcode row to the totals row or a blank gap. */
function findBlock(ws: Worksheet, hdr: Header) {
  const maxC = ws.columnCount,
    last = ws.rowCount;
  let r = hdr.row + 1,
    start: number | null = null;
  for (; r <= last; r++) {
    const s = cleanBc(ws.getRow(r).getCell(hdr.col).value);
    if (isBc(s)) {
      start = r;
      break;
    }
  }
  if (start == null) return null;
  const recs: Rec[] = [];
  let cur: Rec | null = null;
  for (r = start; r <= last; r++) {
    const s = cleanBc(ws.getRow(r).getCell(hdr.col).value);
    const noName = hdr.cols.name && txt(ws.getRow(r).getCell(hdr.cols.name).value).trim() === '';
    if (isBc(s) && !(noName && cur)) {
      cur = { rows: [r], bc: s };
      recs.push(cur);
      continue;
    }
    if (rowHasTotal(ws, r, maxC)) break;
    if (rowEmpty(ws, r, maxC)) {
      // continue only if a barcode row follows within 2 rows
      let ok = false;
      for (let k = 1; k <= 2 && r + k <= last; k++)
        if (isBc(cleanBc(ws.getRow(r + k).getCell(hdr.col).value))) {
          ok = true;
          break;
        }
      if (!ok) break;
    }
    cur!.rows.push(r);
  }
  // trim trailing empty rows of the last record
  const lastRec = recs[recs.length - 1];
  while (lastRec.rows.length > 1 && rowEmpty(ws, lastRec.rows[lastRec.rows.length - 1], maxC)) lastRec.rows.pop();
  return { start, end: lastRec.rows[lastRec.rows.length - 1], records: recs };
}

const clone = <T,>(o: T): T => (o == null ? o : typeof structuredClone === 'function' ? structuredClone(o) : JSON.parse(JSON.stringify(o)));
const REF = /('[^']*'|"[^"]*")|(\$?)([A-Z]{1,3})(\$?)(\d+)(?![\d(A-Za-z_])/g;
const colNum = (s: string) => {
  let n = 0;
  for (const ch of s) n = n * 26 + ch.charCodeAt(0) - 64;
  return n;
};
const parseRange = (a: string) => {
  const [p, q] = a.split(':');
  const m1 = /([A-Z]+)(\d+)/.exec(p)!,
    m2 = /([A-Z]+)(\d+)/.exec(q || p)!;
  return { c1: colNum(m1[1]), r1: +m1[2], c2: colNum(m2[1]), r2: +m2[2] };
};

/** The value to write at newRow, given the cell at oldRow. Same-row formulas follow the row;
 *  formulas pointing at other rows of the block are replaced by their result. */
function moveValue(cell: Cell, oldRow: number, newRow: number, start: number, end: number): CellValue {
  const v: Loose = cell.value;
  if (v == null) return null;
  if (typeof v === 'object' && !(v instanceof Date) && ('formula' in v || 'sharedFormula' in v)) {
    let f: string | null = null;
    try {
      f = cell.formula;
    } catch {
      f = null;
    }
    const result = v.result;
    if (!f) return result == null ? null : clone(result);
    let bad = false;
    const out = f.replace(REF, (m: string, q: string, d1: string, cl: string, d2: string, rw: string) => {
      if (q) return m;
      const n = +rw;
      if (d2 || n < start || n > end) return m;
      if (n === oldRow) return d1 + cl + d2 + newRow;
      bad = true;
      return m;
    });
    if (bad) return result == null ? null : clone(result);
    return { formula: out, result: clone(result) } as CellValue;
  }
  return clone(v);
}

function sortSheet(ws: Worksheet, order: Map<string, number>): SheetReport | null {
  const hdr = findHeader(ws);
  if (!hdr) return null;
  const blk = findBlock(ws, hdr);
  if (!blk) return null;
  const { start, end, records } = blk;
  const maxC = Math.max(ws.columnCount, 1);
  // merges inside the block
  const merges = (((ws as Loose).model.merges || []) as string[]).map((a) => ({ a, ...parseRange(a) }));
  const inBlock = merges.filter((m) => m.r2 >= start && m.r1 <= end);
  inBlock.forEach((m) => ws.unMergeCells(m.a));
  const recOf = new Map<number, number>();
  records.forEach((rec, i) => rec.rows.forEach((r) => recOf.set(r, i)));
  const keptMerges: typeof inBlock = [];
  inBlock.forEach((m) => {
    const i1 = recOf.get(m.r1),
      i2 = recOf.get(m.r2);
    if (i1 != null && i1 === i2) keptMerges.push(m); // moves with its record
    else if (m.r1 < start || m.r2 > end) ws.mergeCells(m.a); // crosses the edge: leave alone
  });
  // stable sort: known barcodes in list order, unknown ones last in their original order
  const BIG = 1e9;
  const idx = records.map((rec, i) => ({ rec, i, k: order.has(rec.bc) ? order.get(rec.bc)! : BIG + i }));
  idx.sort((a, b) => a.k - b.k || a.i - b.i);
  const map = new Map<number, number>();
  let at = start;
  const blockRows: number[] = [];
  for (let r = start; r <= end; r++) blockRows.push(r);
  const placed = new Set<number>();
  idx.forEach(({ rec }) =>
    rec.rows.forEach((r) => {
      map.set(r, at++);
      placed.add(r);
    }),
  );
  blockRows.forEach((r) => {
    if (!placed.has(r)) map.set(r, at++);
  });
  const snap = blockRows.map((r) => {
    const row = ws.getRow(r);
    const cells: { v: CellValue; s: Loose }[] = [];
    for (let c = 1; c <= maxC; c++) {
      const cell = row.getCell(c);
      cells.push({ v: moveValue(cell, r, map.get(r)!, start, end), s: clone(cell.style) || {} });
    }
    return { r, h: row.height, hidden: row.hidden, cells };
  });
  snap.forEach(({ r, h, hidden, cells }) => {
    const row = ws.getRow(map.get(r)!);
    row.height = h;
    row.hidden = hidden;
    cells.forEach(({ v, s }, j) => {
      const cell = row.getCell(j + 1);
      cell.value = v;
      cell.style = s;
    });
  });
  keptMerges.forEach((m) => {
    const d = map.get(m.r1)! - m.r1;
    ws.mergeCells(m.r1 + d, m.c1, m.r2 + d, m.c2);
  });
  if (hdr.cols.num) {
    let n = 1;
    idx.forEach(({ rec }) => {
      const c = ws.getRow(map.get(rec.rows[0])!).getCell(hdr.cols.num!);
      const v: Loose = c.value;
      if (typeof v === 'number' || (v && typeof v === 'object' && 'formula' in v) || /^\d+$/.test(txt(v))) c.value = n;
      n++;
    });
  }
  const rows = idx.map(({ rec, k }) => {
    const row = ws.getRow(map.get(rec.rows[0])!);
    return {
      bc: rec.bc,
      known: k < BIG,
      name: hdr.cols.name ? txt(row.getCell(hdr.cols.name).value).replace(/\s+/g, ' ').trim() : '',
      qty: hdr.cols.qty ? txt(row.getCell(hdr.cols.qty).value) : '',
      exp: hdr.cols.exp ? txt(row.getCell(hdr.cols.exp).value).slice(0, 10) : '',
    };
  });
  return { sheet: ws.name, hdr: hdr.row, start, end, rows };
}

const show = (v: Loose): string => {
  if (v == null) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object' && 'result' in v) return show(v.result);
  if (typeof v === 'object' && v.formula) return '';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100);
  return txt(v).replace(/\s+/g, ' ').trim();
};

/** Plain text table of a sorted sheet, for the PDF: title lines, header, body, footer lines. */
export function tableOf(ws: Worksheet, rep: SheetReport): TextTable {
  const maxC = ws.columnCount;
  const lines = (r: number) => {
    const seen: string[] = [],
      row = ws.getRow(r);
    for (let c = 1; c <= maxC; c++) {
      const t = show(row.getCell(c).value);
      if (t && !seen.includes(t)) seen.push(t);
    }
    return seen.join('   ');
  };
  const title: string[] = [];
  for (let r = 1; r < rep.hdr; r++) {
    const t = lines(r);
    if (t) title.push(t);
  }
  const head: string[] = [];
  for (let c = 1; c <= maxC; c++) {
    const parts: string[] = [];
    for (let r = rep.hdr; r < rep.start; r++) {
      const t = show(ws.getRow(r).getCell(c).value);
      if (t && !parts.includes(t)) parts.push(t);
    }
    head.push(parts.join(' / '));
  }
  const body: string[][] = [];
  for (let r = rep.start; r <= rep.end; r++) {
    const row = ws.getRow(r),
      a: string[] = [];
    for (let c = 1; c <= maxC; c++) a.push(show(row.getCell(c).value));
    body.push(a);
  }
  // keep columns with a header or any data
  const keep = head.map((h, i) => !!h || body.some((b) => b[i] !== ''));
  const foot: string[] = [];
  for (let r = rep.end + 1; r <= ws.rowCount; r++) {
    const t = lines(r);
    if (t) foot.push(t);
  }
  const pick = <T,>(a: T[]) => a.filter((_, i) => keep[i]);
  const ph = pick(head);
  return { title, head: ph, body: body.map(pick), foot, name: ph.findIndex((h) => /нэр|name|материал/i.test(h)) };
}

/** Sort every sheet that has a barcode table. Returns one report per sorted sheet. */
export function sortWorkbook(wb: Workbook, barcodes: string[]): SheetReport[] {
  const order = new Map<string, number>();
  barcodes.forEach((b, i) => {
    if (!order.has(b)) order.set(b, i);
  });
  const reports: SheetReport[] = [];
  wb.eachSheet((ws) => {
    const rep = sortSheet(ws, order);
    if (rep) reports.push(rep);
  });
  return reports;
}

/** Excel print setup: A4, one page wide, header rows repeat, page numbers in the footer. */
export function printSetup(ws: Worksheet, cols: number, titleRows?: string) {
  ws.pageSetup = Object.assign({}, ws.pageSetup, {
    paperSize: 9,
    orientation: cols > 9 ? 'landscape' : 'portrait',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    horizontalCentered: true,
    margins: { left: 0.35, right: 0.35, top: 0.45, bottom: 0.5, header: 0.2, footer: 0.25 },
  });
  if (titleRows) ws.pageSetup.printTitlesRow = titleRows;
  ws.headerFooter = Object.assign({}, ws.headerFooter, { oddFooter: '&C&P / &N' });
}
