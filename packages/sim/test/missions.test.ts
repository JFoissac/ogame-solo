import { describe, expect, it } from 'vitest';
import { catalog } from '@ogame/data';
import {
  activeFleetCount,
  addDebris,
  applyCommand,
  computePlanetEconomy,
  fleetSlots,
  hashWorld,
  recallFleet,
  zeroResources,
} from '../src/index.ts';
import { clearBuildings, home, setResources, sim, testWorld } from './helpers.ts';

const DAY = 86_400_000;

function prepare(empireCount = 2) {
  const world = testWorld(empireCount);
  const origin = home(world, 0);
  const target = home(world, 1);
  clearBuildings(origin);
  clearBuildings(target);
  origin.buildings.metalStorage = 12;
  origin.buildings.crystalStorage = 12;
  origin.buildings.deuteriumTank = 12;
  target.buildings.metalStorage = 12;
  target.buildings.crystalStorage = 12;
  target.buildings.deuteriumTank = 12;
  setResources(origin, 5_000_000_000, 5_000_000_000, 5_000_000_000);
  setResources(target, 0, 0, 0);
  origin.lastAccrualMs = 0;
  target.lastAccrualMs = 0;
  const empire = world.empires[0];
  if (empire === undefined) throw new Error('empire absent');
  empire.research.computerTechnology = 10;
  return { world, origin, target, empire };
}

function launch(world: ReturnType<typeof testWorld>, input: Parameters<typeof applyCommand>[3]) {
  const result = applyCommand(world, catalog, 0, input);
  if (!result.ok) throw new Error(result.message);
}

describe('rappel de flotte', () => {
  it('rembourse le carburant non parcouru une seule fois et libère le slot à l’arrivée', () => {
    const { world, origin, target } = prepare();
    origin.ships.smallCargo = 4;
    const before = origin.resources.deuterium;
    launch(world, {
      type: 'launchFleet',
      planetId: origin.id,
      mission: 'transport',
      target: { planetId: target.id, coord: target.coord },
      ships: { smallCargo: 4 },
      cargo: zeroResources(),
      speedPercent: 50,
    });
    const fleet = world.fleets[0];
    if (fleet === undefined) throw new Error('flotte absente');
    const fuel = fleet.fuelMilli;
    expect(fuel).toBeGreaterThan(0);
    expect(origin.resources.deuterium).toBe(before - fuel);

    const recalled = recallFleet(world, catalog, 0, fleet.id);
    expect(recalled.feesRefunded.deuterium).toBe(fuel);
    expect(origin.resources.deuterium).toBe(before);
    expect(fleet.status).toBe('returning');
    const afterFirst = origin.resources.deuterium;

    expect(() => recallFleet(world, catalog, 0, fleet.id)).toThrow(/déjà en retour/i);
    expect(origin.resources.deuterium).toBe(afterFirst);

    sim(world).advanceTo(fleet.returnAt ?? world.nowMs);
    expect(world.fleets).toHaveLength(0);
    expect(activeFleetCount(world, 0)).toBe(0);
    expect(origin.ships.smallCargo).toBe(4);
  });

  it('rembourse proportionnellement la portion non parcourue', () => {
    const { world, origin, target } = prepare();
    origin.ships.smallCargo = 2;
    const before = origin.resources.deuterium;
    const accrualStart = origin.lastAccrualMs;
    const deuteriumRate = computePlanetEconomy(
      catalog,
      origin,
      world.empires[0]!.research,
    ).ratesMilli.deuterium;
    launch(world, {
      type: 'launchFleet',
      planetId: origin.id,
      mission: 'transport',
      target: { planetId: target.id, coord: target.coord },
      ships: { smallCargo: 2 },
      cargo: zeroResources(),
      speedPercent: 50,
    });
    const fleet = world.fleets[0];
    if (fleet === undefined) throw new Error('flotte absente');
    const fuel = fleet.fuelMilli;
    const total = fleet.arriveAt - fleet.departAt;
    const half = fleet.departAt + Math.floor(total / 2);
    sim(world).advanceTo(half);
    const recalled = recallFleet(world, catalog, 0, fleet.id);
    expect(recalled.feesRefunded.deuterium).toBeGreaterThan(0);
    expect(recalled.feesRefunded.deuterium).toBeLessThan(fuel);
    expect(recalled.returnAt).toBe(half + (half - fleet.departAt));
    // La production de base (40 deut/h) continue pendant le vol.
    const accrued = Math.floor((deuteriumRate * (half - accrualStart)) / 3_600_000);
    expect(origin.resources.deuterium).toBe(
      before - fuel + recalled.feesRefunded.deuterium + accrued,
    );
    sim(world).advanceTo(recalled.returnAt);
    expect(world.fleets).toHaveLength(0);
  });

  it('refuse un rappel après l’arrivée et ne rembourse jamais deux fois', () => {
    const { world, origin, target } = prepare();
    origin.ships.smallCargo = 1;
    launch(world, {
      type: 'launchFleet',
      planetId: origin.id,
      mission: 'transport',
      target: { planetId: target.id, coord: target.coord },
      ships: { smallCargo: 1 },
      cargo: zeroResources(),
      speedPercent: 100,
    });
    const fleet = world.fleets[0];
    if (fleet === undefined) throw new Error('flotte absente');
    sim(world).advanceTo(fleet.arriveAt);
    expect(fleet.status).toBe('returning');
    expect(() => recallFleet(world, catalog, 0, fleet.id)).toThrow(/déjà en retour/i);
  });
});

