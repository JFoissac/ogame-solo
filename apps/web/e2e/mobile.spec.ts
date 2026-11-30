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
] as const;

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
