import { catalog as defaultCatalog, type Catalog } from '@ogame/data';
import { accruePlanet } from '../economy.ts';
import { accrueTokens } from '../tokens.ts';
import type { GameMs, DecreeBuff, Planet, ResearchLevels, RetentionState, World } from '../types.ts';
import { businessDay, DAY_MS, ensureRetention, RETURN_BEACON_DURATION_MS, retentionOf } from './core.ts';
import { settleRetention } from './settle.ts';

/**
 * Décret quotidien et fenêtres de bonus de production. Extrait de
 * `retention.ts`.
 */

export const DECREE_LABELS: Record<DecreeBuff, string> = {
  production: 'Production +10 % pendant 24 h',
  research: 'Recherche −20 % de durée pendant 24 h',
  fuel: 'Carburant −20 % pendant 24 h',
};

export function chooseDecree(
  world: World,
  buff: DecreeBuff,
  nowMs: GameMs = world.nowMs,
): void {
  const state = ensureRetention(world);
  if (state === null) throw new Error('Décret réservé au joueur');
  settleRetention(world, defaultCatalog, nowMs);
  if (state.decree !== null && state.decree.expiresAt > nowMs) {
    throw new Error('Un décret est déjà actif');
  }
  if (buff !== 'production' && buff !== 'research' && buff !== 'fuel') {
    throw new Error('Décret inconnu');
  }
  state.decree = {
    day: businessDay(nowMs),
    buff,
    chosenAt: nowMs,
    expiresAt: nowMs + DAY_MS,
  };
  state.lastActiveDay = businessDay(nowMs);
  state.lastActiveAt = nowMs;
}

export function activeDecree(state: RetentionState | null, nowMs: GameMs): DecreeBuff | null {
  if (state === null || state.decree === null) return null;
  if (state.decree.expiresAt <= nowMs) return null;
  return state.decree.buff;
}

interface BonusWindow {
  from: GameMs;
  to: GameMs;
  bp: number;
}

function productionBonusWindows(world: World): BonusWindow[] {
  const state = retentionOf(world);
  if (state === null) return [];
  const windows: BonusWindow[] = [];
  if (state.decree !== null && state.decree.buff === 'production') {
    windows.push({ from: state.decree.chosenAt, to: state.decree.expiresAt, bp: 1000 });
  }
  if (state.returnBeaconUntil > 0) {
    windows.push({
      from: state.returnBeaconUntil - RETURN_BEACON_DURATION_MS,
      to: state.returnBeaconUntil,
      bp: 1000,
    });
  }
  return windows;
}

function bonusBpAt(windows: readonly BonusWindow[], atMs: GameMs): number {
  let bp = 0;
  for (const window of windows) {
    if (atMs >= window.from && atMs < window.to) bp += window.bp;
  }
  return bp;
}

export function activeProductionBonusBp(world: World): number {
  if (world.humanEmpireId === null) return 0;
  if (retentionOf(world) === null) return 0;
  return bonusBpAt(productionBonusWindows(world), world.nowMs);
}

/**
 * Accumulation d'une planète avec le bonus de production de rétention, coupée
 * aux bornes exactes des fenêtres (décret, balise). Le résultat ne dépend donc
 * pas du découpage des appels à `advanceTo` : un seul saut = des appels répétés,
 * y compris pendant un rattrapage serveur. Seules les planètes du joueur
 * reçoivent le bonus ; les planètes IA sont accumulées au taux de base, ce qui
 * laisse inchangés les hashes dorés des parties 100 % IA.
 */
export function accruePlanetWithRetention(
  world: World,
  cat: Catalog,
  planet: Planet,
  research: ResearchLevels,
  toMs: GameMs,
): void {
  if (planet.ownerId !== world.humanEmpireId) {
    accruePlanet(cat, planet, research, toMs, 0, world.tuning, world.adminEvents);
    return;
  }
  // Les Tokens ont leur propre ancre : on les crédite une fois pour tout
  // l'intervalle, avant les découpages liés aux fenêtres de bonus.
  accrueTokens(world, cat, planet, research, toMs);
  const windows = productionBonusWindows(world);
  const from = planet.lastAccrualMs;
  if (windows.length === 0 || toMs <= from) {
    accruePlanet(cat, planet, research, toMs, 0, world.tuning, world.adminEvents);
    return;
  }
  const cuts = new Set<number>([from, toMs]);
  for (const window of windows) {
    if (window.from > from && window.from < toMs) cuts.add(window.from);
    if (window.to > from && window.to < toMs) cuts.add(window.to);
  }
  const points = [...cuts].sort((a, b) => a - b);
  for (let index = 0; index < points.length - 1; index += 1) {
    const start = points[index];
    const end = points[index + 1];
    if (start === undefined || end === undefined || end <= start) continue;
    accruePlanet(cat, planet, research, end, bonusBpAt(windows, start), world.tuning, world.adminEvents);
  }
}