describe('stationnement', () => {
  it('reste en orbite chez un allié, occupe un slot, puis revient au rappel', () => {
    const { world, origin, target } = prepare();
    world.empires[0]!.relations['1'] = {
  state: 'alliance' as const,
  score: 50,
  grudge: 0,
  lastChangeAt: 0,
  warsDeclared: 0,
  peaceOffers: 0,
  lastBetrayalAt: null,
  proposal: null,
};
    origin.ships.smallCargo = 3;
    launch(world, {
      type: 'launchFleet',
      planetId: origin.id,
      mission: 'station',
      target: { planetId: target.id, coord: target.coord },
      ships: { smallCargo: 3 },
      cargo: zeroResources(),
      speedPercent: 50,
    });
    const fleet = world.fleets[0];
    if (fleet === undefined) throw new Error('flotte absente');
    sim(world).advanceTo(fleet.arriveAt);
    expect(fleet.status).toBe('stationed');
    expect(fleet.returnAt).toBeNull();
    expect(activeFleetCount(world, 0)).toBe(1);
    expect(world.missionReports.some((report) => report.mission === 'station')).toBe(true);

    const recalled = recallFleet(world, catalog, 0, fleet.id);
    expect(recalled.feesRefunded.deuterium).toBe(0);
    sim(world).advanceTo(recalled.returnAt);
    expect(world.fleets).toHaveLength(0);
    expect(activeFleetCount(world, 0)).toBe(0);
    expect(origin.ships.smallCargo).toBe(3);
  });

  it('refuse une planète non alliée', () => {
    const { world, origin, target } = prepare();
    origin.ships.smallCargo = 1;
    expect(() =>
      launch(world, {
        type: 'launchFleet',
        planetId: origin.id,
        mission: 'station',
        target: { planetId: target.id, coord: target.coord },
        ships: { smallCargo: 1 },
        cargo: zeroResources(),
        speedPercent: 100,
      }),
    ).toThrow(/stationnement/i);
  });
});

describe('recyclage', () => {
  it('récupère les débris dans la limite de la soute et les ramène', () => {
    const { world, origin, target } = prepare();
    addDebris(world, target.coord, 30_000, 12_000);
    origin.ships.recycler = 1;
    const beforeMetal = origin.resources.metal;
    launch(world, {
      type: 'launchFleet',
      planetId: origin.id,
      mission: 'recycle',
      target: { planetId: target.id, coord: target.coord },
      ships: { recycler: 1 },
      cargo: zeroResources(),
      speedPercent: 50,
    });
    const fleet = world.fleets[0];
    if (fleet === undefined) throw new Error('flotte absente');
    sim(world).advanceTo(fleet.arriveAt);
    expect(fleet.cargo.metal + fleet.cargo.crystal).toBeGreaterThan(0);
    expect(fleet.cargo.metal / 1000).toBeLessThanOrEqual(20_000);
    expect(world.missionReports.some((report) => report.mission === 'recycle')).toBe(true);
    const field = world.debrisFields[0];
    expect(field === undefined ? 0 : field.metal).toBeLessThan(30_000);
    sim(world).advanceTo(fleet.returnAt ?? world.nowMs);
    expect(world.fleets).toHaveLength(0);
    expect(origin.resources.metal).toBeGreaterThan(beforeMetal);
  });

  it('refuse un recyclage sans recycleur ou sans champ de débris', () => {
    const { world, origin, target } = prepare();
    origin.ships.smallCargo = 1;
    expect(() =>
      launch(world, {
        type: 'launchFleet',
        planetId: origin.id,
        mission: 'recycle',
        target: { planetId: target.id, coord: target.coord },
        ships: { smallCargo: 1 },
        cargo: zeroResources(),
        speedPercent: 100,
      }),
    ).toThrow(/recycleur/i);
    origin.ships.recycler = 1;
    expect(() =>
      launch(world, {
        type: 'launchFleet',
        planetId: origin.id,
        mission: 'recycle',
        target: { planetId: target.id, coord: target.coord },
        ships: { recycler: 1 },
        cargo: zeroResources(),
        speedPercent: 100,
      }),
    ).toThrow(/débris/i);
  });
});

