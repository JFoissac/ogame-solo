import { describe, expect, it } from 'vitest';
import { catalog, DEFENSE_IDS, RESEARCH_IDS, SHIP_IDS } from '@ogame/data';
import type { DefenseCounts, ResearchLevels, ShipCounts } from '../src/types.ts';
import { createCombatJournal, resolveCombat } from '../src/combat.ts';
import { CombatTrace } from '../src/combatReplay.ts';
import { createRng } from '../src/rng.ts';

function ships(partial: Partial<ShipCounts>): ShipCounts {
  const out = {} as ShipCounts;
  for (const id of SHIP_IDS) out[id] = partial[id] ?? 0;
  return out;
}

function defenses(partial: Partial<DefenseCounts>): DefenseCounts {
  const out = {} as DefenseCounts;
  for (const id of DEFENSE_IDS) out[id] = partial[id] ?? 0;
  return out;
}

function research(): ResearchLevels {
  const out = {} as ResearchLevels;
  for (const id of RESEARCH_IDS) out[id] = 3;
  return out;
}

const attacker = { ships: ships({ lightFighter: 40, cruiser: 12 }), research: research() };
const defender = {
  ships: ships({ lightFighter: 30 }),
  defenses: defenses({ rocketLauncher: 25 }),
  research: research(),
};

describe('instrumentation du combat (rejeu 3D)', () => {
  it('ne change ni le résultat ni le journal de combat', () => {
    const journalBefore = createCombatJournal();
    const resultBefore = resolveCombat(
      catalog,
      attacker,
      defender,
      createRng(42),
      { journal: journalBefore },
    );

    const journalAfter = createCombatJournal();
    const trace = new CombatTrace();
    const resultAfter = resolveCombat(
      catalog,
      attacker,
      defender,
      createRng(42),
      { journal: journalAfter, trace },
    );

    expect(resultAfter).toEqual(resultBefore);
    expect(journalAfter).toEqual(journalBefore);
    expect(trace.shots.length).toBeGreaterThan(0);
    expect(trace.rounds.length).toBe(resultAfter.rounds);
    // Les slots sont réels (index d'exemplaire), pas une constante.
    expect(trace.shots.some((shot) => shot.toSlot > 0)).toBe(true);
  });

  it('reste déterministe sur deux exécutions instrumentées', () => {
    const run = (): string => {
      const trace = new CombatTrace();
      const result = resolveCombat(catalog, attacker, defender, createRng(7), { trace });
      return JSON.stringify({ result, shots: trace.shots.length, rounds: trace.rounds });
    };
    expect(run()).toBe(run());
  });
});
