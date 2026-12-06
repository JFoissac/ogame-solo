import type { Catalog, ShipId } from '@ogame/data';
import { planetPowerMilli, totalResourceValue } from '../economy.ts';
import { cargoCapacity, launchFleet } from '../flight.ts';
import { fleetSlowestSpeed, shipEffectiveStats } from '../formulas.ts';
import { log } from '../journal.ts';
import { distance, fuelCostMilli } from '../math.ts';
import { accruePlanetWithRetention } from '../retention.ts';
import { mix32 } from '../rng.ts';
import { empirePlanets } from '../state.ts';
import { DEFAULT_GAME_TUNING, mulPctFloor, type GameTuning } from '../tuning.ts';
import type { Empire, Planet, World } from '../types.ts';
import {
  estimateLoot,
  estimatePlanetPower,
  isStartingProtected,
  planetIntelOf,
  raidRange,
} from './perception.ts';
import { COMBAT_SHIPS } from './combatShips.ts';
import { personalityOf } from './personalities.ts';
import { fleetPowerMilli } from './power.ts';

/**
 * Raids IA (évaluation, ciblage, soute, cooldown), extraits du god file
 * `ai/ops.ts`. `ops.ts` les ré-exporte pour les tests et imports existants.
 */

interface RaidEvaluation {
  target: Planet;
  /** Puissance estimée (milli) ou réelle en mode full. */
  power: number;
  /** Butin espéré en milli-unités. */
  lootMilli: number;
  distance: number;
}

export type RaidReason =
  | 'ok'
  | 'no-origin'
  | 'no-target'
  | 'no-war-risk'
  | 'too-strong'
  | 'fuel'
  | 'loot'
  | 'cooldown'
  | 'slots'
  | 'ally'
  | 'protection';

export interface RaidDecision {
  reason: RaidReason;
  origin?: Planet;
  target?: Planet;
  ships?: Partial<Record<ShipId, number>>;
  score?: number;
}

function evaluateTargets(world: World, cat: Catalog, empire: Empire, origin: Planet): RaidEvaluation[] {
  const results: RaidEvaluation[] = [];
  const full = world.ai.perception === 'full';
  const range = full ? 6_000 : raidRange(empire.research.computerTechnology);
  const cargoUnits = cargoCapacity(cat, shipsForRaid(cat, origin, personalityOf(empire.personality).raidCommitment, empire.research, false, world.tuning).ships);
  for (const target of world.planets) {
    if (target.ownerId === empire.id) continue;
    if (target.isMoon || target.ruined === true) continue;
    const dist = distance(origin.coord, target.coord);
    if (dist > range) continue;
    const owner = world.empires[target.ownerId];
    if (owner === undefined) continue;
    if (full) {
      accruePlanetWithRetention(world, cat, target, owner.research, world.nowMs);
      results.push({
        target,
        power: planetPowerMilli(cat, target, owner.research),
        lootMilli: Math.min(
          cargoUnits * 1000,
          Math.max(5_000, Math.floor(totalResourceValue(target.resources) * 0.5)) * 1000,
        ),
        distance: dist,
      });
      continue;
    }
    const empireIntel = empire.intel[String(owner.id)] ?? {
      empireId: owner.id,
      power: owner.lastPower,
      planets: 1,
      updatedAt: 0,
      planetsIntel: {},
    };
    const intel = planetIntelOf(empire, target);
    results.push({
      target,
      power: estimatePlanetPower(intel, empireIntel, world.nowMs),
      lootMilli: estimateLoot(intel, cargoUnits),
      distance: dist,
    });
  }
  return results;
}

function shipsForRaid(
  cat: Catalog,
  origin: Planet,
  commitment: number,
  research: Empire['research'],
  soloMode = false,
  tuning: GameTuning = DEFAULT_GAME_TUNING,
): { ships: Partial<Record<ShipId, number>>; power: number } {
  const ships: Partial<Record<ShipId, number>> = {};
  for (const id of COMBAT_SHIPS) {
    const available = origin.ships[id];
    if (available <= 1) continue;
    const take = Math.max(1, Math.floor(available * commitment));
    if (take <= 0) continue;
    ships[id] = take;
  }
  // Soute visée réglable en solo seulement ; le mode 100 % IA reste à 4/2.
  const cargoTarget = (base: number): number => Math.max(1, mulPctFloor(base, tuning.aiRaidCargoPct));
  const cargoShips = Math.min(origin.ships.smallCargo, soloMode ? cargoTarget(25) : 4);
  if (cargoShips > 0) ships.smallCargo = cargoShips;
  const largeCargoShips = Math.min(origin.ships.largeCargo, soloMode ? cargoTarget(15) : 2);
  if (largeCargoShips > 0) ships.largeCargo = largeCargoShips;
  const power = fleetPowerMilli(cat, ships, research);
  return { ships, power };
}

