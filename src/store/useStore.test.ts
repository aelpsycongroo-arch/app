import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { flush, useStore } from './useStore';

describe('store persistence (IndexedDB)', () => {
  beforeEach(async () => {
    await useStore.getState().clearAll();
  });

  it('persists warehouse, blocks, floors, products and stock and reloads them', async () => {
    const s = useStore.getState();
    const wid = s.createWarehouse('Main', 12, 8);
    const { block } = useStore.getState().addBlock(wid, { x: 2, y: 2, w: 3, h: 2 });
    expect(block?.code).toBe('A');
    expect(block?.floors.map((f) => f.level)).toEqual([1, 2, 3]);
    useStore.getState().addFloor(block!.id);
    const { product } = useStore.getState().saveProduct({ sku: 'SN001', barcode: '', name: 'Sweet Snack 001', category: 'Sweet Snacks' });
    const f2 = useStore.getState().blocks[0].floors[1];
    expect(useStore.getState().assignStock(product!.id, block!.id, f2.id, 30)).toBeNull();
    expect(useStore.getState().assignStock(product!.id, block!.id, f2.id, 5)).toBeNull();
    useStore.getState().paintCells(wid, [{ x: 0, y: 0 }, { x: 1, y: 0 }], 'aisle');
    await flush();

    useStore.setState({ warehouses: [], blocks: [], products: [], inventory: [], loaded: false });
    await useStore.getState().init();
    const st = useStore.getState();
    expect(st.warehouses.map((w) => w.name)).toEqual(['Main']);
    expect(st.settings.activeWarehouseId).toBe(wid);
    expect(st.blocks[0].floors).toHaveLength(4);
    expect(st.inventory).toHaveLength(1);
    expect(st.inventory[0]).toMatchObject({ blockId: block!.id, floorId: f2.id, quantity: 35 });
    expect(st.warehouses[0].cells).toEqual({ '0,0': 'aisle', '1,0': 'aisle' });
  });

  it('validates block moves, codes and cascades deletes', async () => {
    const wid = useStore.getState().createWarehouse('W', 10, 10);
    const a = useStore.getState().addBlock(wid, { x: 0, y: 0, w: 2, h: 2 }).block!;
    const b = useStore.getState().addBlock(wid, { x: 4, y: 0, w: 2, h: 2 }).block!;
    expect(b.code).toBe('B');
    expect(useStore.getState().updateBlock(b.id, { x: 1 })).toMatch(/Overlaps/);
    expect(useStore.getState().updateBlock(b.id, { code: 'a' })).toMatch(/already used/);
    expect(useStore.getState().updateBlock(b.id, { code: 'a01' })).toBeNull();
    expect(useStore.getState().blocks.find((x) => x.id === b.id)!.code).toBe('A01');
    expect(useStore.getState().resizeWarehouse(wid, 5, 10)).toMatch(/outside/);

    const { product } = useStore.getState().saveProduct({ sku: 'X', barcode: '', name: 'X', category: '' });
    expect(useStore.getState().saveProduct({ sku: 'x', barcode: '', name: 'dup', category: '' }).error).toMatch(/already/);
    useStore.getState().assignStock(product!.id, a.id, a.floors[0].id, 3);
    useStore.getState().assignStock(product!.id, a.id, a.floors[1].id, 4);
    useStore.getState().removeFloor(a.id, a.floors[0].id);
    expect(useStore.getState().inventory).toHaveLength(1);
    useStore.getState().deleteBlock(a.id);
    expect(useStore.getState().inventory).toHaveLength(0);
    await flush();
  });

  it('loads the sample warehouse', async () => {
    useStore.getState().loadSample();
    await flush();
    await useStore.getState().init();
    const st = useStore.getState();
    expect(st.blocks.map((b) => b.code).sort()).toEqual(['A', 'B', 'C', 'D', 'E', 'F', 'G']);
    expect(st.products).toHaveLength(15);
    // Loading twice re-uses products with the same SKU.
    useStore.getState().loadSample();
    expect(useStore.getState().products).toHaveLength(15);
    expect(useStore.getState().warehouses).toHaveLength(2);
  });

  it('imports products by SKU without touching existing products or stock', async () => {
    const { product } = useStore.getState().saveProduct({ sku: '111', barcode: '', name: 'Old name', category: '' });
    const res = useStore.getState().importProducts([
      { sku: '111', name: 'New name' },
      { sku: '8809260947153', name: 'Cheese Ball 42g' },
      { sku: '8809260947153', name: 'Duplicate' },
      { sku: '', name: 'No SKU' },
    ]);
    expect(res).toEqual({ added: 1, existing: 2, invalid: 1 });
    await flush();
    useStore.setState({ products: [], loaded: false });
    await useStore.getState().init();
    const products = useStore.getState().products;
    expect(products.find((p) => p.id === product!.id)?.name).toBe('Old name');
    expect(products.find((p) => p.sku === '8809260947153')?.name).toBe('Cheese Ball 42g');
  });

  it('gives new blocks the layout\'s default number of floors', () => {
    const wid = useStore.getState().createWarehouse('Two floors', 12, 8, 2);
    const a = useStore.getState().addBlock(wid, { x: 1, y: 1, w: 2, h: 2 }).block!;
    expect(a.floors.map((f) => f.level)).toEqual([1, 2]);
    expect(useStore.getState().setDefaultFloors(wid, 5)).toBeNull();
    expect(useStore.getState().setDefaultFloors(wid, 0)).toMatch(/1–50/);
    const b = useStore.getState().addBlock(wid, { x: 5, y: 1, w: 2, h: 2 }).block!;
    expect(b.floors).toHaveLength(5);
    expect(useStore.getState().blocks.find((x) => x.id === a.id)!.floors).toHaveLength(2);
    const def = useStore.getState().createWarehouse('Default', 12, 8);
    expect(useStore.getState().addBlock(def, { x: 1, y: 1, w: 2, h: 2 }).block!.floors).toHaveLength(3);
  });

  it('copies a block with its floors and stock, stepping by column/row', () => {
    const wid = useStore.getState().createWarehouse('Copy', 12, 8, 2);
    const a = useStore.getState().addBlock(wid, { x: 1, y: 1, w: 2, h: 2 }).block!; // column 2, row 2
    const { product } = useStore.getState().saveProduct({ sku: 'P1', barcode: '', name: 'Prod', category: '' });
    useStore.getState().assignStock(product!.id, a.id, a.floors[0].id, 70);
    useStore.getState().assignStock(product!.id, a.id, a.floors[1].id, 63);

    const res = useStore.getState().copyBlock(a.id, 2, 0, 1);
    expect(res.error).toBeUndefined();
    const b = res.blocks![0];
    expect([b.code, b.x + 1, b.y + 1, b.w, b.h]).toEqual(['B', 4, 2, 2, 2]);
    expect(b.floors.map((f) => f.level)).toEqual([1, 2]);
    const stock = useStore.getState().inventory.filter((r) => r.blockId === b.id);
    expect(stock.map((r) => [b.floors.find((f) => f.id === r.floorId)!.level, r.quantity])).toEqual([
      [1, 70],
      [2, 63],
    ]);

    const many = useStore.getState().copyBlock(a.id, 0, 2, 3); // rows 4, 6, 8 → the third is outside (8 rows)
    expect(many.error).toMatch(/Copy 3/);
    expect(useStore.getState().blocks.filter((x) => x.warehouseId === wid)).toHaveLength(2);
    expect(useStore.getState().copyBlock(a.id, 0, 2, 2).blocks!.map((x) => x.code)).toEqual(['C', 'D']);
    expect(useStore.getState().copyBlock(a.id, 1, 0, 1).error).toMatch(/does not fit/);
    expect(useStore.getState().copyBlock(a.id, 0, 0, 1).error).toMatch(/other than 0/);
  });
});

