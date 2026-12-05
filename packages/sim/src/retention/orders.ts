import { catalog as defaultCatalog, type Catalog } from '@ogame/data';
import { deriveRng, nextInt } from '../rng.ts';
import { empirePlanets } from '../state.ts';
import { grantTokens } from '../tokens.ts';
import type {
  Empire,
  GameMs,
  RetentionOrderKind,
  RetentionReward,
  RetentionState,
  World,
} from '../types.ts';
import { businessDay, businessDayStart, capitalPlanetOf, ensureRetention } from './core.ts';
import { grantItem, grantReward, productionForMinutes } from './rewards.ts';
import { refreshAchievements } from './achievements.ts';
import { settleRetention } from './settle.ts';

/**
 * Ordres du jour : génération, progression, réclamation et bonus 3/3. Extrait
 * de `retention.ts`.
 */

export const ORDER_LABELS: Record<RetentionOrderKind, string> = {
  buildBuilding: 'Construire ou améliorer un bâtiment',
  launchResearch: 'Terminer une recherche',
  buildShip: 'Construire un vaisseau',
  espionage: 'Espionner une planète',
  launchFleet: 'Obtenir un rapport de mission',
  winCombat: 'Gagner un combat',
  expedition: 'Ramener une expédition',
  recycle: 'Recycler un champ de débris',
};

export interface OrderProgress {
  kind: RetentionOrderKind;
  current: number;
  target: number;
  done: boolean;
  claimed: boolean;
}

function orderCounters(world: World, empire: Empire): Record<string, number> {
  let buildings = 0;
  for (const planet of world.planets) {
    if (planet.ownerId !== empire.id || planet.isMoon) continue;
    for (const level of Object.values(planet.buildings)) buildings += level;
  }
  let research = 0;
  for (const level of Object.values(empire.research)) research += level;
  let espionage = 0;
  let expedition = 0;
  let recycle = 0;
  let fleets = 0;
  for (const report of world.missionReports) {
    if (report.empireId !== empire.id) continue;
    fleets += 1;
    if (report.mission === 'espionage') espionage += 1;
    if (report.mission === 'expedition') expedition += 1;
    if (report.mission === 'recycle') recycle += 1;
  }
  return {
    buildBuilding: buildings,
    launchResearch: research,
    buildShip: empire.stats.shipsBuilt,
    espionage,
    launchFleet: fleets,
    winCombat: empire.stats.attacksWon,
    expedition,
    recycle,
  };
}

export function orderProgress(world: World, state: RetentionState): OrderProgress[] {
  const human = world.humanEmpireId;
  if (human === null) return [];
  const empire = world.empires[human];
  if (empire === undefined) return [];
  const counters = orderCounters(world, empire);
  return state.orders.map((order) => {
    const base = state.orderBaseline[order.kind] ?? 0;
    const current = Math.max(0, (counters[order.kind] ?? 0) - base);
    return {
      kind: order.kind,
      current,
      target: order.target,
      done: current >= order.target,
      claimed: order.claimed,
    };
  });
}

const ORDER_KINDS: readonly RetentionOrderKind[] = [
  'buildBuilding',
  'launchResearch',
  'buildShip',
  'espionage',
  'launchFleet',
  'winCombat',
  'expedition',
  'recycle',
];

const ORDER_TARGETS: Record<RetentionOrderKind, number> = {
  buildBuilding: 1,
  launchResearch: 1,
  buildShip: 5,
  espionage: 1,
  launchFleet: 1,
  winCombat: 1,
  expedition: 1,
  recycle: 1,
};

export function generateOrders(world: World, cat: Catalog, state: RetentionState, day: number, salt: number): void {
  const human = world.humanEmpireId;
  if (human === null) return;
  const empire = world.empires[human];
  if (empire === undefined) return;
  const planet = capitalPlanetOf(world, human);
  const rng = deriveRng(world.seed, 702 + salt, day);
  const chosen: RetentionOrderKind[] = [];
  while (chosen.length < 3) {
    const index = nextInt(rng, ORDER_KINDS.length);
    const kind = ORDER_KINDS[index];
    if (kind === undefined || chosen.includes(kind)) continue;
    chosen.push(kind);
  }
  const base = orderCounters(world, empire);
  const bonus = productionForMinutes(
    cat,
    planet,
    empire.research,
    30,
    world.tuning,
    world.adminEvents,
    businessDayStart(day),
  );
  state.orders = chosen.map((kind, index) => {
    const reward: RetentionReward = {
      // 30 min de production, avec plancher début de partie (unités -> milli).
      metal: Math.max(bonus.metal, 1_500_000),
      crystal: Math.max(bonus.crystal, 750_000),
      deuterium: Math.max(bonus.deuterium, 250_000),
      fragments: 1,
    };
    if (nextInt(rng, 100) < 10) reward.relics = 1;
    return {
      id: `${day}:${salt}:${index}:${kind}`,
      kind,
      target: ORDER_TARGETS[kind],
      reward,
      claimed: false,
    };
  });
  state.orderBaseline = base;
  state.ordersDay = day;
}

