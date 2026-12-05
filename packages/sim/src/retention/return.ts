import type { Catalog } from '@ogame/data';
import type { GameMs, ResourcesMilli, RetentionReward, RetentionState, World } from '../types.ts';
import { businessDay, capitalPlanetOf, empireOf, ensureRetention, retentionOf } from './core.ts';
import { grantReward, productionForMinutes } from './rewards.ts';
import { refreshAchievements } from './achievements.ts';
import { settleRetention } from './settle.ts';

/**
 * Pack de retour, protection après absence et rapport de reprise. Extrait de
 * `retention.ts`.
 */

export function packTierForDays(days: number): ReturnReport['tier'] {
  return days >= 30 ? 'long' : days >= 7 ? 'medium' : days >= 3 ? 'short' : 'none';
}

interface PendingPack {
  key: string;
  anchorDay: number;
  absenceDays: number;
}

/**
 * Pack figé au retour, conservé même après une réclamation de cadeau. Encodé
 * dans `packKeys` (aucun nouveau champ de sauvegarde) sous la forme
 * `ready:<ancre>:<jours d'absence>`.
 */
function findPendingPack(state: RetentionState): PendingPack | null {
  for (let index = state.packKeys.length - 1; index >= 0; index -= 1) {
    const key = state.packKeys[index];
    if (key === undefined) continue;
    const match = /^ready:(\d+):(\d+)$/.exec(key);
    if (match !== null) {
      return { key, anchorDay: Number(match[1]), absenceDays: Number(match[2]) };
    }
  }
  return null;
}

export interface ReturnReport {
  daysAbsent: number;
  tier: 'none' | 'short' | 'medium' | 'long';
  packAvailable: boolean;
  reward: RetentionReward;
  protectionHours: number;
  productionEstimate: ResourcesMilli;
  combats: number;
  losses: number;
  fleetsReturned: number;
  events: string[];
}

export function returnReport(world: World, cat: Catalog, nowMs: GameMs = world.nowMs): ReturnReport {
  const state = ensureRetention(world);
  const human = world.humanEmpireId;
  if (state === null || human === null) {
    return {
      daysAbsent: 0,
      tier: 'none',
      packAvailable: false,
      reward: {},
      protectionHours: 0,
      productionEstimate: { metal: 0, crystal: 0, deuterium: 0 },
      combats: 0,
      losses: 0,
      fleetsReturned: 0,
      events: [],
    };
  }
  const day = businessDay(nowMs);
  const pending = findPendingPack(state);
  const daysAbsent = pending?.absenceDays ?? Math.max(0, day - state.packAnchorDay);
  const tier = packTierForDays(daysAbsent);
  const key = `${state.packAnchorDay}:${tier}`;
  const packAvailable = pending !== null || (tier !== 'none' && !state.packKeys.includes(key));
  const empire = world.empires[human];
  const planet = empire === undefined ? undefined : world.planets.find((item) => item.ownerId === human && !item.isMoon);
  const hours = tier === 'long' ? 12 : tier === 'medium' ? 6 : tier === 'short' ? 2 : 0;
  const reward: RetentionReward = {};
  if (planet !== undefined && empire !== undefined && hours > 0) {
    const produced = productionForMinutes(cat, planet, empire.research, hours * 60, world.tuning, world.adminEvents);
    reward.metal = produced.metal;
    reward.crystal = produced.crystal;
    reward.deuterium = produced.deuterium;
    if (tier === 'short') {
      reward.itemId = 'fuelCell';
      reward.itemCount = 1;
    } else if (tier === 'medium') {
      reward.itemId = 'repairKit';
      reward.itemCount = 2;
    } else {
      reward.itemId = 'returnBeacon';
      reward.itemCount = 1;
    }
    reward.fragments = tier === 'long' ? 5 : tier === 'medium' ? 2 : 1;
  }
  const since = state.lastActiveAt;
  const combats = world.combats.filter(
    (combat) => combat.at >= since && (combat.attackerId === human || combat.defenderId === human),
  ).length;
  let losses = 0;
  for (const combatReport of world.combats) {
    if (combatReport.at < since) continue;
    if (combatReport.attackerId === human) {
      for (const count of Object.values(combatReport.attackerShipLosses)) losses += count;
    }
    if (combatReport.defenderId === human) {
      for (const count of Object.values(combatReport.defenderShipLosses)) losses += count;
    }
  }
  const fleetsReturned = world.fleets.filter(
    (fleet) => fleet.ownerId === human && fleet.status === 'returning',
  ).length;
  const productionEstimate = planet === undefined || empire === undefined
    ? { metal: 0, crystal: 0, deuterium: 0 }
    : productionForMinutes(cat, planet, empire.research, Math.min(daysAbsent * 24 * 60, 7 * 24 * 60), world.tuning, world.adminEvents);
  const events: string[] = [];
  if (daysAbsent >= 3) events.push(`Vous étiez absent ${daysAbsent} jour(s).`);
  if (combats > 0) events.push(`${combats} combat(s) pendant l’absence.`);
  if (losses > 0) events.push(`${losses} vaisseau(x) perdu(s).`);
  if (fleetsReturned > 0) events.push(`${fleetsReturned} flotte(s) rentrée(s).`);
  return {
    daysAbsent,
    tier,
    packAvailable,
    reward,
    protectionHours: tier === 'long' ? 168 : tier === 'medium' ? 72 : tier === 'short' ? 48 : 0,
    productionEstimate,
    combats,
    losses,
    fleetsReturned,
    events,
  };
}

export function claimReturnPack(world: World, cat: Catalog, nowMs: GameMs = world.nowMs): ReturnReport {
  const state = ensureRetention(world);
  const human = world.humanEmpireId;
  if (state === null || human === null) throw new Error('Pack réservé au joueur');
  settleRetention(world, cat, nowMs);
  const report = returnReport(world, cat, nowMs);
  if (!report.packAvailable) throw new Error('Aucun pack de retour disponible');
  const empire = empireOf(world, human);
  const planet = capitalPlanetOf(world, human);
  const pending = findPendingPack(state);
  const anchorDay = pending?.anchorDay ?? state.packAnchorDay;
  state.packKeys = state.packKeys.filter((entry) => entry !== pending?.key);
  state.packKeys.push(`${anchorDay}:${report.tier}`);
  if (state.packKeys.length > 32) state.packKeys.splice(0, state.packKeys.length - 32);
  grantReward(world, cat, state, planet, report.reward);
  state.protectionUntil = nowMs + report.protectionHours * 3_600_000;
  if (report.tier === 'long') state.returnBeaconUntil = nowMs + 48 * 3_600_000;
  state.packAnchorDay = businessDay(nowMs);
  state.lastActiveDay = businessDay(nowMs);
  state.lastActiveAt = nowMs;
  state.totalClaims += 1;
  refreshAchievements(world);
  void empire;
  return report;
}

/** Protection active contre les raids IA sur l'empire joueur. */
export function isProtected(world: World, empireId: number, nowMs: GameMs = world.nowMs): boolean {
  if (world.humanEmpireId !== empireId) return false;
  const state = retentionOf(world);
  return state !== null && state.protectionUntil > nowMs;
}
