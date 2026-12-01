import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { grantFullUnlocks, newGame } from './helpers.ts';

interface MapInfo {
  fps: number;
  calls: number;
  sceneCalls: number;
  quality: 'high' | 'low';
  mode: 'galaxy' | 'system';
  gameMs: number;
  pixelRatio: number;
}

function mapInfo(): MapInfo | null {
  const map = (window as unknown as { __map3d?: { info(): MapInfo } }).__map3d;
  return map === undefined ? null : map.info();
}

test('carte 3D : brouillard, picking, panneaux, filtres et budget de draw calls', async ({ page }) => {
  test.setTimeout(120_000);
  await newGame(page);
  await grantFullUnlocks(page);

  const foreign = await page.evaluate(async () => {
    const game = window.__game;
    if (game === undefined) throw new Error('__game absent');
    const view = game.getView();
    const target = view.world.planets.find(
      (planet) => planet.ownerId !== view.playerEmpireId && !planet.isMoon,
    );
    if (target === undefined) throw new Error('planète étrangère absente');
    const own = view.world.planets.find(
      (planet) => planet.ownerId === view.playerEmpireId && !planet.isMoon,
    );
    if (own === undefined) throw new Error('planète joueur absente');
    own.ships.espionageProbe = Math.max(1, own.ships.espionageProbe);
    await game.command({ type: 'selectPlanet', planetId: own.id });
    return {
      id: target.id,
      ownId: own.id,
      system: target.coord.system,
      coord: `${target.coord.galaxy}:${target.coord.system}:${target.coord.position}`,
      targetCoord: { ...target.coord },
    };
  });

  await page.locator('nav').getByRole('button', { name: /^Galaxie/ }).click();
  await expect(page.locator('[data-map-mode="3d"]')).toBeVisible();
  await expect(page.locator('[data-map-mode="3d"] canvas')).toBeVisible({ timeout: 30_000 });
  await page.waitForFunction(() => {
    const map = (window as unknown as { __map3d?: { info(): MapInfo } }).__map3d;
    return map !== undefined && map.info().fps > 0;
  }, null, { timeout: 30_000 });

  const info = await page.evaluate(mapInfo);
  if (info === null) throw new Error('__map3d absent');
  expect(info.sceneCalls).toBeGreaterThan(0);
  expect(info.sceneCalls).toBeLessThan(150);
  expect(info.calls).toBeLessThan(150);

  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const serious = axe.violations.filter(
    (violation) => violation.impact === 'critical' || violation.impact === 'serious',
  );
  expect(
    serious,
    serious.map((violation) => `${violation.id}: ${violation.help}`).join('\n'),
  ).toEqual([]);

  // Picking par la liste accessible : ouvrir le système de la planète étrangère.
  await page
    .locator('.map3d__system')
    .filter({ hasText: `Système ${foreign.system}` })
    .first()
    .click();
  await expect(page.getByRole('heading', { name: `Système ${foreign.system}` })).toBeVisible();

  const planetButton = page
    .locator('.map3d__planet')
    .filter({ hasText: foreign.coord })
    .first();
  await expect(planetButton).toBeVisible();
  await planetButton.click();

  // Brouillard : aucune flotte, défense ni ressource avant sonde.
  await expect(page.getByText('Jamais observée', { exact: false }).first()).toBeVisible();
  const panel = page.locator('.map3d__detail');
  await expect(panel.getByText('Ressources observées', { exact: false })).toHaveCount(0);

  // Une sonde réelle lève le brouillard par un rapport de simulation daté.
  const travelMs = await page.evaluate(async (info) => {
    const game = window.__game;
    if (game === undefined) throw new Error('__game absent');
    const result = await game.command({
      type: 'launchFleet',
      planetId: info.ownId,
      mission: 'espionage',
      target: { planetId: info.id, coord: info.targetCoord },
      ships: { espionageProbe: 1 },
      cargo: { metal: 0, crystal: 0, deuterium: 0 },
      speedPercent: 100,
    });
    if (!result.ok) throw new Error(`sonde refusée: ${result.message}`);
    const view = game.getView();
    const fleet = view.world.fleets
      .filter((item) => item.mission === 'espionage')
      .sort((a, b) => b.id - a.id)[0];
    if (fleet === undefined) throw new Error('flotte absente');
    return fleet.arriveAt - view.world.nowMs;
  }, foreign);
  expect(travelMs).toBeGreaterThan(0);

  // La flotte en vol est visible et porte une ETA dans la vue système.
  await expect(page.getByText('Flottes du système')).toBeVisible();
  await expect(page.getByText(/entrante/).first()).toBeVisible();
  await expect(page.getByText(/\d+ s/).first()).toBeVisible();

  await page.evaluate(async (ms) => {
    const game = window.__game;
    if (game === undefined) throw new Error('__game absent');
    await game.advanceBy(ms + 1_000);
  }, travelMs);

  await expect(panel.getByText('Sonde d’espionnage', { exact: false }).first()).toBeVisible();
  await expect(panel.getByText('Ressources observées', { exact: false })).toBeVisible();

  // Échap revient à la galaxie : les filtres y sont, pas en vue Système.
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { name: /Galaxie 1/ })).toBeVisible();
  await expect(page.getByLabel('Relations')).toBeVisible();

  // Filtres : relations et activité sont des cases réelles, pas des boutons morts.
  await page.getByLabel('Relations').uncheck();
  await page.getByLabel('Activité').uncheck();
  await page.getByLabel('Militaire').check();

  await page.locator('.map3d__stage').focus();
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: 'Reprendre' })).toBeVisible();

  // La vue 2D existante reste disponible et complète.
  await page.getByRole('button', { name: 'Liste 2D' }).click();
  await expect(page.locator('[data-map-mode="2d"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Systèmes habités' })).toBeVisible();
});