function scaleShips(
  ships: Partial<Record<ShipId, number>>,
  scale: number,
): Partial<Record<ShipId, number>> {
  const result: Partial<Record<ShipId, number>> = {};
  for (const [id, count] of Object.entries(ships) as [ShipId, number][]) {
    if (count <= 0) continue;
    if (id === 'smallCargo' || id === 'largeCargo') {
      result[id] = count;
    } else {
      result[id] = Math.max(1, Math.floor(count * scale));
    }
  }
  return result;
}

export function evaluateRaid(world: World, cat: Catalog, empire: Empire): RaidDecision {
  const personality = personalityOf(empire.personality);
  if (!empire.alive) return { reason: 'no-origin' };
  // Cadence de raid : en mode solo (joueur présent), cadence vivante selon personnalité
  // (24 h raider, 36 h opportuniste, 72 h autres). En mode 100 % IA (benchmarks 10 ans),
  // 7 jours conserve le budget CPU.
  const soloMode = world.humanEmpireId !== null;
  const raidCooldownMs = soloMode
    ? mulPctFloor(
        empire.personality === 'raider'
          ? 24 * 3_600_000
          : empire.personality === 'opportunist'
            ? 36 * 3_600_000
            : 72 * 3_600_000,
        world.tuning.aiRaidCooldownPct,
      )
    : 7 * 86_400_000;
  if (empire.lastRaidAt !== null && world.nowMs - empire.lastRaidAt < raidCooldownMs) {
    return { reason: 'cooldown' };
  }
  const slots = 1 + empire.research.computerTechnology;
  const active = world.fleets.filter((fleet) => fleet.ownerId === empire.id).length;
  if (active >= slots) return { reason: 'slots' };
  const activeRaids = world.fleets.filter(
    (fleet) => fleet.ownerId === empire.id && fleet.mission === 'attack',
  ).length;
  if (activeRaids >= 1) return { reason: 'slots' };

  let origin: Planet | null = null;
  let bestOriginScore = 0;
  for (const planet of empirePlanets(world, empire.id)) {
    const power = fleetPowerMilli(cat, planet.ships, empire.research);
    const capacity = cargoCapacity(cat, planet.ships);
    // Un empire peut avoir 170 000 vaisseaux de combat et un seul petit
    // transporteur : maximiser la puissance seule choisit une origine sans
    // soute, dont le raid n'est jamais rentable (diagnostic C0). On maximise
    // puissance × capacité pour privilégier une origine capable de piller.
    const score = power * capacity;
    if (score > bestOriginScore) {
      bestOriginScore = score;
      origin = planet;
    }
  }
  if (origin === null || bestOriginScore === 0) return { reason: 'no-origin' };

  accruePlanetWithRetention(world, cat, origin, empire.research, world.nowMs);
  const { ships } = shipsForRaid(
    cat,
    origin,
    personality.raidCommitment,
    empire.research,
    soloMode,
    world.tuning,
  );
  const raidPower = fleetPowerMilli(cat, ships, empire.research);
  if (raidPower === 0) return { reason: 'no-origin', origin };

  let best: { entry: RaidEvaluation; score: number; ships: Partial<Record<ShipId, number>> } | null = null;
  let reason: RaidReason = 'no-target';
  for (const entry of evaluateTargets(world, cat, empire, origin)) {
    const targetOwner = world.empires[entry.target.ownerId];
    if (targetOwner === undefined || !targetOwner.alive) continue;
    if (
      world.nowMs > 365 * 86_400_000 &&
      targetOwner.lastPower > 0 &&
      targetOwner.lastPower * 20 < Math.max(1, empire.lastPower)
    ) {
      // Protection des empires écrasés : sans elle, les premiers raids
      // empêchent toute reconstruction (nanite impossible en 10 ans).
      reason = 'too-strong';
      continue;
    }
    const relation = empire.relations[String(targetOwner.id)];
    if (relation?.state === 'alliance') {
      reason = 'ally';
      continue;
    }
    if (
      world.ai.perception !== 'full' &&
      isStartingProtected(world.nowMs, targetOwner.foundedAt)
    ) {
      reason = 'protection';
      continue;
    }
    if (
      empire.lastRaidTargetId === entry.target.id &&
      empire.lastRaidTargetAt !== null &&
      world.nowMs - empire.lastRaidTargetAt < 3 * 86_400_000
    ) {
      reason = 'cooldown';
      continue;
    }
    const atWar = relation?.state === 'war' || relation?.state === 'hostile';
    const canRaid = atWar || personality.risk >= 0.5;
    if (!canRaid) {
      reason = 'no-war-risk';
      continue;
    }

    const minLoot = world.nowMs < 180 * 86_400_000 ? 5_000_000 : 50_000_000;
    if (entry.lootMilli < minLoot) {
      reason = 'loot';
      continue;
    }
    const fog =
      world.ai.perception === 'full'
        ? 100 +
          (mix32(world.seed, empire.id * 1_000 + entry.target.id, Math.floor(world.nowMs / 3_600_000)) %
            13)
        : 100;
    const estimate = (entry.power * fog) / 100;
    const needed = estimate * (0.55 - personality.risk * 0.2);
    if (raidPower < needed) {
      reason = 'too-strong';
      continue;
    }
    // Ne pas envoyer 70 % d'une armada de 170 000 vaisseaux pour piller une
    // colonie faible : le carburant dépasse le butin et le raid est refusé.
    const scale = needed > 0 ? Math.min(1, (needed * 1.5) / raidPower) : 0.01;
    const committed = scale < 1 ? scaleShips(ships, scale) : ships;
    const fuelMilli = estimateFuel(cat, empire, origin, entry.target, committed);
    if (origin.resources.deuterium < fuelMilli) {
      reason = 'fuel';
      continue;
    }
    if (entry.lootMilli < fuelMilli * (1 + personality.raidProfitThreshold)) {
      reason = 'loot';
      continue;
    }
    const score =
      entry.lootMilli / 1000 / (1 + estimate / 1_000_000) / (1 + entry.distance / 2_000);
    if (best === null || score > best.score) best = { entry, score, ships: committed };
  }
  if (best === null) return { reason, origin, ships };
  return {
    reason: 'ok',
    origin,
    target: best.entry.target,
    ships: best.ships,
    score: best.score,
  };
}

