import { devices, expect, test } from '@playwright/test';

test.use({ ...devices['Pixel 7'] });

test('phone layout: bottom navigation, block sheet, picking and confirm dialogs', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('dialog', () => errors.push('native dialog shown'));

  await page.goto('/');
  await page.getByRole('button', { name: 'Load sample warehouse' }).click();
  const bottomNav = page.getByRole('navigation', { name: 'Main' });
  await expect(bottomNav).toBeVisible();

  // Tapping a block opens the bottom sheet editor.
  await page.getByTestId('block-A').tap();
  await expect(page.getByTestId('block-panel')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Assign product' })).toBeVisible();
  await page.getByRole('button', { name: /Position & size/ }).click();
  await expect(page.getByLabel('Block column')).toBeVisible();
  // One tap on a search result picks it, and the search box keeps the focus until then
  await page.getByRole('button', { name: 'Assign product' }).tap();
  const search = page.getByLabel('Product', { exact: true });
  await search.fill('snack');
  await page.getByRole('listbox', { name: 'Matching products' }).locator('button').first().tap();
  await expect(page.getByTestId('picked-product')).toBeVisible();
  await expect(page.getByTestId('assign-form').locator('input:focus')).toHaveCount(1);
  await page.getByTestId('assign-form').getByRole('button', { name: 'Cancel' }).tap();
  await page.getByRole('button', { name: 'Close panel' }).click();
  await expect(page.getByTestId('block-panel')).toHaveCount(0);

  // Import the sample list through the bottom navigation.
  await bottomNav.getByRole('button', { name: 'Import Picking List' }).click();
  await page.getByRole('button', { name: 'Use sample picking list' }).click();
  await page.getByRole('button', { name: /Auto-choose locations/ }).click();
  await page.getByRole('button', { name: 'Exclude all unresolved rows' }).click();
  await page.getByRole('button', { name: 'Create picking list & plan route' }).click();
  await expect(page.getByTestId('stop-list')).toContainText('BLOCK A');

  // Worker mode hides the app navigation and shows its own action bar.
  await page.getByTestId('start-picking').click();
  await expect(page.getByTestId('current-stop')).toContainText('STOP 1');
  await expect(bottomNav).toBeHidden();
  await expect(page.getByTestId('complete-block')).toBeInViewport();
  await page.getByRole('button', { name: 'Collected SN001' }).click();
  await expect(page.getByTestId('progress-text')).toContainText('1/');
  await page.getByRole('tab', { name: 'Live map' }).click();
  await expect(page.getByTestId('blueprint')).toBeVisible();
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(bottomNav).toBeVisible();

  // Discarding asks in an in-app dialog; Cancel keeps the session.
  await page.getByRole('button', { name: 'Discard' }).click();
  const dialog = page.getByTestId('confirm-dialog');
  await expect(dialog).toContainText('Discard this picking session?');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('button', { name: 'Resume' })).toBeVisible();
  await page.getByRole('button', { name: 'Discard' }).click();
  await dialog.getByRole('button', { name: 'Discard session' }).click();
  await expect(page.getByRole('button', { name: 'Resume' })).toHaveCount(0);

  // Products are cards on phones; deleting one confirms first.
  await bottomNav.getByRole('button', { name: 'Products' }).click();
  await expect(page.getByTestId('product-row-TE001')).toBeVisible();
  await page.getByRole('button', { name: 'Delete TE001' }).click();
  await dialog.getByRole('button', { name: 'Delete product' }).click();
  await expect(page.getByTestId('product-row-TE001')).toHaveCount(0);

  expect(errors).toEqual([]);
});
