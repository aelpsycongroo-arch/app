import type { Product } from './types';

export const MAX_PACK_SIZE = 100000;

/** Units per pack of a product; 1 when it is not packed. */
export function packSizeOf(p: Pick<Product, 'packSize'> | undefined | null): number {
  const n = p?.packSize;
  return n && Number.isInteger(n) && n > 1 ? n : 1;
}

/** Split a unit quantity into whole packs plus loose units. */
export function splitPacks(quantity: number, packSize: number): { packs: number; loose: number } {
  if (packSize <= 1) return { packs: 0, loose: quantity };
  return { packs: Math.floor(quantity / packSize), loose: quantity % packSize };
}

/** Total units of `packs` packs of `packSize` plus `loose` single units. */
export function packTotal(packs: number, loose: number, packSize: number): number {
  return (packSize > 1 ? packs * packSize : 0) + loose;
}

/** "56 pk + 6" (or "56 pk"); empty for products that are not packed. */
export function formatPacks(quantity: number, packSize: number): string {
  if (packSize <= 1) return '';
  const { packs, loose } = splitPacks(quantity, packSize);
  if (!packs) return `${loose} pcs`;
  return loose ? `${packs} pk + ${loose}` : `${packs} pk`;
}
