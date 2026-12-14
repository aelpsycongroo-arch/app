// Browser side of the pick-order feature: read a movement document (.xlsx / .xls / .pdf), sort it
// into the pick order, and build the output files. The large libraries (ExcelJS, pdf.js,
// pdfmake) are loaded only when they are needed.
import type { Workbook, Worksheet } from 'exceljs';
import type { PoFlat } from './model';
import { extractPages, parsePdfTable, sortTable } from './parsePdf';
import { fitPdf, plainPdf, type PdfMakeLike } from './pdfLayout';
import { printSetup, sortWorkbook, tableOf, type SortedRow, type TextTable } from './sortExcel';

export interface SortedDocument {
  fileName: string;
  /** Output file name without extension, e.g. "111-movement_дараалал". */
  base: string;
  source: 'excel' | 'pdf';
  /** One entry per sorted sheet (a PDF gives one). */
  sheets: { sheet: string; rows: SortedRow[] }[];
  /** The sorted workbook (.xlsx). */
  xlsx: Uint8Array;
  /** Plain tables for the A4 PDF. */
  tables: TextTable[];
}

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const loadExcel = async () => (await import('exceljs')).default;

let pdfMakePromise: Promise<PdfMakeLike> | null = null;
export function loadPdfMake() {
  pdfMakePromise ??= (async () => {
    // vfs_fonts.js is a script that assigns to `this.pdfMake.vfs`, which does not survive bundling
    // as a module; its font table is plain JSON, so it is read as text and parsed.
    const [pm, vf] = await Promise.all([import('pdfmake/build/pdfmake'), import('pdfmake/build/vfs_fonts.js?raw')]);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const pdfMake: any = (pm as any).default ?? pm;
    const src = vf.default;
    pdfMake.vfs = JSON.parse(src.slice(src.indexOf('{', src.indexOf('.vfs')), src.lastIndexOf('}') + 1));
    return pdfMake as PdfMakeLike;
  })().catch((e) => {
    pdfMakePromise = null;
    throw e;
  });
  return pdfMakePromise;
}

async function loadPdfJs() {
  const [lib, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.js?url')]);
  lib.GlobalWorkerOptions.workerSrc = worker.default;
  return lib;
}

const isPdf = (h: Uint8Array) => h[0] === 0x25 && h[1] === 0x50 && h[2] === 0x44 && h[3] === 0x46; // %PDF
const isZip = (h: Uint8Array) => h[0] === 0x50 && h[1] === 0x4b; // PK (xlsx)
const toNum = (s: string) => {
  const v = String(s).replace(/[\s,]/g, '');
  return /^-?\d+(\.\d+)?$/.test(v) ? +v : null;
};
const bytes = async (wb: Workbook) => new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);
const thin = { style: 'thin' as const };
const box = { top: thin, left: thin, bottom: thin, right: thin };

