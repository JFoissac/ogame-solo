import { describe, expect, it } from 'vitest';
import { catalog } from '@ogame/data';
import {
  jumpFleet,
  maybeCreateMoon,
  maybeDestroyMoon,
  moonChancePercent,
  scanPhalanx,
  PHALANX_SCAN_DEUT_MILLI,
} from '../src/moon.ts';
import { launchFleet } from '../src/flight.ts';
import { availableFields, totalFields } from '../src/rules.ts';
import {
  nextId,
  zeroBuildings,
  zeroDefenses,
  zeroMilli,
  zeroShips,
} from '../src/state.ts';
import type { Planet } from '../src/types.ts';
import { home, setResources, sim, testWorld } from './helpers.ts';

function forceMoon(world: ReturnType<typeof testWorld>, planet: Planet): Planet {
  for (let combatId = 1; combatId < 10_000; combatId += 1) {
    const moon = maybeCreateMoon(world, planet, 2_000_000, 0, combatId);
    if (moon !== null) return moon;
  }
  throw new Error('aucune lune créée');
}

function makeMoon(world: ReturnType<typeof testWorld>, ownerId: number): Planet {
  const moon: Planet = {
    id: nextId(world),
    ownerId,
    name: 'Lune test',
    coord: { galaxy: 1, system: 50 + world.planets.length, position: 5 },
    isMoon: true,
    moonDiameter: 8_366,
    fields: 50,
    maxTemp: -20,
    minTemp: -60,
    buildings: zeroBuildings(),
    defenses: zeroDefenses(),
    ships: zeroShips(),
    resources: zeroMilli(),
    accrualRemainder: zeroMilli(),
    overflowLost: zeroMilli(),
    lastAccrualMs: 0,
    buildingQueue: [],
    buildingPreorders: [],
    preorderCheckAtMs: null,
    shipyardQueue: [],
    colonizedAt: 0,
    jumpGateReadyAt: 0,
  };
  world.planets.push(moon);
  return moon;
}

describe('lunes — apparition et taille', () => {
  it('applique la chance min(débris / 100 000, 20) %', () => {
    expect(moonChancePercent(0)).toBe(0);
    expect(moonChancePercent(50_000)).toBe(0.5);
    expect(moonChancePercent(1_000_000)).toBe(10);
    expect(moonChancePercent(2_000_000)).toBe(20);
    expect(moonChancePercent(99_000_000)).toBe(20);
  });

  it('crée au plus une lune par coordonnée, déterministe, avec 8 366 km minimum à 20 %', () => {
    const world = testWorld(2);
    const planet = home(world);
    const first = forceMoon(world, planet);
    expect(first.isMoon).toBe(true);
    expect(first.coord).toEqual(planet.coord);
    expect(first.moonDiameter).toBeGreaterThanOrEqual(8_366);
    expect(first.fields).toBeGreaterThan(0);
    expect(maybeCreateMoon(world, planet, 99_000_000, 0, 1)).toBeNull();
    expect(world.stats.moonsCreated).toBe(1);
    expect(maybeCreateMoon(world, first, 99_000_000, 0, 2)).toBeNull();
  });
});


  it('la base lunaire ajoute 3 champs par niveau et en occupe 1', () => {
    const world = testWorld(2);
    const moon = makeMoon(world, 0);
    moon.fields = 10;
    moon.buildings.lunarBase = 1;
    expect(totalFields(moon)).toBe(13);
    expect(availableFields(moon)).toBe(12);
    moon.buildings.lunarBase = 2;
    expect(totalFields(moon)).toBe(16);
    expect(availableFields(moon)).toBe(14);
  });
describe('lunes — phalange et porte spatiale', () => {
  it('scanne les flottes à portée, débite 5 000 deutérium et borne le rapport', () => {
    const world = testWorld(2);
    const moon = makeMoon(world, 0);
    moon.buildings.sensorPhalanx = 10;
    moon.coord = { galaxy: 1, system: 8, position: 5 };
    setResources(moon, 0, 0, 100_000_000);
    const target = home(world, 1);
    target.coord = { galaxy: 1, system: 8, position: 7 };
    const origin = home(world, 0);
    setResources(origin, 10_000_000, 10_000_000, 10_000_000);
    origin.lastAccrualMs = 0;
    origin.ships.lightFighter = 1;
    const fleet = launchFleet(
      world,
      catalog,
      0,
      origin.id,
      { planetId: target.id, coord: target.coord },
      'attack',
      { lightFighter: 1 },
    );
    const report = scanPhalanx(world, catalog, 0, moon.id, 8);
    expect(moon.resources.deuterium).toBe(100_000_000 - PHALANX_SCAN_DEUT_MILLI);
    expect(report.fleets.some((entry) => entry.fleetId === fleet.id)).toBe(true);
    expect(report.range).toBe(99);
    expect(world.phalanxReports).toHaveLength(1);
    expect(() => scanPhalanx(world, catalog, 0, moon.id, 250)).toThrow(/hors portée/);
    expect(() => scanPhalanx(world, catalog, 1, moon.id, 8)).toThrow(/étrangère/);
  });

  it('saute instantanément entre deux lunes et applique une recharge d’une heure', () => {
    const world = testWorld(2);
    const a = makeMoon(world, 0);
    const b = makeMoon(world, 0);
    a.buildings.jumpGate = 1;
    b.buildings.jumpGate = 1;
    a.ships.lightFighter = 3;
    a.ships.cruiser = 1;
    const result = jumpFleet(world, a.id, b.id, { lightFighter: 2, cruiser: 1 }, 0);
    expect(result.moved).toBe(3);
    expect(a.ships.lightFighter).toBe(1);
    expect(b.ships.lightFighter).toBe(2);
    expect(b.ships.cruiser).toBe(1);
    expect(a.jumpGateReadyAt).toBe(3_600_000);
    expect(b.jumpGateReadyAt).toBe(3_600_000);
    expect(() => jumpFleet(world, a.id, b.id, { lightFighter: 1 }, 0)).toThrow(/recharge/);
  });
});

