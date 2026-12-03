import { describe, expect, it } from 'vitest';
import { catalog } from '@ogame/data';
import { maybeLogistics } from '../src/ai/ops.ts';
import { evaluateRaid } from '../src/ai/ops.ts';
import { runDirector } from '../src/ai/director.ts';
import { runDiplomacy } from '../src/ai/diplomacy.ts';
import { launchFleet } from '../src/flight.ts';
import { home, sim, testWorld } from './helpers.ts';
import { zeroBuildings, zeroDefenses, zeroMilli, zeroShips } from '../src/state.ts';
import type { Planet } from '../src/types.ts';

const DAY = 86_400_000;

function addColony(world: ReturnType<typeof testWorld>, ownerId: number, id = 900 + ownerId): Planet {
  const origin = home(world, ownerId);
  const planet: Planet = {
    id,
    ownerId,
    name: 'Colonie test',
    coord: { galaxy: 1, system: (origin.coord.system % 240) + 2, position: 4 },
    isMoon: false,
    moonDiameter: null,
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
    buildingPreorders: [],
    preorderCheckAtMs: null,
    shipyardQueue: [],
    colonizedAt: 1,
    jumpGateReadyAt: 0,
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

  it('un incident peut déclencher une guerre réelle dans les 30 jours', () => {
    const world = testWorld(4);
    world.nowMs = 60 * DAY;
    runDirector(world);
    const pair = world.empires.flatMap((a) =>
      world.empires
        .filter((b) => b.id > a.id && a.relations[String(b.id)]?.grudge === 60)
        .map((b) => [a, b] as const),
    )[0];
    if (pair === undefined) throw new Error('aucun incident');
    const [a, b] = pair;
    a.lastPower = 100_000;
    b.lastPower = 1_000;
    home(world, a.id).ships.lightFighter = 1;
    home(world, b.id).ships.lightFighter = 1;
    for (let day = 0; day < 30; day += 1) {
      world.nowMs += DAY;
      runDiplomacy(world, catalog, a);
      if (a.relations[String(b.id)]?.state === 'war') break;
    }
    expect(a.relations[String(b.id)]?.state).toBe('war');
  });

  it('coalition : le joueur dominant subit une baisse de relation, sans ressource offerte', () => {
    const world = testWorld(4);
    world.humanEmpireId = 0;
    world.nowMs = 30 * DAY;
    const human = world.empires[0];
    if (human === undefined) throw new Error('joueur absent');
    human.lastPower = 1_000_000;
    for (const empire of world.empires.slice(1)) empire.lastPower = 1_000;
    const before = world.planets.map((planet) => ({ ...planet.resources }));
    runDirector(world);
    for (const empire of world.empires.slice(1)) {
      expect(empire.relations['0']?.score).toBe(-10);
      expect(empire.relations['0']?.state).toBe('neutral');
    }
    expect(world.planets.map((planet) => planet.resources)).toEqual(before);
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

  it('appel aux armes : un allié assez fort déclare la guerre à l’attaquant', () => {
    const world = testWorld(3);
    world.nowMs = 10 * DAY;
    const [attacker, victim, ally] = world.empires;
    if (attacker === undefined || victim === undefined || ally === undefined) {
      throw new Error('empires absents');
    }
    attacker.lastPower = 100_000;
    victim.lastPower = 10_000;
    ally.lastPower = 60_000;
    const alliance = (a: typeof attacker, b: typeof attacker): void => {
      const ab = a.relations[String(b.id)];
      const ba = b.relations[String(a.id)];
      if (ab === undefined || ba === undefined) throw new Error('relation absente');
      ab.state = 'alliance';
      ba.state = 'alliance';
    };
    alliance(victim, ally);
    const origin = home(world, attacker.id);
    origin.ships.lightFighter = 20;
    origin.resources.deuterium = 1_000_000_000;
    const target = home(world, victim.id);
    launchFleet(world, catalog, attacker.id, origin.id, { planetId: target.id, coord: target.coord }, 'attack', {
      lightFighter: 20,
    });
    sim(world).advanceTo(world.nowMs + DAY);
    expect(ally.relations[String(attacker.id)]?.state).toBe('war');
    expect(attacker.relations[String(ally.id)]?.state).toBe('war');
    expect(world.stats.warsDeclared).toBeGreaterThan(0);
  });

  it('appel aux armes : un allié trop faible rompt l’alliance et le mémorise', () => {
    const world = testWorld(3);
    world.nowMs = 10 * DAY;
    const [attacker, victim, ally] = world.empires;
    if (attacker === undefined || victim === undefined || ally === undefined) {
      throw new Error('empires absents');
    }
    attacker.lastPower = 100_000;
    victim.lastPower = 10_000;
    ally.lastPower = 49_999;
    const alliance = (a: typeof attacker, b: typeof attacker): void => {
      const ab = a.relations[String(b.id)];
      const ba = b.relations[String(a.id)];
      if (ab === undefined || ba === undefined) throw new Error('relation absente');
      ab.state = 'alliance';
      ba.state = 'alliance';
    };
    alliance(victim, ally);
    const origin = home(world, attacker.id);
    origin.ships.lightFighter = 20;
    origin.resources.deuterium = 1_000_000_000;
    const target = home(world, victim.id);
    launchFleet(world, catalog, attacker.id, origin.id, { planetId: target.id, coord: target.coord }, 'attack', {
      lightFighter: 20,
    });
    sim(world).advanceTo(world.nowMs + DAY);
    expect(ally.relations[String(victim.id)]?.state).toBe('neutral');
    expect(victim.relations[String(ally.id)]?.state).toBe('neutral');
    expect(ally.relations[String(victim.id)]?.lastBetrayalAt).not.toBeNull();
    expect(ally.relations[String(victim.id)]?.lastBetrayalAt).toBeLessThanOrEqual(world.nowMs);
    expect(victim.memory.some((entry) => entry.kind === 'betrayal' && entry.otherId === ally.id)).toBe(true);
  });

  it('un simple transport entre alliés ne déclenche pas l’appel aux armes', () => {
    const world = testWorld(2);
    world.nowMs = 10 * DAY;
    const [sender, receiver] = world.empires;
    if (sender === undefined || receiver === undefined) throw new Error('empires absents');
    const ab = sender.relations[String(receiver.id)];
    const ba = receiver.relations[String(sender.id)];
    if (ab === undefined || ba === undefined) throw new Error('relation absente');
    ab.state = 'alliance';
    ba.state = 'alliance';
    const origin = home(world, sender.id);
    origin.ships.smallCargo = 2;
    const target = home(world, receiver.id);
    launchFleet(world, catalog, sender.id, origin.id, { planetId: target.id, coord: target.coord }, 'transport', {
      smallCargo: 2,
    });
    sim(world).advanceTo(world.nowMs + DAY);
    expect(sender.relations[String(receiver.id)]?.state).toBe('alliance');
    expect(receiver.relations[String(sender.id)]?.state).toBe('alliance');
  });
});

describe('logistique', () => {
  it('essaie une autre origine quand la planète la plus pleine n’a pas de cargo', () => {
    const world = testWorld(1);
    world.nowMs = 10 * DAY;
    const homePlanet = home(world, 0);
    const loaded = addColony(world, 0, 901);
    const empty = addColony(world, 0, 902);
    const empire = world.empires[0];
    if (empire === undefined) throw new Error('empire');
    homePlanet.resources = { metal: 9_500_000, crystal: 4_800_000, deuterium: 1_000_000 };
    loaded.resources = { metal: 9_000_000, crystal: 4_500_000, deuterium: 900_000 };
    loaded.ships.smallCargo = 2;
    empty.resources = zeroMilli();
    maybeLogistics(world, catalog, empire);
    const fleets = world.fleets.filter((fleet) => fleet.ownerId === 0 && fleet.mission === 'transport');
    expect(fleets).toHaveLength(1);
    expect(fleets[0]?.originPlanetId).toBe(loaded.id);
    expect(fleets[0]?.targetPlanetId).toBe(empty.id);
  });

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
