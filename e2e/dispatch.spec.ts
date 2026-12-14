import { expect, test, type Page } from '@playwright/test';

const fixture = (name: string) => new URL(`../fixtures/pick-order/${name}`, import.meta.url).pathname;

// Two products of the 111 document: 68 and 32 pieces on it
const NANJIE_BEEF = '6904417011946';
const NANJIE_CHICKEN = '6904417011977';

const backup = {
  format: 'warehouse-blueprint',
  version: 1,
  warehouses: [{ id: 'w', name: 'Main', width: 12, height: 8, cells: {}, points: [], createdAt: 1, updatedAt: 1 }],
  blocks: [
    {
      id: 'ba',
      warehouseId: 'w',
      code: 'A',
      x: 1,
      y: 1,
      w: 3,
      h: 2,
      floors: [
        { id: 'a1', level: 1, name: 'Floor 1' },
        { id: 'a2', level: 2, name: 'Floor 2' },
      ],
    },
    { id: 'bb', warehouseId: 'w', code: 'B', x: 6, y: 1, w: 3, h: 2, floors: [{ id: 'b1', level: 1, name: 'Floor 1' }] },
  ],
  products: [
    { id: 'p1', sku: 'NJ-BEEF', barcode: NANJIE_BEEF, name: 'Nanjie beef 148g', category: 'Soup' },
    { id: 'p2', sku: 'NJ-CHICKEN', barcode: NANJIE_CHICKEN, name: 'Nanjie chicken 148g', category: 'Soup' },
  ],
  inventory: [
    { id: 'i1', productId: 'p1', warehouseId: 'w', blockId: 'ba', floorId: 'a1', quantity: 50 },
    { id: 'i2', productId: 'p2', warehouseId: 'w', blockId: 'ba', floorId: 'a2', quantity: 10 },
    { id: 'i3', productId: 'p1', warehouseId: 'w', blockId: 'bb', floorId: 'b1', quantity: 100 },
  ],
  pickLists: [],
  sessions: [],
  settings: { id: 'settings', activeWarehouseId: 'w', cellSizeMeters: 1, aisleOnly: false },
};

const confirmDialog = (page: Page, name: string) => page.getByRole('alertdialog').getByRole('button', { name, exact: true }).click();

async function blockUnits(page: Page, code: string) {
  await page.goto('/#/map');
  await page.getByTestId(`block-${code}`).click();
  const panel = page.getByTestId('block-panel');
  return panel.getByText('Units', { exact: true }).locator('xpath=preceding-sibling::div[1]');
}

test('outgoing block: dispatch a document, take returns back, and keep the day report', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  await page.goto('/#/settings');
  await page.locator('input[type=file][accept*="json"]').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
  await confirmDialog(page, 'Replace data');
  await expect(page.getByText('Backup restored.')).toBeVisible();

  // Mark block A as outgoing
  await page.goto('/#/map');
  await page.getByTestId('block-A').click();
  const toggle = page.getByTestId('outgoing-toggle');
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('block-A')).toHaveAttribute('data-outgoing', 'true');
  await expect(page.getByTestId('block-B')).not.toHaveAttribute('data-outgoing', 'true');

  // Returns: no employees until a document names one
  await page.goto('/#/order');
  await page.getByRole('tab', { name: /Returns/ }).click();
  await expect(page.getByText('No employees yet')).toBeVisible();

  // Upload the ERP PDF: the employee is read from it, then confirm the dispatch
  await page.getByRole('tab', { name: /Sort a document/ }).click();
  await page.getByTestId('po-file-input').setInputFiles(fixture('111-movement.pdf'));
  const card = page.getByTestId('dispatch-card');
  await expect(card.getByTestId('dispatch-person')).toHaveText('1020 · Энхбат');
  await card.getByText('Where each product is taken from').click();
  await expect(card.getByTestId('dispatch-lines').getByText('A-F1 × 50')).toBeVisible();
  await card.getByRole('button', { name: 'Confirm dispatch' }).click();
  await confirmDialog(page, 'Confirm dispatch');
  await expect(card.getByText('Dispatched', { exact: true })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Confirm dispatch' })).toHaveCount(0);

  // Distributor return: the employee is chosen from the list, loaded goods are offered
  await page.getByRole('tab', { name: /Returns/ }).click();
  await page.getByLabel('Distribution employee').selectOption({ label: '1020 · Энхбат' });
  await expect(page.getByTestId('return-line')).toHaveCount(2);
  await page.getByLabel('Returned quantity of Nanjie beef 148g').fill('5');
  await page.getByLabel('Returned quantity of Nanjie beef 148g').blur();
  await expect(page.getByLabel('Put Nanjie beef 148g on')).toHaveValue('ba|a1');
  await page.getByRole('button', { name: 'Confirm return' }).click();
  await confirmDialog(page, 'Confirm return');
  await expect(page.getByText(/Return recorded: 5 units/)).toBeVisible();

  // Sales representative return: the name is typed
  await page.getByRole('tab', { name: 'Sales rep return' }).click();
  await page.getByLabel('Sales representative').fill('Бат');
  await page.getByRole('button', { name: 'Add a product' }).click();
  await page.getByLabel('Returned product').fill(NANJIE_CHICKEN);
  await page.getByRole('listbox', { name: 'Matching products' }).locator('button').first().click();
  await page.getByRole('button', { name: 'Confirm return' }).click();
  await confirmDialog(page, 'Confirm return');
  await expect(page.getByText(/Return recorded: 1 unit /)).toBeVisible();

  // Day report
  await page.getByRole('tab', { name: /Day report/ }).click();
  await expect(page.getByTestId('day-returned')).toHaveText('6');
  const people = page.getByTestId('day-people');
  await expect(people.getByText('1020 · Энхбат')).toBeVisible();
  await expect(people.getByText('Бат', { exact: true })).toBeVisible();
  await expect(page.getByTestId('day-records').locator('li')).toHaveCount(3);

  // Outgoing block A: 50 + 10 taken, 5 + 1 returned
  await expect(await blockUnits(page, 'A')).toHaveText('6');
  await expect(await blockUnits(page, 'B')).toHaveText('100');

  // Undo the dispatch: the 60 units go back to A; the report survives a reload
  await page.goto('/#/order');
  await page.getByRole('tab', { name: /Day report/ }).click();
  await page.getByTestId('day-records').locator('li').first().getByRole('button', { name: 'Undo' }).click();
  await confirmDialog(page, 'Undo');
  await page.reload();
  await page.getByRole('tab', { name: /Day report/ }).click();
  await expect(page.getByTestId('day-records').getByText('undone')).toBeVisible();
  await expect(page.getByTestId('day-dispatched')).toHaveText('0');
  await expect(await blockUnits(page, 'A')).toHaveText('66');

  expect(errors).toEqual([]);
});
