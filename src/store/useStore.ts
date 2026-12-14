import { create } from 'zustand';
import { MAX_PACK_SIZE } from '../domain/packs';
import { applyChange, loadAll, replaceAll, type Change, type Snapshot, type StoreName } from '../db/db';
import { localDay, mergeEmployees, outgoingLocations, planDispatch, type DocLine } from '../domain/dispatch';
import { blockContains, inBounds, validateBlockRect } from '../domain/grid';
import { cellKey, newId, nextBlockCode } from '../domain/ids';
import { MAX_FLOORS, createEmptyWarehouse, createSampleData, defaultFloorsOf, makeFloors } from '../domain/sample';
import type {
  AccessPoint,
  AccessPointKind,
  Block,
  CellKind,
  GridPoint,
  InventoryRecord,
  Movement,
  MovementKind,
  MovementPerson,
  PickList,
  PickSession,
  Product,
  RoutePlan,
  Settings,
  Warehouse,
} from '../domain/types';

export const DEFAULT_SETTINGS: Settings = { id: 'settings', activeWarehouseId: null, cellSizeMeters: 1, aisleOnly: false };
export const MAX_GRID = 120;

type SaveState = 'saved' | 'saving' | 'error';
type Result = string | null;

/* ------------------------------------------------------------------ */
/* Write-behind persistence: coalesces writes per record, flushes in   */
/* one IndexedDB transaction, keeps writes ordered.                    */
/* ------------------------------------------------------------------ */

const pending = new Map<string, { store: StoreName; key: string; value: unknown | null }>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let chain: Promise<void> = Promise.resolve();

function queue(store: StoreName, key: string, value: unknown | null) {
  pending.set(`${store}/${key}`, { store, key, value });
  useStore.setState({ saveState: 'saving' });
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = setTimeout(flush, 150);
}

export function flush(): Promise<void> {
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = null;
  if (!pending.size) return chain;
  const change: Change = { put: {}, del: {} };
  for (const { store, key, value } of pending.values()) {
    if (value === null) (change.del![store] ??= []).push(key);
    else ((change.put![store] ??= []) as unknown[]).push(value);
  }
  pending.clear();
  chain = chain
    .then(() => applyChange(change))
    .then(() => {
      if (!pending.size) useStore.setState({ saveState: 'saved' });
    })
    .catch((err) => {
      console.error('Failed to save', err);
      useStore.setState({ saveState: 'error' });
    });
  return chain;
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => void flush());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void flush();
  });
}

const put = <T extends { id: string }>(store: StoreName, v: T) => queue(store, v.id, v);
const del = (store: StoreName, id: string) => queue(store, id, null);

/* ------------------------------------------------------------------ */

export interface AppState {
  loaded: boolean;
  saveState: SaveState;
  warehouses: Warehouse[];
  blocks: Block[];
  products: Product[];
  inventory: InventoryRecord[];
  pickLists: PickList[];
  sessions: PickSession[];
  settings: Settings;
  /** Dispatches and returns, newest last. */
  movements: Movement[];

  init(): Promise<void>;
  updateSettings(patch: Partial<Omit<Settings, 'id'>>): void;

  loadSample(): string;
  createWarehouse(name: string, width: number, height: number, defaultFloors?: number): string;
  /** Floors that new blocks in this layout get (existing blocks are unchanged). */
  setDefaultFloors(id: string, floors: number): Result;
  renameWarehouse(id: string, name: string): void;
  resizeWarehouse(id: string, width: number, height: number): Result;
  deleteWarehouse(id: string): void;
  paintCells(warehouseId: string, cells: GridPoint[], kind: CellKind | null): void;

  addPoint(warehouseId: string, kind: AccessPointKind, at: GridPoint): Result;
  updatePoint(warehouseId: string, pointId: string, patch: Partial<Omit<AccessPoint, 'id'>>): Result;
  removePoint(warehouseId: string, pointId: string): void;

