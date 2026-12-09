import { describe, expect, it } from 'vitest';
import type { Product } from '../domain/types';
import { searchProducts } from './ProductPicker';

const p = (sku: string, name: string, barcode = ''): Product => ({ id: sku, sku, name, barcode, category: '' });
const products = [
  p('8809260947153', 'Cheese Ball 42g'),
  p('8809260947375', 'Cheese Ball 225g'),
  p('8809054401328', 'Yopokki snack Cheese spicy 50g'),
  p('8809260947665', 'Takoyaki Ball 42g'),
  p('4', 'THE JUSTICE SUPER HERO METAL CAR 1122'),
  p('8801382144434', "Nature's Dr.Aloe 8% PET 1.5l×12"),
];
const skus = (q: string) => searchProducts(products, q).results.map((x) => x.sku);

describe('searchProducts', () => {
  it('shows nothing until 2 characters are typed', () => {
    expect(searchProducts(products, '').results).toEqual([]);
    expect(searchProducts(products, 'c').tooShort).toBe(true);
    expect(skus('ch')).toHaveLength(3);
  });
  it('matches anywhere in the name, not only at the start', () => {
    expect(skus('cheese')).toEqual(['8809260947153', '8809260947375', '8809054401328']);
    expect(skus('aloe')).toEqual(['8801382144434']);
  });
  it('matches SKU and name words together', () => {
    expect(skus('ball 42')).toEqual(['8809260947153', '8809260947665']);
    expect(skus('947153 cheese')).toEqual(['8809260947153']);
    expect(skus('8809260')).toHaveLength(3);
  });
  it('finds an exact short SKU even below the minimum length', () => {
    expect(skus('4')).toEqual(['4']);
  });
});
