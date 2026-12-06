import type { Catalog } from '@ogame/data';
import { deriveRng, nextInt } from '../rng.ts';
import { mulPctFloor } from '../tuning.ts';
import type { GameMs, ItemId, RetentionReward, RetentionState, World } from '../types.ts';
import { businessDay, capitalPlanetOf, empireOf, ensureRetention } from './core.ts';
import { grantItem, grantReward, productionForMinutes, rollItem } from './rewards.ts';
import { packTierForDays } from './return.ts';
import { refreshAchievements } from './achievements.ts';
import { settleRetention } from './settle.ts';

/**
 * Cadeau quotidien, série de jours, calendrier et paliers. Extrait de
 * `retention.ts`.
 */

export const STREAK_MILESTONES: Readonly<Record<number, RetentionReward>> = {
  3: { fragments: 2 },
  7: { itemId: 'continuitySeal' },
  14: { itemId: 'continuitySeal' },
  30: { fragments: 10 },
  60: { relics: 3 },
  100: { relics: 5 },
  180: { relics: 7 },
  365: { relics: 10 },
};

export interface DailyGiftResult {
  day: number;
  streak: number;
  milestone: RetentionReward | null;
  reward: RetentionReward;
  items: ItemId[];
}

/** Réclame le cadeau et la série du jour. Idempotent : un second appel refuse. */
export function claimDailyGift(
  world: World,
  cat: Catalog,
  empireId: number,
  nowMs: GameMs = world.nowMs,
): DailyGiftResult {
  const state = ensureRetention(world);
  if (state === null || world.humanEmpireId !== empireId) throw new Error('Rituel réservé au joueur');
  settleRetention(world, cat, nowMs);
  const day = businessDay(nowMs);
  if (state.lastClaimedDay === day) throw new Error('Cadeau déjà réclamé aujourd’hui');
  const empire = empireOf(world, empireId);
  const planet = capitalPlanetOf(world, empireId);
  const gap = state.lastClaimedDay === null ? 0 : day - state.lastClaimedDay - 1;
  let milestone: RetentionReward | null = null;
  let coveredAll = false;
  if (gap > 0) {
    const covered = Math.min(gap, state.seals);
    if (covered >= gap) {
      state.seals -= covered;
      state.items.continuitySeal = state.seals;
      state.streak += covered;
      coveredAll = true;
    } else {
      state.seals = 0;
      state.items.continuitySeal = 0;
      state.streak = 0;
    }
  }
  if (state.lastClaimedDay === null) state.streak = 1;
  else if (day === state.lastClaimedDay + 1) state.streak += 1;
  else if (coveredAll) state.streak += 1;
  else if (state.streak === 0) state.streak = 1;

  const gift = productionForMinutes(cat, planet, empire.research, 30, world.tuning, world.adminEvents);
  // Plancher d'amorçage (unités de jeu converties en milli-unités) : le
  // cadeau reste utile même sur une capitale encore peu productive.
  const reward: RetentionReward = {
    metal: mulPctFloor(Math.max(gift.metal, 1_500_000), world.tuning.dailyRewardMultPct),
    crystal: mulPctFloor(Math.max(gift.crystal, 1_000_000), world.tuning.dailyRewardMultPct),
    deuterium: mulPctFloor(Math.max(gift.deuterium, 500_000), world.tuning.dailyRewardMultPct),
    fragments: 1,
  };
  const rng = deriveRng(world.seed, 701, day);
  const items: ItemId[] = [];
  if (nextInt(rng, 100) < 10) {
    const itemId = rollItem(rng);
    reward.itemId = itemId;
    reward.itemCount = 1;
    items.push(itemId);
  }
  const milestoneReward = STREAK_MILESTONES[state.streak];
  if (milestoneReward !== undefined) {
    milestone = milestoneReward;
    if (milestoneReward.itemId !== undefined) items.push(milestoneReward.itemId);
  }
  grantReward(world, cat, state, planet, reward);
  if (milestone !== null) grantReward(world, cat, state, planet, milestone);

  markCalendar(state, day);
  state.lastClaimedDay = day;
  state.lastActiveDay = day;
  state.lastActiveAt = nowMs;
  // Pack de retour : on fige le palier au moment du retour (l'absence réelle),
  // puis l'ancre avance chaque jour. Sans cela, une absence de 3 j non
  // réclamée continuait de « grandir » pendant une activité quotidienne
  // (short → medium → long) et offrait une protection de 7 j sans absence.
  const absentAtClaim = day - state.packAnchorDay;
  if (absentAtClaim >= 3) {
    const tier = packTierForDays(absentAtClaim);
    const readyPrefix = `ready:${state.packAnchorDay}:`;
    if (tier !== 'none' && !state.packKeys.some((key) => key.startsWith(readyPrefix))) {
      state.packKeys.push(`${readyPrefix}${absentAtClaim}`);
    }
  }
  state.packAnchorDay = day;
  state.totalClaims += 1;
  if (state.streak > state.bestStreak) state.bestStreak = state.streak;
  // Sceau mensuel (D86) : après avoir atteint le jour 14, un sceau tous les
  // 30 jours, dans la limite des 2 emplacements. Le premier point de départ
  // est fixé au jour où le palier 14 est atteint.
  if (state.bestStreak >= 14) {
    if (state.lastSealDay === null) {
      state.lastSealDay = day;
    } else if (day - state.lastSealDay >= 30) {
      if ((state.items.continuitySeal ?? 0) < 2) grantItem(state, 'continuitySeal', 1);
      state.lastSealDay = day;
    }
  }
  grantStreakTitles(state);
  refreshAchievements(world);
  return { day, streak: state.streak, milestone, reward, items };
}

function markCalendar(state: RetentionState, day: number): void {
  const index = ((day - state.calendarEpochDay) % 28 + 28) % 28;
  if (state.calendar[index] === true) return;
  state.calendar[index] = true;
}

function grantStreakTitles(state: RetentionState): void {
  const titles: [number, string][] = [
    [7, 'Habitué du poste'],
    [14, 'Gardien de la routine'],
    [30, 'Commandant constant'],
    [100, 'Légende de la série'],
    [365, 'Inébranlable'],
  ];
  for (const [threshold, title] of titles) {
    if (state.streak >= threshold && !state.titles.includes(title)) state.titles.push(title);
  }
}
