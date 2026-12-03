import { describe, expect, it } from 'vitest';
import { catalog } from '@ogame/data';
import {
  applyCommand,
  buildingCost,
  buildingTimeMs,
  computePlanetEconomy,
  createWorld,
  DEFAULT_CONFIG,
  researchCost,
  Simulation,
} from '../src/index.ts';

const MIN = 60_000;

function guidedStart() {
  const world = createWorld(
    { ...DEFAULT_CONFIG, seed: 42, empireCount: 10, humanEmpireId: 0 },
    catalog,
  );
  world.plannedEndMs = 0;
  const planet = world.planets.find((item) => item.ownerId === 0 && !item.isMoon);
  if (planet === undefined) throw new Error('capitale absente');
  const empire = world.empires[0];
  if (empire === undefined) throw new Error('empire absent');
  const sim = new Simulation(world, catalog);
  const initialBuildings = { ...planet.buildings };
  const initialResearch = { ...empire.research };
  const timeline: { at: number; action: string }[] = [];
  let maxWait = 0;
  let energyStart: number | null = null;
  let energyDone: number | null = null;
  let combustionDone: number | null = null;

  const rates = () => computePlanetEconomy(catalog, planet, empire.research).ratesMilli;

  const waitAffordable = (cost: { metal: number; crystal: number; deuterium: number }): void => {
    const current = rates();
    let wait = 0;
    for (const key of ['metal', 'crystal', 'deuterium'] as const) {
      const deficit = cost[key] * 1000 - planet.resources[key];
      if (deficit <= 0) continue;
      if (current[key] <= 0) throw new Error(`attente impossible sur ${key}`);
      wait = Math.max(wait, Math.ceil((deficit * 3_600_000) / current[key]));
    }
    maxWait = Math.max(maxWait, wait);
    if (wait > 0) sim.advanceTo(world.nowMs + wait);
  };

  const checkEnergy = (): void => {
    const economy = computePlanetEconomy(catalog, planet, empire.research);
    expect(
      economy.energyProduced,
      `déficit après ${timeline[timeline.length - 1]?.action ?? 'départ'}`,
    ).toBeGreaterThanOrEqual(economy.energyConsumed);
  };

  const build = (id: string): void => {
    const level = planet.buildings[id as keyof typeof planet.buildings] + 1;
    waitAffordable(buildingCost(catalog, id as never, level));
    const result = applyCommand(world, catalog, 0, {
      type: 'enqueueBuilding',
      planetId: planet.id,
      buildingId: id as never,
    });
    if (!result.ok) throw new Error(`construction ${id}: ${result.message}`);
    const order = planet.buildingQueue.find((item) => item.buildingId === id);
    if (order === undefined) throw new Error(`ordre ${id} absent`);
    sim.advanceTo(order.finishAt);
    checkEnergy();
    timeline.push({ at: world.nowMs, action: `${id} ${level}` });
  };

  const research = (id: string): void => {
    const level = empire.research[id as keyof typeof empire.research] + 1;
    waitAffordable(researchCost(catalog, id as never, level));
    const result = applyCommand(world, catalog, 0, {
      type: 'enqueueResearch',
      researchId: id as never,
    });
    if (!result.ok) throw new Error(`recherche ${id}: ${result.message}`);
    const order = empire.researchOrder;
    if (order === null) throw new Error(`recherche ${id} non démarrée`);
    if (energyStart === null) energyStart = world.nowMs;
    sim.advanceTo(order.finishAt);
    if (id === 'energyTechnology') energyDone = world.nowMs;
    if (id === 'combustionDrive') combustionDone = world.nowMs;
    timeline.push({ at: world.nowMs, action: `${id} ${level}` });
  };

  return {
    world,
    planet,
    empire,
    sim,
    initialBuildings,
    initialResearch,
    timeline,
    build,
    research,
    checkEnergy,
    getMaxWait: () => maxWait,
    getEnergyStart: () => energyStart,
    getEnergyDone: () => energyDone,
    getCombustionDone: () => combustionDone,
    start: world.nowMs,
  };
}

