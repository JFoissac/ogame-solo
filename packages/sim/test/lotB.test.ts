import { describe, expect, it } from 'vitest';
import { catalog } from '@ogame/data';
import {
  DEFAULT_CONFIG,
  ITEMS,
  RELIC_FORGE_COSTS,
  computePlanetEconomy,
  createWorld,
  satelliteEnergy,
} from '../src/index.ts';
import { orderGrantsCell } from '../src/retention/orders.ts';
import { expeditionKind, resolveExpedition } from '../src/expeditions.ts';
import { zeroShips } from '../src/state.ts';
import { home, testWorld } from './helpers.ts';
import type { Fleet, World } from '../src/types.ts';

function fleetStub(id: number): Fleet {
  return {
    id,
    ownerId: 0,
    originPlanetId: 1,
    targetPlanetId: null,
    targetCoord: { galaxy: 1, system: 1, position: 16 },
    mission: 'expedition',
    ships: { ...zeroShips(), lightFighter: 100, smallCargo: 20 },
    cargo: { metal: 0, crystal: 0, deuterium: 0 },
    departAt: 0,
    arriveAt: 0,
    returnAt: 0,
    status: 'outbound',
    fuelMilli: 0,
    speedPercent: 100,
    slowestSpeed: 10,
    combatId: null,
    fuelRefunded: false,
    stationedAt: null,
  };
}

function humanWorld(): World {
  const world = createWorld(
    { ...DEFAULT_CONFIG, seed: 7, empireCount: 2, humanEmpireId: 0 },
    catalog,
  );
  world.queue = [];
  return world;
}

function expeditionItems(world: World, draws: number): string[] {
  const empire = world.empires[0];
  if (empire === undefined) throw new Error('empire absent');
  const items: string[] = [];
  for (let index = 0; index < draws; index += 1) {
    const result = resolveExpedition(catalog, world, fleetStub(index + 1), empire);
    if (result.itemId !== undefined) items.push(result.itemId);
  }
  return items;
}

describe('lot B — énergie des satellites', () => {
  it('dix satellites ajoutent dix fois l’énergie d’un satellite', () => {
    const world = testWorld(2);
    const planet = home(world, 0);
    const empire = world.empires[0]!;
    const before = computePlanetEconomy(catalog, planet, empire.research);
    const perUnit = satelliteEnergy(planet.maxTemp);
    planet.ships.solarSatellite = 10;
    const after = computePlanetEconomy(catalog, planet, empire.research);
    expect(after.energyProduced - before.energyProduced).toBe(10 * perUnit);
    expect(before.energyConsumed).toBe(after.energyConsumed);
  });
});

describe('lot B — sources des cellules d’accélération (D123)', () => {
  it('les expéditions ne donnent plus de cellule sur 10 000 tirages', () => {
    const world = humanWorld();
    const items = expeditionItems(world, 10_000);
    expect(items.length).toBeGreaterThan(0);
    expect(items).not.toContain('boostCell');
  });

  it('le cadeau et les ordres du jour restent des sources possibles', () => {
    const boost = ITEMS.find((item) => item.id === 'boostCell');
    expect(boost?.droppable).toBe(false);
    expect(boost?.name).toMatch(/cellule/i);
    // Le tirage d'objet du cadeau (rollItem) garde boostCell dans son pool
    // commun ; celui des ordres est un 10 % testé ci-dessous.
    const hits = Array.from({ length: 10_000 }, (_, index) =>
      orderGrantsCell(42, Math.floor(index / 10), index % 10),
    ).filter(Boolean).length;
    expect(hits).toBeGreaterThan(800);
    expect(hits).toBeLessThan(1200);
  });

  it('la forge à reliques ne propose plus de cellule', () => {
    expect('boostCell' in RELIC_FORGE_COSTS).toBe(false);
    expect(Object.keys(RELIC_FORGE_COSTS).sort()).toEqual([
      'researchCatalyst',
      'terraformSeed',
    ]);
  });

  it('les plages d’expédition restent inchangées', () => {
    expect(expeditionKind(56, 100_000)).toBe('item');
  });
});
