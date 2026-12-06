import { describe, expect, it } from 'vitest';
import { catalog } from '@ogame/data';
import {
  Simulation,
  applyCommand,
  cargoCapacity,
  checkUnit,
  computePlanetEconomy,
  createWorld,
  DEFAULT_CONFIG,
  deriveRng,
  enqueueUnit,
  migrateWorld,
  miningDroneCap,
  nextInt,
  unitTimeMs,
} from '../src/index.ts';
import { clearBuildings, home, setResources, testWorld } from './helpers.ts';

describe('Phase 3b : unités de masse Jour 1', () => {
  it('miningDrone : Chantier 1, +0,15 % prod mines, plafonné à 10 × exemplaires des 3 mines', () => {
    const world = testWorld(1);
    const planet = home(world);
    clearBuildings(planet);
    planet.buildings.shipyard = 1;
    planet.buildings.metalMine = 5;
    planet.buildings.crystalMine = 4;
    planet.buildingsExtra = { metalMine: [3] };
    planet.buildings.solarPlant = 30;
    setResources(planet, 10_000_000, 10_000_000, 10_000_000);

    // 2 exemplaires metalMine + 1 exemplaire crystalMine + 0 deuteriumSynthesizer = 3 mines -> cap 30
    expect(miningDroneCap(planet)).toBe(30);
    expect(unitTimeMs(catalog, 'miningDrone', 1, 0)).toBe(30_000);

    const empire = world.empires[0];
    if (empire === undefined) throw new Error('empire absent');
    const baseEco = computePlanetEconomy(catalog, planet, empire.research);
    planet.ships.miningDrone = 20; // +3 % (20 * 0.15 %)
    const boostedEco = computePlanetEconomy(catalog, planet, empire.research);
    expect(boostedEco.ratesMilli.metal).toBeGreaterThan(baseEco.ratesMilli.metal);

    // Plafond respecté : 20 possédés + 11 demandés > 30 refusé
    const blocked = checkUnit(world, catalog, planet, 'miningDrone', 11);
    expect(blocked.ok).toBe(false);
    expect(blocked.reason).toContain('30');

    const allowed = checkUnit(world, catalog, planet, 'miningDrone', 10);
    expect(allowed.ok).toBe(true);
  });

  it('combatDrone : Chantier 1, durée 45 s, constructible en masse Jour 1', () => {
    const world = testWorld(1);
    const planet = home(world);
    clearBuildings(planet);
    planet.buildings.shipyard = 1;
    setResources(planet, 100_000_000, 100_000_000, 0);

    expect(unitTimeMs(catalog, 'combatDrone', 1, 0)).toBe(45_000);
    const order = enqueueUnit(world, catalog, planet, 'combatDrone', 50);
    expect(order.count).toBe(50);
    const sim = new Simulation(world, catalog);
    sim.advanceTo(order.finishAt + 1);
    expect(planet.ships.combatDrone).toBe(50);
  });
});

