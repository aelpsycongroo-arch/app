// Rebuild a goods-movement table from a text PDF (as exported by the ERP), then sort its rows
// by a barcode order. Only text PDFs work: a scan has no text items.
import type { SortedRow, TextTable } from './sortExcel';

/** A text item in PDF points; y grows upward. */
export interface PdfItem {
  x: number;
  y: number;
  w: number;
  s: string;
}
export interface PdfPage {
  w: number;
  items: PdfItem[];
}
export interface PdfTable extends TextTable {
  heading: string[];
  left: string[];
  right: string[];
  foot: { text: string; right: boolean }[];
  bcCol: number;
  numCol: number;
  qty?: number;
  exp?: number;
}
export interface SortedPdfTable extends PdfTable {
  rows: SortedRow[];
}

const BC = /(баар ?код|бар ?код|бааркод|barcode)/i;
const join = (arr: PdfItem[]) =>
  arr
    .sort((a, b) => a.x - b.x)
    .reduce((o, it, i, a) => o + (i && it.x - (a[i - 1].x + a[i - 1].w) > 1.2 ? ' ' : '') + it.s, '')
    .replace(/\s+/g, ' ')
    .trim();

interface Line {
  y: number;
  items: PdfItem[];
}
function lines(items: PdfItem[], tol = 2.2): Line[] {
  const s = items.slice().sort((a, b) => b.y - a.y),
    out: Line[] = [];
  s.forEach((it) => {
    const l = out.find((l) => Math.abs(l.y - it.y) <= tol);
    if (l) l.items.push(it);
    else out.push({ y: it.y, items: [it] });
  });
  return out.sort((a, b) => b.y - a.y);
}
/** Split a line into segments separated by wide gaps. */
function segs(items: PdfItem[], gap = 18) {
  const s = items.slice().sort((a, b) => a.x - b.x),
    out: { x: number; x1: number; items: PdfItem[] }[] = [];
  s.forEach((it) => {
    const g = out[out.length - 1];
    if (g && it.x - g.x1 < gap) {
      g.items.push(it);
      g.x1 = Math.max(g.x1, it.x + it.w);
    } else out.push({ x: it.x, x1: it.x + it.w, items: [it] });
  });
  return out.map((g) => ({ x: g.x, x1: g.x1, text: join(g.items) }));
}
/** Heading lines on top, then label/value pairs on each half. */
function info(items: PdfItem[], W: number) {
  const split = W * 0.45,
    side: { L: string[]; R: string[] } = { L: [], R: [] };
  const sides = { L: items.filter((i) => i.x < split), R: items.filter((i) => i.x >= split) };
  const labelYs: number[] = [];
  const lab: Partial<Record<'L' | 'R', { minX: number; ys: number[] }>> = {};
  for (const k of ['L', 'R'] as const) {
    const its = sides[k];
    if (!its.length) continue;
    const minX = Math.min(...its.map((i) => i.x));
    lab[k] = { minX, ys: lines(its.filter((i) => i.x - minX < 4)).map((l) => l.y) };
    labelYs.push(...lab[k]!.ys);
  }
  const top = labelYs.length ? Math.max(...labelYs) + 4 : -1e9;
  const heading = lines(items.filter((i) => i.y > top))
    .map((l) => join(l.items))
    .filter(Boolean);
  for (const k of ['L', 'R'] as const) {
    if (!lab[k]) continue;
    const its = sides[k].filter((i) => i.y <= top),
      minX = lab[k]!.minX;
    const labels = lines(its.filter((i) => i.x - minX < 4)).map((l) => ({ y: l.y, label: join(l.items), vals: [] as PdfItem[] }));
    its
      .filter((i) => i.x - minX >= 4)
      .forEach((i) => {
        let best: (typeof labels)[number] | null = null,
          bd = 1e9;
        labels.forEach((l) => {
          const d = Math.abs(l.y - i.y);
          if (d < bd) {
            bd = d;
            best = l;
          }
        });
        if (best) (best as (typeof labels)[number]).vals.push(i);
      });
    side[k] = labels.map((l) =>
      (
        l.label +
        ' ' +
        lines(l.vals)
          .map((v) => join(v.items))
          .join(' ')
      )
        .replace(/\s+:/g, ':')
        .trim(),
    );
  }
  return { heading, left: side.L, right: side.R };
}