export function replaceOrders(world: World, nowMs: GameMs = world.nowMs): void {
  const state = ensureRetention(world);
  if (state === null) throw new Error('Ordres réservés au joueur');
  settleRetention(world, defaultCatalog, nowMs);
  const day = businessDay(nowMs);
  if (state.ordersReplacedDay === day) throw new Error('Ordres déjà remplacés aujourd’hui');
  state.ordersReplacedDay = day;
  generateOrders(world, defaultCatalog, state, day, 1);
}

export function claimOrder(
  world: World,
  cat: Catalog,
  orderId: string,
  nowMs: GameMs = world.nowMs,
): RetentionReward {
  const state = ensureRetention(world);
  if (state === null) throw new Error('Ordres réservés au joueur');
  settleRetention(world, cat, nowMs);
  const order = state.orders.find((item) => item.id === orderId);
  if (order === undefined) throw new Error('Ordre inconnu');
  if (order.claimed) throw new Error('Ordre déjà réclamé');
  const progress = orderProgress(world, state).find((item) => item.kind === order.kind);
  if (progress === undefined || !progress.done) throw new Error('Ordre non terminé');
  const human = world.humanEmpireId;
  if (human === null) throw new Error('Ordres réservés au joueur');
  const planet = capitalPlanetOf(world, human);
  const empire = world.empires[human];
  if (empire === undefined) throw new Error('Empire joueur inconnu');
  grantReward(world, cat, state, planet, order.reward);
  // 15 Tokens + 10 par colonie (hors capitale).
  grantTokens(world, empire, 15 + 10 * Math.max(0, empirePlanets(world, human).length - 1));
  order.claimed = true;
  // Bonus de complétion 3/3 : une seule fois par jour, réarmé au reset 04:00.
  const day = businessDay(nowMs);
  if (state.orders.every((item) => item.claimed) && state.ordersBonusDay !== day) {
    const production = productionForMinutes(cat, planet, empire.research, 60, world.tuning, world.adminEvents);
    const common = ['fuelCell', 'stealthProbe', 'decryptionKey'] as const;
    const rng = deriveRng(world.seed, streamForOrdersBonus(), day);
    const itemId = common[nextInt(rng, common.length)] ?? 'fuelCell';
    grantReward(world, cat, state, planet, {
      metal: Math.max(production.metal, 3_000_000),
      crystal: Math.max(production.crystal, 1_500_000),
      deuterium: Math.max(production.deuterium, 500_000),
      itemId,
      itemCount: 1,
    });
    state.ordersBonusDay = day;
  }
  // Cellules d'accélération : source rare, 10 % à la réclamation d'un ordre.
  if (orderGrantsCell(world.seed, day, state.orders.indexOf(order))) {
    grantItem(state, 'boostCell', 1);
  }
  state.lastActiveDay = businessDay(nowMs);
  state.lastActiveAt = nowMs;
  state.totalClaims += 1;
  refreshAchievements(world);
  return order.reward;
}

/** Tirage déterministe : 10 % de chance d'une cellule à la réclamation d'un ordre. */
export function orderGrantsCell(seed: number, day: number, orderIndex: number): boolean {
  const rng = deriveRng(seed, streamForOrderCells(), day * 10 + orderIndex);
  return nextInt(rng, 100) < 10;
}

function streamForOrderCells(): number {
  let hash = 0x811c9dc5;
  for (const char of 'daily-order-cells') {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash % 100_000;
}

/** Sel numérique stable du bonus d'ordres (FNV-1a sur le libellé). */
function streamForOrdersBonus(): number {
  let hash = 0x811c9dc5;
  for (const char of 'daily-orders-bonus') {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash % 100_000;
}
