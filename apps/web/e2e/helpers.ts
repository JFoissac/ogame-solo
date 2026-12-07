import type { Page } from '@playwright/test';

/**
 * Ferme la popup « Cadeau quotidien » ouverte automatiquement au chargement.
 * Le clic « Plus tard » ne réclame rien et n'altère pas l'état du jeu.
 */
export async function dismissDailyGift(page: Page): Promise<void> {
  const modal = page.getByRole('dialog', { name: /Cadeau quotidien disponible/ });
  // La popup peut s'ouvrir juste après le rendu du tableau de bord.
  await modal.waitFor({ state: 'visible', timeout: 750 }).catch(() => undefined);
  if ((await modal.count()) === 0) return;
  const later = modal.getByRole('button', { name: 'Plus tard' });
  if ((await later.count()) > 0) {
    await later.click();
  } else {
    await modal.getByRole('button', { name: 'Fermer' }).click();
  }
  await modal.waitFor({ state: 'detached', timeout: 5_000 }).catch(() => undefined);
}

export async function newGame(
  page: Page,
  empireIndex = 0,
  options: { tutorial?: boolean } = {},
): Promise<void> {
  if (options.tutorial !== true) {
    await page.addInitScript(() => {
      localStorage.setItem('hs-tutorial-skip', '1');
    });
  } else {
    await page.addInitScript(() => {
      localStorage.removeItem('hs-tutorial-skip');
    });
  }
  await page.goto('/');
  await page.waitForTimeout(400);
  const fonder = page.getByRole('button', { name: 'Fonder mon empire' });
  if ((await fonder.count()) > 0) {
    if (empireIndex > 0) {
      await page.getByRole('button', { name: /Choisir un autre monde/ }).click();
      await page.locator(`#empire-${empireIndex}`).check();
    }
    await fonder.click();
  }
  await page.getByRole('heading', { name: 'Tableau de bord' }).waitFor({ timeout: 30_000 });
  await page.waitForTimeout(150);
  await dismissDailyGift(page);
}

/** Confirme la modale récapitulative ouverte par « Envoyer la flotte ». */
export async function confirmFleetSend(page: Page): Promise<void> {
  const dialog = page.getByRole('dialog', { name: /Récapitulatif de la flotte/ });
  await dialog.getByRole('button', { name: 'Envoyer', exact: true }).click();
  await dialog.waitFor({ state: 'detached', timeout: 10_000 }).catch(() => undefined);
}

export async function advance(page: Page, gameMs: number): Promise<void> {
  await page.evaluate(async (ms) => {
    const game = window.__game;
    if (game === undefined) throw new Error('__game absent');
    await game.advanceBy(ms);
  }, gameMs);
  // Un saut de jour de jeu rouvre la popup Cadeau : on la referme pour les
  // specs qui continuent à cliquer, sans modifier le comportement produit.
  await page.waitForTimeout(100);
  await dismissDailyGift(page);
}

export async function grantResources(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const game = window.__game;
    if (game === undefined) throw new Error('__game absent');
    const view = game.getView();
    const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
    if (planet === undefined) throw new Error('planète absente');
    planet.resources = { metal: 500_000_000, crystal: 500_000_000, deuterium: 500_000_000 };
    planet.buildings.metalStorage = 12;
    planet.buildings.crystalStorage = 12;
    planet.buildings.deuteriumTank = 12;
    await game.command({ type: 'selectPlanet', planetId: planet.id });
  });
}

