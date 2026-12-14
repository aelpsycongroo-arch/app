// Build an A4 pick sheet (a pdfmake document definition) from text tables, and shrink it to fit
// one A4 page if asked. pdfmake's bundled Roboto covers Mongolian Cyrillic (Ө, Ү) and №; glyphs
// it lacks (㎖ etc.) are replaced by fixGlyphs().
import type { TextTable } from './sortExcel';

// pdfmake's document definition is a loose, deeply nested object.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;

const GL: Record<string, string> = {
  '㎖': 'ml',
  '㎗': 'dl',
  '㎘': 'kl',
  '㎏': 'kg',
  '㎎': 'mg',
  '㎍': 'µg',
  '㎝': 'cm',
  '㎜': 'mm',
  '㎞': 'km',
  '㎡': 'm²',
  '℃': '°C',
  '™': 'TM',
  ' ': ' ',
};
export const fixGlyphs = (s: unknown) => String(s ?? '').replace(/[㎖㎗㎘㎏㎎㎍㎝㎜㎞㎡℃™ ]/g, (c) => GL[c]);
const isNum = (s: string) => /^-?[\d\s.,]+$/.test(s) && /\d/.test(s);
const avg = (t: TextTable, i: number) => t.body.reduce((a, r) => a + (r[i] || '').length, 0) / Math.max(1, t.body.length);

export interface PdfOptions {
  /** Font size in points (default 8.6). */
  fs?: number;
  pad?: number;
  /** Gap before signature lines. */
  sig?: number;
  onCount?: (pages: number) => void;
}

