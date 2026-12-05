import type { Catalog } from '@ogame/data';
import { computePlanetEconomy, planetPowerMilli } from '../economy.ts';
import { mix32 } from '../rng.ts';
import { availableFields, canColonize, capitalPlanet, usedFields } from '../rules.ts';
import { empirePlanets } from '../state.ts';
import type { Empire, PlanGoal, World } from '../types.ts';
import { runDiplomacy } from './diplomacy.ts';
import { activeDirective, directiveGoalAllowed } from './llm.ts';
import { refreshPublicIntel } from './perception.ts';
import { runOps } from './ops.ts';
import { fleetPowerMilli } from './power.ts';

export { runDiplomacy, runOps };
export { personalityOf, PERSONALITIES } from './personalities.ts';
export {
  activeDirective,
  buildStrategyOptions,
  directiveGoalAllowed,
  LLM_DIRECTIVE_HOLD_MS,
} from './llm.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const OPS_BASE: Readonly<Record<string, number>> = {
  // Cadence de décision opérationnelle : 2 à 3 h. Les files ne se terminent
  // pas plus vite, mais le coût du long game baisse (porte 10 ans <= 90 s).
  miner: 180 * MINUTE,
  raider: 120 * MINUTE,
  explorer: 150 * MINUTE,
  builder: 180 * MINUTE,
  opportunist: 120 * MINUTE,
};

const OPS_JITTER = 15 * MINUTE;
const PLAN_HOLD_MS = 24 * HOUR;

function choosePlan(world: World, cat: Catalog, empire: Empire): PlanGoal {
  // Une directive LLM encore valide choisit parmi des objectifs que la
  // simulation sait exécuter. Si l'option n'est plus réalisable, on retombe
  // immédiatement sur le plan déterministe : le LLM ne bloque jamais rien.
  if (world.ai.llm === true) {
    const directive = activeDirective(empire, world.nowMs);
    if (directive !== null && directiveGoalAllowed(world, cat, empire, directive.goal)) {
      return directive.goal;
    }
  }
  const current = empire.plan;
  if (current !== null && world.nowMs - current.since < PLAN_HOLD_MS) {
    return current.goal;
  }
  const capital = capitalPlanet(world, empire.id);
  const fields = availableFields(capital);
  const usedRatio = capital.fields > 0 ? usedFields(capital) / capital.fields : 0;
  if (fields <= 12 || usedRatio >= 0.85) return 'fields';
  let deficit = false;
  for (const planet of empirePlanets(world, empire.id)) {
    const economy = computePlanetEconomy(cat, planet, empire.research, undefined, world.tuning, world.adminEvents);
    if (economy.energyRatioNum < economy.energyRatioDen) deficit = true;
  }
  if (deficit) return 'energy';
  if (empire.posture === 'raid' || empire.posture === 'defend') return 'military';
  if (canColonize(world, empire)) return 'expand';
  return 'economy';
}

export function nextOpsDelay(world: World, empire: Empire): number {
  const base = OPS_BASE[empire.personality] ?? 45 * MINUTE;
  const jitter = mix32(world.seed, empire.id + 11, Math.floor(world.nowMs / MINUTE)) % OPS_JITTER;
  return base + jitter;
}

export function nextStrategyDelay(world: World, empire: Empire): number {
  const jitter = mix32(world.seed, empire.id + 22, Math.floor(world.nowMs / HOUR)) % (6 * HOUR);
  return 6 * HOUR + jitter;
}

export function nextDiplomacyDelay(world: World, empire: Empire): number {
  const jitter = mix32(world.seed, empire.id + 33, Math.floor(world.nowMs / HOUR)) % (6 * HOUR);
  return 6 * HOUR + jitter;
}

/**
 * Couche stratégie : met à jour la puissance perçue et la posture.
 * Ne prend aucune décision de file (c'est le rôle des opérations).
 */
export function runStrategy(world: World, cat: Catalog, empire: Empire): void {
  if (!empire.alive) return;
  if (empire.id === world.humanEmpireId) return;
  let total = 0n;
  const planets = empirePlanets(world, empire.id);
  for (const planet of planets) {
    total += BigInt(planetPowerMilli(cat, planet, empire.research));
  }
  for (const fleet of world.fleets) {
    if (fleet.ownerId !== empire.id) continue;
    total += BigInt(fleetPowerMilli(cat, fleet.ships, empire.research));
  }
  const power = Number(total);
  empire.lastPower = power;
  if (power > empire.stats.peakPower) empire.stats.peakPower = power;

  // Score public seulement : les défenses, vaisseaux et ressources des
  // planètes étrangères ne sont jamais lus ici.
  for (const other of world.empires) {
    if (other.id === empire.id) continue;
    refreshPublicIntel(empire, other, empirePlanets(world, other.id).length, world.nowMs);
  }

  let wars = 0;
  let enemyPower = 0;
  for (const relation of Object.values(empire.relations)) {
    if (relation.state !== 'war') continue;
    wars += 1;
  }
  if (wars > 0) {
    for (const other of world.empires) {
      if (other.id === empire.id) continue;
      const relation = empire.relations[String(other.id)];
      if (relation?.state === 'war') enemyPower += other.lastPower;
    }
    empire.posture = power > enemyPower ? 'raid' : 'defend';
  } else if (canColonize(world, empire)) {
    empire.posture = 'expand';
  } else {
    empire.posture = 'consolidate';
  }

  const goal = choosePlan(world, cat, empire);
  empire.plan = { goal, since: empire.plan?.goal === goal ? (empire.plan?.since ?? world.nowMs) : world.nowMs };
}
