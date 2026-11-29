import { expect, test } from '@playwright/test';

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
  await expect
    .poll(() =>
      page.evaluate(() => {
        const game = window.__game;
        return game !== undefined && 'isConnected' in game && game.isConnected();
      }),
    )
    .toBe(true);

  await page.getByRole('button', { name: 'Ressources' }).click();
  await expect(page.getByRole('heading', { name: 'Ressources', exact: true })).toBeVisible();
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
  await expect
    .poll(() =>
      page.evaluate(() => {
        const game = window.__game;
        return game !== undefined && 'isConnected' in game && game.isConnected();
      }),
    )
    .toBe(true);

  const queue = page.locator('.context .queue-line').first();
  if ((await queue.count()) === 0) {
    await page.getByRole('button', { name: 'Bâtiments', exact: true }).click();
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
