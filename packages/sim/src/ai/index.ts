import type { Catalog } from '@ogame/data';
import { planetPowerMilli } from '../economy.ts';
import { mix32 } from '../rng.ts';
import { canColonize } from '../rules.ts';
import { empirePlanets } from '../state.ts';
import type { Empire, World } from '../types.ts';
import { runDiplomacy } from './diplomacy.ts';
import { runOps } from './ops.ts';
import { fleetPowerMilli } from './power.ts';

export { runDiplomacy, runOps };
export { personalityOf, PERSONALITIES } from './personalities.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const OPS_BASE: Readonly<Record<string, number>> = {
  miner: 60 * MINUTE,
  raider: 30 * MINUTE,
  explorer: 45 * MINUTE,
  builder: 60 * MINUTE,
  opportunist: 40 * MINUTE,
};

const OPS_JITTER = 15 * MINUTE;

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
}
