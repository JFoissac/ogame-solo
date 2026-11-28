import { describe, expect, it } from 'vitest';
import { catalog } from '@ogame/data';
import { addMemory, estimateLoot, estimatePlanetPower, hasRecentMemory } from '../src/ai/perception.ts';
import { evaluateRaid } from '../src/ai/ops.ts';
import { launchFleet } from '../src/flight.ts';
import { simulate } from '../src/sim.ts';
import { home, sim, testWorld } from './helpers.ts';

const DAY = 86_400_000;

describe('perception et estimations', () => {
  it('estime la puissance aux bornes d’âge', () => {
    const empireIntel = { empireId: 1, power: 1000, planets: 2, updatedAt: 0, planetsIntel: {} };
    expect(
      estimatePlanetPower(undefined, empireIntel, DAY),
    ).toBe(600);
    expect(
      estimatePlanetPower({ planetId: 1, observedAt: DAY, militaryPower: 1000, resources: 0 }, empireIntel, DAY),
    ).toBe(1150);
    expect(
      estimatePlanetPower(
        { planetId: 1, observedAt: DAY, militaryPower: 1000, resources: 0 },
        empireIntel,
        DAY + 2 * DAY,
      ),
    ).toBe(1250);
    expect(
      estimatePlanetPower(
        { planetId: 1, observedAt: DAY, militaryPower: 1000, resources: 0 },
        empireIntel,
        DAY + 7 * DAY,
      ),
    ).toBe(1500);
    expect(
      estimatePlanetPower(
        { planetId: 1, observedAt: DAY, militaryPower: 1000, resources: 0 },
        empireIntel,
        DAY + 8 * DAY,
      ),
    ).toBe(1500);
  });

  it('estime le butin en milli-unités, borné par la soute', () => {
    expect(estimateLoot(undefined, 1000)).toBe(250_000);
    expect(
      estimateLoot({ planetId: 1, observedAt: 0, militaryPower: 0, resources: 1000 }, 1000),
    ).toBe(1_000_000);
    expect(
      estimateLoot({ planetId: 1, observedAt: 0, militaryPower: 0, resources: 10_000_000 }, 1000),
    ).toBe(1_000_000);
  });

  it('borne la mémoire à 5 entrées et retrouve les événements récents', () => {
    const world = testWorld(2);
    const empire = world.empires[0];
    if (empire === undefined) throw new Error('empire absent');
    for (let i = 0; i < 6; i += 1) {
      addMemory(empire, {
        at: i,
        kind: 'raidLost',
        otherId: 1,
        planetId: null,
        magnitude: i,
      });
    }
    expect(empire.memory).toHaveLength(5);
    expect(empire.memory[0]?.magnitude).toBe(1);
    expect(hasRecentMemory(empire, 'raidLost', 1, 6, 10)).toBe(true);
    expect(hasRecentMemory(empire, 'betrayal', 1, 6, 10)).toBe(false);
  });
});

describe('décision de raid sans lecture réelle', () => {
  it('la décision reste identique après modification de l’état réel de la cible', () => {
    const world = testWorld(2);
    const origin = home(world, 0);
    const target = home(world, 1);
    world.nowMs = 8 * DAY;
    origin.resources.deuterium = 1_000_000_000;
    origin.ships.smallCargo = 4;
    origin.ships.lightFighter = 20;
    target.resources = { metal: 100_000_000, crystal: 100_000_000, deuterium: 100_000_000 };
    const relation = world.empires[0]?.relations['1'];
    if (relation === undefined) throw new Error('relation absente');
    relation.state = 'war';
    relation.score = -50;
    const empire = world.empires[0];
    if (empire === undefined) throw new Error('empire absent');
    empire.intel['1'] = {
      empireId: 1,
      power: 1000,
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

    const first = evaluateRaid(world, catalog, empire);
    expect(first.reason).toBe('ok');
    expect(first.target?.id).toBe(target.id);

    // L'état réel change : l'intel ne change pas, la décision doit rester la même.
    target.ships.lightFighter = 10_000;
    target.defenses.rocketLauncher = 1000;
    target.resources = { metal: 0, crystal: 0, deuterium: 0 };
    const second = evaluateRaid(world, catalog, empire);
    expect(second.reason).toBe('ok');
    expect(second.target?.id).toBe(first.target?.id);
    expect(second.ships).toEqual(first.ships);
  });

  it('protège un empire fondé depuis moins de 7 jours', () => {
    const world = testWorld(2);
    const origin = home(world, 0);
    const target = home(world, 1);
    world.nowMs = 8 * DAY;
    origin.resources.deuterium = 1_000_000_000;
    origin.ships.smallCargo = 4;
    origin.ships.lightFighter = 20;
    const targetOwner = world.empires[1];
    if (targetOwner === undefined) throw new Error('empire cible absent');
    targetOwner.foundedAt = world.nowMs - 2 * DAY;
    const relation = world.empires[0]?.relations['1'];
    if (relation === undefined) throw new Error('relation absente');
    relation.state = 'war';
    const empire = world.empires[0];
    if (empire === undefined) throw new Error('empire absent');
    empire.intel['1'] = {
      empireId: 1,
      power: 1000,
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
    expect(evaluateRaid(world, catalog, empire).reason).toBe('protection');
  });

  it('A/B perception : full et estimated produisent des histoires différentes et des guerres', () => {
    const estimated = simulate({ seed: 42, days: 30, empires: 10, aiPerception: 'estimated', snapshots: false });
    const full = simulate({ seed: 42, days: 30, empires: 10, aiPerception: 'full', snapshots: false });
    expect(estimated.hash).not.toBe(full.hash);
    expect(estimated.world.stats.warsDeclared).toBeGreaterThan(0);
    expect(estimated.world.stats.combats).toBeGreaterThan(0);
    expect(full.world.stats.warsDeclared).toBeGreaterThan(0);
  });

  it('met à jour l’intel et les mémoires après une attaque', () => {
    const world = testWorld(2);
    const origin = home(world, 0);
    const target = home(world, 1);
    origin.ships.lightFighter = 5;
    origin.resources.deuterium = 10_000_000;
    const relation = world.empires[0]?.relations['1'];
    if (relation === undefined) throw new Error('relation absente');
    relation.state = 'war';
    launchFleet(
      world,
      catalog,
      0,
      origin.id,
      { planetId: target.id, coord: target.coord },
      'attack',
      { lightFighter: 5 },
    );
    sim(world).advanceTo(DAY);
    const intel = world.empires[0]?.intel['1']?.planetsIntel[String(target.id)];
    expect(intel).toBeDefined();
    expect(intel?.observedAt).toBeGreaterThan(0);
    expect(world.empires[1]?.memory.some((entry) => entry.kind === 'attackedBy')).toBe(true);
    expect(world.empires[0]?.lastCombatAt).not.toBeNull();
  });
});
