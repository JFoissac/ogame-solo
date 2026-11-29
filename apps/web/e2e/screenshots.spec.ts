import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { grantFullUnlocks, newGame } from './helpers.ts';

const label = process.env.SCREENSHOTS;
const ROUTES = [
  ['welcome', null],
  ['today', 'today'],
  ['empire', 'empire'],
  ['buildings', 'buildings'],
  ['research', 'research'],
  ['shipyard', 'shipyard'],
  ['fleet', 'fleet'],
  ['reports', 'reports'],
  ['galaxy', 'galaxy'],
  ['moon', 'moon'],
  ['diplomacy', 'diplomacy'],
  ['settings', 'settings'],
] as const;

test.skip(label === undefined || label.length === 0, 'SCREENSHOTS non défini');

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`captures UX ${label} en ${viewport.width}px`, async ({ page }) => {
    const dir = resolve(process.cwd(), 'out/preuves-ux', label ?? 'test');
    mkdirSync(dir, { recursive: true });
    await page.setViewportSize(viewport);
    await page.goto('/');
    await page.waitForTimeout(500);
    await page.screenshot({ path: resolve(dir, `accueil-${viewport.width}.png`), fullPage: true });
    await newGame(page);
    await grantFullUnlocks(page);
    for (const [name, route] of ROUTES) {
      if (route === null) continue;
      await page.goto(`/#/${route}`);
      await expect(page.locator('h1').first()).toBeVisible();
      await page.screenshot({ path: resolve(dir, `${name}-${viewport.width}.png`), fullPage: true });
    }
  });
}
