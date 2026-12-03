import { expect, test } from '@playwright/test';
import { grantFullUnlocks, newGame } from './helpers.ts';

const ROUTES = [
  ['today', 'Tableau de bord'],
  ['empire', 'Empire'],
  ['buildings', 'Bâtiments'],
  ['research', 'Recherche'],
  ['shipyard', 'Chantier'],
  ['fleet', 'Flotte'],
  ['galaxy', 'Galaxie'],
  ['moon', 'Lune'],
  ['reports', 'Rapports'],
  ['diplomacy', 'Diplomatie'],
  ['settings', 'Réglages'],
  ['help', 'Aide & Glossaire'],
] as const;

test('mobile 390 px : navigation sur une ligne, sélecteur de planète et cartes Galaxie', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await newGame(page);
  await grantFullUnlocks(page);

  const navBox = await page.locator('nav').boundingBox();
  expect(navBox?.height ?? 999).toBeLessThanOrEqual(64);
  await expect(page.locator('.topbar__planet select')).toBeVisible();

  await page.locator('nav').getByRole('button', { name: /^Galaxie/ }).click();
  await page.getByRole('button', { name: 'Liste 2D' }).click();
  const row = page
    .locator('.galaxy-table tbody tr')
    .filter({ has: page.getByRole('button', { name: 'Cibler' }) })
    .first();  await expect(row).toBeVisible();
  expect(await row.evaluate((element) => getComputedStyle(element).display)).toBe('block');
  await expect(row.getByRole('button', { name: 'Cibler' })).toBeVisible();
});

test('mobile 390 px : les onze écrans ne débordent pas horizontalement', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await newGame(page);
  await grantFullUnlocks(page);
  for (const [route, heading] of ROUTES) {
    await page.goto(`/#/${route}`);
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow, `débordement sur ${route}`).toEqual({
      scrollWidth: overflow.innerWidth,
      innerWidth: overflow.innerWidth,
    });
  }
});
