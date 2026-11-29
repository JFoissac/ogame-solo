import { expect, test } from '@playwright/test';
import { advance, grantResourcesAndInfrastructure, newGame } from './helpers.ts';

test('favicon : 200, bon content-type, jamais remplacé par la SPA', async ({ page }) => {
  const response = await page.request.get('/favicon.svg');
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toContain('image/svg+xml');
  expect(await response.text()).toContain('<svg');
});

test('aucun débordement horizontal à 390 px sur les écrans principaux', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await newGame(page);
  await grantResourcesAndInfrastructure(page);
  for (const route of ['today', 'empire', 'buildings', 'research', 'shipyard', 'fleet', 'reports', 'galaxy']) {
    await page.goto(`/#/${route}`);
    await expect(page.locator('h1').first()).toBeVisible();
    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow.scrollWidth, route).toBeLessThanOrEqual(overflow.innerWidth + 1);
  }
});

test('parcours complet : accueil, tutoriel, mine, recherche, vaisseau, mission, rapport', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Dirigez votre empire parmi les étoiles' })).toBeVisible();
  await page.getByRole('button', { name: 'Fonder mon empire' }).click();
  await expect(page.getByRole('heading', { name: 'Tableau de bord' })).toBeVisible();
  const tour = page.getByRole('region', { name: 'Tutoriel' });
  await expect(tour).toBeVisible();
  await expect(tour.getByText('Étape 1 / 8')).toBeVisible();
  await tour.getByRole('button', { name: 'Suivant' }).click();
  await expect(tour.getByText('Étape 2 / 8')).toBeVisible();

  await grantResourcesAndInfrastructure(page);

  await page.locator('nav').getByRole('button', { name: /^Ressources/ }).click();
  const mine = page.locator('article.card').filter({ hasText: 'Mine de métal' });
  await mine.getByRole('button', { name: /Améliorer Mine de métal/ }).click();
  await expect(page.locator('.queue-line').filter({ hasText: 'Mine de métal' }).first()).toBeVisible();

  await page.locator('nav').getByRole('button', { name: /^Recherche/ }).click();
  await page.getByRole('button', { name: 'Rechercher Technologie Énergie' }).click();
  await expect(page.locator('.queue-line').filter({ hasText: 'Technologie Énergie' }).first()).toBeVisible();

  await page.locator('nav').getByRole('button', { name: /^Chantier/ }).click();
  const fighter = page.locator('article.card').filter({ hasText: 'Chasseur léger' });
  await fighter.getByLabel('Quantité de Chasseur léger').fill('2');
  await fighter.getByRole('button', { name: 'Construire' }).click();
  await expect(page.locator('.queue-line').filter({ hasText: 'Chasseur léger' }).first()).toBeVisible();

  await advance(page, 12 * 3_600_000);
  await page.locator('nav').getByRole('button', { name: /^Flotte/ }).click();
  await page.locator('#fleet-target').selectOption({ index: 1 });
  await page.getByLabel('Nombre de Chasseur léger').fill('2');
  await expect(page.getByText(/Carburant/)).toBeVisible();
  await page.getByRole('button', { name: 'Envoyer la flotte' }).click();
  await expect(page.getByText(/aller|retour/).first()).toBeVisible();
  await expect(tour.getByText('Étape 6 / 8')).toBeVisible();

  await page.locator('nav').getByRole('button', { name: /^Rapports/ }).click();
  await expect(page.getByRole('heading', { name: 'Rapports' })).toBeVisible();
  await advance(page, 2 * 86_400_000);
  await page.locator('nav').getByRole('button', { name: /^Rapports/ }).click();
  await expect(tour.getByText('Étape 6 / 8')).toBeVisible();
  await tour.getByRole('button', { name: 'Suivant' }).click();
  await expect(tour.getByText('Étape 7 / 8')).toBeVisible();
  await tour.getByRole('button', { name: 'Suivant' }).click();
  await expect(tour.getByText('Étape 8 / 8')).toBeVisible();
  await tour.getByRole('button', { name: 'J’ai compris, terminer' }).click();
  await expect(tour).toHaveCount(0);
});

test('revoir le tutoriel depuis l’aide après l’avoir passé', async ({ page }) => {
  await newGame(page);
  await page.keyboard.press('?');
  await expect(page.getByRole('dialog', { name: 'Aide et glossaire' })).toBeVisible();
  await page.getByRole('button', { name: 'Revoir le tutoriel' }).click();
  await expect(page.getByRole('region', { name: 'Tutoriel' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Tutoriel' }).getByText('Étape 1 / 8')).toBeVisible();
});
