import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const fixture = (name: string) => new URL(`../fixtures/pick-order/${name}`, import.meta.url).pathname;
const rows = (page: Page) => page.getByTestId('po-list').locator('li[data-b]');
const nameAt = (page: Page, i: number) => rows(page).nth(i).locator('div.font-medium').innerText();

test('pick order: reorder the list, then sort an ERP PDF and an Excel file into it', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  await page.goto('/#/order');
  await expect(page.getByRole('heading', { name: 'Pick Order' })).toBeVisible();
  await expect(rows(page)).toHaveCount(96);
  const first = await nameAt(page, 0);
  const second = await nameAt(page, 1);

  // Number menu: move the first product to position 5, then undo
  await page.getByRole('button', { name: /^Position 1: / }).click();
  const dlg = page.getByTestId('po-item-dialog');
  await dlg.getByLabel('New position').fill('5');
  await dlg.getByRole('button', { name: 'Move', exact: true }).click();
  await expect(dlg).toBeHidden();
  expect(await nameAt(page, 4)).toBe(first);
  expect(await nameAt(page, 0)).toBe(second);
  await page.getByRole('button', { name: 'Undo' }).click();
  expect(await nameAt(page, 0)).toBe(first);

  // Drag the second product above the first by its handle
  const h2 = (await rows(page).nth(1).locator('[data-handle]').boundingBox())!;
  const h1 = (await rows(page).nth(0).locator('[data-handle]').boundingBox())!;
  await page.mouse.move(h2.x + h2.width / 2, h2.y + h2.height / 2);
  await page.mouse.down();
  for (let k = 1; k <= 10; k++) await page.mouse.move(h2.x + h2.width / 2, h2.y + h2.height / 2 - ((h2.y - h1.y + 12) * k) / 10);
  await page.mouse.up();
  await expect.poll(() => nameAt(page, 0)).toBe(second);
  await expect(rows(page)).toHaveCount(96);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => nameAt(page, 0)).toBe(first);

  // Category menu: rename a category
  await page.getByRole('button', { name: 'Category L. Actions' }).click();
  const gd = page.getByTestId('po-group-dialog');
  await gd.getByLabel('Category name').fill('Juice 1.5L');
  await gd.getByRole('button', { name: 'Save name' }).click();
  await expect(page.getByRole('button', { name: 'Category Juice 1.5L. Actions' })).toBeVisible();

  // Search filters by name, barcode or category
  await page.getByLabel('Search the order list').fill('juice 1.5l');
  await expect(rows(page)).toHaveCount(14);
  await page.getByLabel('Search the order list').fill('');

  // The order is saved: it survives a reload
  await page.reload();
  await expect(page.getByRole('button', { name: 'Category Juice 1.5L. Actions' })).toBeVisible();

  // Sort the ERP PDF
  await page.getByRole('tab', { name: /Sort a document/ }).click();
  await page.getByTestId('po-file-input').setInputFiles(fixture('111-movement.pdf'));
  const preview = page.getByTestId('po-preview');
  await expect(preview.locator('li li')).toHaveCount(42, { timeout: 30_000 });
  await expect(page.getByText('42 rows sorted into the pick order')).toBeVisible();

  const [pdf] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download PDF' }).click()]);
  expect(pdf.suggestedFilename()).toBe('111-movement_дараалал.pdf');
  const pdfBytes = readFileSync((await pdf.path())!);
  expect(pdfBytes.subarray(0, 4).toString()).toBe('%PDF');
  expect(pdfBytes.toString('latin1').match(/\/Type\s*\/Page[^s]/g)).toHaveLength(1); // one A4 page

  const [xlsx] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download Excel' }).click()]);
  expect(xlsx.suggestedFilename()).toBe('111-movement_дараалал.xlsx');
  expect(readFileSync((await xlsx.path())!).subarray(0, 2).toString()).toBe('PK');

  // Sort an Excel movement file
  await page.getByTestId('po-file-input').setInputFiles(fixture('sample-movement.xlsx'));
  await expect(page.getByText(/rows sorted into the pick order/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'sample-movement.xlsx' })).toBeVisible();

  expect(errors).toEqual([]);
});