export async function grantFullUnlocks(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const game = window.__game;
    if (game === undefined) throw new Error('__game absent');
    const view = game.getView();
    const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
    if (planet === undefined) throw new Error('planète absente');
    planet.resources = { metal: 500_000_000, crystal: 500_000_000, deuterium: 500_000_000 };
    planet.buildings.metalStorage = 12;
    planet.buildings.crystalStorage = 12;
    planet.buildings.deuteriumTank = 12;
    planet.buildings.roboticsFactory = 2;
    planet.buildings.shipyard = 2;
    planet.buildings.researchLab = 1;
    planet.buildings.diplomaticOutpost = 1;
    planet.ships.lightFighter = 2;
    const empire = view.world.empires[view.playerEmpireId];
    if (empire !== undefined) {
      empire.research.energyTechnology = 1;
      empire.research.combustionDrive = 1;
      empire.research.computerTechnology = 1;
      empire.relations['1'] = {
        state: 'peace',
        score: 10,
        grudge: 0,
        lastChangeAt: 0,
        warsDeclared: 0,
        peaceOffers: 1,
        lastBetrayalAt: null,
        proposal: null,
      };
    }
    const moon = JSON.parse(JSON.stringify(planet)) as typeof planet;
    moon.id = planet.id + 100_000;
    moon.name = 'Lune de test';
    moon.isMoon = true;
    moon.moonDiameter = 8_366;
    moon.fields = 40;
    moon.buildings = { ...planet.buildings, lunarBase: 1, sensorPhalanx: 1, jumpGate: 1 };
    moon.defenses = Object.fromEntries(
      Object.keys(planet.defenses).map((key) => [key, 0]),
    ) as typeof planet.defenses;
    moon.ships = Object.fromEntries(
      Object.keys(planet.ships).map((key) => [key, 0]),
    ) as typeof planet.ships;
    moon.resources = { metal: 0, crystal: 0, deuterium: 10_000_000 };
    moon.buildingQueue = [];
    moon.shipyardQueue = [];
    moon.jumpGateReadyAt = 0;
    view.world.planets.push(moon);
    view.world.fleets.push({
      id: 999_001,
      ownerId: view.playerEmpireId,
      originPlanetId: planet.id,
      targetPlanetId: null,
      targetCoord: planet.coord,
      mission: 'transport',
      ships: {} as never,
      cargo: { metal: 0, crystal: 0, deuterium: 0 },
      departAt: 0,
      arriveAt: 0,
      returnAt: null,
      status: 'stationed',
      fuelMilli: 0,
      speedPercent: 100,
      slowestSpeed: 0,
      combatId: null,
      fuelRefunded: false,
      stationedAt: 0,
    });
    await game.command({ type: 'selectPlanet', planetId: planet.id });
  });
}

export async function grantResourcesAndInfrastructure(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const game = window.__game;
    if (game === undefined) throw new Error('__game absent');
    const view = game.getView();
    const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
    if (planet === undefined) throw new Error('planète absente');
    planet.resources = { metal: 500_000_000, crystal: 500_000_000, deuterium: 500_000_000 };
    planet.buildings.metalStorage = 10;
    planet.buildings.crystalStorage = 10;
    planet.buildings.deuteriumTank = 10;
    planet.buildings.roboticsFactory = 2;
    planet.buildings.shipyard = 2;
    planet.buildings.researchLab = 1;
    const empire = view.world.empires[view.playerEmpireId];
    if (empire !== undefined) {
      empire.research.energyTechnology = 1;
      empire.research.combustionDrive = 1;
    }
    await game.command({ type: 'selectPlanet', planetId: planet.id });
  });
}

export async function grantMissionFleet(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const game = window.__game;
    if (game === undefined) throw new Error('__game absent');
    const view = game.getView();
    const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
    if (planet === undefined) throw new Error('planète absente');
    planet.ships.smallCargo = 10;
    planet.ships.recycler = 4;
    planet.ships.espionageProbe = 4;
    planet.ships.lightFighter = 4;
    planet.buildings.roboticsFactory = 2;
    planet.buildings.shipyard = 1;
    planet.resources = { metal: 500_000_000, crystal: 500_000_000, deuterium: 500_000_000 };
    planet.buildings.metalStorage = 12;
    planet.buildings.crystalStorage = 12;
    planet.buildings.deuteriumTank = 12;
    const empire = view.world.empires[view.playerEmpireId];
    if (empire !== undefined) empire.research.computerTechnology = 6;
    view.world.debrisFields.push({
      galaxy: 1,
      system: 2,
      position: 4,
      metal: 5_000,
      crystal: 2_000,
    });
    await game.command({ type: 'selectPlanet', planetId: planet.id });
  });
}

export interface InjectedCombat {
  journal: unknown;
  record: { id: number; at: number; attackerId: number };
}

export async function injectCombat(page: Page, fixture: InjectedCombat): Promise<void> {
  await page.evaluate(async (data) => {
    const game = window.__game;
    if (game === undefined) throw new Error('__game absent');
    const view = game.getView();
    const record = { ...data.record, attackerId: view.playerEmpireId } as {
      id: number;
      at: number;
    } & Record<string, unknown>;
    (view.world.combats as unknown[]).push(record);
    (view.world.combatJournals as unknown[]).push({
      combatId: record.id,
      at: record.at,
      journal: data.journal,
    });
    await game.advanceBy(0);
  }, fixture);
}
