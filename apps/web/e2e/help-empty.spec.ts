import { expect, test } from '@playwright/test';
import { grantFullUnlocks, grantResourcesAndInfrastructure, newGame } from './helpers.ts';

test('aide plein-cadre : arbre par défaut, glossaire filtrable, ? revient à l’écran précédent', async ({ page }) => {
  await newGame(page);
  await page.getByRole('button', { name: /Aide et glossaire/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Aide & Glossaire' })).toBeVisible();
  await expect(page).toHaveURL(/#\/help/);
  await expect(page.getByRole('tab', { name: /Arbre technologique/ })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.locator('.tech-node')).toHaveCount(63);

  await page.getByRole('tab', { name: /Glossaire/ }).click();
  const filter = page.getByLabel('Filtrer le glossaire');
  await expect(filter).toBeVisible();
  for (const term of ['Énergie', 'Champs', 'File', 'Carburant', 'Verrouillage']) {
    await expect(page.getByText(term, { exact: true }).first()).toBeVisible();
  }
  await filter.fill('lune');
  await expect(page.getByText('Lune', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Métal', { exact: true })).toHaveCount(0);
  await expect(page.getByText(/termes/)).toBeVisible();

  await page.locator('h1').click();
  await page.keyboard.press('?');
  await expect(page.getByRole('heading', { level: 1, name: 'Tableau de bord' })).toBeVisible();
  await expect(page).toHaveURL(/#\/today/);

  // Le guide relance réellement le tutoriel depuis l'écran plein-cadre.
  await page.getByRole('button', { name: /Aide et glossaire/ }).click();
  await page.getByRole('tab', { name: /Guide & Raccourcis/ }).click();
  await page.getByRole('button', { name: 'Revoir le tutoriel' }).click();
  const tour = page.getByRole('region', { name: 'Tutoriel' });
  await expect(tour).toBeVisible();
  await expect(tour.getByText('Étape 1 / 10')).toBeVisible();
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

  // Sans WebGL (environnement headless), la carte 3D ne peut pas s'initialiser :
  // on passe sous 768 px pour ouvrir directement la Liste 2D.
  await page.setViewportSize({ width: 700, height: 900 });
  await grantFullUnlocks(page);
  await page.goto('/#/galaxy');
  await expect(page.getByRole('heading', { level: 1, name: /Galaxie/ })).toBeVisible();
  await page.getByRole('button', { name: 'Liste 2D' }).click();
  await page.getByPlaceholder('Rechercher coord. ou empire…').fill('999:999');
  await expect(page.getByText(/Aucune planète dans ce filtre/)).toBeVisible();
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
