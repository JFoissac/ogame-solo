import { describe, expect, it } from 'vitest';
import type { DefenseId, ShipId, UnitId } from '@ogame/data';
import { catalog, DEFENSE_IDS, RESEARCH_IDS, SHIP_IDS, ships as shipCatalog } from '@ogame/data';
import {
  combatOutcomeHash,
  createCombatJournal,
  MAX_JOURNAL_EVENTS,
  replayCombatJournal,
  resolveCombat,
} from '../src/combat.ts';
import { createRng, nextInt } from '../src/rng.ts';
import type { DefenseCounts, ResearchLevels, ShipCounts } from '../src/types.ts';

function ships(counts: Partial<Record<ShipId, number>> = {}): ShipCounts {
  const out = {} as ShipCounts;
  for (const id of SHIP_IDS) out[id] = counts[id] ?? 0;
  return out;
}

function defenses(counts: Partial<Record<DefenseId, number>> = {}): DefenseCounts {
  const out = {} as DefenseCounts;
  for (const id of DEFENSE_IDS) out[id] = counts[id] ?? 0;
  return out;
}

function research(levels: Partial<ResearchLevels> = {}): ResearchLevels {
  const out = {} as ResearchLevels;
  for (const id of RESEARCH_IDS) out[id] = levels[id] ?? 0;
  return out;
}

const EXPECTED_RAPID_FIRE: Record<ShipId, Partial<Record<UnitId, number>>> = {
  smallCargo: { espionageProbe: 5, solarSatellite: 5, crawler: 5 },
  largeCargo: { espionageProbe: 5, solarSatellite: 5, crawler: 5 },
  colonyShip: {},
  recycler: {},
  espionageProbe: {},
  solarSatellite: {},
  crawler: {},
  miningDrone: {},
  pathfinder: {
    lightFighter: 3,
    heavyFighter: 2,
    cruiser: 3,
    espionageProbe: 5,
    solarSatellite: 5,
    crawler: 5,
  },
  combatDrone: {},
  lightFighter: { espionageProbe: 5, solarSatellite: 5, crawler: 5 },
  heavyFighter: {
    smallCargo: 3,
    espionageProbe: 5,
    solarSatellite: 5,
    crawler: 5,
  },
  cruiser: {
    lightFighter: 6,
    espionageProbe: 5,
    solarSatellite: 5,
    crawler: 5,
    rocketLauncher: 10,
  },
  battleship: {
    espionageProbe: 5,
    solarSatellite: 5,
    crawler: 5,
    pathfinder: 5,
  },
  battlecruiser: {
    smallCargo: 3,
    largeCargo: 3,
    heavyFighter: 4,
    cruiser: 4,
    battleship: 7,
    espionageProbe: 5,
    solarSatellite: 5,
    crawler: 5,
  },
  bomber: {
    rocketLauncher: 20,
    lightLaser: 20,
    heavyLaser: 10,
    ionCannon: 10,
    gaussCannon: 5,
    plasmaTurret: 5,
    espionageProbe: 5,
    solarSatellite: 5,
    crawler: 5,
    reaper: 4,
    deathstar: 25,
  },
  destroyer: {
    battlecruiser: 2,
    lightLaser: 10,
    espionageProbe: 5,
    solarSatellite: 5,
    crawler: 5,
    reaper: 3,
    deathstar: 5,
  },
  deathstar: {
    lightFighter: 200,
    heavyFighter: 100,
    cruiser: 33,
    battleship: 30,
    battlecruiser: 15,
    bomber: 25,
    destroyer: 5,
    reaper: 10,
    pathfinder: 30,
    smallCargo: 250,
    largeCargo: 250,
    colonyShip: 250,
    recycler: 250,
    espionageProbe: 1_250,
    solarSatellite: 1_250,
    crawler: 1_250,
    rocketLauncher: 200,
    lightLaser: 200,
    heavyLaser: 100,
    ionCannon: 100,
    gaussCannon: 50,
  },
  reaper: {
    battleship: 7,
    bomber: 4,
    destroyer: 3,
    ionCannon: 2,
    espionageProbe: 5,
    solarSatellite: 5,
    crawler: 5,
    deathstar: 10,
  },
};

function normalized(record: Partial<Record<UnitId, number>>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [id, value] of Object.entries(record)) {
    if ((value ?? 0) > 0) out[id] = value ?? 0;
  }
  return out;
}

describe('table des tirs rapides', () => {
  it('correspond exactement à MECANIQUES §7.3, sans omission ni valeur en trop', () => {
    for (const id of SHIP_IDS) {
      expect(normalized(shipCatalog[id].rapidFire), `tirs rapides de ${id}`).toEqual(
        EXPECTED_RAPID_FIRE[id],
      );
    }
  });
});

