import { expect, test } from '@playwright/test';
import { newGame } from './helpers.ts';

test('pré-commande bâtiment : devis en Tokens, panneau et annulation', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await newGame(page);

  await page.evaluate(async () => {
    const game = window.__game;
    if (game === undefined) throw new Error('__game absent');
    const view = game.getView();
    const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
    if (planet === undefined) throw new Error('planète absente');
    planet.resources = { metal: 0, crystal: 0, deuterium: 0 };
    planet.accrualRemainder = { metal: 0, crystal: 0, deuterium: 0 };
    const empire = view.world.empires[view.playerEmpireId];
    if (empire === undefined) throw new Error('empire absent');
    empire.research.aiInference = 1;
    empire.tokens = 180_000;
    await game.command({ type: 'selectPlanet', planetId: planet.id });
  });

  await page.getByRole('button', { name: /Bâtiments/ }).click();
  await expect(page.getByRole('heading', { name: 'Bâtiments' })).toBeVisible();

  const card = page.locator('article.card').filter({ hasText: 'Mine de métal' }).first();
  const program = card.getByRole('button', { name: /Programmer \(\d+ Tokens\)/ });
  await expect(program).toBeVisible();
  await program.click();

  const aside = page.locator('aside.context');
  await expect(aside.getByText('PRÉ-COMMANDES')).toBeVisible();
  await expect(aside.getByText(/Mine de métal/).first()).toBeVisible();
  await expect(aside.getByText(/Démarrage dans/)).toBeVisible();
  await expect(aside.getByText(/Tokens payés/)).toBeVisible();

  const tokens = page.locator('[data-resource="tokens"]');
  const afterPreorder = Number(await tokens.getAttribute('data-value'));
  expect(afterPreorder).toBeLessThan(180_000);
  expect(afterPreorder).toBeGreaterThan(0);

  await aside.getByRole('button', { name: 'Annuler' }).click();
  await expect(aside.getByText('Aucune construction.')).toBeVisible();
  const afterCancel = Number(await tokens.getAttribute('data-value'));
  expect(afterCancel).toBeGreaterThan(afterPreorder);
  expect(afterCancel).toBeLessThanOrEqual(180_000);
  expect(errors).toEqual([]);
});

test('bâtiments : mention Tokens discrète si insuffisant et aucune file dupliquée en bas', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await newGame(page);

  await page.evaluate(async () => {
    const game = window.__game;
    if (game === undefined) throw new Error('__game absent');
    const view = game.getView();
    const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
    if (planet === undefined) throw new Error('planète absente');
    const empire = view.world.empires[view.playerEmpireId];
    if (empire === undefined) throw new Error('empire absent');
    empire.research.aiInference = 1;
    empire.tokens = 0;
    planet.resources = { metal: 5_000_000, crystal: 5_000_000, deuterium: 0 };
    await game.command({ type: 'enqueueBuilding', planetId: planet.id, buildingId: 'metalStorage' });
    planet.resources = { metal: 0, crystal: 0, deuterium: 0 };
    planet.accrualRemainder = { metal: 0, crystal: 0, deuterium: 0 };
    await game.command({ type: 'selectPlanet', planetId: planet.id });
  });

  await page.getByRole('button', { name: /Bâtiments/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Bâtiments' })).toBeVisible();

  const main = page.getByRole('main');
  await expect(main.getByText(/Voir les bâtiments futurs/)).toBeVisible();
  await expect(main.getByRole('heading', { name: 'File de construction' })).toHaveCount(0);

  const card = page.locator('article.card').filter({ hasText: 'Mine de métal' }).first();
  await expect(card.getByRole('button', { name: /Tokens requis/i })).toHaveCount(0);
  await expect(card.locator('.card__preorder-note')).toContainText(/Tokens requis/);

  const aside = page.locator('aside.context');
  await expect(aside.getByText(/Stockage de métal/).first()).toBeVisible();
  await aside.getByRole('button', { name: 'Annuler' }).click();
  await expect(aside.getByText('Aucune construction.')).toBeVisible();
  expect(errors).toEqual([]);
});