describe('moving blocks as a group', () => {
  beforeEach(async () => {
    await useStore.getState().clearAll();
  });

  it('moves every block of the group, or none when one does not fit', () => {
    const s = () => useStore.getState();
    const wid = s().createWarehouse('G', 10, 6);
    const a = s().addBlock(wid, { x: 0, y: 0, w: 2, h: 1 }).block!;
    const b = s().addBlock(wid, { x: 3, y: 0, w: 1, h: 1 }).block!;
    const c = s().addBlock(wid, { x: 6, y: 0, w: 1, h: 1 }).block!;
    // B moves onto A's old cell while A moves too: fine, they keep their spacing
    expect(s().moveBlocks([a.id, b.id], 1, 2)).toBeNull();
    const pos = (id: string) => s().blocks.find((x) => x.id === id)!;
    expect([pos(a.id).x, pos(a.id).y, pos(b.id).x, pos(b.id).y]).toEqual([1, 2, 4, 2]);
    // Two to the right would put B on top of C's column? No: C is on row 0. Up two rows: A and B back to row 0, B at x 4 is free
    expect(s().moveBlocks([a.id, b.id], 0, -2)).toBeNull();
    // B onto C: rejected, nothing moves
    expect(s().moveBlocks([a.id, b.id], 2, 0)).toMatch(/Block B cannot go there: overlaps block C/);
    expect([pos(a.id).x, pos(b.id).x, pos(c.id).x]).toEqual([1, 4, 6]);
    expect(s().moveBlocks([a.id, b.id], -5, 0)).toMatch(/inside the warehouse grid/);
  });
});

describe('copy without stock', () => {
  beforeEach(async () => {
    await useStore.getState().clearAll();
  });

  it('copies size and floors but no stock when withStock is false', () => {
    const s = () => useStore.getState();
    const wid = s().createWarehouse('C', 10, 6);
    const a = s().addBlock(wid, { x: 0, y: 0, w: 2, h: 1 }).block!;
    const p = s().saveProduct({ sku: 'X', barcode: '', name: 'X', category: '' }).product!;
    s().assignStock(p.id, a.id, a.floors[0].id, 9);
    const [copy] = s().copyBlock(a.id, 2, 0, 1, false).blocks!;
    expect([copy.x, copy.w, copy.floors.length]).toEqual([2, 2, a.floors.length]);
    expect(s().inventory.filter((r) => r.blockId === copy.id)).toHaveLength(0);
    const [withStock] = s().copyBlock(a.id, 4, 0, 1).blocks!;
    expect(s().inventory.filter((r) => r.blockId === withStock.id)).toHaveLength(1);
  });
});
