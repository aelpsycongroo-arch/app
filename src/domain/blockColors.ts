// Block colours on the map: blocks that hold the same product get the same colour, so a product
// kept in several places is easy to find. Blocks linked through any shared product form one group.
import type { Block, InventoryRecord } from './types';

export interface BlockColor {
  fill: string;
  stroke: string;
  text: string;
}

/** Soft fills with strong outlines; violet (selection), amber (outgoing) and green (route) are left out. */
export const BLOCK_PALETTE: BlockColor[] = [
  { fill: '#e0f2fe', stroke: '#0284c7', text: '#0c4a6e' },
  { fill: '#ffe4e6', stroke: '#e11d48', text: '#881337' },
  { fill: '#ccfbf1', stroke: '#0d9488', text: '#134e4a' },
  { fill: '#ffedd5', stroke: '#ea580c', text: '#7c2d12' },
  { fill: '#dbeafe', stroke: '#2563eb', text: '#1e3a8a' },
  { fill: '#fce7f3', stroke: '#db2777', text: '#831843' },
  { fill: '#ecfccb', stroke: '#65a30d', text: '#365314' },
  { fill: '#cffafe', stroke: '#0891b2', text: '#164e63' },
  { fill: '#fae8ff', stroke: '#c026d3', text: '#701a75' },
  { fill: '#e2e8f0', stroke: '#475569', text: '#1e293b' },
  { fill: '#e0e7ff', stroke: '#4f46e5', text: '#312e81' },
  { fill: '#fef9c3', stroke: '#a16207', text: '#713f12' },
];

const byCode = (a: Block, b: Block) => a.code.localeCompare(b.code, undefined, { numeric: true });

/**
 * Colour group of every block that holds stock: blocks sharing a product (directly or through
 * other blocks) get the same colour. Groups are numbered by their first block code, so colours
 * stay put while stock changes elsewhere.
 */
export function blockColorGroups(blocks: Block[], inventory: InventoryRecord[]): Map<string, number> {
  const ids = new Set(blocks.map((b) => b.id));
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r)!;
    let c = x;
    while (c !== r) {
      const n = parent.get(c)!;
      parent.set(c, r);
      c = n;
    }
    return r;
  };
  const firstBlockOf = new Map<string, string>();
  for (const r of inventory) {
    if (r.quantity <= 0 || !ids.has(r.blockId)) continue;
    if (!parent.has(r.blockId)) parent.set(r.blockId, r.blockId);
    const first = firstBlockOf.get(r.productId);
    if (!first) firstBlockOf.set(r.productId, r.blockId);
    else {
      const a = find(first);
      const b = find(r.blockId);
      if (a !== b) parent.set(b, a);
    }
  }
  const groupOf = new Map<string, number>();
  const groups = new Map<string, number>();
  for (const b of [...blocks].sort(byCode)) {
    if (!parent.has(b.id)) continue;
    const root = find(b.id);
    if (!groups.has(root)) groups.set(root, groups.size);
    groupOf.set(b.id, groups.get(root)!);
  }
  return groupOf;
}

/** Colour of every stocked block. */
export function blockColors(blocks: Block[], inventory: InventoryRecord[]): Map<string, BlockColor> {
  const out = new Map<string, BlockColor>();
  for (const [id, g] of blockColorGroups(blocks, inventory)) out.set(id, BLOCK_PALETTE[g % BLOCK_PALETTE.length]);
  return out;
}
