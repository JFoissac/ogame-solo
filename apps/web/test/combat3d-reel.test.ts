import { describe, expect, it } from 'vitest';
import { catalog, DEFENSE_IDS, RESEARCH_IDS, SHIP_IDS } from '@ogame/data';
import type { DefenseId, ShipId } from '@ogame/data';
import {
  createCombatJournal,
  createWorld,
  DEFAULT_CONFIG,
  hashWorld,
  replayCombatJournal,
  resolveCombat,
} from '@ogame/sim';
import type {
  CombatJournal,
  CombatRecord,
  DefenseCounts,
  ResearchLevels,
  ShipCounts,
} from '@ogame/sim';
import { buildCombatReel } from '../src/combat3d/reel.ts';
import { createRng } from '../../../packages/sim/src/rng.ts';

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

function zeroDefenses(): DefenseCounts {
  return defenses();
}

interface Scenario {
  attackerShips: ShipCounts;
  defenderShips: ShipCounts;
  defenderDefenses: DefenseCounts;
  attackerResearch: ResearchLevels;
  defenderResearch: ResearchLevels;
  seed: number;
}

function resolve(scenario: Scenario): {
  journal: CombatJournal;
  record: CombatRecord;
} {
  const journal = createCombatJournal();
  const result = resolveCombat(
    catalog,
    { ships: scenario.attackerShips, research: scenario.attackerResearch },
    {
      ships: scenario.defenderShips,
      defenses: scenario.defenderDefenses,
      research: scenario.defenderResearch,
    },
    createRng(scenario.seed),
    { journal },
  );
  const record: CombatRecord = {
    id: 1,
    at: 1_000_000,
    seed: scenario.seed,
    attackerId: 0,
    defenderId: 1,
    planetId: 2,
    winner: result.winner,
    rounds: result.rounds,
    attackerShipsBefore: scenario.attackerShips,
    defenderShipsBefore: scenario.defenderShips,
    defenderDefensesBefore: scenario.defenderDefenses,
    attackerResearch: scenario.attackerResearch,
    defenderResearch: scenario.defenderResearch,
    attackerShipLosses: result.attackerShipsLost,
    defenderShipLosses: result.defenderShipsLost,
    defenderDefenseLosses: result.defenderDefensesLost,
    debris: result.debris,
    loot: { metal: 0, crystal: 0, deuterium: 0 },
    lootCredited: { metal: 0, crystal: 0, deuterium: 0 },
  };
  return { journal, record };
}

function prefixJournal(journal: CombatJournal, count: number): CombatJournal {
  return {
    ...journal,
    events: journal.events.slice(0, count),
    truncated: false,
    defensesRebuilt: zeroDefenses(),
  };
}

function countTotal(counts: Record<string, number>): number {
  let total = 0;
  for (const value of Object.values(counts)) total += value;
  return total;
}

function survivorsFromReel(frame: ReturnType<ReturnType<typeof buildCombatReel>['frame']>) {
  const attacker: Record<string, number> = {};
  const defenderShips: Record<string, number> = {};
  const defenderDefenses: Record<string, number> = {};
  for (const type of frame.attacker.types) attacker[type.id] = type.alive;
  for (const type of frame.defender.types) {
    if (type.isDefense) defenderDefenses[type.id] = type.alive;
    else defenderShips[type.id] = type.alive;
  }
  return { attacker, defenderShips, defenderDefenses };
}

const scenarios: Scenario[] = [
  {
    attackerShips: ships({ cruiser: 1 }),
    defenderShips: ships(),
    defenderDefenses: defenses({ rocketLauncher: 2, heavyLaser: 1 }),
    attackerResearch: research(),
    defenderResearch: research(),
    seed: 1,
  },
  {
    attackerShips: ships({ lightFighter: 120, cruiser: 20, battleship: 4 }),
    defenderShips: ships({ lightFighter: 90, heavyFighter: 25 }),
    defenderDefenses: defenses({ rocketLauncher: 40, lightLaser: 20, gaussCannon: 3 }),
    attackerResearch: research({
      weaponsTechnology: 6,
      shieldingTechnology: 4,
      armourTechnology: 5,
    }),
    defenderResearch: research({
      weaponsTechnology: 5,
      shieldingTechnology: 3,
      armourTechnology: 4,
    }),
    seed: 42,
  },
  {
    attackerShips: ships({ destroyer: 40, battlecruiser: 25, pathfinder: 10 }),
    defenderShips: ships({ deathstar: 2, reaper: 8 }),
    defenderDefenses: defenses({ plasmaTurret: 4, largeShieldDome: 1 }),
    attackerResearch: research({
      weaponsTechnology: 9,
      shieldingTechnology: 7,
      armourTechnology: 8,
    }),
    defenderResearch: research({
      weaponsTechnology: 8,
      shieldingTechnology: 8,
      armourTechnology: 9,
    }),
    seed: 7,
  },
];

