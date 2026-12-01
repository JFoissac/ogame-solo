import { describe, expect, it } from 'vitest';
import { catalog } from '@ogame/data';
import { activeFleetCount, launchFleet } from '../src/index.ts';
import { clearBuildings, home, setResources, sim, testWorld } from './helpers.ts';

describe('stationnement à domicile', () => {
  it('fusionne la flotte avec la planète et libère l’emplacement', () => {
    const world = testWorld(1);
    const planet = home(world);
    clearBuildings(planet);
    setResources(planet, 2_000_000, 2_000_000, 2_000_000);
    planet.lastAccrualMs = 0;
    planet.ships.smallCargo = 3;

    expect(activeFleetCount(world, 0)).toBe(0);
    const fleet = launchFleet(
      world,
      catalog,
      0,
      planet.id,
      { planetId: planet.id, coord: planet.coord },
      'station',
      { smallCargo: 3 },
    );
    expect(planet.ships.smallCargo).toBe(0);
    expect(activeFleetCount(world, 0)).toBe(1);

    sim(world).advanceTo(fleet.arriveAt);
    expect(world.fleets).toHaveLength(0);
    expect(planet.ships.smallCargo).toBe(3);
    expect(activeFleetCount(world, 0)).toBe(0);
  });

  it('monde rechargé identique et attaque possible après le stationnement', () => {
    const world = testWorld(2);
    const planet = home(world, 0);
    const enemy = home(world, 1);
    clearBuildings(planet);
    setResources(planet, 5_000_000, 5_000_000, 5_000_000);
    planet.lastAccrualMs = 0;
    planet.ships.lightFighter = 4;

    const fleet = launchFleet(
      world,
      catalog,
      0,
      planet.id,
      { planetId: planet.id, coord: planet.coord },
      'station',
      { lightFighter: 4 },
    );
    sim(world).advanceTo(fleet.arriveAt);

    const reloaded = JSON.parse(JSON.stringify(world)) as typeof world;
    expect(reloaded).toEqual(world);
    expect(activeFleetCount(reloaded, 0)).toBe(0);
    expect(home(reloaded, 0).ships.lightFighter).toBe(4);
    expect(new Set(reloaded.fleets.map((item) => item.id)).size).toBe(reloaded.fleets.length);

    const attack = launchFleet(
      reloaded,
      catalog,
      0,
      planet.id,
      { planetId: enemy.id, coord: enemy.coord },
      'attack',
      { lightFighter: 2 },
    );
    expect(attack.mission).toBe('attack');
    expect(activeFleetCount(reloaded, 0)).toBe(1);
  });

  it('un stationnement chez un allié reste en orbite et consomme un emplacement', () => {
    const world = testWorld(2);
    const planet = home(world, 0);
    const ally = home(world, 1);
    clearBuildings(planet);
    setResources(planet, 2_000_000, 2_000_000, 2_000_000);
    planet.lastAccrualMs = 0;
    planet.ships.smallCargo = 1;
    world.empires[0]!.relations['1'] = assertEqualsRelation();

    const fleet = launchFleet(
      world,
      catalog,
      0,
      planet.id,
      { planetId: ally.id, coord: ally.coord },
      'station',
      { smallCargo: 1 },
    );
    sim(world).advanceTo(fleet.arriveAt);
    expect(world.fleets).toHaveLength(1);
    expect(fleet.status).toBe('stationed');
    expect(activeFleetCount(world, 0)).toBe(1);
  });
});

function assertEqualsRelation(): NonNullable<ReturnType<typeof relation>> {
  return relation();
}

function relation() {
  return {
    state: 'alliance' as const,
    score: 50,
    grudge: 0,
    lastChangeAt: 0,
    warsDeclared: 0,
    peaceOffers: 0,
    lastBetrayalAt: null,
    proposal: null,
  };
}
