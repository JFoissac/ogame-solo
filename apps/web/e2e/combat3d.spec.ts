import { expect, test, type Page } from '@playwright/test';
import { injectCombat, newGame } from './helpers.ts';
import { makeCombatFixture } from './combatFixture.ts';

interface Viewport3DInfo {
  mode: string;
  fps: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
}

function infoOf(page: Page): Promise<Viewport3DInfo | null> {
  return page.evaluate(() => {
    const viewer = (window as unknown as { __viewport3d?: { info(): Viewport3DInfo } })
      .__viewport3d;
    return viewer === undefined ? null : viewer.info();
  });
}

/** Un SEUL bouton de rejeu : le nouveau moteur. Le journal 2D est le repli interne. */
async function openCombat3D(page: Page): Promise<void> {
  await newGame(page);
  await injectCombat(page, makeCombatFixture(9_001));
  const nav = page.locator('nav');
  const reports = nav.getByRole('button', { name: /^Rapports/ });
  if ((await reports.count()) === 0) {
    // Mobile : les écrans secondaires sont dans le tiroir « Menu ».
    await nav.getByRole('button', { name: 'Menu' }).click();
  }
  await page.getByRole('button', { name: /^Rapports/ }).last().click();
  await expect(page.getByRole('heading', { name: 'Rapports' })).toBeVisible();
  await page.getByRole('button', { name: 'Détail' }).first().click();
  await expect(page.getByRole('button', { name: 'Rejouer en 3D' })).toBeVisible();
  await page.getByRole('button', { name: 'Rejouer en 3D' }).click();
  await expect(page.locator('canvas[data-viewport3d="combat"]')).toBeVisible({ timeout: 30_000 });
  await page.waitForFunction(
    () => {
      const viewer = (window as unknown as { __viewport3d?: { info(): { fps: number } } })
        .__viewport3d;
      return viewer !== undefined && viewer.info().fps >= 0;
    },
    null,
    { timeout: 30_000 },
  );
}

test('combat 3D : un seul bouton, nouveau moteur, journal 2D en repli', async ({ page }) => {
  test.setTimeout(120_000);
  await openCombat3D(page);

  // Aucun second bouton « nouveau/ancien » : une seule visionneuse.
  await expect(page.getByRole('button', { name: /Nouveau moteur/i })).toHaveCount(0);
  const info = await infoOf(page);
  expect(info?.mode).toBe('combat');
  expect(info?.drawCalls ?? 999).toBeLessThan(150);

  // Le journal 2D reste accessible depuis l'intérieur du panneau.
  await page.getByRole('button', { name: 'Journal 2D' }).click();
  await expect(page.locator('canvas[data-viewport3d="combat"]')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Journal détaillé (2D)' })).toBeVisible();
});

test('combat 3D : perte de contexte WebGL → repli 2D déclaré', async ({ page }) => {
  test.setTimeout(120_000);
  await openCombat3D(page);
  const lost = await page.evaluate(() => {
    const canvas = document.querySelector('canvas[data-viewport3d="combat"]');
    if (!(canvas instanceof HTMLCanvasElement)) return false;
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    const ext = gl?.getExtension('WEBGL_lose_context');
    if (ext === undefined || ext === null) return false;
    ext.loseContext();
    return true;
  });
  test.skip(!lost, 'extension WEBGL_lose_context indisponible');
  await expect(page.getByRole('alert')).toContainText(/journal 2D/i, { timeout: 15_000 });
  await expect(page.locator('canvas[data-viewport3d="combat"]')).toHaveCount(0);
});

test('combat 3D : mobile 390 px sans débordement', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await openCombat3D(page);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
});

test('combat 3D : mouvement réduit, aucune erreur au montage', async ({ page }) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openCombat3D(page);
  const info = await infoOf(page);
  expect(info?.mode).toBe('combat');
});
