import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { beforeEach, describe, expect, it } from 'vitest';
import { flush, useStore } from '../store/useStore';
import {
  daySummary,
  docInfo,
  documentLines,
  loadedGoods,
  localDay,
  metaLines,
  outgoingLocations,
  parseQty,
  planDispatch,
  returnTarget,
} from './dispatch';
import { extractPages, parsePdfTable, sortTable } from './pickOrder/parsePdf';
import type { Block, InventoryRecord, Product } from './types';

const require = createRequire(import.meta.url);
const fixture = (name: string) => new URL(`../../fixtures/pick-order/${name}`, import.meta.url);

describe('documents', () => {
  it('reads the employee, number and date of the ERP PDF (111)', async () => {
    const pdfjs = require('pdfjs-dist/legacy/build/pdf.js');
    const t = sortTable(parsePdfTable(await extractPages(pdfjs, readFileSync(fixture('111-movement.pdf'))))!, []);
    expect(docInfo(metaLines([t]))).toEqual({ person: { code: '1020', name: 'Энхбат' }, docNo: '41', docDate: '2026/12/11' });
    const { lines, noQty } = documentLines(t.rows, []);
    expect(noQty).toBe(0);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.every((l) => l.productId === null && l.quantity > 0)).toBe(true);
  }, 60_000);

  it('falls back to the receiving warehouse "code~name" and finds no employee in a write-off', () => {
    expect(docInfo(['БАРАА МАТЕРИАЛЫН ХӨДӨЛГӨӨН № 7', 'Хүлээн авсан агуулах: 1031~Болд   Огноо: 2026/12/01']).person).toEqual({ code: '1031', name: 'Болд' });
    const xlsx = ['БАРАА МАТЕРИАЛЫН ХӨДӨЛГӨӨН № 38', 'Хүлээлгэн өгсөн агуулах :Төв агуулах   Хүлээн авсан агуулах :Акт устгал', '2026/11/28'];
    expect(docInfo(xlsx)).toEqual({ person: null, docNo: '38', docDate: '2026/11/28' });
    expect(docInfo(['Түгээгч: Сараа']).person).toEqual({ name: 'Сараа' });
  });

  it('joins rows of one barcode and matches products by barcode or SKU', () => {
    const products: Product[] = [
      { id: 'p1', sku: 'S1', barcode: '111', name: 'Juice', category: '' },
      { id: 'p2', sku: '222', barcode: '', name: 'Milk', category: '' },
    ];
    const { lines, noQty } = documentLines(
      [
        { bc: '111', name: 'Juice 1L', qty: '1,200' },
        { bc: '111', name: 'Juice 1L', qty: '3' },
        { bc: '222', name: 'Milk', qty: '5' },
        { bc: '333', name: 'Other', qty: '' },
        { bc: '444', name: 'New', qty: '2' },
      ],
      products,
    );
    expect(noQty).toBe(1);
    expect(lines).toEqual([
      { barcode: '111', name: 'Juice 1L', productId: 'p1', quantity: 1203 },
      { barcode: '222', name: 'Milk', productId: 'p2', quantity: 5 },
      { barcode: '444', name: 'New', productId: null, quantity: 2 },
    ]);
    expect(parseQty('12.00')).toBe(12);
    expect(parseQty('x')).toBeNull();
  });
});

describe('planning', () => {
  const floors = (id: string) => [
    { id: `${id}2`, level: 2, name: 'Floor 2' },
    { id: `${id}1`, level: 1, name: 'Floor 1' },
  ];
  const blocks: Block[] = [
    { id: 'b10', warehouseId: 'w', code: 'A10', x: 0, y: 0, w: 1, h: 1, floors: floors('b10'), outgoing: true },
    { id: 'b2', warehouseId: 'w', code: 'A2', x: 2, y: 0, w: 1, h: 1, floors: floors('b2'), outgoing: true },
    { id: 'bx', warehouseId: 'w', code: 'A1', x: 4, y: 0, w: 1, h: 1, floors: floors('bx') },
  ];
  const rec = (blockId: string, floorId: string, quantity: number): InventoryRecord => ({ id: floorId, productId: 'p', warehouseId: 'w', blockId, floorId, quantity });

  it('orders outgoing locations by block code then floor', () => {
    expect(outgoingLocations(blocks, 'w').map((l) => l.label)).toEqual(['A2-F1', 'A2-F2', 'A10-F1', 'A10-F2']);
  });

  it('takes stock in location order and reports what is missing', () => {
    const locs = outgoingLocations(blocks, 'w');
    const inv = [rec('bx', 'bx1', 100), rec('b10', 'b101', 4), rec('b2', 'b22', 3)];
    const [a, b] = planDispatch(
      [
        { barcode: '1', name: 'P', productId: 'p', quantity: 10 },
        { barcode: '9', name: 'New', productId: null, quantity: 2 },
      ],
      locs,
      inv,
    );
    expect(a.moves).toEqual([
      { blockId: 'b2', floorId: 'b22', quantity: 3 },
      { blockId: 'b10', floorId: 'b101', quantity: 4 },
    ]);
    expect(a.short).toBe(3);
    expect(b).toMatchObject({ moves: [], short: 2 });
    expect(returnTarget('p', locs, inv)?.label).toBe('A10-F1');
    expect(returnTarget('q', locs, inv)?.label).toBe('A2-F1');
  });
});

