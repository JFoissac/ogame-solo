import { describe, expect, it } from 'vitest';
import { catalog } from '@ogame/data';
import { maybeLogistics } from '../src/ai/ops.ts';
import { evaluateRaid } from '../src/ai/ops.ts';
import { runDirector } from '../src/ai/director.ts';
import { runDiplomacy } from '../src/ai/diplomacy.ts';
import { home, sim, testWorld } from './helpers.ts';
import { zeroBuildings, zeroDefenses, zeroMilli, zeroShips } from '../src/state.ts';
import type { Planet } from '../src/types.ts';

const DAY = 86_400_000;

function addColony(world: ReturnType<typeof testWorld>, ownerId: number): Planet {
  const origin = home(world, ownerId);
  const planet: Planet = {
    id: 900 + ownerId,
    ownerId,
    name: 'Colonie test',
    coord: { galaxy: 1, system: (origin.coord.system % 240) + 2, position: 4 },
    isMoon: false,
    fields: 120,
    maxTemp: 40,
    minTemp: 0,
    buildings: zeroBuildings(),
    defenses: zeroDefenses(),
    ships: zeroShips(),
    resources: zeroMilli(),
    accrualRemainder: zeroMilli(),
    overflowLost: zeroMilli(),
    lastAccrualMs: world.nowMs,
    buildingQueue: [],
    shipyardQueue: [],
    colonizedAt: 1,
  };
  world.planets.push(planet);
  return planet;
}

describe('directeur', () => {
  it('crée un incident sans toucher aux ressources ni aux flottes', () => {
    const world = testWorld(4);
    world.nowMs = 60 * DAY;
    const resources = world.planets.map((planet) => ({ ...planet.resources }));
    const ships = world.planets.map((planet) => ({ ...planet.ships }));
    const buildings = world.planets.map((planet) => ({ ...planet.buildings }));
    runDirector(world);
    expect(world.director.incidents).toBe(1);
    expect(world.journal.some((entry) => entry.kind === 'incident')).toBe(true);
    expect(world.planets.map((planet) => planet.resources)).toEqual(resources);
    expect(world.planets.map((planet) => planet.ships)).toEqual(ships);
    expect(world.planets.map((planet) => planet.buildings)).toEqual(buildings);
  });

  it('respecte le cooldown de 14 jours', () => {
    const world = testWorld(4);
    world.nowMs = 60 * DAY;
    runDirector(world);
    const first = world.director.incidents;
    world.nowMs += DAY;
    runDirector(world);
    expect(world.director.incidents).toBe(first);
  });

  it('est déterministe à graine égale', () => {
    const a = testWorld(4);
    const b = testWorld(4);
    a.nowMs = 60 * DAY;
    b.nowMs = 60 * DAY;
    runDirector(a);
    runDirector(b);
    expect(a.director).toEqual(b.director);
    expect(a.journal.filter((entry) => entry.kind === 'incident')).toEqual(
      b.journal.filter((entry) => entry.kind === 'incident'),
    );
  });
});

describe('alliances', () => {
  it('forme une alliance à score >= 50 des deux côtés', () => {
    const world = testWorld(2);
    world.nowMs = 10 * DAY;
    const a = world.empires[0];
    const b = world.empires[1];
    if (a === undefined || b === undefined) throw new Error('empires absents');
    const ab = a.relations['1'];
    const ba = b.relations['0'];
    if (ab === undefined || ba === undefined) throw new Error('relations absentes');
    ab.state = 'peace';
    ba.state = 'peace';
    ab.score = 50;
    ba.score = 50;
    runDiplomacy(world, catalog, a);
    expect(ab.state).toBe('alliance');
    expect(ba.state).toBe('alliance');
  });

  it('un allié n’est jamais une cible de raid', () => {
    const world = testWorld(2);
    world.nowMs = 10 * DAY;
    const origin = home(world, 0);
    const target = home(world, 1);
    origin.ships.smallCargo = 4;
    origin.ships.lightFighter = 10;
    origin.resources.deuterium = 1_000_000_000;
    const relation = world.empires[0]?.relations['1'];
    if (relation === undefined) throw new Error('relation');
    relation.state = 'alliance';
    const empire = world.empires[0];
    if (empire === undefined) throw new Error('empire');
    empire.intel['1'] = {
      empireId: 1,
      power: 1,
      planets: 1,
      updatedAt: world.nowMs,
      planetsIntel: {
        [String(target.id)]: {
          planetId: target.id,
          observedAt: world.nowMs,
          militaryPower: 0,
          resources: 1_000_000,
        },
      },
    };
    expect(evaluateRaid(world, catalog, empire).reason).toBe('ally');
  });

  it('la dérive positive rend une alliance possible', () => {
    const world = testWorld(2);
    world.nowMs = 10 * DAY;
    for (let i = 0; i < 10; i += 1) {
      world.nowMs += 6 * 3_600_000;
      const empire = world.empires[0];
      if (empire === undefined) throw new Error('empire');
      runDiplomacy(world, catalog, empire);
    }
    expect(world.empires[0]?.relations['1']?.score).toBeGreaterThan(0);
  });
});

describe('logistique', () => {
  it('envoie un transport, crédite la colonie et respecte le cooldown', () => {
    const world = testWorld(1);
    world.nowMs = 10 * DAY;
    const origin = home(world, 0);
    const colony = addColony(world, 0);
    origin.ships.smallCargo = 4;
    origin.resources = { metal: 9_000_000, crystal: 4_500_000, deuterium: 2_000_000 };
    const empire = world.empires[0];
    if (empire === undefined) throw new Error('empire');
    maybeLogistics(world, catalog, empire);
    expect(world.fleets.filter((fleet) => fleet.ownerId === 0 && fleet.mission === 'transport')).toHaveLength(1);
    const before = colony.resources.metal;
    sim(world).advanceTo(world.nowMs + 4 * 3_600_000);
    expect(colony.resources.metal).toBeGreaterThan(before);
    const count = world.fleets.length;
    maybeLogistics(world, catalog, empire);
    expect(world.fleets.filter((fleet) => fleet.mission === 'transport').length).toBeLessThanOrEqual(1);
    expect(world.fleets.length).toBe(count);
  });
});
