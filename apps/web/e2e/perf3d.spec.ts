import { expect, test, type Page } from '@playwright/test';

// Mesure manuelle : MEASURE_3D=1 xvfb-run -a pnpm exec playwright test apps/web/e2e/perf3d.spec.ts
test.skip(process.env.MEASURE_3D !== '1', 'mesure fps manuelle (MEASURE_3D=1)');
import { grantFullUnlocks, injectCombat, newGame } from './helpers.ts';
import { makeCombatFixture } from './combatFixture.ts';

async function sampleFps(page: Page, getter: string, seconds: number): Promise<void> {
  const samples: number[] = [];
  for (let i = 0; i < seconds; i += 1) {
    const value = await page.evaluate((expr) => {
      const win = window as unknown as Record<string, { info(): { fps: number } } | undefined>;
      const key = expr.split('.')[0] ?? '';
      const viewer = win[key];
      return viewer === undefined ? null : viewer.info().fps;
    }, getter);
    if (value !== null) samples.push(value);
    await page.waitForTimeout(1000);
  }
  const avg = samples.reduce((a, b) => a + b, 0) / Math.max(1, samples.length);
  const min = samples.length === 0 ? 0 : Math.min(...samples);
  console.log(`FPS ${getter} echantillons=${samples.length} moyenne=${avg.toFixed(1)} pire=${min.toFixed(1)}`);
}

test('mesure fps carte 3D', async ({ page }) => {
  test.setTimeout(150_000);
  await newGame(page);
  await grantFullUnlocks(page);
  await page.locator('nav').getByRole('button', { name: /^Galaxie/ }).click();
  await page.getByRole('button', { name: 'Carte 3D' }).click();
  await expect(page.locator('[data-map-mode="3d"] canvas')).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(2000);
  await sampleFps(page, '__viewport3d.info', 60);
});

test('mesure fps combat 3D', async ({ page }) => {
  test.setTimeout(150_000);
  await newGame(page);
  await injectCombat(page, makeCombatFixture(9_001));
  await page.locator('nav').getByRole('button', { name: /^Rapports/ }).click();
  await page.getByRole('button', { name: 'Détail' }).first().click();
  await page.getByRole('button', { name: 'Rejouer en 3D' }).click();
  await expect(page.locator('[data-viewport-mode="combat"] canvas')).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(2000);
  await sampleFps(page, '__viewport3d.info', 60);
});