describe('store: outgoing blocks, dispatch, returns and the day report', () => {
  beforeEach(async () => {
    await useStore.getState().clearAll();
  });

  it('dispatches from outgoing blocks, takes returns back and remembers it all', async () => {
    const s = () => useStore.getState();
    const wid = s().createWarehouse('W', 12, 8);
    const out = s().addBlock(wid, { x: 0, y: 0, w: 2, h: 2 }).block!;
    const other = s().addBlock(wid, { x: 4, y: 0, w: 2, h: 2 }).block!;
    const p = s().saveProduct({ sku: 'S1', barcode: '4865', name: 'Juice', category: '' }).product!;
    s().assignStock(p.id, out.id, out.floors[0].id, 10);
    s().assignStock(p.id, other.id, other.floors[0].id, 50);
    const line = { barcode: '4865', name: 'Juice', productId: p.id, quantity: 12 };

    expect(s().confirmDispatch({ warehouseId: wid, person: null, lines: [line] }).error).toMatch(/outgoing/);
    s().setBlockOutgoing(out.id, true);
    const person = { code: '1020', name: 'Энхбат' };
    const d = s().confirmDispatch({ warehouseId: wid, person, fileName: '111.pdf', docNo: '41', lines: [line] }).movement!;
    expect(d.lines[0]).toMatchObject({ quantity: 12, short: 2, moves: [{ blockId: out.id, quantity: 10 }] });
    const qty = (blockId: string) => s().inventory.find((r) => r.blockId === blockId)!.quantity;
    expect(qty(out.id)).toBe(0);
    expect(qty(other.id)).toBe(50);
    expect(s().settings.employees).toEqual([person]);

    expect(loadedGoods(s().movements, person).products[0]).toMatchObject({ productId: p.id, dispatched: 12, returned: 0 });
    const r = s().confirmReturn({ kind: 'return', warehouseId: wid, person, lines: [{ productId: p.id, quantity: 3, blockId: out.id, floorId: out.floors[0].id }] });
    expect(r.error).toBeUndefined();
    expect(qty(out.id)).toBe(3);
    expect(s().confirmReturn({ kind: 'return', warehouseId: wid, person, lines: [{ productId: p.id, quantity: 3, blockId: other.id, floorId: other.floors[0].id }] }).error).toMatch(
      /outgoing/,
    );
    s().confirmReturn({ kind: 'repReturn', warehouseId: wid, person: { name: '  Бат  ' }, lines: [{ productId: p.id, quantity: 1, blockId: out.id, floorId: out.floors[1].id }] });

    const day = daySummary(s().movements, localDay());
    expect(day).toMatchObject({ dispatched: 12, returned: 4, short: 2 });
    expect(day.people.map((x) => [x.kind, x.person?.name, x.dispatched, x.returned])).toEqual([
      ['distributor', 'Энхбат', 12, 3],
      ['rep', 'Бат', 0, 1],
    ]);

    // undo the dispatch: the 10 units go back, the return stays
    expect(s().undoMovement(d.id)).toBeNull();
    expect(qty(out.id)).toBe(13);
    expect(daySummary(s().movements, localDay()).dispatched).toBe(0);

    await flush();
    useStore.setState({ movements: [], blocks: [], loaded: false });
    await s().init();
    expect(s().movements.map((m) => m.kind)).toEqual(['dispatch', 'return', 'repReturn']);
    expect(s().movements[0].undoneAt).toBeTypeOf('number');
    expect(s().blocks.find((b) => b.id === out.id)?.outgoing).toBe(true);
    expect(s().exportSnapshot().movements).toHaveLength(3);
  });
});