/** Sort a movement document by `barcodes`. Throws an Error with a message for the user. */
export async function sortDocument(buf: ArrayBuffer, fileName: string, barcodes: string[]): Promise<SortedDocument> {
  const head = new Uint8Array(buf.slice(0, 4));
  if (isPdf(head)) return sortPdf(buf, fileName, barcodes);
  const ExcelJS = await loadExcel();
  let data: ArrayBuffer | Uint8Array = buf,
    converted = false;
  if (!isZip(head)) {
    // old .xls (or html/csv saved as .xls): convert to .xlsx first
    const XLSX = await import('xlsx');
    const w = XLSX.read(new Uint8Array(buf), { type: 'array', cellDates: false });
    data = XLSX.write(w, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    converted = true;
  }
  const wb = new ExcelJS.Workbook();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await wb.xlsx.load(data as any);
  const reps = sortWorkbook(wb, barcodes);
  if (!reps.length) throw new Error('No table with a barcode column («Баар код») was found. Check the file.');
  if (converted)
    reps.forEach((r) => {
      // .xls loses borders on conversion: draw a simple grid
      const ws = wb.getWorksheet(r.sheet)!;
      for (let y = r.hdr; y <= r.end; y++) for (let x = 1; x <= ws.columnCount; x++) ws.getCell(y, x).border = box;
      ws.getRow(r.hdr).font = { bold: true };
    });
  const tables = reps.map((r) => tableOf(wb.getWorksheet(r.sheet)!, r));
  reps.forEach((r, i) => printSetup(wb.getWorksheet(r.sheet)!, tables[i].head.length, `${r.hdr}:${r.start - 1}`));
  return {
    fileName,
    base: fileName.replace(/\.(xlsx|xlsm|xls|csv)$/i, '') + '_дараалал',
    source: 'excel',
    sheets: reps.map((r) => ({ sheet: r.sheet, rows: r.rows })),
    xlsx: await bytes(wb),
    tables,
  };
}

async function sortPdf(buf: ArrayBuffer, fileName: string, barcodes: string[]): Promise<SortedDocument> {
  const pdfjs = await loadPdfJs();
  const pages = await extractPages(pdfjs, buf);
  const t0 = parsePdfTable(pages);
  if (!t0 || !t0.body.length)
    throw new Error('No table with a barcode column («Баар код») was found in this PDF. Scanned (image) PDFs cannot be read.');
  const t = sortTable(t0, barcodes);
  // An Excel copy of the sorted document
  const ExcelJS = await loadExcel();
  const wb = new ExcelJS.Workbook(),
    ws = wb.addWorksheet('Баримт'),
    nC = t.head.length,
    half = Math.ceil(nC / 2);
  let r = 1;
  t.heading.forEach((l) => {
    ws.mergeCells(r, 1, r, nC);
    const c = ws.getCell(r, 1);
    c.value = l;
    c.font = { bold: true, size: 13 };
    c.alignment = { horizontal: 'center' };
    r++;
  });
  for (let i = 0; i < Math.max(t.left.length, t.right.length); i++, r++) {
    if (t.left[i]) ws.getCell(r, 1).value = t.left[i];
    if (t.right[i]) ws.getCell(r, half + 1).value = t.right[i];
  }
  r++;
  const hr = r;
  t.head.forEach((h, j) => {
    const c = ws.getCell(r, j + 1);
    c.value = h;
    c.font = { bold: true };
    c.alignment = { wrapText: true, vertical: 'middle', horizontal: 'center' };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE6E6E2' } };
    c.border = box;
  });
  r++;
  t.body.forEach((row) => {
    row.forEach((v, j) => {
      const c = ws.getCell(r, j + 1),
        n = j === t.bcCol || j === t.name ? null : toNum(v);
      c.value = n == null ? v : n;
      if (n != null && /,/.test(v)) c.numFmt = '#,##0';
      c.border = box;
      if (j === t.name) c.alignment = { wrapText: true, vertical: 'middle' };
    });
    r++;
  });
  r++;
  t.foot.forEach((f) => {
    const c = ws.getCell(r, f.right ? half + 1 : 1);
    c.value = f.text;
    if (f.right) c.font = { bold: true };
    r++;
  });
  t.head.forEach((h, j) => {
    const w = Math.max(h.length * (j === t.name ? 0.5 : 1), ...t.body.map((b) => (b[j] || '').length));
    ws.getColumn(j + 1).width = j === t.name ? Math.min(55, w + 2) : Math.min(18, Math.max(5, w + 2));
  });
  printSetup(ws, nC, `${hr}:${hr}`);
  return {
    fileName,
    base: fileName.replace(/\.pdf$/i, '') + '_дараалал',
    source: 'pdf',
    sheets: [{ sheet: 'PDF', rows: t.rows }],
    xlsx: await bytes(wb),
    tables: [t],
  };
}

/** The A4 pick sheet of a sorted document. With `fit`, it is shrunk to one page per table. */
export async function documentPdf(doc: SortedDocument, fit: boolean) {
  const pdfMake = await loadPdfMake();
  const title = doc.base.replace(/_/g, ' ');
  if (!fit) return { ...(await plainPdf(pdfMake, doc.tables, title)), fs: 8.6 };
  return fitPdf(pdfMake, doc.tables, title);
}

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** The order list itself as an A4 PDF. */
export async function listPdf(items: PoFlat[], groupName: Map<string, string>) {
  const pdfMake = await loadPdfMake();
  const table: TextTable = {
    title: ['Агуулахын барааны дараалал', `${today()} · ${items.length} бараа`],
    head: ['Ангилал', 'Баар код', 'Барааны нэр'],
    body: items.map((x) => [x.g ? (groupName.get(x.g) ?? '') : '', x.b, x.n]),
    foot: [],
    name: 2,
  };
  return (await plainPdf(pdfMake, [table], 'Барааны дараалал')).bytes;
}

/** The order list itself as an A4 Excel sheet. */
export async function listXlsx(items: PoFlat[], groupName: Map<string, string>) {
  const ExcelJS = await loadExcel();
  const wb = new ExcelJS.Workbook(),
    ws: Worksheet = wb.addWorksheet('Дараалал');
  ws.columns = [
    { header: 'Байр', width: 7 },
    { header: 'Ангилал', width: 14 },
    { header: 'Баар код', width: 17 },
    { header: 'Барааны нэр', width: 60 },
  ];
  items.forEach((x, i) => ws.addRow([i + 1, x.g ? (groupName.get(x.g) ?? '') : '', x.b, x.n]));
  ws.getRow(1).font = { bold: true };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws.eachRow((r) => r.eachCell({ includeEmpty: true }, (c) => (c.border = box)));
  printSetup(ws, 4, '1:1');
  return bytes(wb);
}
