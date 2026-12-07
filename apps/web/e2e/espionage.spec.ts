import { expect, test } from '@playwright/test';
import { advance, grantMissionFleet, newGame, confirmFleetSend } from './helpers.ts';

test('espionnage : une sonde révèle un rapport détaillé daté et met à jour le brouillard', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await newGame(page);
  await grantMissionFleet(page);

  const info = await page.evaluate(async () => {
    const game = window.__game;
    if (game === undefined) throw new Error('__game absent');
    const view = game.getView();
    const target = view.world.planets.find(
      (planet) => planet.ownerId !== view.playerEmpireId && !planet.isMoon,
    );
    if (target === undefined) throw new Error('aucune planète étrangère');
    target.ships.lightFighter = 3;
    target.ships.cruiser = 1;
    target.defenses.rocketLauncher = 2;
    target.defenses.lightLaser = 1;
    target.resources = { metal: 9_000_000, crystal: 8_000_000, deuterium: 7_000_000 };
    const own = view.world.planets.find((planet) => planet.id === view.selectedPlanetId);
    if (own === undefined) throw new Error('planète du joueur absente');
    own.ships.espionageProbe = 2;
    await game.command({ type: 'selectPlanet', planetId: own.id });
    return {
      targetId: target.id,
      coord: `${target.coord.galaxy}:${target.coord.system}:${target.coord.position}`,
    };
  });

  const nav = page.locator('nav');
  await nav.getByRole('button', { name: /^Galaxie/ }).click();
  // La carte 3D est le mode desktop par défaut depuis le Sprint 7 ; le
  // brouillard demandé ici est celui de la liste 2D, qui reste complète.
  await page.getByRole('button', { name: 'Liste 2D' }).click();
  const row = page.locator('tr').filter({ hasText: info.coord }).first();
  await expect(row.getByText(/Jamais (observée|sondée)/)).toBeVisible();

  await nav.getByRole('button', { name: /^Flotte/ }).click();
  await page.getByRole('button', { name: 'Espionnage', exact: true }).click();
  await page.locator('#fleet-target').selectOption(String(info.targetId));
  await page.getByLabel(/Nombre de Sonde/).fill('1');
  await page.getByRole('button', { name: 'Envoyer la flotte' }).click();
  await confirmFleetSend(page);
  const travelMs = await page.evaluate(() => {
    const game = window.__game;
    if (game === undefined) throw new Error('__game absent');
    const view = game.getView();
    const fleet = [...view.world.fleets].sort((a, b) => b.id - a.id)[0];
    return fleet === undefined ? 0 : fleet.arriveAt - view.world.nowMs;
  });
  expect(travelMs).toBeGreaterThan(0);
  await advance(page, travelMs + 1_000);

  await nav.getByRole('button', { name: /^Galaxie/ }).click();
  await page.getByRole('button', { name: 'Liste 2D' }).click();
  const updated = page.locator('tr').filter({ hasText: info.coord }).first();
  await expect(updated.getByText(/Jamais (observée|sondée)/)).toHaveCount(0);
  await expect(updated.getByText(/à l’instant|il y a/)).toBeVisible();

  await nav.getByRole('button', { name: /^Rapports/ }).click();
  await page.getByRole('tab', { name: 'Missions' }).click();
  const report = page.locator('article.mission-report').filter({ hasText: 'Espionnage' }).first();
  await expect(report.getByText('Vaisseaux observés')).toBeVisible();
  await expect(report.getByText('Défenses observées')).toBeVisible();
  await expect(report.getByText('Chasseur léger')).toBeVisible();
  await expect(report.getByText('Lance-missiles')).toBeVisible();
  await expect(report.getByText(/Ressources observées/)).toBeVisible();
  await expect(report.getByText(/aucun mouvement futur/)).toBeVisible();
});
