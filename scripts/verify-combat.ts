import { catalog, DEFENSE_IDS, RESEARCH_IDS, SHIP_IDS } from '@ogame/data';
import type { DefenseId, ShipId } from '@ogame/data';
import {
  combatOutcomeHash,
  createCombatJournal,
  replayCombatJournal,
  resolveCombat,
} from '../packages/sim/src/combat.ts';
import { createRng, nextInt } from '../packages/sim/src/rng.ts';
import type { DefenseCounts, ResearchLevels, ShipCounts } from '../packages/sim/src/types.ts';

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

function hashOf(result: ReturnType<typeof resolveCombat>): string {
  return combatOutcomeHash({
    winner: result.winner,
    rounds: result.rounds,
    attackerSurvivors: result.attackerSurvivors,
    defenderShipSurvivors: result.defenderShipSurvivors,
    defenderDefenseSurvivors: result.defenderDefenseSurvivors,
    debris: result.debris,
  });
}

let failures = 0;
const reference = resolveCombat(
  catalog,
  { ships: ships({ cruiser: 1 }), research: research() },
  { ships: ships(), defenses: defenses({ rocketLauncher: 2, heavyLaser: 1 }), research: research() },
  createRng(1),
);
if (reference.winner !== 'attacker' || reference.rounds !== 3 || reference.shots !== 11) {
  failures += 1;
  process.stdout.write(
    `Référence DIVERGE : ${reference.winner}, ${reference.rounds} rounds, ${reference.shots} tirs\n`,
  );
} else {
  process.stdout.write('Référence : attaquant, 3 rounds, 11 tirs — OK\n');
}

const gen = createRng(0xba771e);
let truncated = 0;
const started = performance.now();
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
  const journal = createCombatJournal();
  const result = resolveCombat(
    catalog,
    {
      ships: attacker,
      research: research({
        weaponsTechnology: nextInt(gen, 12),
        shieldingTechnology: nextInt(gen, 12),
        armourTechnology: nextInt(gen, 12),
      }),
    },
    {
      ships: defenderShips,
      defenses: defenderDefenses,
      research: research({
        weaponsTechnology: nextInt(gen, 12),
        shieldingTechnology: nextInt(gen, 12),
        armourTechnology: nextInt(gen, 12),
      }),
    },
    createRng(0x5eed + i),
    { journal },
  );
  if (journal.totalShots !== result.shots) {
    failures += 1;
    process.stdout.write(`Combat ${i} : totalShots ${journal.totalShots} ≠ ${result.shots}\n`);
    continue;
  }
  if (journal.truncated) {
    truncated += 1;
    continue;
  }
  const replay = replayCombatJournal(catalog, journal);
  if (combatOutcomeHash(replay) !== hashOf(result)) {
    failures += 1;
    process.stdout.write(`Combat ${i} : rejeu divergent\n`);
  }
}

process.stdout.write(
  [
    `10 000 batailles seedées : ${failures === 0 ? 'OK' : `${failures} échec(s)`}`,
    `Journaux tronqués : ${truncated}`,
    `Durée : ${(performance.now() - started).toFixed(0)} ms`,
    '',
  ].join('\n'),
);
if (failures > 0) process.exit(1);