describe('visionneuse — synchronisation avec le journal', () => {
  for (const [scenarioIndex, scenario] of scenarios.entries()) {
    it(`scénario ${scenarioIndex + 1} : effectifs et pertes identiques au rejeu de référence, événement par événement`, () => {
      const { journal, record } = resolve(scenario);
      expect(journal.truncated).toBe(false);
      const reel = buildCombatReel(catalog, journal, record);

      const initial = reel.frame();
      expect(initial.eventIndex).toBe(0);
      expect(initial.round).toBe(0);
      expect(initial.attacker.types.every((type) => type.alive === type.initial)).toBe(true);
      expect(initial.defender.types.every((type) => type.alive === type.initial)).toBe(true);
      expect(initial.attacker.lost).toBe(0);
      expect(initial.defender.lost).toBe(0);

      for (let index = 1; index <= journal.events.length; index += 1) {
        const applied = reel.stepForward();
        expect(applied).toBe(journal.events[index - 1] ?? null);
        const frame = reel.frame();
        expect(frame.eventIndex).toBe(index);
        expect(frame.event).toBe(journal.events[index - 1] ?? null);

        const reference = replayCombatJournal(catalog, prefixJournal(journal, index));
        const live = survivorsFromReel(frame);
        for (const id of SHIP_IDS) {
          expect(live.attacker[id] ?? 0, `attaquant ${id} après ${index} tirs`).toBe(
            reference.attackerSurvivors[id],
          );
          expect(live.defenderShips[id] ?? 0, `défenseur ${id} après ${index} tirs`).toBe(
            reference.defenderShipSurvivors[id],
          );
        }
        for (const id of DEFENSE_IDS) {
          expect(live.defenderDefenses[id] ?? 0, `défense ${id} après ${index} tirs`).toBe(
            reference.defenderDefenseSurvivors[id],
          );
        }
      }

      const final = reel.frame();
      const replay = replayCombatJournal(catalog, journal);
      for (const id of SHIP_IDS) {
        expect(final.attacker.types.find((type) => type.id === id)?.alive ?? 0).toBe(
          replay.attackerSurvivors[id],
        );
        expect(
          final.defender.types.find((type) => type.id === id && !type.isDefense)?.alive ?? 0,
        ).toBe(replay.defenderShipSurvivors[id]);
      }
      for (const id of DEFENSE_IDS) {
        const live = final.defender.types.find((type) => type.id === id)?.alive ?? 0;
        expect(live + (journal.defensesRebuilt[id] ?? 0)).toBe(replay.defenderDefenseSurvivors[id]);
      }

      // Les pertes affichées viennent du rapport, pas d'un calcul local.
      expect(reel.report.attackerShipLosses).toBe(countTotal(record.attackerShipLosses));
      expect(reel.report.defenderShipLosses).toBe(countTotal(record.defenderShipLosses));
      expect(reel.report.defenderDefenseLosses).toBe(countTotal(record.defenderDefenseLosses));
      expect(final.attacker.initial - final.attacker.alive).toBe(
        countTotal(record.attackerShipLosses),
      );
      const defenderShipLosses = final.defender.types
        .filter((type) => !type.isDefense)
        .reduce((total, type) => total + type.lost, 0);
      expect(defenderShipLosses).toBe(countTotal(record.defenderShipLosses));
      const defenderDefenseDestroyed = final.defender.types
        .filter((type) => type.isDefense)
        .reduce((total, type) => total + type.lost, 0);
      expect(defenderDefenseDestroyed).toBe(
        countTotal(record.defenderDefenseLosses) + countTotal(journal.defensesRebuilt),
      );
      expect(reel.winner).toBe(record.winner);
    });
  }

  it('les boucliers restent physiques et repartent au maximum à chaque round', () => {
    for (const scenario of scenarios) {
      const { journal, record } = resolve(scenario);
      const reel = buildCombatReel(catalog, journal, record);
      const shieldMax = new Map<string, number>();
      const absorb = new Map<string, number>();
      let round = 0;
      let aliveAtRoundStart = new Map<string, number>();

      function key(side: string, id: string): string {
        return `${side}:${id}`;
      }

      function resetRound(nextRound: number): void {
        round = nextRound;
        const frame = reel.frame();
        aliveAtRoundStart = new Map();
        for (const type of [...frame.attacker.types, ...frame.defender.types]) {
          aliveAtRoundStart.set(key(type.side, type.id), type.alive);
          shieldMax.set(
            key(type.side, type.id),
            type.alive === 0 ? 0 : type.shieldMax / type.alive,
          );
          absorb.set(key(type.side, type.id), 0);
        }
      }

      for (let index = 1; index <= journal.events.length; index += 1) {
        const event = journal.events[index - 1];
        if (event === undefined) continue;
        if (event.round > round) resetRound(event.round);
        const targetSide = event.side === 'attacker' ? 'defender' : 'attacker';
        const k = key(targetSide, event.target);
        absorb.set(k, (absorb.get(k) ?? 0) + event.shieldAbsorbed);
        reel.stepForward();
        const frame = reel.frame();
        for (const type of [...frame.attacker.types, ...frame.defender.types]) {
          const kk = key(type.side, type.id);
          const perUnit = shieldMax.get(kk) ?? 0;
          const start = aliveAtRoundStart.get(kk) ?? 0;
          const absorbed = absorb.get(kk) ?? 0;
          // Un tir létal peut emporter le bouclier restant d'un exemplaire que
          // le journal ne détaille pas : la borne haute est l'absorption seule.
          const upper = Math.max(0, start * perUnit - absorbed);
          expect(type.shield, `bouclier ${kk} après ${index} tirs`).toBeGreaterThanOrEqual(0);
          expect(type.shield, `bouclier ${kk} après ${index} tirs`).toBeLessThanOrEqual(
            upper + 1e-6,
          );
          expect(type.shield).toBeLessThanOrEqual(type.shieldMax + 1e-6);
        }
      }

      // À chaque premier événement de round, les boucliers des types non
      // touchés repartent au maximum (les types touchés baissent ensuite).
      for (const reelRound of reel.rounds) {
        const before = reel.frameAt(reelRound.startIndex);
        const first = journal.events[reelRound.startIndex];
        if (first === undefined) continue;
        const after = reel.frameAt(reelRound.startIndex + 1);
        const targetSide = first.side === 'attacker' ? 'defender' : 'attacker';
        for (const type of targetSide === 'attacker'
          ? after.attacker.types
          : after.defender.types) {
          if (type.id === first.target) continue;
          const startType = (
            targetSide === 'attacker' ? before.attacker.types : before.defender.types
          ).find((item) => item.id === type.id);
          if (startType === undefined || startType.alive === 0) continue;
          expect(type.shield).toBeCloseTo(type.shieldMax, 6);
        }
      }
    }
  });

  it('les coques ne remontent jamais et restent dans les bornes', () => {
    const { journal, record } = resolve(scenarios[1] as Scenario);
    const reel = buildCombatReel(catalog, journal, record);
    const previous = new Map<string, number>();
    for (const type of [...reel.frame().attacker.types, ...reel.frame().defender.types]) {
      previous.set(`${type.side}:${type.id}`, type.hull);
    }
    for (let index = 1; index <= journal.events.length; index += 1) {
      reel.stepForward();
      const frame = reel.frame();
      for (const type of [...frame.attacker.types, ...frame.defender.types]) {
        const k = `${type.side}:${type.id}`;
        const before = previous.get(k) ?? type.hull;
        expect(type.hull).toBeLessThanOrEqual(before + 1e-9);
        expect(type.hull).toBeGreaterThanOrEqual(0);
        expect(type.hull).toBeLessThanOrEqual(type.hullMax + 1e-9);
        previous.set(k, type.hull);
      }
    }
  });

  it('retour arrière, sélection d’un round et sélection d’une unité', () => {
    const { journal, record } = resolve(scenarios[1] as Scenario);
    const reel = buildCombatReel(catalog, journal, record);
    expect(reel.rounds.length).toBeGreaterThan(0);
    const firstRound = reel.rounds[0];
    if (firstRound === undefined) throw new Error('aucun round');

    reel.seek(firstRound.endIndex);
    expect(reel.eventIndex).toBe(firstRound.endIndex);
    expect(reel.round()).toBe(firstRound.round);
    const alive = reel.frame().attacker.types.find((type) => type.alive > 0);
    if (alive === undefined) throw new Error('aucune unité vivante');
    const selection = { side: 'attacker' as const, id: alive.id, unitIndex: 0 };
    expect(reel.hasUnit(selection)).toBe(true);
    const selected = reel.frame(selection);
    const selectedType = selected.attacker.types.find((type) => type.id === alive.id);
    expect(selectedType?.unitHull).not.toBeNull();
    expect(selectedType?.unitHull).toBeGreaterThan(0);
    expect(selectedType?.unitShield).not.toBeNull();

    reel.seek(0);
    expect(reel.eventIndex).toBe(0);
    expect(reel.frame().attacker.alive).toBe(reel.frame().attacker.initial);
    expect(reel.stepBackward()).toBe(false);
  });

  it('le rejeu de présentation ne change pas hashWorld', () => {
    const world = createWorld({ ...DEFAULT_CONFIG, seed: 42, empireCount: 10 }, catalog);
    const { journal, record } = resolve(scenarios[1] as Scenario);
    const before = hashWorld(world);

    const reel = buildCombatReel(catalog, journal, record);
    for (let index = 0; index <= journal.events.length; index += 25) {
      reel.seek(index);
      reel.frame();
    }
    reel.seek(journal.events.length);
    reel.frame({ side: 'attacker', id: 'cruiser', unitIndex: 0 });

    expect(hashWorld(world)).toBe(before);
  });

  it('le journal et le rapport ne sont jamais mutés', () => {
    const { journal, record } = resolve(scenarios[2] as Scenario);
    const journalBefore = JSON.stringify(journal);
    const recordBefore = JSON.stringify(record);
    const reel = buildCombatReel(catalog, journal, record);
    reel.seek(Math.floor(journal.events.length / 2));
    reel.frame();
    reel.seek(journal.events.length);
    expect(JSON.stringify(journal)).toBe(journalBefore);
    expect(JSON.stringify(record)).toBe(recordBefore);
  });

  it('journal tronqué : aucun événement fabriqué, totaux finaux du rapport', () => {
    const attacker = ships({ lightFighter: 2_000 });
    const defender = ships({ lightFighter: 2_000 });
    const { journal, record } = resolve({
      attackerShips: attacker,
      defenderShips: defender,
      defenderDefenses: defenses({ rocketLauncher: 100 }),
      attackerResearch: research(),
      defenderResearch: research(),
      seed: 99,
    });
    expect(journal.truncated).toBe(true);
    const reel = buildCombatReel(catalog, journal, record);
    expect(reel.truncated).toBe(true);
    expect(reel.eventCount).toBe(journal.events.length);
    expect(reel.eventCount).toBeLessThan(journal.totalShots);

    reel.seek(reel.eventCount);
    const frame = reel.frame();
    expect(frame.eventIndex).toBe(reel.eventCount);
    expect(reel.stepForward()).toBeNull();
    expect(reel.eventCount).toBe(journal.events.length);

    // Le rapport reste la source des totaux finaux affichés.
    expect(reel.report.attackerShipLosses).toBe(countTotal(record.attackerShipLosses));
    expect(reel.report.defenderShipLosses).toBe(countTotal(record.defenderShipLosses));
    expect(reel.report.defenderDefenseLosses).toBe(countTotal(record.defenderDefenseLosses));
    expect(reel.report.attackerSurvivors).toBe(
      countTotal(record.attackerShipsBefore) - countTotal(record.attackerShipLosses),
    );
  });
});