  addBlock(warehouseId: string, rect: { x: number; y: number; w: number; h: number }): { block?: Block; error?: string };
  updateBlock(id: string, patch: Partial<Pick<Block, 'code' | 'x' | 'y' | 'w' | 'h'>>): Result;
  deleteBlock(id: string): void;
  /** Move several blocks together by dx columns and dy rows. All or nothing. */
  moveBlocks(ids: string[], dx: number, dy: number): Result;
  /** Mark a block as outgoing (dispatch): confirmed documents take stock from it, returns go to it. */
  setBlockOutgoing(id: string, outgoing: boolean): void;
  /**
   * Place `count` copies of a block, each `dx` columns and `dy` rows further than the previous
   * one, with the same size, floors and stock quantities. All or nothing: if one copy does not
   * fit, nothing is created. `withStock: false` copies only the size and floors.
   */
  copyBlock(id: string, dx: number, dy: number, count: number, withStock?: boolean): { blocks?: Block[]; error?: string };
  addFloor(blockId: string): void;
  removeFloor(blockId: string, floorId: string): void;
  renameFloor(blockId: string, floorId: string, name: string): void;

  saveProduct(p: Omit<Product, 'id'> & { id?: string }): { product?: Product; error?: string };
  deleteProduct(id: string): void;
  /** Add products by SKU from a list; existing SKUs (and their stock) are left untouched. */
  importProducts(items: { sku: string; name: string; barcode?: string; category?: string }[]): { added: number; existing: number; invalid: number };
  assignStock(productId: string, blockId: string, floorId: string, quantity: number): Result;
  setStockQuantity(inventoryId: string, quantity: number): Result;
  removeStock(inventoryId: string): void;

  savePickList(list: PickList): void;
  deletePickList(id: string): void;
  startSession(pickList: PickList, route: RoutePlan): string;
  updateSession(id: string, patch: Partial<Omit<PickSession, 'id'>>): void;
  deleteSession(id: string): void;

  /** Adds the distribution employee named in a document to the list (the only way to add one). */
  noteEmployee(person: MovementPerson): void;
  /** Takes a document's goods from the outgoing blocks of the warehouse and records the dispatch. */
  confirmDispatch(input: {
    warehouseId: string;
    person: MovementPerson | null;
    fileName?: string;
    docNo?: string;
    docDate?: string;
    lines: DocLine[];
  }): { movement?: Movement; error?: string };
  /** Puts returned goods on the chosen outgoing locations and records the return. */
  confirmReturn(input: {
    kind: Exclude<MovementKind, 'dispatch'>;
    warehouseId: string;
    person: MovementPerson;
    lines: { productId: string; quantity: number; blockId: string; floorId: string }[];
  }): { movement?: Movement; error?: string };
  /** Reverses a movement's stock changes (never below 0) and marks it undone. */
  undoMovement(id: string): Result;

  exportSnapshot(): Snapshot;
  importSnapshot(s: Snapshot): Promise<void>;
  clearAll(): Promise<void>;
}

const norm = (s: string) => s.trim().toLowerCase();
export const MAX_COPIES = 50;

