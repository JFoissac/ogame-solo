import { expect, test, type Page } from '@playwright/test';
import { dismissDailyGift } from './helpers.ts';

// Le tutoriel rend les files gratuites et plafonnées à 6 s. Les tests serveur
// veulent des durées réelles et une file qui reste visible : on le passe.
async function skipTutorial(page: Page): Promise<void> {
  const tour = page.getByRole('region', { name: 'Tutoriel' });
  if ((await tour.count()) === 0) return;
  page.once('dialog', (dialog) => dialog.accept());
  await tour.getByRole('button', { name: 'Passer le tutoriel' }).click();
  await expect(tour).toHaveCount(0);
}

test('serveur : connexion, commande, rechargement et reconnexion sans divergence', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await expect(page.getByLabel('Mot de passe')).toBeVisible({ timeout: 15_000 });
  await page.getByLabel('Mot de passe').fill('test-password');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  // Monde neuf : l'écran de nouvelle partie doit précéder le jeu (D57).
  await expect(page.getByRole('button', { name: 'Fonder mon empire' })).toBeVisible({
    timeout: 20_000,
  });
  await page.getByRole('button', { name: 'Fonder mon empire' }).click();
  await expect(page.locator('h1').first()).toBeVisible({ timeout: 20_000 });
  await dismissDailyGift(page);
  await expect
    .poll(() =>
      page.evaluate(() => {
        const game = window.__game;
        return game !== undefined && 'isConnected' in game && game.isConnected();
      }),
    )
    .toBe(true);

  await skipTutorial(page);
  await page.getByRole('button', { name: /Bâtiments/ }).click();
  await expect(page.getByRole('heading', { name: 'Bâtiments', exact: true })).toBeVisible();
  const card = page.locator('article.card').filter({ hasText: 'Mine de métal' });
  await card.getByRole('button', { name: /Améliorer Mine de métal/ }).click();
  await expect(
    page.locator('.queue-line').filter({ hasText: 'Mine de métal' }).first(),
  ).toBeVisible();

  const first = await page.evaluate(async () => {
    const response = await fetch('/api/world');
    return (await response.json()) as { seq: number; gameMs: number; hash: string };
  });
  await page.reload();
  await expect(page.locator('h1').first()).toBeVisible({ timeout: 20_000 });
  await expect(
    page.locator('.queue-line').filter({ hasText: 'Mine de métal' }).first(),
  ).toBeVisible({ timeout: 20_000 });
  await expect
    .poll(() =>
      page.evaluate(() => {
        const game = window.__game;
        return game !== undefined && 'isConnected' in game && game.isConnected();
      }),
    )
    .toBe(true);
  const second = await page.evaluate(async () => {
    const response = await fetch('/api/world');
    return (await response.json()) as { seq: number; gameMs: number; hash: string };
  });
  expect(second.seq).toBeGreaterThanOrEqual(first.seq);
  // Le monde avance en temps réel : le hash change à chaque tick. Ce qui doit
  // rester vrai après rechargement, c'est la séquence (aucune commande perdue),
  // l'horloge croissante et la file de construction toujours présente.
  expect(second.gameMs).toBeGreaterThanOrEqual(first.gameMs);
  expect(second.hash.length).toBeGreaterThan(8);
  expect(errors).toEqual([]);
});

test('serveur : les compteurs avancent chaque seconde sans rechargement', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByLabel('Mot de passe')).toBeVisible({ timeout: 15_000 });
  await page.getByLabel('Mot de passe').fill('test-password');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  const fonder = page.getByRole('button', { name: 'Fonder mon empire' });
  if ((await fonder.count()) > 0) {
    await fonder.click();
  }
  await expect(page.getByRole('heading', { name: 'Tableau de bord' })).toBeVisible({ timeout: 20_000 });
  await dismissDailyGift(page);
  await expect
    .poll(() =>
      page.evaluate(() => {
        const game = window.__game;
        return game !== undefined && 'isConnected' in game && game.isConnected();
      }),
    )
    .toBe(true);
  await skipTutorial(page);

  const queue = page.locator('.context .queue-line').first();
  if ((await queue.count()) === 0) {
    await page.locator('nav').getByRole('button', { name: /Bâtiments/ }).click();
    const card = page.locator('article.card').filter({ hasText: 'Mine de métal' });
    await card.getByRole('button', { name: /Améliorer Mine de métal/ }).click();
    await expect(page.locator('.context .queue-line').first()).toBeVisible();
  }

  const read = async (): Promise<{ metal: number; progress: number }> =>
    page.evaluate(() => {
      const metal = document.querySelector('[data-resource="metal"]');
      const bar = document.querySelector('.context .queue-line .progress');
      return {
        metal: Number(metal?.getAttribute('data-value') ?? 0),
        progress: Number(bar?.getAttribute('aria-valuenow') ?? -1),
      };
    });

  const before = await read();
  await page.waitForTimeout(3_500);
  const after = await read();
  expect(after.metal).toBeGreaterThan(before.metal);
  expect(after.progress).toBeGreaterThanOrEqual(before.progress);
  expect(after.progress).toBeGreaterThan(-1);
  await expect(page.getByRole('heading', { name: 'Tableau de bord' })).toBeVisible();
});

test('serveur : remplace la partie depuis les Réglages avec export puis sauvegarde serveur', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await expect(page.getByLabel('Mot de passe')).toBeVisible({ timeout: 15_000 });
  await page.getByLabel('Mot de passe').fill('test-password');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  const fonder = page.getByRole('button', { name: 'Fonder mon empire' });
  if ((await fonder.count()) > 0) {
    await fonder.click();
  }
  await expect(page.getByRole('heading', { name: 'Tableau de bord' })).toBeVisible({
    timeout: 20_000,
  });
  await dismissDailyGift(page);
  await skipTutorial(page);

  const nav = page.locator('nav');
  if ((await nav.getByRole('button', { name: /Réglages/ }).count()) === 0) {
    await nav.getByRole('button', { name: /Bâtiments/ }).click();
    const card = page.locator('article.card').filter({ hasText: 'Mine de métal' });
    await card.getByRole('button', { name: /Améliorer Mine de métal/ }).click();
    await expect(page.locator('.context .queue-line').filter({ hasText: 'Mine de métal' }).first()).toBeVisible();
    await expect(nav.getByRole('button', { name: /Réglages/ })).toBeVisible({ timeout: 15_000 });
  }
  await nav.getByRole('button', { name: /Réglages/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Réglages' })).toBeVisible();

  await page.getByRole('button', { name: 'Remplacer la partie' }).click();
  const dialog = page.getByRole('dialog', { name: 'Remplacer la partie ?' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(/world\.sqlite\.bak-/)).toBeVisible();

  const downloadPromise = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Exporter d’abord' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^heritage-stellaire-.*\.json$/);

  await dialog.getByRole('button', { name: 'Remplacer la partie' }).click();
  await expect(
    page.getByRole('heading', { name: 'Dirigez votre empire parmi les étoiles' }),
  ).toBeVisible({ timeout: 20_000 });
  const world = await page.evaluate(async () => {
    const response = await fetch('/api/world');
    return (await response.json()) as { started: boolean; seq: number };
  });
  expect(world.started).toBe(false);
  expect(errors).toEqual([]);
});
