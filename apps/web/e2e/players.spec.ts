import { expect, test, type Page } from '@playwright/test';
import { dismissDailyGift } from './helpers.ts';

async function enterAs(page: Page, pseudo: string): Promise<void> {
  await page.goto('/');
  const input = page.getByLabel('Votre pseudo');
  await expect(input).toBeVisible({ timeout: 15_000 });
  await input.fill(pseudo);
  await page.getByRole('button', { name: 'Jouer' }).click();
  await expect(page.getByRole('heading', { name: 'Tableau de bord' })).toBeVisible({
    timeout: 20_000,
  });
  await dismissDailyGift(page);
}

async function skipTutorial(page: Page): Promise<void> {
  const tour = page.getByRole('region', { name: 'Tutoriel' });
  if ((await tour.count()) === 0) return;
  await tour.getByRole('button', { name: 'Passer le tutoriel' }).click();
  await tour.getByRole('button', { name: 'Confirmer' }).click();
  await expect(tour).toHaveCount(0);
  // La fin du tutoriel libère la popup Cadeau : elle s'ouvre automatiquement.
  await dismissDailyGift(page);
}

async function logoutAs(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Changer de pseudo' }).first().click();
  await expect(page.getByLabel('Votre pseudo')).toBeVisible({ timeout: 15_000 });
}

async function mineState(page: Page): Promise<{ queue: number; level: number }> {
  return page.evaluate(() => {
    const game = window.__game;
    if (game === undefined) throw new Error('__game absent');
    const view = game.getView();
    const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
    return {
      queue: planet?.buildingQueue.length ?? -1,
      level: planet?.buildings.metalMine ?? -1,
    };
  });
}

test('multi-pseudos : progression alice isolée de bob puis retrouvée', async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await enterAs(page, 'alice');
  await skipTutorial(page);
  await page.locator('nav').getByRole('button', { name: /Bâtiments/ }).click();
  const mine = page.locator('article.card').filter({ hasText: 'Mine de métal' });
  await mine.getByRole('button', { name: /Améliorer Mine de métal/ }).click();
  await expect(page.locator('.queue-line').filter({ hasText: 'Mine de métal' }).first()).toBeVisible();
  const aliceBefore = await mineState(page);
  expect(aliceBefore.queue).toBeGreaterThan(0);

  await logoutAs(page);
  await enterAs(page, 'bob');
  await skipTutorial(page);
  const bob = await mineState(page);
  expect(bob.queue).toBe(0);
  expect(bob.level).toBe(aliceBefore.level);

  await logoutAs(page);
  await enterAs(page, 'alice');
  const aliceAfter = await mineState(page);
  expect(aliceAfter.queue).toBe(aliceBefore.queue);
  expect(aliceAfter.level).toBe(aliceBefore.level);
  expect(errors).toEqual([]);
});

test('nouveau pseudo : tutoriel immédiat, sans popup Cadeau', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/');
  await page.getByLabel('Votre pseudo').fill('charlie');
  await page.getByRole('button', { name: 'Jouer' }).click();
  await expect(page.getByRole('heading', { name: 'Tableau de bord' })).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByRole('region', { name: 'Tutoriel' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Tutoriel' }).getByText('Étape 1 / 10')).toBeVisible();
  await expect(page.getByRole('dialog', { name: /Cadeau quotidien/ })).toHaveCount(0);
});

test('mobile 390 px : entrée pseudo, tutoriel, menu et arbre sans débordement', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const input = page.getByLabel('Votre pseudo');
  await expect(input).toBeVisible();
  const entryOverflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(entryOverflow).toEqual({
    scrollWidth: entryOverflow.innerWidth,
    innerWidth: entryOverflow.innerWidth,
  });
  await input.fill('mobile');
  await page.getByRole('button', { name: 'Jouer' }).click();
  await expect(page.getByRole('heading', { name: 'Tableau de bord' })).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByRole('region', { name: 'Tutoriel' })).toBeVisible();
  const gameOverflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(gameOverflow.scrollWidth).toBeLessThanOrEqual(gameOverflow.innerWidth);

  const nav = page.locator('nav');
  expect((await nav.boundingBox())?.height ?? 999).toBeLessThanOrEqual(64);
  await nav.getByRole('button', { name: 'Menu' }).click();
  await expect(page.getByRole('button', { name: 'Changer de pseudo' })).toBeVisible();
  await page.getByRole('button', { name: 'Fermer' }).click();

  await page.goto('/#/help');
  await expect(page.getByRole('heading', { level: 1, name: 'Aide & Glossaire' })).toBeVisible();
  await expect(page.locator('.tech-node')).toHaveCount(60);
  const zoom = await page.locator('.tech-zoom').boundingBox();
  const canvas = await page.locator('.tech-viewport').boundingBox();
  expect(zoom).not.toBeNull();
  expect(canvas).not.toBeNull();
  if (zoom !== null && canvas !== null) {
    expect(zoom.x).toBeGreaterThanOrEqual(0);
    expect(zoom.x + zoom.width).toBeLessThanOrEqual(390);
    expect(zoom.y + zoom.height).toBeLessThanOrEqual(canvas.y + 1);
  }
  const helpOverflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(helpOverflow.scrollWidth).toBeLessThanOrEqual(helpOverflow.innerWidth);
});
