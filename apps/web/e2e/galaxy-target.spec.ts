import { expect, test } from '@playwright/test';
import { grantFullUnlocks, newGame } from './helpers.ts';

test('Galaxie → Cibler ouvre la Flotte avec la cible pré-sélectionnée', async ({ page }) => {
  await newGame(page);
  await grantFullUnlocks(page);
  await page.locator('nav').getByRole('button', { name: /^Galaxie/ }).click();
  await page.getByRole('button', { name: 'Liste 2D' }).click();
  await page.getByRole('button', { name: 'Cibler' }).first().click();
  await expect(page.getByRole('heading', { name: 'Flotte', exact: true })).toBeVisible();
  expect(await page.evaluate(() => location.hash)).toMatch(/^#\/fleet\?target=\d+$/);
  await expect(page.locator('select#fleet-target')).not.toHaveValue('');
});