test('carte 3D : l’horloge de jeu continue d’avancer sans nouvelle référence de monde', async ({ page }) => {
  test.setTimeout(120_000);
  await newGame(page);
  await grantFullUnlocks(page);
  await page.locator('nav').getByRole('button', { name: /^Galaxie/ }).click();
  await page.locator('[data-map-mode="3d"] canvas').waitFor({ timeout: 30_000 });
  await page.waitForFunction(() => {
    const map = (window as unknown as { __map3d?: { info(): MapInfo } }).__map3d;
    return map !== undefined && map.info().fps > 0;
  }, null, { timeout: 30_000 });

  // En mode local, le monde est avancé en place : la référence ne change pas,
  // seul `world.nowMs` bouge. On dépasse la fenêtre d'extrapolation de 2 s pour
  // prouver que l'horloge continue de suivre les ticks du serveur.
  await page.waitForTimeout(2_500);
  const first = await page.evaluate(mapInfo);
  await page.waitForTimeout(2_500);
  const second = await page.evaluate(mapInfo);
  if (first === null || second === null) throw new Error('__map3d absent');
  expect(second.gameMs - first.gameMs).toBeGreaterThan(1_500);
});

test('carte 3D : une perte de contexte WebGL propose le repli 2D', async ({ page }) => {
  test.setTimeout(120_000);
  await newGame(page);
  await grantFullUnlocks(page);
  await page.locator('nav').getByRole('button', { name: /^Galaxie/ }).click();
  const canvas = page.locator('[data-map-mode="3d"] canvas');
  await canvas.waitFor({ timeout: 30_000 });
  await page.waitForFunction(() => {
    const map = (window as unknown as { __map3d?: { info(): MapInfo } }).__map3d;
    return map !== undefined && map.info().fps > 0;
  }, null, { timeout: 30_000 });

  await canvas.evaluate((element) => {
    element.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
  });
  await expect(page.getByRole('alert')).toContainText(/WebGL/i);
  await page.getByRole('button', { name: 'Revenir à la vue 2D' }).click();
  await expect(page.locator('[data-map-mode="2d"]')).toBeVisible();
});

test('carte 3D : la basse qualité applique le sous-échantillonnage 0,5', async ({ page }) => {
  test.setTimeout(120_000);
  await newGame(page);
  await grantFullUnlocks(page);
  await page.locator('nav').getByRole('button', { name: /^Galaxie/ }).click();
  await page.locator('[data-map-mode="3d"] canvas').waitFor({ timeout: 30_000 });
  await page.waitForFunction(() => {
    const map = (window as unknown as { __map3d?: { info(): MapInfo } }).__map3d;
    return map !== undefined && map.info().fps > 0;
  }, null, { timeout: 30_000 });

  await page.getByLabel('Haute qualité').uncheck();
  await page.waitForFunction(() => {
    const map = (window as unknown as { __map3d?: { info(): MapInfo } }).__map3d;
    return map !== undefined && map.info().quality === 'low' && map.info().pixelRatio === 0.5;
  }, null, { timeout: 5_000 });
  const info = await page.evaluate(mapInfo);
  expect(info?.pixelRatio).toBe(0.5);
});

test('mobile 390 px : repli 2D par défaut puis 3D basse qualité sans débordement', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await newGame(page);
  await grantFullUnlocks(page);
  await page.locator('nav').getByRole('button', { name: /^Galaxie/ }).click();

  await expect(page.locator('[data-map-mode="2d"]')).toBeVisible();
  let overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(overflow.scrollWidth).toBe(overflow.innerWidth);

  await page.getByRole('button', { name: 'Carte 3D' }).click();
  await page.locator('[data-map-mode="3d"] canvas').waitFor({ timeout: 30_000 });
  await page.waitForFunction(() => {
    const map = (window as unknown as { __map3d?: { info(): MapInfo } }).__map3d;
    return map !== undefined && map.info().fps > 0;
  }, null, { timeout: 30_000 });
  const info = await page.evaluate(mapInfo);
  expect(info?.quality).toBe('low');
  expect(info?.pixelRatio).toBe(0.5);
  overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(overflow.scrollWidth).toBe(overflow.innerWidth);
});
