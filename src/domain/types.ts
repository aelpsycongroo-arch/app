import type { PoLayout } from './pickOrder/model';

/** Painted cell kinds. Cells without an entry are open floor (walkable). */
export type CellKind = 'aisle' | 'wall';

export interface GridPoint {
  x: number;
  y: number;
}

export type AccessPointKind = 'entrance' | 'exit';

export interface AccessPoint extends GridPoint {
  id: string;
  kind: AccessPointKind;
  label: string;
}

export interface Warehouse {
  id: string;
  name: string;
  width: number;
  height: number;
  /** Sparse map keyed by `${x},${y}`. */
  cells: Record<string, CellKind>;
  points: AccessPoint[];
  /** Number of floors a newly drawn block gets (default 3). */
  defaultFloors?: number;
  createdAt: number;
  updatedAt: number;
}

export interface Floor {
  id: string;
  /** Vertical position, 1 = ground level. Used in the location code (A-F1). */
  level: number;
  name: string;
}

export interface Block extends GridPoint {
  id: string;
  warehouseId: string;
  /** Human-facing identifier shown on the blueprint, e.g. "A" or "A01". */
  code: string;
  w: number;
  h: number;
  floors: Floor[];
  /** Outgoing (dispatch) block: confirmed documents take stock from here and returns go back here. */
  outgoing?: boolean;
}

export interface Product {
  id: string;
  sku: string;
  barcode: string;
  name: string;
  category: string;
  /** Units in one pack (inner pack / case). 1 = single units only; missing = not set yet (asked when stock is assigned). */
  packSize?: number;
}

/** Stock of one product at one exact storage location (block + floor). */
export interface InventoryRecord {
  id: string;
  productId: string;
  warehouseId: string;
  blockId: string;
  floorId: string;
  quantity: number;
}

export interface PickLine {
  id: string;
  productId: string;
  sku: string;
  productName: string;
  quantity: number;
  blockId: string;
  floorId: string;
}

export interface PickList {
  id: string;
  warehouseId: string;
  name: string;
  sourceFileName: string;
  createdAt: number;
  lines: PickLine[];
}

export interface StopPick {
  lineId: string;
  floorId: string;
  floorLevel: number;
  floorName: string;
  productId: string;
  sku: string;
  productName: string;
  quantity: number;
}

export interface RouteStop {
  blockId: string;
  blockCode: string;
  /** Walkable cell next to the block where the worker stands to pick. */
  accessCell: GridPoint;
  /** Walking path from the previous stop (or the start point) to accessCell. */
  path: GridPoint[];
  /** Walking distance of this leg in grid cells. */
  distance: number;
  /** Floor-level picking instructions, sorted by floor level. */
  picks: StopPick[];
}

export interface RoutePlan {
  start: GridPoint;
  end: GridPoint;
  stops: RouteStop[];
  finalLeg: { path: GridPoint[]; distance: number };
  /** Total walking distance in grid cells. */
  totalDistance: number;
  /** Blocks that have picks but cannot be reached from the start point. */
  unreachable: { blockId: string; blockCode: string; picks: StopPick[] }[];
  /** True when the end point cannot be reached from the last stop. */
  endUnreachable: boolean;
  /** Pick lines whose block or floor no longer exists in the layout. */
  invalidLines: PickLine[];
}

export type PickStatus = 'pending' | 'collected' | 'skipped';

export interface PickSession {
  id: string;
  warehouseId: string;
  pickListId: string;
  name: string;
  /** Route snapshot taken when the session started. */
  route: RoutePlan;
  itemStatus: Record<string, PickStatus>;
  currentStop: number;
  status: 'active' | 'completed';
  createdAt: number;
  updatedAt: number;
}

export interface Settings {
  id: 'settings';
  activeWarehouseId: string | null;
  /** Real-world size of one grid cell, used to display walking distance. */
  cellSizeMeters: number;
  /** When true, workers may only walk on painted aisle cells. */
  aisleOnly: boolean;
  /** Pick order: products in shelf (walking) order, with categories. Missing = the built-in seed list. */
  pickOrder?: { layout: PoLayout; updatedAt: number };
  /** Distribution employees, added only from the names in uploaded movement documents. */
  employees?: MovementPerson[];
}

/* ---------------------- dispatches and returns ---------------------- */

/**
 * dispatch: goods loaded for a distribution employee from a movement document.
 * return: goods a distribution employee brought back.
 * repReturn: goods a sales representative brought back (name typed by hand).
 */
export type MovementKind = 'dispatch' | 'return' | 'repReturn';

export interface MovementPerson {
  /** Employee code from the document, e.g. "1020". */
  code?: string;
  name: string;
}

/** Stock taken from (dispatch) or put on (returns) one location. */
export interface MovementMove {
  blockId: string;
  floorId: string;
  quantity: number;
}

export interface MovementLine {
  barcode: string;
  name: string;
  productId: string | null;
  /** Quantity on the document or entered for the return. */
  quantity: number;
  moves: MovementMove[];
  /** Units that could not be taken from the outgoing blocks (dispatch only). */
  short: number;
}

export interface Movement {
  id: string;
  kind: MovementKind;
  warehouseId: string;
  createdAt: number;
  /** Local calendar day, YYYY-MM-DD. */
  day: string;
  person: MovementPerson | null;
  fileName?: string;
  docNo?: string;
  docDate?: string;
  lines: MovementLine[];
  /** Set when the movement was undone; its stock changes were reversed. */
  undoneAt?: number;
}