/** Rebuild the table. Rows are anchored on the barcode text; wrapped name lines join the
 *  nearest row. Columns come from the data's x-ranges, matched to the header cells in order. */
export function parsePdfTable(pages: PdfPage[]): PdfTable | null {
  let head: string[] | null = null,
    cols: { x0: number; x1: number; cx: number }[] = [],
    title: ReturnType<typeof info> | null = null,
    bcCol = -1,
    numCol = -1;
  const rows: string[][] = [],
    foot: Line[] = [];
  pages.forEach((pg, pi) => {
    const ls = lines(pg.items);
    const hi = ls.findIndex((l) => BC.test(join(l.items)));
    let after = ls;
    if (hi >= 0) {
      const hl = ls[hi];
      if (!head) {
        const cells = hl.items.slice().sort((a, b) => a.x - b.x);
        head = cells.map((c) => c.s.replace(/\s+/g, ' ').trim());
        cols = cells.map((c) => ({ x0: c.x, x1: c.x + c.w, cx: c.x + c.w / 2 }));
        bcCol = head.findIndex((h) => BC.test(h));
        numCol = head.findIndex((h) => /^(№|#|д\/д)$/i.test(h));
        if (pi === 0) title = info(ls.slice(0, hi).flatMap((l) => l.items), pg.w);
      }
      after = ls.slice(hi + 1);
    } else if (!head) return;
    const hd = head as string[];
    const body = after.flatMap((l) => l.items);
    // anchors: barcode-like items near the barcode column
    const bcx = cols[bcCol];
    const anchors = body
      .filter((i) => /^\d{3,20}$/.test(i.s.trim()) && Math.abs(i.x + i.w / 2 - bcx.cx) < 45)
      .map((i) => i.y)
      .sort((a, b) => b - a);
    if (!anchors.length) {
      if (rows.length) foot.push(...ls);
      return;
    }
    const gaps = anchors
      .slice(1)
      .map((y, i) => anchors[i] - y)
      .sort((a, b) => a - b);
    const gap = gaps.length ? gaps[gaps.length >> 1] : 18;
    const last = anchors[anchors.length - 1];
    // data columns: union of item x-ranges, then clusters mapped to headers in order (min distance)
    const tableItems = body.filter((i) => i.y >= last - gap * 0.6);
    const iv = tableItems.map((i) => [i.x, i.x + i.w]).sort((p, q) => p[0] - q[0]),
      cl: number[][] = [];
    iv.forEach(([p, q]) => {
      const c = cl[cl.length - 1];
      if (c && p <= c[1] + 2) c[1] = Math.max(c[1], q);
      else cl.push([p, q]);
    });
    const H = cols.length,
      C = cl.length,
      cc = cl.map((c) => (c[0] + c[1]) / 2);
    // dp[i][j]: best cost placing the first i clusters into the first j headers
    const INF = 1e18,
      dp = Array.from({ length: C + 1 }, () => Array<number>(H + 1).fill(INF)),
      ch = Array.from({ length: C + 1 }, () => Array<number>(H + 1).fill(0));
    for (let j = 0; j <= H; j++) dp[0][j] = 0;
    for (let i = 1; i <= C; i++)
      for (let j = 1; j <= H; j++) {
        const skip = dp[i][j - 1],
          take = dp[i - 1][j - 1] + Math.abs(cc[i - 1] - cols[j - 1].cx);
        if (take <= skip) {
          dp[i][j] = take;
          ch[i][j] = 1;
        } else {
          dp[i][j] = skip;
          ch[i][j] = 0;
        }
      }
    const clCol = Array<number>(C).fill(0);
    if (C <= H) {
      let i = C,
        j = H;
      while (i > 0 && j > 0) {
        if (ch[i][j]) {
          clCol[i - 1] = j - 1;
          i--;
          j--;
        } else j--;
      }
    } else
      cl.forEach((_, k) => {
        let b = 0;
        cols.forEach((h, j) => {
          if (Math.abs(h.cx - cc[k]) < Math.abs(cols[b].cx - cc[k])) b = j;
        });
        clCol[k] = b;
      });
    const colOf = (i: PdfItem) => {
      const m = i.x + i.w / 2;
      const k = cl.findIndex((c) => m >= c[0] - 0.5 && m <= c[1] + 0.5);
      return clCol[k < 0 ? 0 : k];
    };
    const recs = anchors.map((y) => ({ y, cells: hd.map(() => [] as PdfItem[]) }));
    tableItems.forEach((i) => {
      let best = recs[0],
        bd = 1e9;
      recs.forEach((r) => {
        const d = Math.abs(r.y - i.y);
        if (d < bd) {
          bd = d;
          best = r;
        }
      });
      best.cells[colOf(i)].push(i);
    });
    recs.forEach((r) =>
      rows.push(
        r.cells.map((c) =>
          lines(c)
            .map((l) => join(l.items))
            .join(' '),
        ),
      ),
    );
    foot.push(...ls.filter((l) => l.items.every((i) => i.y < last - gap * 0.6)));
  });
  if (!head) return null;
  const hd = head as string[];
  const W = pages[0].w;
  const footer = foot
    .map((l) => {
      const s = segs(l.items);
      return { text: s.map((x) => x.text).join('     '), right: s.every((x) => x.x > W * 0.5) };
    })
    .filter((f) => f.text);
  const t = title as ReturnType<typeof info> | null;
  return {
    head: hd,
    body: rows,
    bcCol,
    numCol,
    name: hd.findIndex((h) => /нэр|материал|name/i.test(h)),
    qty: hd.findIndex((h) => /^тоо/i.test(h.trim())),
    exp: hd.findIndex((h) => /дуусах|огноо/i.test(h)),
    heading: t ? t.heading : [],
    left: t ? t.left : [],
    right: t ? t.right : [],
    foot: footer,
  };
}

/** Sort the rows by the barcode order (unknown barcodes last, in their original order) and
 *  renumber the № column. */
export function sortTable(t: PdfTable, barcodes: string[]): SortedPdfTable {
  const order = new Map<string, number>();
  barcodes.forEach((b, i) => {
    if (!order.has(b)) order.set(b, i);
  });
  const BIG = 1e9;
  const idx = t.body.map((r, i) => {
    const b = (r[t.bcCol] || '').replace(/\s/g, '');
    return { r, i, b, k: order.has(b) ? order.get(b)! : BIG + i };
  });
  idx.sort((a, b) => a.k - b.k || a.i - b.i);
  const body = idx.map(({ r }, n) => {
    const c = r.slice();
    if (t.numCol >= 0) c[t.numCol] = String(n + 1);
    return c;
  });
  const q = t.qty ?? -1,
    e = t.exp ?? -1;
  return {
    ...t,
    body,
    rows: idx.map(({ r, b, k }) => ({ bc: b, known: k < BIG, name: t.name >= 0 ? r[t.name] || '' : '', qty: q >= 0 ? r[q] : '', exp: e >= 0 ? r[e] : '' })),
  };
}

/** Text items of every page, via pdf.js 3.x. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function extractPages(pdfjsLib: any, buf: ArrayBuffer | Uint8Array): Promise<PdfPage[]> {
  const data = buf instanceof Uint8Array ? new Uint8Array(buf) : new Uint8Array(buf.slice(0));
  const doc = await pdfjsLib.getDocument({ data, disableFontFace: true, isEvalSupported: false }).promise;
  const pages: PdfPage[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const pg = await doc.getPage(p),
      tc = await pg.getTextContent();
    pages.push({
      w: pg.view[2],
      items: tc.items
        .filter((i: { str?: string }) => i.str && i.str.trim())
        .map((i: { transform: number[]; width: number; str: string }) => ({ x: i.transform[4], y: i.transform[5], w: i.width, s: i.str })),
    });
  }
  return pages;
}
