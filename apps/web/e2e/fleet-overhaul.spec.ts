import { expect, test, type Page } from '@playwright/test';
import { confirmFleetSend, grantMissionFleet, newGame } from './helpers.ts';

async function openFleet(page: Page): Promise<void> {
  await newGame(page);
  await grantMissionFleet(page);
  await page.locator('nav').getByRole('button', { name: /^Flotte/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Flotte' })).toBeVisible();
}

test('Flotte : ordre 1-2-3, composition live, modèles et brouillon', async ({ page }) => {
  test.setTimeout(120_000);
  await openFleet(page);

  const titles = await page.locator('main .panel__title').allTextContents();
  expect(titles.slice(0, 4)).toEqual([
    '1. Cible et mission',
    '2. Composition de la flotte',
    '3. Résumé et envoi',
    'Flottes en vol',
  ]);

  const live = page.locator('.fleet-live');
  await expect(live.getByText('Vaisseaux')).toBeVisible();
  await page.getByLabel('Nombre de Petit transporteur').fill('2');
  await expect(live.getByText('2', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: /Raid léger/ }).click();
  await expect(page.getByLabel('Nombre de Chasseur léger')).toHaveValue('4');
  await expect(page.getByLabel('Nombre de Petit transporteur')).toHaveValue('2');

  await page.getByLabel('Emplacement').selectOption('1');
  await page.getByRole('button', { name: 'Sauvegarder' }).click();
  await expect(page.getByRole('button', { name: 'Charger' })).toBeEnabled();
  await page.getByRole('button', { name: 'Vider la sélection' }).click();
  await page.getByRole('button', { name: 'Charger' }).click();
  await expect(page.getByLabel('Nombre de Chasseur léger')).toHaveValue('4');

  await page.getByRole('button', { name: 'Choisir dans la galaxie' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Galaxie' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1, name: 'Flotte' })).toBeVisible();
  await expect(page.getByLabel('Nombre de Chasseur léger')).toHaveValue('4');
});

test('Flotte : confirmation avant envoi et suivi dans le panneau droit', async ({ page }) => {
  test.setTimeout(120_000);
  await openFleet(page);
  await page.getByRole('button', { name: 'Transport', exact: true }).click();
  await page.locator('#fleet-target').selectOption({ index: 1 });
  await page.getByLabel('Nombre de Petit transporteur').fill('1');

  const send = page.getByRole('button', { name: 'Envoyer la flotte' });
  await expect(send).toBeEnabled();
  await send.click();
  const dialog = page.getByRole('dialog', { name: /Confirmer l’envoi/ });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Cible');
  await expect(dialog).toContainText('Carburant');
  await expect(dialog).toContainText('Aller / retour');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.context')).not.toContainText('Sortantes');

  await send.click();
  await confirmFleetSend(page);
  const context = page.locator('.context');
  await expect(context.getByRole('heading', { name: 'Flottes en vol' })).toBeVisible();
  await expect(context.getByText('Sortantes')).toBeVisible();
  await expect(context.getByRole('button', { name: /Rappeler/ }).first()).toBeVisible();
  await expect(page.locator('main .fleet-movements').getByText('Sortantes')).toBeVisible();

  await page.locator('.context').getByRole('button', { name: /Rappeler/ }).first().click();
  await expect(context.getByText('Retours')).toBeVisible();
});
