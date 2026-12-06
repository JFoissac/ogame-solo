import { describe, expect, it } from 'vitest';
import { catalog } from '@ogame/data';
import {
  Simulation,
  applyCommand,
  buildingCost,
  buildingExemplars,
  computePlanetEconomy,
  copyCost,
  enqueueCopies,
  enqueueModernize,
  exemplarCount,
  mineEnergyUsePerHour,
  mineRatePerHour,
  availableFields,
  hashWorld,
  lowestExemplar,
  MAX_EXEMPLARS,
  migrateWorld,
  stoppedExemplar,
  totalFields,
  usedFields,
  type World,
} from '../src/index.ts';
import { clearBuildings, home, setResources, testWorld } from './helpers.ts';

function worldWithMine(level = 5): { world: World; planet: ReturnType<typeof home> } {
  const world = testWorld();
  const planet = home(world);
  clearBuildings(planet);
  planet.buildings.metalMine = level;
  planet.buildings.solarPlant = 60;
  planet.fields = 200;
  setResources(planet, 1_000_000_000_000, 1_000_000_000_000, 1_000_000_000_000);
  return { world, planet };
}

describe('multi-exemplaires : coûts et champs', () => {
  it('coût du N-ième exemplaire : niveau 1 × 1,25^(N−1)', () => {
    const base = buildingCost(catalog, 'metalMine', 1);
    expect(copyCost(catalog, 'metalMine', 1)).toEqual(base);
    expect(copyCost(catalog, 'metalMine', 2).metal).toBe(Math.floor((base.metal * 5) / 4));
    expect(copyCost(catalog, 'metalMine', 3).metal).toBe(Math.floor((base.metal * 25) / 16));
  });

  it('un exemplaire consomme un champ, une modernisation aucun', () => {
    const { world, planet } = worldWithMine();
    const before = usedFields(planet);
    enqueueCopies(world, catalog, planet, 'metalMine', 1);
    // Le champ est réservé dès l'enqueue par la file.
    expect(usedFields(planet) + planet.buildingQueue.length).toBe(before + 1);
    // Terminer la copie : l'exemplaire apparaît, un champ consommé.
    planet.buildingQueue = [];
    planet.buildingsExtra = { metalMine: [1] };
    expect(usedFields(planet)).toBe(before + 1);
    expect(availableFields(planet)).toBe(totalFields(planet) - usedFields(planet));

    // La modernisation cible l'exemplaire le plus bas : ici l'exemplaire 2.
    const order = enqueueModernize(world, catalog, planet, 'metalMine');
    expect(order.exemplar).toBe(1);
    expect(usedFields(planet)).toBe(before + 1);
    planet.buildingQueue = [];
    planet.buildingsExtra = { metalMine: [2] };
    expect(usedFields(planet)).toBe(before + 1);
  });

  it('plafond de 15 exemplaires et champs refusés', () => {
    const { world, planet } = worldWithMine();
    planet.buildingsExtra = { metalMine: Array.from({ length: 14 }, () => 1) };
    expect(exemplarCount(planet, 'metalMine')).toBe(MAX_EXEMPLARS);
    expect(() => enqueueCopies(world, catalog, planet, 'metalMine', 1)).toThrow(/plafond/);

    const other = worldWithMine();
    other.planet.fields = 30;
    other.planet.buildingsExtra = { metalMine: Array.from({ length: 5 }, () => 1) };
    expect(() => enqueueCopies(other.world, catalog, other.planet, 'metalMine', 1)).toThrow(
      /champs/,
    );
  });
});

