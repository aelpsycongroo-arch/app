import { describe, expect, it } from 'vitest';
import { blockColorGroups } from './blockColors';
import type { Block, InventoryRecord } from './types';

const block = (id: string, code: string): Block => ({ id, warehouseId: 'w', code, x: 0, y: 0, w: 1, h: 1, floors: [{ id: `${id}f`, level: 1, name: 'Floor 1' }] });
const rec = (blockId: string, productId: string, quantity = 5): InventoryRecord => ({ id: `${blockId}-${productId}`, productId, warehouseId: 'w', blockId, floorId: `${blockId}f`, quantity });

describe('block colours', () => {
  it('gives blocks that share a product the same colour, and others their own', () => {
    const blocks = [block('a', 'A'), block('b', 'B'), block('c', 'C'), block('d', 'D'), block('e', 'E')];
    const g = blockColorGroups(blocks, [rec('a', 'juice'), rec('c', 'juice'), rec('b', 'milk'), rec('d', 'tea'), rec('c', 'tea'), rec('e', 'soap', 0)]);
    // A–C share juice, C–D share tea: one group. B alone. E has no stock: no colour.
    expect(g.get('a')).toBe(0);
    expect(g.get('c')).toBe(0);
    expect(g.get('d')).toBe(0);
    expect(g.get('b')).toBe(1);
    expect(g.has('e')).toBe(false);
  });
});
