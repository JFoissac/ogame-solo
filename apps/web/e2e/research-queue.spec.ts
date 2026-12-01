import { expect, test } from '@playwright/test';
import { grantFullUnlocks, newGame } from './helpers.ts';

test('recherche : « Ajouter à la file » pendant une recherche active', async ({ page }) => {
  await newGame(page);
  await grantFullUnlocks(page);
  await page.locator('nav').getByRole('button', { name: /Recherche/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Recherche' })).toBeVisible();

  const card = page.locator('article.card').filter({ hasText: 'Technologie Énergie' }).first();
  await card.getByRole('button', { name: /Rechercher Technologie Énergie/ }).click();

  const addToQueue = card.getByRole('button', { name: 'Ajouter à la file' });
  await expect(addToQueue).toBeVisible();
  await addToQueue.click();

  const queue = page.locator('.context__section').filter({ hasText: 'File de recherche' });
  await expect(queue.getByText(/Technologie Énergie/)).toBeVisible();
  await expect(queue.getByText(/en attente/)).toBeVisible();
});