describe('expédition', () => {
  it('position 16 : résultat déterministe, rapport et retour', () => {
    const { world, origin } = prepare();
    origin.ships.smallCargo = 10;
    const coord = { galaxy: 1, system: origin.coord.system, position: 16 };
    launch(world, {
      type: 'launchFleet',
      planetId: origin.id,
      mission: 'expedition',
      target: { planetId: null, coord },
      ships: { smallCargo: 10 },
      cargo: zeroResources(),
      speedPercent: 50,
    });
    const fleet = world.fleets[0];
    if (fleet === undefined) throw new Error('flotte absente');
    sim(world).advanceTo(fleet.arriveAt);
    const report = world.missionReports.find((entry) => entry.mission === 'expedition');
    expect(report).toBeDefined();
    expect(['success', 'nothing']).toContain(report?.outcome);
    sim(world).advanceTo(fleet.returnAt ?? world.nowMs);
    expect(world.fleets).toHaveLength(0);
    expect(activeFleetCount(world, 0)).toBe(0);
  });

  it('interdit la position 16 hors expédition', () => {
    const { world, origin } = prepare();
    origin.ships.smallCargo = 1;
    expect(() =>
      launch(world, {
        type: 'launchFleet',
        planetId: origin.id,
        mission: 'transport',
        target: { planetId: null, coord: { galaxy: 1, system: 2, position: 16 } },
        ships: { smallCargo: 1 },
        cargo: zeroResources(),
        speedPercent: 100,
      }),
    ).toThrow(/position/i);
  });
});

describe('simulation longue avec missions', () => {
  function runScript(): { hash: string; reports: number; leftoverFleets: number; leftoverEvents: number } {
    const { world, origin, target } = prepare();
    origin.ships.smallCargo = 80;
    origin.ships.recycler = 20;
    origin.ships.espionageProbe = 10;
    setResources(origin, 5_000_000_000, 5_000_000_000, 5_000_000_000);
    let lastStationFleet: number | null = null;
    for (let day = 0; day < 30; day += 1) {
      const kind = day % 5;
      if (kind === 0) {
        launch(world, {
          type: 'launchFleet',
          planetId: origin.id,
          mission: 'transport',
          target: { planetId: target.id, coord: target.coord },
          ships: { smallCargo: 5 },
          cargo: { metal: 1000, crystal: 0, deuterium: 0 },
          speedPercent: 100,
        });
      } else if (kind === 1) {
        launch(world, {
          type: 'launchFleet',
          planetId: origin.id,
          mission: 'espionage',
          target: { planetId: target.id, coord: target.coord },
          ships: { espionageProbe: 1 },
          cargo: zeroResources(),
          speedPercent: 100,
        });
      } else if (kind === 2) {
        addDebris(world, target.coord, 8_000, 4_000);
        launch(world, {
          type: 'launchFleet',
          planetId: origin.id,
          mission: 'recycle',
          target: { planetId: target.id, coord: target.coord },
          ships: { recycler: 1 },
          cargo: zeroResources(),
          speedPercent: 100,
        });
      } else if (kind === 3) {
        launch(world, {
          type: 'launchFleet',
          planetId: origin.id,
          mission: 'expedition',
          target: {
            planetId: null,
            coord: { galaxy: 1, system: origin.coord.system, position: 16 },
          },
          ships: { smallCargo: 5 },
          cargo: zeroResources(),
          speedPercent: 100,
        });
      } else {
        launch(world, {
          type: 'launchFleet',
          planetId: origin.id,
          mission: 'station',
          target: { planetId: origin.id, coord: origin.coord },
          ships: { smallCargo: 5 },
          cargo: zeroResources(),
          speedPercent: 100,
        });
        lastStationFleet = world.fleets[world.fleets.length - 1]?.id ?? null;
      }
      sim(world).advanceTo((day + 1) * DAY);
      if (
        lastStationFleet !== null &&
        kind === 4 &&
        world.fleets.some((fleet) => fleet.id === lastStationFleet)
      ) {
        const result = applyCommand(world, catalog, 0, {
          type: 'recallFleet',
          fleetId: lastStationFleet,
        });
        if (!result.ok) throw new Error(result.message);
        lastStationFleet = null;
      }
      expect(activeFleetCount(world, 0)).toBeLessThanOrEqual(fleetSlots(world.empires[0]!));
    }
    sim(world).advanceTo(35 * DAY);
    const leftoverEvents = world.queue.filter(
      (event) => event.kind === 'fleetArrive' || event.kind === 'fleetReturn',
    ).length;
    return {
      hash: hashWorld(world),
      reports: world.missionReports.length,
      leftoverFleets: activeFleetCount(world, 0),
      leftoverEvents,
    };
  }

  it('30 jours : aucun slot perdu, aucun événement orphelin, hash stable', () => {
    const first = runScript();
    const second = runScript();
    expect(first.leftoverFleets).toBe(0);
    expect(first.leftoverEvents).toBe(0);
    expect(first.reports).toBeGreaterThan(0);
    expect(second.hash).toBe(first.hash);
    expect(second.reports).toBe(first.reports);
  });
});