describe('équilibrage du début de partie', () => {
  it('tient la frise d’ouverture sans déficit ni attente > 30 min', () => {
    const run = guidedStart();
    run.build('metalMine');
    run.build('metalMine');
    run.build('crystalMine');
    run.build('solarPlant');
    run.build('solarPlant');
    run.build('researchLab');
    // Le laboratoire existe et Énergie 1 démarre après les six premiers
    // bâtiments (~86 min avec le diviseur 800), sous la barre des 100 min.
    run.research('energyTechnology');
    expect(run.getEnergyStart()).not.toBeNull();
    expect(run.getEnergyStart()! - run.start).toBeLessThanOrEqual(100 * MIN);
    run.research('combustionDrive');
    run.research('computerTechnology');
    // Diviseurs D118 (800 / 400) : l'ouverture reste sous 2 h 30 pour Énergie 1
    // et 3 h 45 pour le Combustion, sans attente de ressources.
    expect(run.getEnergyDone()! - run.start).toBeLessThanOrEqual(160 * MIN);
    expect(run.getCombustionDone()! - run.start).toBeLessThanOrEqual(230 * MIN);

    for (const id of [
      'metalMine',
      'crystalMine',
      'solarPlant',
      'deuteriumSynthesizer',
      'deuteriumSynthesizer',
      'metalMine',
      'metalMine',
      'crystalMine',
    ]) {
      run.build(id);
    }

    // Fin de la séquence scriptée : 14 améliorations, sans déficit d'énergie.
    expect(run.getMaxWait()).toBeLessThanOrEqual(30 * MIN);
    expect(run.planet.buildings.metalMine).toBeGreaterThanOrEqual(8);
    expect(run.planet.buildings.crystalMine).toBeGreaterThanOrEqual(5);
    expect(run.planet.buildings.solarPlant).toBeGreaterThanOrEqual(6);
    expect(run.planet.buildings.researchLab).toBeGreaterThanOrEqual(1);

    const gainedBuildings = (
      Object.keys(run.initialBuildings) as (keyof typeof run.planet.buildings)[]
    ).reduce(
      (total, id) =>
        total + Math.max(0, run.planet.buildings[id] - run.initialBuildings[id]),
      0,
    );
    expect(gainedBuildings).toBeGreaterThanOrEqual(14);
    const gainedResearch = (
      Object.keys(run.initialResearch) as (keyof typeof run.empire.research)[]
    ).reduce(
      (total, id) => total + Math.max(0, run.empire.research[id] - run.initialResearch[id]),
      0,
    );
    expect(gainedResearch).toBeGreaterThanOrEqual(3);
  });

  it('applique la formule OGame 1× aux niveaux 8–10', () => {
    for (const level of [8, 9, 10]) {
      expect(buildingTimeMs(catalog, 'metalMine', level, 2, 0)).toBeGreaterThan(10 * MIN);
    }
    expect(buildingTimeMs(catalog, 'metalMine', 9, 2, 0)).toBeGreaterThan(
      buildingTimeMs(catalog, 'metalMine', 8, 2, 0),
    );
  });

  it('garde le cadeau quotidien au plancher 1500 / 1000 / 500', async () => {
    const { claimDailyGift, createWorld: makeWorld, DEFAULT_CONFIG: config } = await import(
      '../src/index.ts'
    );
    const world = makeWorld(
      { ...config, seed: 3, empireCount: 2, humanEmpireId: 0 },
      catalog,
    );
    const planet = world.planets.find((item) => item.ownerId === 0);
    if (planet === undefined) throw new Error('capitale absente');
    planet.resources = { metal: 0, crystal: 0, deuterium: 0 };
    const result = claimDailyGift(world, catalog, 0);
    expect(result.reward.metal).toBeGreaterThanOrEqual(1_500_000);
    expect(result.reward.crystal).toBeGreaterThanOrEqual(1_000_000);
    expect(result.reward.deuterium).toBeGreaterThanOrEqual(500_000);
  });
});