/** One table per page group, with a tick column «Авсан» (taken) in front. */
export function pdfDef(tables: TextTable[], docTitle: string, o: PdfOptions = {}) {
  const fs = o.fs || 8.6,
    pad = o.pad ?? 4.5,
    sig = o.sig ?? 14;
  const content: Loose[] = [];
  let land = false;
  tables.forEach((t, k) => {
    if (t.head.length > 9) land = true;
    const hasNum = t.head.some((h) => /^(№|#|д\/д)$/i.test(h.trim()));
    const name = t.name >= 0 ? t.name : t.head.reduce((b, _, i) => (avg(t, i) > avg(t, b) ? i : b), 0);
    const codeCol = t.head.map((h) => /код|code|огноо/i.test(h));
    const widths = [28 as number | string].concat(hasNum ? [] : [18], t.head.map((_, i) => (i === name ? '*' : 'auto')));
    const hdr = [{ text: 'Авсан', style: 'th' }].concat(hasNum ? [] : [{ text: '#', style: 'th' }], t.head.map((h) => ({ text: h, style: 'th' })));
    const rows = t.body.map((r, i) =>
      ([''] as Loose[]).concat(
        hasNum ? [] : [{ text: String(i + 1), alignment: 'right', color: '#666' }],
        r.map((v, j) => {
          v = fixGlyphs(v);
          return { text: v, alignment: j !== name && !codeCol[j] && isNum(v) ? 'right' : 'left', bold: j === name, noWrap: j !== name && v.length < 16 };
        }),
      ),
    );
    if (k) content.push({ text: '', pageBreak: 'before' });
    const heading = t.heading || (t.title || []).slice(0, 1),
      metaL = t.left || (t.title || []).slice(1),
      metaR = t.right || [];
    heading.forEach((l) => content.push({ text: fixGlyphs(l), style: 'h1' }));
    if (metaR.length)
      content.push({
        columns: [
          { width: '*', stack: metaL.map((l) => ({ text: fixGlyphs(l), style: 'meta' })) },
          { width: '*', stack: metaR.map((l) => ({ text: fixGlyphs(l), style: 'meta' })) },
        ],
        columnGap: 16,
      });
    else metaL.forEach((l) => content.push({ text: fixGlyphs(l), style: 'meta' }));
    content.push({
      table: { headerRows: 1, dontBreakRows: true, widths, body: [hdr as Loose[]].concat(rows) },
      margin: [0, 8, 0, 8],
      layout: {
        hLineWidth: () => 0.5,
        vLineWidth: () => 0.5,
        hLineColor: () => '#888',
        vLineColor: () => '#888',
        fillColor: (r: number) => (r === 0 ? '#e6e6e2' : r % 2 ? null : '#f6f6f3'),
        paddingTop: () => pad,
        paddingBottom: () => pad,
        paddingLeft: () => Math.min(3.5, pad + 1),
        paddingRight: () => Math.min(3.5, pad + 1),
      },
    });
    (t.foot || []).forEach((l) => {
      const f = typeof l === 'string' ? { text: l, right: false } : l,
        isSig = /гарын үсэг|\/\s*[А-ЯӨҮA-Z]\.\s/i.test(f.text);
      content.push({
        text: fixGlyphs(f.text),
        style: 'meta',
        alignment: f.right ? 'right' : 'left',
        bold: !!f.right,
        margin: [0, isSig ? sig : 2, 0, 0],
        unbreakable: true,
      });
    });
  });
  const tight = fs < 8;
  return {
    pageSize: 'A4',
    pageOrientation: land ? 'landscape' : 'portrait',
    pageMargins: tight ? [16, 16, 16, 22] : [22, 24, 22, 32],
    info: { title: docTitle },
    defaultStyle: { font: 'Roboto', fontSize: fs, lineHeight: tight ? 1.03 : 1.1 },
    styles: {
      h1: { fontSize: fs + 4.4, bold: true, alignment: 'center', margin: [0, 0, 0, tight ? 3 : 6] },
      meta: { fontSize: fs, color: '#222', margin: [0, tight ? 0 : 1, 0, tight ? 0 : 1] },
      th: { bold: true, fontSize: Math.max(5, fs - 0.6) },
    },
    footer: (p: number, c: number) => {
      o.onCount?.(c);
      return { text: docTitle + '   ·   ' + p + ' / ' + c, alignment: 'center', fontSize: tight ? 6.5 : 7.5, color: '#777', margin: [0, tight ? 6 : 10, 0, 0] };
    },
    content,
  };
}

/** The part of pdfmake this module needs. */
export interface PdfMakeLike {
  createPdf(def: Loose): { getBuffer(cb: (b: Uint8Array) => void): void };
}
const bytesOf = (pdfMake: PdfMakeLike, def: Loose) =>
  new Promise<Uint8Array>((r) => pdfMake.createPdf(def).getBuffer((b) => r(new Uint8Array(b))));

/** Shrink step by step (8.6 pt → 5.4 pt) until each table fits on one A4 page.
 *  fs 0 means it did not fit and a normal multi-page PDF was made. */
export async function fitPdf(pdfMake: PdfMakeLike, tables: TextTable[], title: string) {
  for (const fs of [8.6, 8, 7.5, 7, 6.6, 6.2, 5.8, 5.4]) {
    let pages = 0;
    const bytes = await bytesOf(
      pdfMake,
      pdfDef(tables, title, { fs, pad: Math.max(1.2, (fs - 4.6) * 1.1), sig: Math.max(5, fs * 1.4), onCount: (c) => (pages = Math.max(pages, c)) }),
    );
    if (pages <= tables.length) return { bytes, pages, fs };
  }
  let pages = 0;
  const bytes = await bytesOf(pdfMake, pdfDef(tables, title, { onCount: (c) => (pages = Math.max(pages, c)) }));
  return { bytes, pages, fs: 0 };
}

/** A plain PDF (no shrinking). */
export async function plainPdf(pdfMake: PdfMakeLike, tables: TextTable[], title: string) {
  let pages = 0;
  const bytes = await bytesOf(pdfMake, pdfDef(tables, title, { onCount: (c) => (pages = Math.max(pages, c)) }));
  return { bytes, pages };
}
