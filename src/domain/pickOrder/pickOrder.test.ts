import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import saved from './defaultLayout.json';
import * as M from './model';
import { extractPages, parsePdfTable, sortTable } from './parsePdf';
import { fitPdf } from './pdfLayout';
import { sortWorkbook, tableOf } from './sortExcel';

const require = createRequire(import.meta.url);
const fixture = (name: string) => new URL(`../../../fixtures/pick-order/${name}`, import.meta.url);
const outDir = new URL('../../../node_modules/.tmp/pick-order/', import.meta.url);
const layout = M.clean(saved.layout);
const order = M.pickOrder(layout);

describe('pick order model', () => {
  it('the saved layout is valid: 96 unique products', () => {
    expect(M.isLayout(saved.layout)).toBe(true);
    expect(order).toHaveLength(96);
    expect(new Set(order).size).toBe(96);
  });

  it('autoGroup puts 1.5L into L and 180/250/340ml into ml', () => {
    const L = M.autoGroup(M.flatOf(layout).map(({ b, n }) => ({ b, n })));
    const g = Object.fromEntries(M.groups(L).map((e) => [e.n, e.items.map((x) => x.n)]));
    expect(g.L.every((n) => M.RX_L.test(n))).toBe(true);
    expect(g.L.length).toBeGreaterThanOrEqual(14);
    expect(g.ml.every((n) => M.RX_ML.test(n))).toBe(true);
    expect(g.ml.some((n) => /500ml|350ml|240ml/.test(n))).toBe(false);
  });

  it('moving, categorising and deleting keep every product exactly once', () => {
    let L = layout;
    const check = () => {
      const o = M.pickOrder(L);
      expect(o).toHaveLength(96);
      expect(new Set(o).size).toBe(96);
    };
    const first = M.flatOf(L)[0];
    L = M.moveProduct(L, 0, 50);
    check();
    L = M.setCategory(L, first.b, 'gL');
    check();
    expect(M.groups(L).find((g) => g.id === 'gL')!.items.some((x) => x.b === first.b)).toBe(true);
    L = M.setCategory(L, first.b, null);
    check();
    L = M.createCategoryWith(L, first.b, 'Test', 'gT');
    check();
    L = M.moveEntry(L, L.findIndex((e) => e.t === 'g' && e.id === 'gT'), 0);
    expect((L[0] as M.PoCategory).id).toBe('gT');
    L = M.deleteCategory(L, 'gT');
    check();
    expect((L[0] as M.PoProduct).b).toBe(first.b);
    // a product dropped between two products of a category joins it
    const f = M.flatOf(L),
      i = f.findIndex((x) => x.g === 'gL');
    L = M.moveProduct(L, f.length - 1, i + 1);
    check();
    expect(M.flatOf(L)[i + 1].g).toBe('gL');
  });

  it('mergeCatalog adds missing products by barcode, into named categories', () => {
    const { layout: L, added } = M.mergeCatalog(layout, [
      { sku: 'X1', name: 'New juice 1L', barcode: '1111111111111', category: 'L' },
      { sku: 'X2', name: 'Broom', barcode: '', category: '' },
      { sku: 'X3', name: 'Dup', barcode: order[0], category: '' },
    ]);
    expect(added).toBe(2);
    expect(M.groups(L).find((g) => g.n === 'L')!.items.some((x) => x.b === '1111111111111')).toBe(true);
    expect(M.flatOf(L).at(-1)!.b).toBe('X2');
  });

  it('appendProducts adds only new barcodes, at the end', () => {
    const L = M.appendProducts(layout, [
      { b: order[3], n: 'dup' },
      { b: '999', n: 'Unknown item' },
    ]);
    expect(M.pickOrder(L)).toHaveLength(97);
    expect(M.flatOf(L).at(-1)).toEqual({ b: '999', n: 'Unknown item', g: null });
  });
});

describe('documents', () => {
  it('sorts an Excel movement file into the pick order', async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(fixture('sample-movement.xlsx').pathname);
    const [rep] = sortWorkbook(wb, order);
    const pos = rep.rows.filter((r) => r.known).map((r) => order.indexOf(r.bc));
    expect(pos.length).toBeGreaterThan(0);
    expect(pos).toEqual([...pos].sort((a, b) => a - b));
    const t = tableOf(wb.worksheets[0], rep);
    expect(t.body).toHaveLength(rep.rows.length);
  });

  it('parses the ERP PDF (111), sorts it and fits it on one A4 page', async () => {
    const pdfjs = require('pdfjs-dist/legacy/build/pdf.js');
    const pages = await extractPages(pdfjs, readFileSync(fixture('111-movement.pdf')));
    const t0 = parsePdfTable(pages)!;
    expect(t0.body).toHaveLength(42);
    expect(t0.body.every((r) => /^\d+$/.test(r[0]) && /^\d{13}$/.test(r[2]) && r[3])).toBe(true);
    const t = sortTable(t0, order);
    const pos = t.rows.filter((r) => r.known).map((r) => order.indexOf(r.bc));
    expect(pos).toEqual([...pos].sort((a, b) => a - b));
    expect(t.body.map((r) => r[0])).toEqual(t.body.map((_, i) => String(i + 1)));
    const pdfMake = require('pdfmake/build/pdfmake.js');
    const vf = require('pdfmake/build/vfs_fonts.js');
    pdfMake.vfs = vf.pdfMake?.vfs ?? vf.vfs ?? vf;
    const r = await fitPdf(pdfMake, [t], '111 дараалал');
    expect(r.pages).toBe(1);
    expect(r.fs).toBeGreaterThan(0);
    mkdirSync(outDir, { recursive: true });
    writeFileSync(new URL('111-sorted-A4.pdf', outDir), r.bytes);
  }, 60_000);
});
