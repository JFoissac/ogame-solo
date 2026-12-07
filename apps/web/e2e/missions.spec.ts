import { expect, test } from '@playwright/test';
import { advance, grantMissionFleet, newGame, confirmFleetSend } from './helpers.ts';

test('missions : boutons, expédition, rappel, recyclage, stationnement et rapports', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await newGame(page);
  await grantMissionFleet(page);
  await page.locator('nav').getByRole('button', { name: /^Flotte/ }).click();
  for (const label of [
    'Transport',
    'Attaque',
    'Espionnage',
    'Stationnement',
    'Colonisation',
    'Recyclage',
    'Expédition',
  ]) {
    await expect(page.getByRole('button', { name: label, exact: true })).toBeVisible();
  }

  // Expédition puis rappel immédiat : le slot doit être rendu.
  await page.getByRole('button', { name: 'Expédition', exact: true }).click();
  await page.getByLabel('Nombre de Petit transporteur').fill('2');
  await page.getByRole('button', { name: 'Envoyer la flotte' }).click();
  await confirmFleetSend(page);
  await expect(page.locator('main .fleet-movement').filter({ hasText: 'Expédition' })).toBeVisible();
  await page.locator('main .fleet-movement').filter({ hasText: 'Expédition' }).getByRole('button', { name: 'Rappeler' }).click();
  await expect(page.locator('main .fleet-movement').filter({ hasText: 'Expédition' })).toHaveCount(0);
  await page.locator('nav').getByRole('button', { name: /^Rapports/ }).click();
  await page.getByRole('tab', { name: 'Missions' }).click();
  await expect(page.getByText('Rappel', { exact: true }).first()).toBeVisible();

  // Recyclage d’un champ de débris.
  await page.locator('nav').getByRole('button', { name: /^Flotte/ }).click();
  await page.getByRole('button', { name: 'Recyclage', exact: true }).click();
  await page.getByLabel('Nombre de Recycleur').fill('1');
  await page.getByRole('button', { name: 'Envoyer la flotte' }).click();
  await confirmFleetSend(page);
  await expect(page.locator('main .fleet-movement').filter({ hasText: 'Recyclage' })).toBeVisible();
  await advance(page, 6 * 3_600_000);
  await page.locator('nav').getByRole('button', { name: /^Rapports/ }).click();
  await page.getByRole('tab', { name: 'Missions' }).click();
  await expect(page.getByText('Recyclage').first()).toBeVisible();

  // Stationnement sur sa propre planète : la flotte fusionne avec la
  // planète à l'arrivée, donc aucune ligne « stationnée » ne subsiste.
  await page.locator('nav').getByRole('button', { name: /^Flotte/ }).click();
  await page.getByRole('button', { name: 'Stationnement', exact: true }).click();
  await page.locator('#fleet-target').selectOption({ index: 1 });
  await page.getByLabel('Nombre de Petit transporteur').fill('1');
  await page.getByRole('button', { name: 'Envoyer la flotte' }).click();
  await confirmFleetSend(page);
  await expect(page.locator('main .fleet-movement').filter({ hasText: 'Stationnement' })).toBeVisible();
  await advance(page, 3 * 3_600_000);
  await page.locator('nav').getByRole('button', { name: /^Flotte/ }).click();
  await expect(page.locator('main .fleet-movement').filter({ hasText: 'stationnée' })).toHaveCount(0);
});
