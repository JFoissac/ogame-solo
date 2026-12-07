import { expect, test } from '@playwright/test';
import { confirmFleetSend, grantResourcesAndInfrastructure, newGame } from './helpers.ts';

test('tutoriel étape 9 : Transport présélectionné, cible + vaisseau activent Envoyer', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await newGame(page, 0, { tutorial: true });

  // Place le tutoriel directement à l'étape 9 (mission) pour ce parcours ciblé.
  await page.evaluate(() => {
    const game = window.__game;
    if (game === undefined) throw new Error('__game absent');
    const view = game.getView();
    localStorage.setItem(
      `hs-tutorial-v1-${view.world.seed}-${view.playerEmpireId}`,
      JSON.stringify({ step: 8, done: false, skipped: false }),
    );
  });
  await page.reload();
  const tour = page.getByRole('region', { name: 'Tutoriel' });
  await expect(tour).toBeVisible();
  // Après le reload : ressources/infrastructure en mémoire, sans flotte
  // stationnée (grantFullUnlocks en ajoute une, ce qui validerait l'étape 9).
  await grantResourcesAndInfrastructure(page);
  await page.evaluate(async () => {
    const game = window.__game;
    if (game === undefined) throw new Error('__game absent');
    const view = game.getView();
    const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
    if (planet === undefined) throw new Error('planète absente');
    planet.ships.lightFighter = 2;
    await game.command({ type: 'selectPlanet', planetId: planet.id });
  });
  await expect(tour.getByText('Envoyez une première mission')).toBeVisible();
  await tour.getByRole('button', { name: /Aller à l’écran/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Flotte' })).toBeVisible();

  await expect(page.getByRole('button', { name: 'Transport', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const target = page.locator('#fleet-target');
  expect(await target.locator('option').count()).toBeGreaterThan(1);
  await target.selectOption({ index: 1 });
  await page.getByLabel('Nombre de Chasseur léger').fill('1');

  const send = page.getByRole('button', { name: 'Envoyer la flotte' });
  await expect(send).toBeEnabled();
  await send.click();
  await confirmFleetSend(page);
  await expect(page.getByText('Lisez le rapport de mission')).toBeVisible();
});
