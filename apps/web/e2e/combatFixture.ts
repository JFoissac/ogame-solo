import { catalog, DEFENSE_IDS, RESEARCH_IDS, SHIP_IDS } from '@ogame/data';
import type { DefenseId, ShipId } from '@ogame/data';
import { createCombatJournal, resolveCombat } from '@ogame/sim';
import type {
  CombatJournal,
  CombatRecord,
  DefenseCounts,
  ResearchLevels,
  ShipCounts,
} from '@ogame/sim';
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

export interface CombatFixture {
  journal: CombatJournal;
  record: CombatRecord;
}

export function makeCombatFixture(
  id = 9_001,
  options: { scaled?: boolean; seed?: number } = {},
): CombatFixture {
  const seed = options.seed ?? id;
  const attackerShips = options.scaled
    ? ships({ lightFighter: 160, cruiser: 20, battleship: 6 })
    : ships({ lightFighter: 24, cruiser: 3 });
  const defenderShips = options.scaled
    ? ships({ lightFighter: 120, heavyFighter: 20 })
    : ships({ lightFighter: 18, heavyFighter: 4 });
  const defenderDefenses = options.scaled
    ? defenses({ rocketLauncher: 40, lightLaser: 20, gaussCannon: 3 })
    : defenses({ rocketLauncher: 10, lightLaser: 4 });
  const attackerResearch = research({
    weaponsTechnology: 4,
    shieldingTechnology: 3,
    armourTechnology: 4,
  });
  const defenderResearch = research({
    weaponsTechnology: 3,
    shieldingTechnology: 2,
    armourTechnology: 3,
  });
  const journal = createCombatJournal();
  const result = resolveCombat(
    catalog,
    { ships: attackerShips, research: attackerResearch },
    { ships: defenderShips, defenses: defenderDefenses, research: defenderResearch },
    createRng(seed),
    { journal },
  );
  const record: CombatRecord = {
    id,
    at: 2_000_000,
    seed,
    attackerId: 0,
    defenderId: 1,
    planetId: 2,
    winner: result.winner,
    rounds: result.rounds,
    attackerShipsBefore: attackerShips,
    defenderShipsBefore: defenderShips,
    defenderDefensesBefore: defenderDefenses,
    attackerResearch,
    defenderResearch,
    attackerShipLosses: result.attackerShipsLost,
    defenderShipLosses: result.defenderShipsLost,
    defenderDefenseLosses: result.defenderDefensesLost,
    debris: result.debris,
    loot: { metal: 0, crystal: 0, deuterium: 0 },
    lootCredited: { metal: 0, crystal: 0, deuterium: 0 },
  };
  return { journal, record };
}

export function truncateFixture(fixture: CombatFixture): CombatFixture {
  const journal: CombatJournal = {
    ...fixture.journal,
    events: fixture.journal.events.slice(
      0,
      Math.max(1, Math.floor(fixture.journal.events.length / 2)),
    ),
    truncated: true,
    totalShots: fixture.journal.totalShots + 500,
  };
  return { journal, record: fixture.record };
}
