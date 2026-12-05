import type { Catalog } from '@ogame/data';
import { computePlanetEconomy } from './economy.ts';
import { llmTokenRatePerHour, tokenCapMilli } from './formulas.ts';
import { mulPctFloor } from './tuning.ts';
import type {
  DefenseCounts,
  Empire,
  GameMs,
  Planet,
  ResearchLevels,
  ShipCounts,
  World,
} from './types.ts';
import type { DefenseId, ShipId } from '@ogame/data';

/**
 * Ressource Tokens du joueur : accumulation passive par le Large Language Model
 * et crédits ponctuels (expéditions, combats, ordres, diplomatie).
 *
 * Les Tokens restent à zéro pour les empires IA : aucune de ces fonctions ne
 * crédite un empire non joueur, et l'IA ne construit ni `aiInference` ni
 * `llmCore` (listes explicites dans `ai/ops.ts`).
 */

const MS_PER_HOUR = 3_600_000n;

/** Capitale = plus petite planète (hors lune) de l'empire, comme `capitalPlanet`. */
export function isCapitalPlanet(world: World, planet: Planet): boolean {
  if (planet.isMoon) return false;
  for (const other of world.planets) {
    if (other.ownerId !== planet.ownerId || other.isMoon) continue;
    if (other.id < planet.id) return false;
  }
  return true;
}

export function tokenCap(empire: Empire): number {
  return tokenCapMilli(empire.research.aiInference);
}

function mulFloor(value: number, num: number, den: number): number {
  if (num <= 0 || den <= 0) return 0;
  return Number((BigInt(value) * BigInt(num)) / BigInt(den));
}

/**
 * Accumule les Tokens du joueur jusqu'à `toMs`. `tokenAccrualAtMs` est l'ancre
 * propre aux Tokens : les autres accruals de la planète peuvent avancer sans
 * perdre d'intervalle.
 */
export function accrueTokens(
  world: World,
  cat: Catalog,
  planet: Planet,
  research: ResearchLevels,
  toMs: GameMs,
): void {
  if (world.humanEmpireId === null || planet.ownerId !== world.humanEmpireId) return;
  if (!isCapitalPlanet(world, planet)) return;
  const empire = world.empires[planet.ownerId];
  if (empire === undefined) return;
  if (toMs < empire.tokenAccrualAtMs) {
    throw new Error(`accrueTokens: recul du temps (${toMs} < ${empire.tokenAccrualAtMs})`);
  }
  const elapsed = toMs - empire.tokenAccrualAtMs;
  empire.tokenAccrualAtMs = toMs;
  const level = planet.buildings.llmCore;
  if (elapsed === 0 || level <= 0) return;
  const economy = computePlanetEconomy(cat, planet, research, undefined, world.tuning, world.adminEvents);
  let rateMilli = mulPctFloor(llmTokenRatePerHour(level) * 1_000, world.tuning.tokenProdPct);
  if (economy.energyConsumed > economy.energyProduced) {
    // Rendement énergétique entier : × produite / consommée.
    rateMilli = mulFloor(rateMilli, economy.energyProduced, economy.energyConsumed);
  }
  if (rateMilli <= 0) return;
  const total = BigInt(rateMilli) * BigInt(elapsed) + BigInt(empire.tokenRemainder);
  const gained = Number(total / MS_PER_HOUR);
  empire.tokenRemainder = Number(total % MS_PER_HOUR);
  if (gained <= 0) return;
  empire.tokens = Math.min(tokenCap(empire), empire.tokens + gained);
}

/**
 * Crédite des Tokens au joueur uniquement, plafonnés à sa fenêtre de contexte.
 * @returns le montant réellement crédité, en milli-Tokens.
 */
export function grantTokens(world: World, empire: Empire, tokensUnits: number): number {
  if (world.humanEmpireId === null || empire.id !== world.humanEmpireId) return 0;
  if (!Number.isFinite(tokensUnits) || tokensUnits <= 0) return 0;
  const requested = Math.floor(tokensUnits) * 1_000;
  if (requested <= 0) return 0;
  const before = empire.tokens;
  empire.tokens = Math.min(tokenCap(empire), empire.tokens + requested);
  return empire.tokens - before;
}

/** Tokens d'un combat gagné : `clamp(floor(structure/4000), 15, 600)`. */
export function combatTokens(structureDestroyed: number): number {
  const value = Math.floor(Math.max(0, structureDestroyed) / 4_000);
  return Math.max(15, Math.min(600, value));
}

/** Structure cumulée des unités détruites (vaisseaux + défenses). */
export function structureDestroyed(
  cat: Catalog,
  ships: ShipCounts,
  defenses: DefenseCounts,
): number {
  let total = 0;
  for (const [id, count] of Object.entries(ships) as [ShipId, number][]) {
    if (count > 0) total += cat.ships[id].structure * count;
  }
  for (const [id, count] of Object.entries(defenses) as [DefenseId, number][]) {
    if (count > 0) total += cat.defenses[id].structure * count;
  }
  return total;
}