describe('Phase 4b : Overclock 6 % (RNG isolé) & Micro-modules 1 clic', () => {
  it('déclenche une Surcharge de chantier sur le flux RNG isolé overclock (remboursement 15 % ou +1 unité)', () => {
    // Trouver une graine dont le tirage ('overclock', 1) tombe dans < 6
    let winningSeed = 0;
    for (let seed = 1; seed < 500; seed += 1) {
      if (nextInt(deriveRng(seed, 'overclock', 1), 100) < 6) {
        winningSeed = seed;
        break;
      }
    }
    expect(winningSeed).toBeGreaterThan(0);

    const world = createWorld({ ...DEFAULT_CONFIG, seed: winningSeed, humanEmpireId: 0 }, catalog);
    const planet = home(world);
    planet.buildings.shipyard = 1;
    planet.buildings.metalStorage = 10;
    planet.buildings.crystalStorage = 10;
    setResources(planet, 1_000_000_000, 1_000_000_000, 1_000_000_000);

    // Order id 1 : bâtiment joueur -> remboursement 15 % + journal
    const buildRes = applyCommand(world, catalog, 0, {
      type: 'enqueueBuilding',
      planetId: planet.id,
      buildingId: 'metalMine',
    });
    expect(buildRes.ok).toBe(true);
    const order = planet.buildingQueue[0];
    if (order === undefined) throw new Error('ordre absent');
    expect(order.id).toBe(1);
    const sim = new Simulation(world, catalog);
    sim.advanceTo(order.finishAt);

    expect(
      world.journal.some((entry) => entry.text.includes('⚡ SURCHARGE DE CHANTIER')),
    ).toBe(true);

    // Trouver un orderId futur qui déclenche aussi l'overclock sur le chantier (+1 unité gratuite)
    let unitSeed = 0;
    for (let seed = 1; seed < 500; seed += 1) {
      if (nextInt(deriveRng(seed, 'overclock', 1), 100) < 6) {
        unitSeed = seed;
        break;
      }
    }
    const shipWorld = createWorld({ ...DEFAULT_CONFIG, seed: unitSeed, humanEmpireId: 0 }, catalog);
    const shipPlanet = home(shipWorld);
    shipPlanet.buildings.shipyard = 1;
    setResources(shipPlanet, 1_000_000_000, 1_000_000_000, 0);
    const shipRes = applyCommand(shipWorld, catalog, 0, {
      type: 'enqueueUnit',
      planetId: shipPlanet.id,
      unitId: 'combatDrone',
      count: 2,
    });
    expect(shipRes.ok).toBe(true);
    const shipOrder = shipPlanet.shipyardQueue[0];
    if (shipOrder === undefined) throw new Error('ordre chantier absent');
    expect(shipOrder.id).toBe(1);
    new Simulation(shipWorld, catalog).advanceTo(shipOrder.finishAt);
    expect(shipPlanet.ships.combatDrone).toBe(3);
    expect(
      shipWorld.journal.some((entry) => entry.text.includes('⚡ SURCHARGE DE CHANTIER')),
    ).toBe(true);
  });

  it('micro-modules 1 clic instantanés : Foreuses calibrées (+2 % Métal), Soutes compressées (+5 % cargos), rétrocompatibilité v18', () => {
    const world = createWorld({ ...DEFAULT_CONFIG, seed: 42, humanEmpireId: 0 }, catalog);
    const planet = home(world);
    setResources(planet, 100_000_000, 100_000_000, 100_000_000);

    const empire = world.empires[0];
    if (empire === undefined) throw new Error('empire absent');
    const beforeMetal = computePlanetEconomy(catalog, planet, empire.research).ratesMilli.metal;
    const mod1 = applyCommand(world, catalog, 0, {
      type: 'buyModule',
      moduleId: 'calibratedDrills',
      planetId: planet.id,
    });
    expect(mod1.ok).toBe(true);
    expect(planet.modules?.calibratedDrills).toBe(1);
    const afterMetal = computePlanetEconomy(catalog, planet, empire.research).ratesMilli.metal;
    expect(afterMetal).toBeGreaterThan(beforeMetal);

    const mod2 = applyCommand(world, catalog, 0, {
      type: 'buyModule',
      moduleId: 'compressedCargo',
    });
    expect(mod2.ok).toBe(true);
    expect(empire.modules?.compressedCargo).toBe(1);
    expect(cargoCapacity(catalog, { smallCargo: 10 }, 5)).toBe(52_500);

    // Rétrocompatibilité v18 : une sauvegarde v18 sans `miningDrone`/`combatDrone`/`modules` migre proprement
    const raw = JSON.parse(JSON.stringify(world)) as Record<string, unknown>;
    for (const p of raw['planets'] as Record<string, unknown>[]) {
      delete p['modules'];
      const ships = p['ships'] as Record<string, unknown>;
      delete ships['miningDrone'];
      delete ships['combatDrone'];
    }
    for (const e of raw['empires'] as Record<string, unknown>[]) {
      delete e['modules'];
    }
    const migrated = migrateWorld(raw);
    expect(migrated.world.saveVersion).toBe(19);
    expect(migrated.world.planets[0]?.ships.miningDrone).toBe(0);
    expect(migrated.world.planets[0]?.ships.combatDrone).toBe(0);
  });
});
