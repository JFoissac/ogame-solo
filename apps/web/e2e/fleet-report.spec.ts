import { expect, test } from '@playwright/test';
import { advance, grantResourcesAndInfrastructure, newGame, confirmFleetSend } from './helpers.ts';

test('flotte : construire, attaquer, lire le rapport', async ({ page }) => {
  test.setTimeout(120_000);
  await newGame(page);
  await grantResourcesAndInfrastructure(page);

  await page.locator('nav').getByRole('button', { name: /Chantier/ }).click();
  const fighter = page.locator('article.card').filter({ hasText: 'Chasseur léger' });
  await fighter.getByLabel('Quantité de Chasseur léger').fill('10');
  await fighter.getByRole('button', { name: /Construire/ }).click();
  await expect(page.locator('.queue-line').filter({ hasText: 'Chasseur léger' }).first()).toBeVisible();

  await advance(page, 6 * 3_600_000);
  await page.locator('nav').getByRole('button', { name: /Flotte/ }).click();
  await expect(page.getByText('Chasseur léger')).toBeVisible();

  await page.locator('#fleet-target').selectOption({ index: 1 });
  await page.getByLabel('Nombre de Chasseur léger').fill('10');
  await expect(page.locator('.fleet-live').getByText('Carburant')).toBeVisible();
  await page.getByRole('button', { name: 'Envoyer la flotte' }).click();
  await confirmFleetSend(page);
  await expect(page.getByText(/Aucune flotte en vol|aller|retour/).first()).toBeVisible();

  await advance(page, 2 * 86_400_000);
  await page.locator('nav').getByRole('button', { name: /Rapports/ }).click();
  await expect(page.getByRole('heading', { name: 'Rapports' })).toBeVisible();
  await expect(page.locator('table.data-table tbody tr').first()).toBeVisible();
  await page.getByRole('button', { name: 'Détail' }).first().click();
  // Le panneau de détail et la visionneuse 2D (chargée en différé) affichent
  // tous deux « Vainqueur » ; on cible le premier sans dépendre du chargement.
  await expect(page.getByText('Vainqueur').first()).toBeVisible();
  await expect(page.getByText('Vaisseaux perdus (attaquant)').first()).toBeVisible();
});