function outcomeHash(result: ReturnType<typeof resolveCombat>): string {
  return combatOutcomeHash({
    winner: result.winner,
    rounds: result.rounds,
    attackerSurvivors: result.attackerSurvivors,
    defenderShipSurvivors: result.defenderShipSurvivors,
    defenderDefenseSurvivors: result.defenderDefenseSurvivors,
    debris: result.debris,
  });
}

describe('journal de combat', () => {
  it('enregistre un événement par tir et se rejoue à l’identique sur le combat de référence', () => {
    const journal = createCombatJournal();
    const result = resolveCombat(
      catalog,
      { ships: ships({ cruiser: 1 }), research: research() },
      {
        ships: ships(),
        defenses: defenses({ rocketLauncher: 2, heavyLaser: 1 }),
        research: research(),
      },
      createRng(1),
      { journal },
    );
    expect(result.winner).toBe('attacker');
    expect(result.rounds).toBe(3);
    expect(result.shots).toBe(11);
    expect(journal.events).toHaveLength(11);
    expect(journal.totalShots).toBe(11);
    expect(journal.truncated).toBe(false);
    expect(journal.events.every((event) => event.round >= 1 && event.round <= 3)).toBe(true);
    expect(journal.events.some((event) => event.killed)).toBe(true);

    const replay = replayCombatJournal(catalog, journal);
    expect(combatOutcomeHash(replay)).toBe(outcomeHash(result));
  });

  it('marque un journal tronqué et refuse de le rejouer', () => {
    const journal = createCombatJournal();
    const result = resolveCombat(
      catalog,
      { ships: ships({ lightFighter: 6_000 }), research: research() },
      { ships: ships({ lightFighter: 4_000 }), defenses: defenses(), research: research() },
      createRng(9),
      { journal },
    );
    expect(result.shots).toBeGreaterThan(MAX_JOURNAL_EVENTS);
    expect(journal.events).toHaveLength(MAX_JOURNAL_EVENTS);
    expect(journal.truncated).toBe(true);
    expect(() => replayCombatJournal(catalog, journal)).toThrow(/tronqué/);
  });

  it('rejoue 10 000 combats aléatoires à l’identique sans crash', () => {
    const gen = createRng(0xba771e);
    for (let i = 0; i < 10_000; i += 1) {
      const attacker = ships();
      const defenderShips = ships();
      const defenderDefenses = defenses();
      const attackerKinds = 1 + nextInt(gen, 4);
      for (let k = 0; k < attackerKinds; k += 1) {
        const id = SHIP_IDS[nextInt(gen, SHIP_IDS.length)];
        if (id !== undefined) attacker[id] += nextInt(gen, 20);
      }
      const defenderKinds = 1 + nextInt(gen, 3);
      for (let k = 0; k < defenderKinds; k += 1) {
        const id = SHIP_IDS[nextInt(gen, SHIP_IDS.length)];
        if (id !== undefined) defenderShips[id] += nextInt(gen, 12);
      }
      const defenseKinds = nextInt(gen, 4);
      for (let k = 0; k < defenseKinds; k += 1) {
        const id = DEFENSE_IDS[nextInt(gen, DEFENSE_IDS.length)];
        if (id !== undefined) defenderDefenses[id] += nextInt(gen, 20);
      }
      attacker.lightFighter += 1;
      defenderDefenses.rocketLauncher += 1;
      const attackerResearch = research({
        weaponsTechnology: nextInt(gen, 12),
        shieldingTechnology: nextInt(gen, 12),
        armourTechnology: nextInt(gen, 12),
      });
      const defenderResearch = research({
        weaponsTechnology: nextInt(gen, 12),
        shieldingTechnology: nextInt(gen, 12),
        armourTechnology: nextInt(gen, 12),
      });
      const journal = createCombatJournal();
      const result = resolveCombat(
        catalog,
        { ships: attacker, research: attackerResearch },
        { ships: defenderShips, defenses: defenderDefenses, research: defenderResearch },
        createRng(0x5eed + i),
        { journal },
      );
      expect(journal.totalShots).toBe(result.shots);
      expect(journal.rounds).toBe(result.rounds);
      expect(journal.winner).toBe(result.winner);
      if (!journal.truncated) {
        const replay = replayCombatJournal(catalog, journal);
        expect(combatOutcomeHash(replay), `combat ${i}`).toBe(outcomeHash(result));
      }
    }
  });
});
