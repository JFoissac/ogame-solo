import { expect, test } from '@playwright/test';
import { grantFullUnlocks, newGame } from './helpers.ts';

test('galaxie 3D : toggle Heatmap, légende en unités de jeu et scène montée', async ({ page }) => {
  test.setTimeout(120_000);
  await newGame(page);
  await grantFullUnlocks(page);
  await page.locator('nav').getByRole('button', { name: /^Galaxie/ }).click();
  await expect(page.locator('canvas[data-viewport3d="galaxy"]')).toBeVisible({ timeout: 30_000 });

  await page.getByLabel('Heatmap', { exact: true }).check();
  const caption = page.getByTestId('heatmap-caption');
  await expect(caption).toContainText('Puissance publique par système, maximum');
  await expect(caption).not.toContainText('lastPower');
  await expect(caption).not.toContainText('432 000');

  const info = await page.evaluate(() => {
    const viewer = (
      window as unknown as { __viewport3d?: { info(): { mode: string; drawCalls: number } } }
    ).__viewport3d;
    return viewer?.info() ?? null;
  });
  expect(info?.mode).toBe('galaxy');
  expect(info?.drawCalls ?? 0).toBeGreaterThan(0);
});