describe('multi-exemplaires : production', () => {
  it('production = somme des exemplaires', () => {
    const { world, planet } = worldWithMine(5);
    const single = computePlanetEconomy(catalog, planet, world.empires[0]!.research);
    planet.buildingsExtra = { metalMine: [1] };
    const park = computePlanetEconomy(catalog, planet, world.empires[0]!.research);
    // Un exemplaire niveau 1 ajoute exactement sa production et sa consommation.
    expect(park.ratesMilli.metal - single.ratesMilli.metal).toBe(
      mineRatePerHour(catalog, 'metalMine', 1, planet.maxTemp) * 1000,
    );
    expect(park.energyConsumed - single.energyConsumed).toBe(
      mineEnergyUsePerHour(catalog, 'metalMine', 1),
    );
  });

  it('modernisation : exemplaire ciblé à l’arrêt, les autres produisent', () => {
    const { world, planet } = worldWithMine(5);
    planet.buildingsExtra = { metalMine: [7] };
    const before = computePlanetEconomy(catalog, planet, world.empires[0]!.research);
    world.nowMs = 1_000_000;
    planet.lastAccrualMs = world.nowMs;
    const order = enqueueModernize(world, catalog, planet, 'metalMine');
    // L'exemplaire le plus bas (5) est ciblé et s'arrête.
    expect(order.exemplar).toBe(0);
    expect(stoppedExemplar(planet, 'metalMine', world.nowMs)).toBe(0);
    const during = computePlanetEconomy(catalog, planet, world.empires[0]!.research);
    expect(during.ratesMilli.metal).toBeLessThan(before.ratesMilli.metal);
    // L'autre exemplaire produit toujours.
    expect(during.ratesMilli.metal).toBeGreaterThan(0);
  });

  it('la modernisation termine sur l’exemplaire le plus bas', () => {
    const { world, planet } = worldWithMine(5);
    planet.buildingsExtra = { metalMine: [7, 9] };
    world.nowMs = 1_000_000;
    planet.lastAccrualMs = world.nowMs;
    const order = enqueueModernize(world, catalog, planet, 'metalMine');
    expect(lowestExemplar(planet, 'metalMine')).toEqual({ index: 0, level: 5 });
    expect(order.targetLevel).toBe(6);
    const simulation = new Simulation(world, catalog);
    simulation.advanceTo(world.nowMs + order.durationMs + 1);
    expect(planet.buildings.metalMine).toBe(6);
    expect(buildingExemplars(planet, 'metalMine')).toEqual([6, 7, 9]);
  });

  it('la copie terminée ajoute un niveau 1 et compte un exemplaire', () => {
    const { world, planet } = worldWithMine(4);
    world.nowMs = 1_000_000;
    planet.lastAccrualMs = world.nowMs;
    const orders = enqueueCopies(world, catalog, planet, 'metalMine', 2);
    const simulation = new Simulation(world, catalog);
    simulation.advanceTo(world.nowMs + orders[0]!.durationMs + 1);
    expect(buildingExemplars(planet, 'metalMine')).toEqual([4, 1]);
    simulation.advanceTo(world.nowMs + orders[1]!.durationMs + 2);
    expect(buildingExemplars(planet, 'metalMine')).toEqual([4, 1, 1]);
  });
});

describe('multi-exemplaires : commandes et migration', () => {
  it('la commande copyBuilding valide la quantité', () => {
    const { world, planet } = worldWithMine();
    const result = applyCommand(world, catalog, planet.ownerId, {
      type: 'copyBuilding',
      planetId: planet.id,
      buildingId: 'metalMine',
      count: 3,
    });
    expect(result.ok).toBe(true);
    expect(planet.buildingQueue.filter((order) => order.mode === 'copy')).toHaveLength(3);
  });

  it('refuse un bâtiment unique', () => {
    const { world, planet } = worldWithMine();
    const result = applyCommand(world, catalog, planet.ownerId, {
      type: 'copyBuilding',
      planetId: planet.id,
      buildingId: 'shipyard',
      count: 1,
    });
    expect(result.ok).toBe(false);
  });

  it('migration v14 → v15 : exemplaire 1 conservé, extra vide, hash stable', () => {
    const { world } = worldWithMine(9);
    const raw = JSON.parse(JSON.stringify(world)) as Record<string, unknown>;
    raw['saveVersion'] = 14;
    for (const planet of raw['planets'] as Record<string, unknown>[]) delete planet['buildingsExtra'];
    const first = migrateWorld(raw);
    expect(first.world.saveVersion).toBe(19);
    expect(first.world.planets[0]?.buildingsExtra).toEqual({});
    expect(first.world.planets[0]?.buildings.metalMine).toBe(9);
    const hash = hashWorld(first.world);
    const again = migrateWorld(JSON.parse(JSON.stringify(first.world)));
    expect(hashWorld(again.world)).toBe(hash);
  });

  it('vague de modernisation en cascade : 1 exemplaire à l’arrêt à la fois jusqu’à homogénéisation sans consommer de champ', () => {
    const { world, planet } = worldWithMine(5);
    planet.buildingsExtra = { metalMine: [3, 3] };
    world.nowMs = 1_000_000;
    planet.lastAccrualMs = world.nowMs;
    const fieldsBefore = usedFields(planet);

    const result = applyCommand(world, catalog, planet.ownerId, {
      type: 'modernizeBuilding',
      planetId: planet.id,
      buildingId: 'metalMine',
      wave: true,
    });
    expect(result.ok).toBe(true);
    expect(planet.buildingQueue).toHaveLength(2);
    expect(planet.buildingQueue.map((o) => o.exemplar)).toEqual([1, 2]);
    expect(planet.buildingQueue.map((o) => o.targetLevel)).toEqual([4, 4]);
    expect(usedFields(planet)).toBe(fieldsBefore);

    // Pendant le premier ordre, seul l'exemplaire 1 est à l'arrêt.
    expect(stoppedExemplar(planet, 'metalMine', world.nowMs)).toBe(1);

    const simulation = new Simulation(world, catalog);
    const firstEnd = planet.buildingQueue[0]!.finishAt;
    simulation.advanceTo(firstEnd);
    expect(buildingExemplars(planet, 'metalMine')).toEqual([5, 4, 3]);
    expect(stoppedExemplar(planet, 'metalMine', world.nowMs)).toBe(2);

    const secondEnd = planet.buildingQueue[0]!.finishAt;
    simulation.advanceTo(secondEnd);
    expect(buildingExemplars(planet, 'metalMine')).toEqual([5, 4, 4]);
    expect(stoppedExemplar(planet, 'metalMine', world.nowMs)).toBeNull();
    expect(usedFields(planet)).toBe(fieldsBefore);
  });
});
