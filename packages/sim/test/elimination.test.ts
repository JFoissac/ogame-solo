import { describe, expect, it } from 'vitest';
import { catalog } from '@ogame/data';
import {
  DAY_MS,
  createWorld,
  DEFAULT_CONFIG,
  empirePlanets,
  hashWorld,
  isFreeCoordinate,
  launchFleet,
  migrateWorld,
  scheduleNextEliminationCheck,
  validateWorldV9,
  zeroShips,
} from '../src/index.ts';
import type { Fleet, World } from '../src/types.ts';
import { evaluateRaid } from '../src/ai/raidOps.ts';
import { home, setResources, sim, testWorld } from './helpers.ts';

const HOUR = 3_600_000;
const FIRST_CHECK = 4 * HOUR;
const GRACE = 7 * DAY_MS;

function world(): World {
  const value = testWorld(2);
  scheduleNextEliminationCheck(value);
  return value;
}

function orbitingFleet(value: World, ownerId: number, originId: number, targetId: number): void {
  const target = home(value, targetId);
  const fleet: Fleet = {
    id: 900_000 + ownerId,
    ownerId,
    originPlanetId: originId,
    targetPlanetId: targetId,
    targetCoord: { ...target.coord },
    mission: 'station',
    ships: { ...zeroShips(), lightFighter: 1 },
    cargo: { metal: 0, crystal: 0, deuterium: 0 },
    departAt: 0,
    arriveAt: 30 * DAY_MS,
    returnAt: null,
    status: 'outbound',
    fuelMilli: 0,
    speedPercent: 100,
    slowestSpeed: 10,
    combatId: null,
    fuelRefunded: false,
    stationedAt: null,
  };
  value.fleets.push(fleet);
}

describe('B9 — élimination sans vaisseau', () => {
  it('avertit au premier contrôle puis élimine après 7 jours', () => {
    const value = world();
    const empire = value.empires[1];
    const planet = home(value, 1);
    if (empire === undefined) throw new Error('empire absent');

    sim(value).advanceTo(FIRST_CHECK);
    expect(empire.fleetlessSince).toBe(FIRST_CHECK);
    expect(
      value.journal.some(
        (entry) => entry.empireId === 1 && entry.text.includes('aucun vaisseau'),
      ),
    ).toBe(true);

    sim(value).advanceTo(FIRST_CHECK + GRACE - HOUR);
    expect(empire.alive).toBe(true);

    sim(value).advanceTo(FIRST_CHECK + GRACE + HOUR);
    expect(empire.alive).toBe(false);
    expect(empire.eliminatedAtMs).toBe(FIRST_CHECK + GRACE);
    expect(empire.defeatPlanets).toBe(1);
    expect(planet.ruined).toBe(true);
    expect(planet.resources).toEqual({ metal: 0, crystal: 0, deuterium: 0 });
    expect(planet.buildings.metalMine).toBe(0);
    expect(planet.defenses.rocketLauncher).toBe(0);
    expect(planet.buildingQueue).toHaveLength(0);
    expect(planet.shipyardQueue).toHaveLength(0);
    expect(empirePlanets(value, 1)).toHaveLength(0);
  });

  it('ne déclenche pas tant qu’un vaisseau est au sol ou en vol', () => {
    const value = world();
    const empire = value.empires[1];
    const planet = home(value, 1);
    if (empire === undefined) throw new Error('empire absent');

    orbitingFleet(value, 1, planet.id, 0);
    sim(value).advanceTo(FIRST_CHECK);
    expect(empire.fleetlessSince ?? null).toBeNull();
    sim(value).advanceTo(5 * DAY_MS);
    expect(empire.alive).toBe(true);

    value.fleets = value.fleets.filter((fleet) => fleet.ownerId !== 1);
    sim(value).advanceTo(6 * DAY_MS);
    const since = empire.fleetlessSince ?? null;
    expect(since).not.toBeNull();
    if (since === null) throw new Error('compteur absent');
    sim(value).advanceTo(since + GRACE - HOUR);
    expect(empire.alive).toBe(true);
    sim(value).advanceTo(since + GRACE + HOUR);
    expect(empire.alive).toBe(false);
  });

  it('libère la planète : coordonnée colonisable puis réutilisée', () => {
    const value = world();
    const survivor = value.empires[0];
    const target = home(value, 1);
    const origin = home(value, 0);
    if (survivor === undefined) throw new Error('empire absent');
    // L'empire 0 reste vivant pendant l'élimination de l'empire 1.
    origin.ships.lightFighter = 1;
    sim(value).advanceTo(FIRST_CHECK + GRACE + HOUR);
    expect(value.empires[1]?.alive).toBe(false);
    expect(isFreeCoordinate(value, target.coord)).toBe(true);

    setResources(origin, 1_000_000_000, 1_000_000_000, 1_000_000_000);
    origin.ships.colonyShip = 1;
    survivor.research.astrophysics = 8;
    const fleet = launchFleet(
      value,
      catalog,
      0,
      origin.id,
      { planetId: null, coord: target.coord },
      'colonize',
      { colonyShip: 1 },
    );
    sim(value).advanceTo(fleet.arriveAt);
    const colonized = value.planets.find(
      (planet) =>
        planet.coord.galaxy === target.coord.galaxy &&
        planet.coord.system === target.coord.system &&
        planet.coord.position === target.coord.position &&
        !planet.isMoon,
    );
    expect(colonized?.id).toBe(target.id);
    expect(colonized?.ownerId).toBe(0);
    expect(colonized?.ruined).toBe(false);
  });

  it('retire l’empire des cibles IA et de l’intel', () => {
    const value = world();
    const survivor = value.empires[0];
    if (survivor === undefined) throw new Error('empire absent');
    survivor.research.computerTechnology = 10;
    home(value, 0).ships.lightFighter = 1;
    sim(value).advanceTo(FIRST_CHECK + GRACE + HOUR);
    expect(value.empires[1]?.alive).toBe(false);
    expect(survivor.intel['1']).toBeUndefined();
    value.ai.perception = 'full';
    const decision = evaluateRaid(value, catalog, survivor);
    expect(decision.target?.ownerId).not.toBe(1);
  });

  it('migration v18 → v19 : planifie le contrôle, idempotente', () => {
    const source = createWorld(
      { ...DEFAULT_CONFIG, seed: 42, empireCount: 6, humanEmpireId: 0 },
      catalog,
    );
    const clone = JSON.parse(JSON.stringify(source)) as World;
    clone.saveVersion = 18;
    clone.queue = clone.queue.filter((event) => event.kind !== 'eliminationCheck');
    const first = migrateWorld(clone);
    expect(first.world.saveVersion).toBe(19);
    expect(first.world.queue.some((event) => event.kind === 'eliminationCheck')).toBe(true);
    expect(() => validateWorldV9(first.world)).not.toThrow();
    const json = JSON.stringify(first.world);
    const second = migrateWorld(JSON.parse(json));
    expect(JSON.stringify(second.world)).toBe(json);
  });

  it('le hash couvre alive et ruined', () => {
    const value = testWorld(2);
    const before = hashWorld(value);
    const empire = value.empires[1];
    const planet = home(value, 1);
    if (empire === undefined) throw new Error('empire absent');
    empire.alive = false;
    expect(hashWorld(value)).not.toBe(before);
    empire.alive = true;
    planet.ruined = true;
    expect(hashWorld(value)).not.toBe(before);
  });
});