describe('lunes — destruction', () => {
  it('détruit les flottes stationnées avec la lune et compte leurs pertes', () => {
    const world = testWorld(2);
    const planet = home(world, 0);
    const moon = forceMoon(world, planet);
    const ally = home(world, 1);
    world.empires[1]!.relations['0'] = {
  state: 'alliance' as const,
  score: 50,
  grudge: 0,
  lastChangeAt: 0,
  warsDeclared: 0,
  peaceOffers: 0,
  lastBetrayalAt: null,
  proposal: null,
};
    setResources(ally, 10_000_000, 10_000_000, 10_000_000);
    ally.lastAccrualMs = 0;
    ally.ships.lightFighter = 2;
    // Un stationnement à domicile fusionne : on teste une flotte alliée en orbite.
    const fleet = launchFleet(
      world,
      catalog,
      1,
      ally.id,
      { planetId: moon.id, coord: moon.coord },
      'station',
      { lightFighter: 2 },
    );
    sim(world).advanceTo(fleet.arriveAt);
    expect(fleet.status).toBe('stationed');
    const before = world.empires[1]?.stats.shipsLost ?? 0;
    const destruction = maybeDestroyMoon(world, moon, 1_000, 1);
    expect(destruction.destroyed).toBe(true);
    expect(world.fleets.some((item) => item.id === fleet.id)).toBe(false);
    expect(world.empires[1]?.stats.shipsLost).toBe(before + 2);
  });

  it('détruit une lune avec assez d’étoiles de la mort et redirige les flottes', () => {
    const world = testWorld(2);
    const planet = home(world, 0);
    const moon = forceMoon(world, planet);
    const other = home(world, 1);
    setResources(other, 10_000_000, 10_000_000, 10_000_000);
    other.lastAccrualMs = 0;
    other.ships.lightFighter = 1;
    const fleet = launchFleet(
      world,
      catalog,
      1,
      other.id,
      { planetId: moon.id, coord: moon.coord },
      'attack',
      { lightFighter: 1 },
    );
    const destruction = maybeDestroyMoon(world, moon, 1_000, 1);
    expect(destruction.destroyed).toBe(true);
    expect(world.planets.some((item) => item.id === moon.id)).toBe(false);
    expect(world.planets.some((item) => item.id === planet.id)).toBe(true);
    const redirected = world.fleets.find((item) => item.id === fleet.id);
    expect(redirected?.targetPlanetId).toBe(planet.id);
    expect(world.stats.moonsDestroyed).toBe(1);
  });
});

describe('lunes — missions vers et depuis une lune', () => {
  it('lance une flotte depuis une lune et la fait revenir sur la lune', () => {
    const world = testWorld(2);
    const moon = makeMoon(world, 0);
    const target = home(world, 1);
    moon.ships.smallCargo = 1;
    setResources(moon, 10_000_000, 0, 10_000_000);
    moon.lastAccrualMs = 0;
    const fleet = launchFleet(
      world,
      catalog,
      0,
      moon.id,
      { planetId: target.id, coord: target.coord },
      'transport',
      { smallCargo: 1 },
      { metal: 1_000, crystal: 0, deuterium: 0 },
    );
    expect(fleet.originPlanetId).toBe(moon.id);
    sim(world).advanceTo(fleet.arriveAt);
    sim(world).advanceTo(fleet.returnAt ?? fleet.arriveAt);
    expect(world.fleets.some((item) => item.id === fleet.id)).toBe(false);
    expect(moon.ships.smallCargo).toBe(1);
  });

  it('la phalange filtre strictement sur le système demandé et ignore les lunes', () => {
    const world = testWorld(2);
    const moon = makeMoon(world, 0);
    moon.buildings.sensorPhalanx = 4; // portée 15 systèmes
    setResources(moon, 0, 0, 20_000_000);
    moon.lastAccrualMs = 0;

    const targetPlanet = home(world, 1);
    const targetMoon = forceMoon(world, targetPlanet);
    const otherOrigin = home(world, 0);
    setResources(otherOrigin, 10_000_000, 10_000_000, 10_000_000);
    otherOrigin.lastAccrualMs = 0;
    otherOrigin.ships.smallCargo = 2;

    // Flotte vers la lune cible (ne doit pas être vue par la phalange)
    launchFleet(
      world,
      catalog,
      0,
      otherOrigin.id,
      { planetId: targetMoon.id, coord: targetMoon.coord },
      'transport',
      { smallCargo: 1 },
    );

    // Scan d'un système voisin dans la portée mais différent de celui des planètes
    const emptySystem = moon.coord.system + 2;
    const report = scanPhalanx(world, catalog, 0, moon.id, emptySystem);
    expect(report.fleets).toHaveLength(0);

    // Scan du système de la lune cible : une flotte vers/depuis une lune ne doit pas apparaître
    if (Math.abs(targetPlanet.coord.system - moon.coord.system) <= 15) {
      const moonSysReport = scanPhalanx(world, catalog, 0, moon.id, targetPlanet.coord.system);
      expect(moonSysReport.fleets).toHaveLength(0);
    }
  });
});