export const useStore = create<AppState>()((set, get) => {
  const touchWarehouse = (id: string, fn: (w: Warehouse) => Warehouse | null): Result => {
    const w = get().warehouses.find((x) => x.id === id);
    if (!w) return 'Warehouse not found.';
    const next = fn(w);
    if (!next) return null;
    const updated = { ...next, updatedAt: Date.now() };
    set({ warehouses: get().warehouses.map((x) => (x.id === id ? updated : x)) });
    put('warehouses', updated);
    return null;
  };

  const writeBlock = (b: Block) => {
    set({ blocks: get().blocks.map((x) => (x.id === b.id ? b : x)) });
    put('blocks', b);
    touchWarehouse(b.warehouseId, (w) => w);
  };

  const dropInventory = (pred: (r: InventoryRecord) => boolean) => {
    const gone = get().inventory.filter(pred);
    if (!gone.length) return;
    set({ inventory: get().inventory.filter((r) => !pred(r)) });
    gone.forEach((r) => del('inventory', r.id));
  };

  /**
   * Adds `delta` units at one location. Stock never goes below 0, and a record that reaches 0 is
   * kept so the product keeps its place. Skips blocks or floors that no longer exist.
   */
  const changeStock = (productId: string, blockId: string, floorId: string, delta: number) => {
    if (!delta) return;
    const block = get().blocks.find((b) => b.id === blockId);
    if (!block?.floors.some((f) => f.id === floorId)) return;
    const existing = get().inventory.find((r) => r.productId === productId && r.blockId === blockId && r.floorId === floorId);
    if (!existing && delta < 0) return;
    const record: InventoryRecord = existing
      ? { ...existing, quantity: Math.max(0, existing.quantity + delta) }
      : { id: newId(), productId, warehouseId: block.warehouseId, blockId, floorId, quantity: delta };
    set({ inventory: existing ? get().inventory.map((r) => (r.id === record.id ? record : r)) : [...get().inventory, record] });
    put('inventory', record);
  };

  const addMovement = (m: Omit<Movement, 'id' | 'createdAt' | 'day'>) => {
    // strictly increasing, so records keep their order after a reload
    const now = Math.max(Date.now(), (get().movements.at(-1)?.createdAt ?? 0) + 1);
    const movement: Movement = { ...m, id: newId(), createdAt: now, day: localDay(now) };
    set({ movements: [...get().movements, movement] });
    put('movements', movement);
    return movement;
  };

  const pointError = (w: Warehouse, at: GridPoint, ignoreId?: string): Result => {
    if (!inBounds(w.width, w.height, at.x, at.y)) return 'Point must be inside the grid.';
    if (w.cells[cellKey(at.x, at.y)] === 'wall') return 'Cannot place on a wall.';
    const blk = get().blocks.find((b) => b.warehouseId === w.id && blockContains(b, at.x, at.y));
    if (blk) return `Cannot place on block ${blk.code}.`;
    if (w.points.some((p) => p.id !== ignoreId && p.x === at.x && p.y === at.y)) return 'Another point is already there.';
    return null;
  };

  return {
    loaded: false,
    saveState: 'saved',
    warehouses: [],
    blocks: [],
    products: [],
    inventory: [],
    pickLists: [],
    sessions: [],
    settings: DEFAULT_SETTINGS,
    movements: [],

    async init() {
      const s = await loadAll();
      const settings = { ...DEFAULT_SETTINGS, ...s.settings };
      if (!s.warehouses.some((w) => w.id === settings.activeWarehouseId)) {
        settings.activeWarehouseId = s.warehouses[0]?.id ?? null;
      }
      set({ ...s, movements: (s.movements ?? []).sort((a, b) => a.createdAt - b.createdAt), settings, loaded: true });
    },

    updateSettings(patch) {
      const settings = { ...get().settings, ...patch };
      set({ settings });
      put('settings', settings);
    },

    loadSample() {
      const data = createSampleData();
      const existing = new Map(get().products.map((p) => [norm(p.sku), p]));
      const newProducts: Product[] = [];
      const idMap = new Map<string, string>();
      for (const p of data.products) {
        const found = existing.get(norm(p.sku));
        if (found) idMap.set(p.id, found.id);
        else newProducts.push(p);
      }
      const inventory = data.inventory.map((r) => ({ ...r, productId: idMap.get(r.productId) ?? r.productId }));
      set({
        warehouses: [...get().warehouses, data.warehouse],
        blocks: [...get().blocks, ...data.blocks],
        products: [...get().products, ...newProducts],
        inventory: [...get().inventory, ...inventory],
      });
      put('warehouses', data.warehouse);
      data.blocks.forEach((b) => put('blocks', b));
      newProducts.forEach((p) => put('products', p));
      inventory.forEach((r) => put('inventory', r));
      get().updateSettings({ activeWarehouseId: data.warehouse.id });
      return data.warehouse.id;
    },

    createWarehouse(name, width, height, defaultFloors) {
      const w = {
        ...createEmptyWarehouse(name.trim() || 'Warehouse', clampGrid(width), clampGrid(height)),
        defaultFloors: defaultFloorsOf({ defaultFloors }),
      };
      set({ warehouses: [...get().warehouses, w] });
      put('warehouses', w);
      get().updateSettings({ activeWarehouseId: w.id });
      return w.id;
    },

    setDefaultFloors(id, floors) {
      if (!Number.isInteger(floors) || floors < 1 || floors > MAX_FLOORS) return `Floors per block must be 1–${MAX_FLOORS}.`;
      return touchWarehouse(id, (w) => ({ ...w, defaultFloors: floors }));
    },

    renameWarehouse(id, name) {
      touchWarehouse(id, (w) => ({ ...w, name: name.trim() || w.name }));
    },

    resizeWarehouse(id, width, height) {
      const w = get().warehouses.find((x) => x.id === id);
      if (!w) return 'Warehouse not found.';
      if (width < 4 || height < 4 || width > MAX_GRID || height > MAX_GRID) return `Grid size must be between 4 and ${MAX_GRID}.`;
      const outside = get().blocks.find((b) => b.warehouseId === id && (b.x + b.w > width || b.y + b.h > height));
      if (outside) return `Block ${outside.code} would be outside the new grid. Move it first.`;
      const pt = w.points.find((p) => p.x >= width || p.y >= height);
      if (pt) return `"${pt.label}" would be outside the new grid. Move it first.`;
      const cells: Warehouse['cells'] = {};
      for (const [k, v] of Object.entries(w.cells)) {
        const [x, y] = k.split(',').map(Number);
        if (x < width && y < height) cells[k] = v;
      }
      return touchWarehouse(id, () => ({ ...w, width, height, cells }));
    },

    deleteWarehouse(id) {
      const blockIds = new Set(get().blocks.filter((b) => b.warehouseId === id).map((b) => b.id));
      const lists = get().pickLists.filter((l) => l.warehouseId === id);
      const sessions = get().sessions.filter((s) => s.warehouseId === id);
      dropInventory((r) => r.warehouseId === id || blockIds.has(r.blockId));
      set({
        warehouses: get().warehouses.filter((w) => w.id !== id),
        blocks: get().blocks.filter((b) => !blockIds.has(b.id)),
        pickLists: get().pickLists.filter((l) => l.warehouseId !== id),
        sessions: get().sessions.filter((s) => s.warehouseId !== id),
      });
      del('warehouses', id);
      blockIds.forEach((b) => del('blocks', b));
      lists.forEach((l) => del('pickLists', l.id));
      sessions.forEach((s) => del('sessions', s.id));
      if (get().settings.activeWarehouseId === id) {
        get().updateSettings({ activeWarehouseId: get().warehouses[0]?.id ?? null });
      }
    },

    paintCells(warehouseId, points, kind) {
      const blocks = get().blocks.filter((b) => b.warehouseId === warehouseId);
      touchWarehouse(warehouseId, (w) => {
        const cells = { ...w.cells };
        let changed = false;
        for (const { x, y } of points) {
          if (!inBounds(w.width, w.height, x, y)) continue;
          const k = cellKey(x, y);
          if (kind === null) {
            if (k in cells) {
              delete cells[k];
              changed = true;
            }
            continue;
          }
          if (blocks.some((b) => blockContains(b, x, y))) continue;
          if (kind === 'wall' && w.points.some((p) => p.x === x && p.y === y)) continue;
          if (cells[k] !== kind) {
            cells[k] = kind;
            changed = true;
          }
        }
        return changed ? { ...w, cells } : null;
      });
    },

    addPoint(warehouseId, kind, at) {
      const w = get().warehouses.find((x) => x.id === warehouseId);
      if (!w) return 'Warehouse not found.';
      const err = pointError(w, at);
      if (err) return err;
      const n = w.points.filter((p) => p.kind === kind).length + 1;
      const label = kind === 'entrance' ? `Entrance ${n}` : `Exit ${n}`;
      return touchWarehouse(warehouseId, () => ({ ...w, points: [...w.points, { id: newId(), kind, label, x: at.x, y: at.y }] }));
    },

    updatePoint(warehouseId, pointId, patch) {
      const w = get().warehouses.find((x) => x.id === warehouseId);
      const p = w?.points.find((x) => x.id === pointId);
      if (!w || !p) return 'Point not found.';
      const next = { ...p, ...patch };
      if (patch.x !== undefined || patch.y !== undefined) {
        const err = pointError(w, next, p.id);
        if (err) return err;
      }
      return touchWarehouse(warehouseId, () => ({ ...w, points: w.points.map((x) => (x.id === pointId ? next : x)) }));
    },

    removePoint(warehouseId, pointId) {
      touchWarehouse(warehouseId, (w) => ({ ...w, points: w.points.filter((p) => p.id !== pointId) }));
    },

    addBlock(warehouseId, rect) {
      const w = get().warehouses.find((x) => x.id === warehouseId);
      if (!w) return { error: 'Warehouse not found.' };
      const others = get().blocks.filter((b) => b.warehouseId === warehouseId);
      const error = validateBlockRect(w, others, rect);
      if (error) return { error };
      const block: Block = {
        id: newId(),
        warehouseId,
        code: nextBlockCode(others.map((b) => b.code)),
        ...rect,
        floors: makeFloors(defaultFloorsOf(w)),
      };
      set({ blocks: [...get().blocks, block] });
      put('blocks', block);
      touchWarehouse(warehouseId, (x) => x);
      return { block };
    },

    copyBlock(id, dx, dy, count, withStock = true) {
      const src = get().blocks.find((b) => b.id === id);
      if (!src) return { error: 'Block not found.' };
      const w = get().warehouses.find((x) => x.id === src.warehouseId);
      if (!w) return { error: 'Warehouse not found.' };
      if (![dx, dy, count].every(Number.isInteger)) return { error: 'Column, row and copies must be whole numbers.' };
      if (dx === 0 && dy === 0) return { error: 'Set a column or row step other than 0, or the copies would sit on the block.' };
      if (count < 1 || count > MAX_COPIES) return { error: `Copies must be 1–${MAX_COPIES}.` };
      const placed = get().blocks.filter((b) => b.warehouseId === w.id);
      const created: Block[] = [];
      const records: InventoryRecord[] = [];
      const srcStock = withStock ? get().inventory.filter((r) => r.blockId === src.id) : [];
      for (let i = 1; i <= count; i++) {
        const rect = { x: src.x + dx * i, y: src.y + dy * i, w: src.w, h: src.h };
        const error = validateBlockRect(w, placed, rect);
        if (error) return { error: `Copy ${i} (column ${rect.x + 1}, row ${rect.y + 1}) does not fit: ${error}` };
        const floorMap = new Map<string, string>();
        const floors = src.floors.map((f) => {
          const nf = { ...f, id: newId() };
          floorMap.set(f.id, nf.id);
          return nf;
        });
        const block: Block = { ...rect, id: newId(), warehouseId: w.id, code: nextBlockCode(placed.map((b) => b.code)), floors };
        placed.push(block);
        created.push(block);
        for (const r of srcStock) {
          const floorId = floorMap.get(r.floorId);
          if (floorId) records.push({ ...r, id: newId(), blockId: block.id, floorId });
        }
      }
      set({ blocks: [...get().blocks, ...created], inventory: [...get().inventory, ...records] });
      for (const b of created) put('blocks', b);
      for (const r of records) put('inventory', r);
      touchWarehouse(w.id, (x) => x);
      return { blocks: created };
    },

    updateBlock(id, patch) {
      const b = get().blocks.find((x) => x.id === id);
      if (!b) return 'Block not found.';
      const next = { ...b, ...patch };
      if (patch.code !== undefined) {
        const code = patch.code.trim().toUpperCase();
        if (!/^[A-Z0-9][A-Z0-9-]{0,7}$/.test(code)) return 'Block ID must be 1–8 letters/digits (e.g. A, B2, A01).';
        if (get().blocks.some((x) => x.id !== id && x.warehouseId === b.warehouseId && x.code === code)) {
          return `Block ID ${code} is already used.`;
        }
        next.code = code;
      }
      if (['x', 'y', 'w', 'h'].some((k) => k in patch)) {
        const w = get().warehouses.find((x) => x.id === b.warehouseId)!;
        const err = validateBlockRect(w, get().blocks, next, id);
        if (err) return err;
      }
      writeBlock(next);
      return null;
    },

    moveBlocks(ids, dx, dy) {
      if (!ids.length || (!dx && !dy)) return null;
      const group = new Set(ids);
      const moving = get().blocks.filter((b) => group.has(b.id));
      if (!moving.length) return 'Block not found.';
      const w = get().warehouses.find((x) => x.id === moving[0].warehouseId);
      if (!w || moving.some((b) => b.warehouseId !== w.id)) return 'Blocks must be in the same layout.';
      const others = get().blocks.filter((b) => b.warehouseId === w.id && !group.has(b.id));
      const moved = moving.map((b) => ({ ...b, x: b.x + dx, y: b.y + dy }));
      for (const b of moved) {
        const err = validateBlockRect(w, others, b);
        if (err) return `Block ${b.code} cannot go there: ${err.charAt(0).toLowerCase()}${err.slice(1)}`;
      }
      const byId = new Map(moved.map((b) => [b.id, b]));
      set({ blocks: get().blocks.map((b) => byId.get(b.id) ?? b) });
      for (const b of moved) put('blocks', b);
      touchWarehouse(w.id, (x) => x);
      return null;
    },

    deleteBlock(id) {
      const b = get().blocks.find((x) => x.id === id);
      if (!b) return;
      dropInventory((r) => r.blockId === id);
      set({ blocks: get().blocks.filter((x) => x.id !== id) });
      del('blocks', id);
      touchWarehouse(b.warehouseId, (w) => w);
    },

    setBlockOutgoing(id, outgoing) {
      const b = get().blocks.find((x) => x.id === id);
      if (!b || !!b.outgoing === outgoing) return;
      const next = { ...b };
      if (outgoing) next.outgoing = true;
      else delete next.outgoing;
      writeBlock(next);
    },

    addFloor(blockId) {
      const b = get().blocks.find((x) => x.id === blockId);
      if (!b) return;
      const level = Math.max(0, ...b.floors.map((f) => f.level)) + 1;
      writeBlock({ ...b, floors: [...b.floors, { id: newId(), level, name: `Floor ${level}` }] });
    },

    removeFloor(blockId, floorId) {
      const b = get().blocks.find((x) => x.id === blockId);
      if (!b) return;
      dropInventory((r) => r.blockId === blockId && r.floorId === floorId);
      writeBlock({ ...b, floors: b.floors.filter((f) => f.id !== floorId) });
    },

    renameFloor(blockId, floorId, name) {
      const b = get().blocks.find((x) => x.id === blockId);
      if (!b) return;
      writeBlock({ ...b, floors: b.floors.map((f) => (f.id === floorId ? { ...f, name: name.trim() || `Floor ${f.level}` } : f)) });
    },

    importProducts(items) {
      const known = new Set(get().products.map((p) => norm(p.sku)));
      const added: Product[] = [];
      let existing = 0;
      let invalid = 0;
      for (const it of items) {
        const sku = String(it.sku ?? '').trim();
        const name = String(it.name ?? '').trim().replace(/\s+/g, ' ');
        if (!sku || !name) {
          invalid++;
          continue;
        }
        if (known.has(norm(sku))) {
          existing++;
          continue;
        }
        known.add(norm(sku));
        added.push({ id: newId(), sku, name, barcode: String(it.barcode ?? '').trim(), category: String(it.category ?? '').trim() });
      }
      if (added.length) {
        set({ products: [...get().products, ...added] });
        for (const p of added) put('products', p);
      }
      return { added: added.length, existing, invalid };
    },

    saveProduct(input) {
      const sku = input.sku.trim();
      const name = input.name.trim();
      if (!sku) return { error: 'SKU is required.' };
      if (!name) return { error: 'Product name is required.' };
      const dup = get().products.find((p) => p.id !== input.id && norm(p.sku) === norm(sku));
      if (dup) return { error: `SKU ${sku} already belongs to "${dup.name}".` };
      const packSize = input.packSize ?? 1;
      if (!Number.isInteger(packSize) || packSize < 1 || packSize > MAX_PACK_SIZE) {
        return { error: `Units per pack must be a whole number from 1 to ${MAX_PACK_SIZE}.` };
      }
      const product: Product = {
        id: input.id ?? newId(),
        sku,
        barcode: input.barcode.trim(),
        name,
        category: input.category.trim(),
        // kept when given, even 1: a product with no value yet is asked for it when stock is assigned
        ...(input.packSize !== undefined ? { packSize } : {}),
      };
      const exists = get().products.some((p) => p.id === product.id);
      set({ products: exists ? get().products.map((p) => (p.id === product.id ? product : p)) : [...get().products, product] });
      put('products', product);
      return { product };
    },

    deleteProduct(id) {
      dropInventory((r) => r.productId === id);
      set({ products: get().products.filter((p) => p.id !== id) });
      del('products', id);
    },

    assignStock(productId, blockId, floorId, quantity) {
      if (!Number.isInteger(quantity) || quantity < 0) return 'Quantity must be a whole number ≥ 0.';
      const block = get().blocks.find((b) => b.id === blockId);
      if (!block || !block.floors.some((f) => f.id === floorId)) return 'Choose a valid block and floor.';
      if (!get().products.some((p) => p.id === productId)) return 'Choose a product.';
      const existing = get().inventory.find((r) => r.productId === productId && r.blockId === blockId && r.floorId === floorId);
      const record: InventoryRecord = existing
        ? { ...existing, quantity: existing.quantity + quantity }
        : { id: newId(), productId, warehouseId: block.warehouseId, blockId, floorId, quantity };
      set({ inventory: existing ? get().inventory.map((r) => (r.id === record.id ? record : r)) : [...get().inventory, record] });
      put('inventory', record);
      return null;
    },

    setStockQuantity(inventoryId, quantity) {
      if (!Number.isInteger(quantity) || quantity < 0) return 'Quantity must be a whole number ≥ 0.';
      const r = get().inventory.find((x) => x.id === inventoryId);
      if (!r) return 'Record not found.';
      const next = { ...r, quantity };
      set({ inventory: get().inventory.map((x) => (x.id === inventoryId ? next : x)) });
      put('inventory', next);
      return null;
    },

    removeStock(inventoryId) {
      dropInventory((r) => r.id === inventoryId);
    },

    savePickList(list) {
      set({ pickLists: [...get().pickLists.filter((l) => l.id !== list.id), list] });
      put('pickLists', list);
    },

    deletePickList(id) {
      set({ pickLists: get().pickLists.filter((l) => l.id !== id) });
      del('pickLists', id);
    },

    startSession(pickList, route) {
      const itemStatus: PickSession['itemStatus'] = {};
      route.stops.forEach((s) => s.picks.forEach((p) => (itemStatus[p.lineId] = 'pending')));
      const now = Date.now();
      const session: PickSession = {
        id: newId(),
        warehouseId: pickList.warehouseId,
        pickListId: pickList.id,
        name: pickList.name,
        route,
        itemStatus,
        currentStop: 0,
        status: 'active',
        createdAt: now,
        updatedAt: now,
      };
      set({ sessions: [...get().sessions, session] });
      put('sessions', session);
      return session.id;
    },

    updateSession(id, patch) {
      const s = get().sessions.find((x) => x.id === id);
      if (!s) return;
      const next = { ...s, ...patch, updatedAt: Date.now() };
      set({ sessions: get().sessions.map((x) => (x.id === id ? next : x)) });
      put('sessions', next);
    },

    deleteSession(id) {
      set({ sessions: get().sessions.filter((s) => s.id !== id) });
      del('sessions', id);
    },

    noteEmployee(person) {
      const name = person.name.replace(/\s+/g, ' ').trim();
      if (!name) return;
      const list = get().settings.employees ?? [];
      const next = mergeEmployees(list, { ...(person.code ? { code: person.code } : {}), name });
      if (next !== list) get().updateSettings({ employees: next });
    },

    confirmDispatch(input) {
      const lines = input.lines.filter((l) => Number.isInteger(l.quantity) && l.quantity > 0);
      if (!lines.length) return { error: 'The document has no quantities to dispatch.' };
      const locations = outgoingLocations(get().blocks, input.warehouseId);
      if (!locations.length) return { error: 'Mark at least one block as outgoing on the Map first.' };
      const planned = planDispatch(lines, locations, get().inventory);
      for (const l of planned) for (const m of l.moves) changeStock(l.productId!, m.blockId, m.floorId, -m.quantity);
      if (input.person) get().noteEmployee(input.person);
      return { movement: addMovement({ ...input, kind: 'dispatch', lines: planned }) };
    },

    confirmReturn(input) {
      const name = input.person.name.replace(/\s+/g, ' ').trim();
      if (!name) return { error: input.kind === 'return' ? 'Choose the employee.' : 'Type the sales representative’s name.' };
      const lines = input.lines.filter((l) => l.quantity > 0);
      if (!lines.length) return { error: 'Enter a quantity for at least one product.' };
      if (lines.some((l) => !Number.isInteger(l.quantity))) return { error: 'Quantities must be whole numbers.' };
      const products = new Map(get().products.map((p) => [p.id, p]));
      for (const l of lines) {
        const b = get().blocks.find((x) => x.id === l.blockId);
        if (!b?.outgoing || !b.floors.some((f) => f.id === l.floorId)) return { error: 'Choose an outgoing block and floor for every product.' };
        if (!products.has(l.productId)) return { error: 'A product is no longer in the catalog.' };
      }
      // one line per product; the same product to two places keeps two moves
      const byProduct = new Map<string, Movement['lines'][number]>();
      for (const l of lines) {
        changeStock(l.productId, l.blockId, l.floorId, l.quantity);
        const p = products.get(l.productId)!;
        const line = byProduct.get(l.productId) ?? { barcode: p.barcode || p.sku, name: p.name, productId: p.id, quantity: 0, moves: [], short: 0 };
        line.quantity += l.quantity;
        line.moves.push({ blockId: l.blockId, floorId: l.floorId, quantity: l.quantity });
        byProduct.set(l.productId, line);
      }
      const person = { ...(input.person.code ? { code: input.person.code } : {}), name };
      return { movement: addMovement({ kind: input.kind, warehouseId: input.warehouseId, person, lines: [...byProduct.values()] }) };
    },

    undoMovement(id) {
      const m = get().movements.find((x) => x.id === id);
      if (!m) return 'Record not found.';
      if (m.undoneAt) return 'Already undone.';
      const sign = m.kind === 'dispatch' ? 1 : -1;
      for (const l of m.lines) if (l.productId) for (const mv of l.moves) changeStock(l.productId, mv.blockId, mv.floorId, sign * mv.quantity);
      const next = { ...m, undoneAt: Date.now() };
      set({ movements: get().movements.map((x) => (x.id === id ? next : x)) });
      put('movements', next);
      return null;
    },

    exportSnapshot() {
      const { warehouses, blocks, products, inventory, pickLists, sessions, settings, movements } = get();
      return { warehouses, blocks, products, inventory, pickLists, sessions, settings, movements };
    },

    async importSnapshot(s) {
      await flush();
      await replaceAll(s);
      await get().init();
    },

    async clearAll() {
      await flush();
      await replaceAll({ warehouses: [], blocks: [], products: [], inventory: [], pickLists: [], sessions: [], settings: DEFAULT_SETTINGS, movements: [] });
      await get().init();
    },
  };
});

function clampGrid(n: number) {
  return Math.max(4, Math.min(MAX_GRID, Math.round(n) || 4));
}

/* ---------------------------- selectors ----------------------------- */

export function useActiveWarehouse(): Warehouse | null {
  return useStore((s) => s.warehouses.find((w) => w.id === s.settings.activeWarehouseId) ?? null);
}
