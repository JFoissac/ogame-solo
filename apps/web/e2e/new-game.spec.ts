import { expect, test } from '@playwright/test';
import { newGame } from './helpers.ts';

test('nouvelle partie, construction, reload : la file survit', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await newGame(page);

  await page.getByRole('button', { name: 'Ressources' }).click();
  await expect(page.getByRole('heading', { name: 'Ressources' })).toBeVisible();

  const card = page.locator('article.card').filter({ hasText: 'Mine de métal' });
  await card.getByRole('button', { name: /Améliorer Mine de métal/ }).click();
  await expect(page.locator('.queue-line').filter({ hasText: 'Mine de métal' }).first()).toBeVisible();

  await page.waitForTimeout(2500);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Ressources', exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.queue-line').filter({ hasText: 'Mine de métal' }).first()).toBeVisible();
  expect(errors).toEqual([]);
});