export function maybeRaid(world: World, cat: Catalog, empire: Empire): void {
  const decision = evaluateRaid(world, cat, empire);
  if (decision.reason !== 'ok' || decision.target === undefined || decision.origin === undefined) {
    return;
  }
  const target = decision.target;
  const targetOwner = world.empires[target.ownerId];
  try {
    launchFleet(
      world,
      cat,
      empire.id,
      decision.origin.id,
      { planetId: target.id, coord: target.coord },
      'attack',
      decision.ships ?? {},
    );
    empire.lastRaidAt = world.nowMs;
    empire.lastRaidTargetId = target.id;
    empire.lastRaidTargetAt = world.nowMs;
    log(
      world,
      world.nowMs,
      'raid',
      `${empire.name} lance un raid sur ${target.name} (${targetOwner?.name ?? 'inconnu'}).`,
      { empireId: empire.id, otherId: target.ownerId, planetId: target.id },
    );
  } catch (error) {
    world.stats.aiDecisionErrors += 1;
    world.aiLastError = error instanceof Error ? error.message : String(error);
  }
}

function estimateFuel(
  cat: Catalog,
  empire: Empire,
  origin: Planet,
  target: Planet,
  ships: Partial<Record<ShipId, number>>,
): number {
  const list: { count: number; fuel: number; speed: number }[] = [];
  for (const [id, count] of Object.entries(ships) as [ShipId, number][]) {
    if (count <= 0) continue;
    const stats = shipEffectiveStats(cat, id, empire.research);
    list.push({ count, fuel: stats.fuel, speed: stats.speed });
  }
  const slowest = fleetSlowestSpeed(cat, ships, empire.research);
  if (slowest <= 0) return Number.MAX_SAFE_INTEGER;
  const dist = distance(origin.coord, target.coord);
  return fuelCostMilli(list, slowest, dist, 100);
}
