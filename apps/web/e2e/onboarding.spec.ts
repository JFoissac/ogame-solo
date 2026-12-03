import { expect, test, type Page } from '@playwright/test';
import { advance, dismissDailyGift, grantResources } from './helpers.ts';

function buildingDuration(page: Page): Promise<number> {
  return page.evaluate(() => {
    const game = window.__game;
    if (game === undefined) throw new Error('__game absent');
    const view = game.getView();
    const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
    return planet?.buildingQueue[0]?.durationMs ?? 0;
  });
}

function researchDuration(page: Page): Promise<number> {
  return page.evaluate(() => {
    const game = window.__game;
    if (game === undefined) throw new Error('__game absent');
    const view = game.getView();
    return view.world.empires[view.playerEmpireId]?.researchOrder?.durationMs ?? 0;
  });
}

async function finishBuilding(page: Page): Promise<void> {
  const ms = await buildingDuration(page);
  expect(ms).toBeGreaterThan(0);
  await advance(page, ms);
}

test('premier lancement : 4 menus, tutoriel guide, mine reelle, chantier, vaisseau, mission', async ({
  page,
}) => {
  test.setTimeout(150_000);
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: 'Dirigez votre empire parmi les étoiles' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Fonder mon empire' }).click();
  await expect(page.getByRole('heading', { name: 'Tableau de bord' })).toBeVisible();
  await dismissDailyGift(page);

  const nav = page.locator('nav');
  for (const label of ['Tableau de bord', 'Empire', 'Bâtiments', 'Recherche']) {
    await expect(nav.getByRole('button', { name: new RegExp(label) })).toBeVisible();
  }
  for (const hidden of ['Chantier', 'Flotte', 'Galaxie', 'Rapports', 'Diplomatie', 'Réglages']) {
    await expect(nav.getByText(hidden, { exact: true })).toHaveCount(0);
  }

  const tour = page.getByRole('region', { name: 'Tutoriel' });
  await expect(tour).toBeVisible();
  await expect(tour.getByText('Étape 1 / 10')).toBeVisible();
  await tour.getByRole('button', { name: 'Suivant' }).click();
  await expect(tour.getByText('Étape 2 / 10')).toBeVisible();
  await tour.getByRole('button', { name: 'Aller à l’écran' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Bâtiments' })).toBeVisible();

  await grantResources(page);
  const metal = page.locator('article.card').filter({ hasText: 'Mine de métal' });
  await expect(metal.getByText('Niv. 3 → 4')).toBeVisible();
  await metal.getByRole('button', { name: /Améliorer Mine de métal/ }).click();
  const queueLine = page.locator('.queue-line').filter({ hasText: 'Mine de métal' }).first();
  await expect(queueLine).toBeVisible();
  const duration = await buildingDuration(page);
  expect(duration).toBe(6_000);
  await expect(queueLine.locator('.progress')).toBeVisible();
  // La barre expose une largeur décimale : elle prouve un minuteur réel même
  // quand `aria-valuenow`, arrondi au pour cent, vaut encore 0 au début de la
  // construction accélérée du tutoriel. On sonde au lieu de parier sur un délai.
  const fill = queueLine.locator('.progress__fill');
  const beforeWidth = await fill.evaluate((element) => (element as HTMLElement).style.width);
  await expect
    .poll(() => fill.evaluate((element) => (element as HTMLElement).style.width), {
      timeout: 10_000,
      intervals: [250, 500, 1_000],
    })
    .not.toBe(beforeWidth);
  await advance(page, duration);
  await expect(tour.getByText('Étape 3 / 10')).toBeVisible();

  const robotics = page.locator('article.card').filter({ hasText: 'Usine robotique' });
  for (let level = 0; level < 2; level += 1) {
    await robotics.getByRole('button', { name: /Améliorer Usine robotique/ }).click();
    await finishBuilding(page);
    await expect(robotics.getByRole('button', { name: /Améliorer Usine robotique/ })).toBeEnabled();
  }
  await expect(nav.getByRole('button', { name: /Chantier/ })).toBeVisible();
  await expect(tour.getByText('Étape 4 / 10')).toBeVisible();

  const shipyardBuilding = page.locator('article.card').filter({ hasText: 'Chantier spatial' });
  await shipyardBuilding.getByRole('button', { name: /Améliorer Chantier spatial/ }).click();
  await finishBuilding(page);
  await expect(tour.getByText('Étape 5 / 10')).toBeVisible();

  const laboratory = page.locator('article.card').filter({ hasText: 'Laboratoire de recherche' });
  await laboratory.getByRole('button', { name: /Améliorer Laboratoire de recherche/ }).click();
  await finishBuilding(page);
  await expect(tour.getByText('Étape 6 / 10')).toBeVisible();

  await nav.getByRole('button', { name: /Recherche/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Recherche' })).toBeVisible();
  await page.getByRole('button', { name: 'Rechercher Technologie Énergie' }).click();
  await expect(page.locator('.queue-line').filter({ hasText: 'Technologie Énergie' }).first()).toBeVisible();
  await advance(page, await researchDuration(page));
  await expect(tour.getByText('Étape 7 / 10')).toBeVisible();

  await page.getByRole('button', { name: 'Rechercher Moteur à combustion' }).click();
  await expect(page.locator('.queue-line').filter({ hasText: 'Moteur à combustion' }).first()).toBeVisible();
  await advance(page, await researchDuration(page));
  await expect(tour.getByText('Étape 8 / 10')).toBeVisible();

  await nav.getByRole('button', { name: /Chantier/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Chantier' })).toBeVisible();
  const fighter = page.locator('article.card').filter({ hasText: 'Chasseur léger' });
  await fighter.getByRole('button', { name: /Construire/ }).click();
  await expect(page.locator('.queue-line').filter({ hasText: 'Chasseur léger' }).first()).toBeVisible();
  await advance(page, 2 * 3_600_000);
  await expect(tour.getByText('Étape 9 / 10')).toBeVisible();

  await nav.getByRole('button', { name: /Flotte/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Flotte' })).toBeVisible();
  await page.locator('#fleet-target').selectOption({ index: 1 });
  await page.getByLabel('Nombre de Chasseur léger').fill('1');
  await expect(page.getByText(/Carburant/)).toBeVisible();
  await page.getByRole('button', { name: 'Envoyer la flotte' }).click();
  const recap = page.getByRole('dialog', { name: 'Récapitulatif de la flotte' });
  await expect(recap).toBeVisible();
  await recap.getByRole('button', { name: 'Envoyer', exact: true }).click();
  await expect(tour.getByText('Étape 10 / 10')).toBeVisible();

  // Le seul vaisseau est en vol : la galaxie reste débloquée.
  await expect(nav.getByRole('button', { name: /Galaxie/ })).toBeVisible();
  await expect(nav.getByRole('button', { name: /Rapports/ })).toBeVisible();
  await nav.getByRole('button', { name: /Rapports/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Rapports' })).toBeVisible();
  await tour.getByRole('button', { name: 'J’ai compris, terminer' }).click();
  await expect(tour).toHaveCount(0);
  // La fin du tutoriel libère la popup Cadeau : elle s'ouvre automatiquement.
  await dismissDailyGift(page);

  await page.keyboard.press('?');
  await expect(page.getByRole('heading', { level: 1, name: 'Aide & Glossaire' })).toBeVisible({
    timeout: 20_000,
  });
  await page.getByRole('tab', { name: /Guide & Raccourcis/ }).click();
  await page.getByRole('button', { name: 'Revoir le tutoriel' }).click();
  await expect(page.getByRole('region', { name: 'Tutoriel' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Tutoriel' }).getByText('Étape 1 / 10')).toBeVisible();
});

test('le bouton « Passer le tutoriel » demande une confirmation', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Fonder mon empire' }).click();
  await dismissDailyGift(page);
  const tour = page.getByRole('region', { name: 'Tutoriel' });
  await expect(tour).toBeVisible();
  await tour.getByRole('button', { name: 'Passer le tutoriel' }).click();
  await expect(tour.getByRole('alert')).toContainText('Passer le tutoriel ?');
  await expect(tour.getByRole('button', { name: 'Confirmer' })).toBeVisible();
  await tour.getByRole('button', { name: 'Annuler' }).click();
  await expect(tour).toBeVisible();
});
