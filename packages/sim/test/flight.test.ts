import { describe, expect, it } from 'vitest';
import { catalog } from '@ogame/data';
import {
  findPlanetAt,
  isFreeCoordinate,
  launchFleet,
  zeroResources,
} from '../src/index.ts';
import { clearBuildings, home, setResources, sim, testWorld } from './helpers.ts';

describe('flottes', () => {
  it('transport : cargaison livrée puis flotte de retour', () => {
    const world = testWorld(2);
    const origin = home(world, 0);
    const target = home(world, 1);
    clearBuildings(origin);
    setResources(origin, 1_000_000_000, 1_000_000_000, 1_000_000_000);
    origin.lastAccrualMs = 0;
    origin.ships.smallCargo = 5;
    target.lastAccrualMs = 0;
    const targetBefore = target.resources.metal;

    const fleet = launchFleet(
      world,
      catalog,
      0,
      origin.id,
      { planetId: target.id, coord: target.coord },
      'transport',
      { smallCargo: 5 },
      { metal: 50_000, crystal: 0, deuterium: 0 },
    );
    expect(origin.ships.smallCargo).toBe(0);
    expect(world.fleets).toHaveLength(1);

    sim(world).advanceTo(fleet.arriveAt);
    expect(target.resources.metal).toBeGreaterThan(targetBefore);
    expect(fleet.status).toBe('returning');

    sim(world).advanceTo(fleet.returnAt ?? fleet.arriveAt);
    expect(world.fleets).toHaveLength(0);
    expect(origin.ships.smallCargo).toBe(5);
  });

  it('attaque : butin, rapport et retour', () => {
    const world = testWorld(2);
    const origin = home(world, 0);
    const target = home(world, 1);
    clearBuildings(origin);
    setResources(origin, 1_000_000, 1_000_000, 1_000_000);
    origin.lastAccrualMs = 0;
    origin.ships.lightFighter = 10;
    setResources(target, 100_000_000, 100_000_000, 100_000_000);
    target.lastAccrualMs = 0;

    const fleet = launchFleet(
      world,
      catalog,
      0,
      origin.id,
      { planetId: target.id, coord: target.coord },
      'attack',
      { lightFighter: 10 },
    );
    sim(world).advanceTo(fleet.arriveAt);
    expect(world.stats.combats).toBe(1);
    expect(target.resources.metal).toBeLessThan(100_000_000);
    expect(world.empires[1]!.stats.raidsSurvived).toBe(1);
    expect(world.journal.some((entry) => entry.kind === 'combat')).toBe(true);
    sim(world).advanceTo(fleet.returnAt ?? fleet.arriveAt);
    expect(origin.ships.lightFighter).toBeGreaterThan(0);
  });

  it('colonisation : nouvelle planète, vaisseau colon consommé', () => {
    const world = testWorld(2);
    const empire = world.empires[0]!;
    const origin = home(world, 0);
    clearBuildings(origin);
    setResources(origin, 1_000_000_000, 1_000_000_000, 1_000_000_000);
    origin.lastAccrualMs = 0;
    origin.ships.colonyShip = 1;
    origin.ships.smallCargo = 2;
    empire.research.astrophysics = 1;

    let coord: { galaxy: number; system: number; position: number } | null = null;
    for (let system = 1; system <= 120 && coord === null; system += 1) {
      for (let position = 4; position <= 12; position += 1) {
        const candidate = { galaxy: 1, system, position };
        if (isFreeCoordinate(world, candidate)) {
          coord = candidate;
          break;
        }
      }
    }
    if (coord === null) throw new Error('aucune coordonnée libre');

    const fleet = launchFleet(
      world,
      catalog,
      0,
      origin.id,
      { planetId: null, coord },
      'colonize',
      { colonyShip: 1, smallCargo: 1 },
    );
    const before = world.planets.length;
    sim(world).advanceTo(fleet.arriveAt);
    expect(world.planets.length).toBe(before + 1);
    const created = findPlanetAt(world, coord);
    expect(created?.ownerId).toBe(empire.id);
    expect(empire.stats.coloniesFounded).toBe(1);
  });

  it('refuse les ordres invalides', () => {
    const world = testWorld(2);
    const origin = home(world, 0);
    const target = home(world, 1);
    clearBuildings(origin);
    setResources(origin, 1_000_000, 1_000_000, 1_000_000);
    origin.lastAccrualMs = 0;
    expect(() =>
      launchFleet(world, catalog, 0, origin.id, { planetId: target.id, coord: target.coord }, 'attack', {}),
    ).toThrow(/vide/);
    origin.ships.lightFighter = 1;
    expect(() =>
      launchFleet(
        world,
        catalog,
        0,
        origin.id,
        { planetId: origin.id, coord: origin.coord },
        'attack',
        { lightFighter: 1 },
      ),
    ).toThrow(/propre planète/);
    setResources(origin, 0, 0, 0);
    expect(() =>
      launchFleet(
        world,
        catalog,
        0,
        origin.id,
        { planetId: target.id, coord: target.coord },
        'attack',
        { lightFighter: 1 },
      ),
    ).toThrow(/carburant/);
    expect(zeroResources()).toEqual({ metal: 0, crystal: 0, deuterium: 0 });
  });
});
