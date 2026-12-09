import { describe, expect, it } from 'vitest';
import { formatPacks, packSizeOf, packTotal, splitPacks } from './packs';

describe('packs', () => {
  it('computes totals from packs and loose units', () => {
    expect(packTotal(100, 0, 12)).toBe(1200);
    expect(packTotal(56, 6, 12)).toBe(678);
    expect(packTotal(5, 7, 1)).toBe(7);
  });
  it('splits a quantity back into packs', () => {
    expect(splitPacks(678, 12)).toEqual({ packs: 56, loose: 6 });
    expect(splitPacks(1200, 12)).toEqual({ packs: 100, loose: 0 });
    expect(splitPacks(9, 1)).toEqual({ packs: 0, loose: 9 });
  });
  it('formats and normalises pack sizes', () => {
    expect(formatPacks(678, 12)).toBe('56 pk + 6');
    expect(formatPacks(24, 12)).toBe('2 pk');
    expect(formatPacks(5, 12)).toBe('5 pcs');
    expect(formatPacks(5, 1)).toBe('');
    expect(packSizeOf({})).toBe(1);
    expect(packSizeOf({ packSize: 0 })).toBe(1);
    expect(packSizeOf({ packSize: 12 })).toBe(12);
  });
});
