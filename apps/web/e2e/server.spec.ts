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
