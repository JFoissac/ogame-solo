import { expect, test } from '@playwright/test';
import { grantFullUnlocks, grantResourcesAndInfrastructure, newGame } from './helpers.ts';

test('aide et glossaire accessibles sans quitter l’écran, termes clés présents', async ({ page }) => {
  await newGame(page);
  await page.getByRole('button', { name: /Aide et glossaire/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Aide et glossaire' });
  await expect(dialog).toBeVisible();
  for (const term of ['Énergie', 'Champs', 'File', 'Carburant', 'Verrouillage', 'Déblocage des écrans']) {
    await expect(dialog.getByText(term, { exact: true }).first()).toBeVisible();
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('états vides actionnables et quatre menus au départ', async ({ page }) => {
  await newGame(page);
  const nav = page.locator('nav');
  const labels = await nav.getByRole('listitem').locator('button').allTextContents();
  expect(labels.map((label) => label.replace(/[0-9]$/, '').trim())).toEqual([
    'Tableau de bord',
    'Empire',
    'Bâtiments',
    'Recherche',
  ]);

  await grantResourcesAndInfrastructure(page);
  await page.keyboard.press('6');
  await expect(page.getByRole('heading', { level: 1, name: 'Flotte' })).toBeVisible();
  await expect(page.getByText('Aucun vaisseau')).toBeVisible();
  await page.getByRole('button', { name: 'Construire mon premier vaisseau' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Chantier' })).toBeVisible();

  await grantFullUnlocks(page);
  await page.goto('/#/reports');
  await expect(page.getByRole('heading', { level: 1, name: 'Rapports' })).toBeVisible();
  await expect(page.getByText('Aucun combat')).toBeVisible();
  await page.getByRole('button', { name: 'Composer une flotte' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Flotte' })).toBeVisible();

  await page.goto('/#/diplomacy');
  await expect(page.getByRole('heading', { level: 1, name: 'Diplomatie' })).toBeVisible();
  await expect(page.getByText('Aucune proposition en attente')).toBeVisible();

  await page.goto('/#/galaxy');
  await expect(page.getByRole('heading', { level: 1, name: 'Galaxie' })).toBeVisible();
  await page.getByRole('button', { name: 'Liste 2D' }).click();
  await page.locator('#galaxy-search').fill('999:999');
  await expect(page.getByText('Aucun résultat')).toBeVisible();
  await page.getByRole('button', { name: 'Réinitialiser les filtres' }).click();
  await expect(page.getByText('Aucun résultat')).toHaveCount(0);
});

test('mobile 390 px : rituel réclamable et rapports lisibles', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await newGame(page);
  const claim = page.getByRole('button', { name: 'Réclamer le cadeau' });
  await claim.scrollIntoViewIfNeeded();
  await claim.click();
  await expect(page.getByText('Cadeau déjà réclamé aujourd’hui.')).toBeVisible();
  await grantFullUnlocks(page);
  await page.goto('/#/reports');
  await expect(page.getByRole('heading', { level: 1, name: 'Rapports' })).toBeVisible();
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth);
});
