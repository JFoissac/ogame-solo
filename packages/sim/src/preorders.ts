import type { BuildingId, Catalog, Cost } from '@ogame/data';
import {
  buildingCost,
  buildingTimeMs,
  maxPreorderSlots,
  toMilli,
} from './formulas.ts';
import {
  computePlanetEconomy,
  planetCapacity,
  resourcesAtLeast,
  subtractResources,
} from './economy.ts';
import { schedule } from './events.ts';
import { msForDeltaCeil } from './math.ts';
import { accruePlanetWithRetention } from './retention.ts';
import { totalFields, usedFields } from './rules.ts';
import { nextOrderId } from './state.ts';
import { tokenCap } from './tokens.ts';
import { divPctFloor } from './tuning.ts';
import type {
  BuildingOrder,
  BuildingPreorder,
  Empire,
  GameMs,
  Planet,
  ResourcesMilli,
  World,
} from './types.ts';
import { RESOURCE_KEYS } from './types.ts';

/**
 * File de pré-commande bâtiment, payée en Tokens.
 *
 * Invariants :
 * - les ressources M/C/D ne sont jamais débitées à la mise en file, seulement
 *   au démarrage réel de la construction ;
 * - aucun polling : un seul événement `buildingPreorderCheck` daté est armé par
 *   planète, et toute modification pertinente (fin de chantier, arrivée de
 *   flotte, récompense) déclenche une réévaluation immédiate ;
 * - une pré-commande n'est jamais refacturée en Tokens, même après un raid.
 */

export type PreorderErrorCode =
  | 'PREORDER_QUEUE_FULL'
  | 'STORAGE_TOO_SMALL'
  | 'INSUFFICIENT_PRODUCTION'
  | 'INSUFFICIENT_TOKENS'
  | 'CAPITAL_ONLY'
  | 'REQUIREMENTS'
  | 'FIELDS';

export interface PreorderQuoteOk {
  ok: true;
  buildingId: BuildingId;
  targetLevel: number;
  cost: Cost;
  durationMs: number;
  /** Démarrage estimé, en ms de jeu. */
  startAtMs: GameMs;
  /** Coût en Tokens, en unités entières (1 Token = 1 minute d'attente). */
  tokensCost: number;
  resourcesReadyAtMs: GameMs;
  queueFreeAtMs: GameMs;
  usedSlots: number;
  maxSlots: number;
}

export interface PreorderQuoteError {
  ok: false;
  code: PreorderErrorCode;
  message: string;
  /** Coût en Tokens quand le refus porte sur le solde. */
  tokensCost?: number;
}

export type PreorderQuote = PreorderQuoteOk | PreorderQuoteError;

function refuse(code: PreorderErrorCode, message: string): PreorderQuoteError {
  return { ok: false, code, message };
}

/** Niveau virtuel : acquis + file payée + pré-commandes. */
export function virtualBuildingLevel(planet: Planet, id: BuildingId): number {
  let level = planet.buildings[id];
  for (const order of planet.buildingQueue) if (order.buildingId === id) level += 1;
  for (const entry of planet.buildingPreorders) if (entry.buildingId === id) level += 1;
  return level;
}

function preorderCost(cat: Catalog, entry: BuildingPreorder): ResourcesMilli {
  return toMilli(buildingCost(cat, entry.buildingId, entry.targetLevel));
}

function sumPreorderCost(cat: Catalog, planet: Planet): ResourcesMilli {
  const total = { metal: 0, crystal: 0, deuterium: 0 };
  for (const entry of planet.buildingPreorders) {
    const cost = preorderCost(cat, entry);
    total.metal += cost.metal;
    total.crystal += cost.crystal;
    total.deuterium += cost.deuterium;
  }
  return total;
}

function preorderDuration(world: World, cat: Catalog, planet: Planet, entry: BuildingPreorder): number {
  return divPctFloor(
    buildingTimeMs(
      cat,
      entry.buildingId,
      entry.targetLevel,
      planet.buildings.roboticsFactory,
      planet.buildings.naniteFactory,
    ),
    world.tuning.buildSpeedPct,
  );
}

function maxSlots(empire: Empire): number {
  return maxPreorderSlots(empire.research.aiInference);
}

function missingPrerequisite(
  cat: Catalog,
  empire: Empire,
  planet: Planet,
  id: BuildingId,
): string | null {
  for (const req of cat.buildings[id].prerequisites) {
    if (req.kind === 'building' && virtualBuildingLevel(planet, req.id) < req.level) {
      return `${req.id} niveau ${req.level} requis`;
    }
    if (req.kind === 'research' && empire.research[req.id] < req.level) {
      return `${req.id} niveau ${req.level} requis`;
    }
    if (req.kind === 'moon' && !planet.isMoon) return 'lune requise';
  }
  return null;
}

/** Écart de production restant à combler pour payer chaque ressource. */
function waitForResources(
  world: World,
  cat: Catalog,
  planet: Planet,
  empire: Empire,
  cost: Cost,
  reserved: ResourcesMilli,
): { waitMs: number; blocked: boolean } {
  const costMilli = toMilli(cost);
  const economy = computePlanetEconomy(cat, planet, empire.research, undefined, world.tuning, world.adminEvents);
  let waitMs = 0;
  for (const key of RESOURCE_KEYS) {
    const projected = planet.resources[key] - reserved[key];
    const missing = costMilli[key] - projected;
    if (missing <= 0) continue;
    const rate = economy.ratesMilli[key];
    if (rate <= 0) return { waitMs: 0, blocked: true };
    waitMs = Math.max(waitMs, msForDeltaCeil(missing, rate));
  }
  return { waitMs, blocked: false };
}

/**
 * Devis pur : ne modifie pas le monde. Suppose la planète déjà accrue à
 * `world.nowMs` (c'est le cas de tout snapshot et de toute commande).
 */
export function preorderQuote(
  world: World,
  cat: Catalog,
  planet: Planet,
  id: BuildingId,
): PreorderQuote {
  const empire = world.empires[planet.ownerId];
  if (empire === undefined) return refuse('REQUIREMENTS', 'Empire inconnu');
  if (world.humanEmpireId === null || empire.id !== world.humanEmpireId) {
    return refuse('REQUIREMENTS', 'Pré-commande réservée au joueur');
  }
  if (cat.buildings[id] === undefined) return refuse('REQUIREMENTS', 'Bâtiment inconnu');
  const max = maxSlots(empire);
  if (planet.buildingPreorders.length >= max) {
    return refuse('PREORDER_QUEUE_FULL', `File de pré-commande pleine (${max})`);
  }
  if (id === 'llmCore') {
    const capital = world.planets
      .filter((item) => item.ownerId === empire.id && !item.isMoon)
      .sort((a, b) => a.id - b.id)[0];
    if (capital === undefined || capital.id !== planet.id) {
      return refuse('CAPITAL_ONLY', 'Capitale uniquement');
    }
  }
  const missing = missingPrerequisite(cat, empire, planet, id);
  if (missing !== null) return refuse('REQUIREMENTS', missing);
  const extraField = id === 'terraformer' ? 4 : 0;
  if (
    usedFields(planet) +
      planet.buildingQueue.length +
      planet.buildingPreorders.length +
      1 >
    totalFields(planet) + extraField
  ) {
    return refuse('FIELDS', 'Champs insuffisants');
  }
  const targetLevel = virtualBuildingLevel(planet, id) + 1;
  const cost = buildingCost(cat, id, targetLevel);
  const caps = planetCapacity(cat, planet);
  if (
    cost.metal * 1_000 > caps.metal ||
    cost.crystal * 1_000 > caps.crystal ||
    cost.deuterium * 1_000 > caps.deuterium
  ) {
    return refuse('STORAGE_TOO_SMALL', 'Stockage insuffisant');
  }
  const readiness = waitForResources(world, cat, planet, empire, cost, sumPreorderCost(cat, planet));
  if (readiness.blocked) {
    return refuse('INSUFFICIENT_PRODUCTION', 'Production insuffisante');
  }
  const lastOrder = planet.buildingQueue[planet.buildingQueue.length - 1];
  let queueFreeAtMs = lastOrder === undefined ? world.nowMs : lastOrder.finishAt;
  for (const entry of planet.buildingPreorders) {
    queueFreeAtMs += preorderDuration(world, cat, planet, entry);
  }
  const resourcesReadyAtMs = world.nowMs + readiness.waitMs;
  const startAtMs = Math.max(world.nowMs, resourcesReadyAtMs, queueFreeAtMs);
  const waitTotalMs = Math.max(1, startAtMs - world.nowMs);
  const tokensCost = Math.max(1, Math.ceil(waitTotalMs / 60_000));
  if (empire.tokens < tokensCost * 1_000) {
    return {
      ok: false,
      code: 'INSUFFICIENT_TOKENS',
      message: `${tokensCost} Tokens requis`,
      tokensCost,
    };
  }
  return {
    ok: true,
    buildingId: id,
    targetLevel,
    cost,
    durationMs: divPctFloor(
      buildingTimeMs(cat, id, targetLevel, planet.buildings.roboticsFactory, planet.buildings.naniteFactory),
      world.tuning.buildSpeedPct,
    ),
    startAtMs,
    tokensCost,
    resourcesReadyAtMs,
    queueFreeAtMs,
    usedSlots: planet.buildingPreorders.length,
    maxSlots: max,
  };
}

/**
 * Arme l'unique contrôle de pré-commande de la planète. Ne planifie rien quand
 * le coût dépasse le stockage ou quand la production est nulle : seuls les
 * hooks (fin de chantier, arrivée de flotte, récompense) peuvent alors changer
 * la situation.
 */
export function schedulePreorderCheck(world: World, cat: Catalog, planet: Planet): void {
  planet.preorderCheckAtMs = null;
  const head = planet.buildingPreorders[0];
  if (head === undefined) return;
  const empire = world.empires[planet.ownerId];
  if (empire === undefined) return;
  const lastOrder = planet.buildingQueue[planet.buildingQueue.length - 1];
  if (lastOrder !== undefined) {
    const at = Math.max(world.nowMs + 1, lastOrder.finishAt);
    planet.preorderCheckAtMs = at;
    schedule(world, { kind: 'buildingPreorderCheck', planetId: planet.id }, at);
    return;
  }
  const caps = planetCapacity(cat, planet);
  const cost = preorderCost(cat, head);
  if (cost.metal > caps.metal || cost.crystal > caps.crystal || cost.deuterium > caps.deuterium) {
    return;
  }
  const reserved = sumPreorderCost(cat, planet);
  reserved.metal -= cost.metal;
  reserved.crystal -= cost.crystal;
  reserved.deuterium -= cost.deuterium;
  const readiness = waitForResources(
    world,
    cat,
    planet,
    empire,
    buildingCost(cat, head.buildingId, head.targetLevel),
    reserved,
  );
  if (readiness.blocked) return;
  const at = Math.max(world.nowMs + 1, world.nowMs + readiness.waitMs);
  planet.preorderCheckAtMs = at;
  schedule(world, { kind: 'buildingPreorderCheck', planetId: planet.id }, at);
}

/** Crédite un remboursement de Tokens, plafonné à la fenêtre de contexte. */
function refundTokens(world: World, empire: Empire, milli: number): number {
  if (world.humanEmpireId === null || empire.id !== world.humanEmpireId) return 0;
  const before = empire.tokens;
  empire.tokens = Math.min(tokenCap(empire), empire.tokens + Math.max(0, milli));
  return empire.tokens - before;
}

/**
 * Démarre la tête de file si la planète peut la payer, sinon arme le prochain
 * contrôle. Ne facture jamais de Tokens.
 */
export function tryStartNextPreorder(world: World, cat: Catalog, planet: Planet): boolean {
  if (planet.buildingPreorders.length === 0) {
    planet.preorderCheckAtMs = null;
    return false;
  }
  if (planet.buildingQueue.length > 0) {
    // La fin de chantier rappellera la fonction ; aucun événement inutile.
    planet.preorderCheckAtMs = null;
    return false;
  }
  const head = planet.buildingPreorders[0];
  const empire = world.empires[planet.ownerId];
  if (head === undefined || empire === undefined) return false;
  accruePlanetWithRetention(world, cat, planet, empire.research, world.nowMs);
  if (planet.buildings[head.buildingId] >= head.targetLevel) {
    // Le niveau a été atteint par un autre chemin : entrée redondante.
    planet.buildingPreorders.shift();
    refundTokens(world, empire, head.tokensPaid);
    planet.preorderCheckAtMs = null;
    return tryStartNextPreorder(world, cat, planet);
  }
  const costMilli = preorderCost(cat, head);
  const caps = planetCapacity(cat, planet);
  if (
    costMilli.metal > caps.metal ||
    costMilli.crystal > caps.crystal ||
    costMilli.deuterium > caps.deuterium
  ) {
    planet.preorderCheckAtMs = null;
    return false;
  }
  if (!resourcesAtLeast(planet.resources, costMilli)) {
    schedulePreorderCheck(world, cat, planet);
    return false;
  }
  planet.buildingPreorders.shift();
  subtractResources(planet.resources, costMilli);
  const durationMs = divPctFloor(
    buildingTimeMs(
      cat,
      head.buildingId,
      head.targetLevel,
      planet.buildings.roboticsFactory,
      planet.buildings.naniteFactory,
    ),
    world.tuning.buildSpeedPct,
  );
  const order: BuildingOrder = {
    id: nextOrderId(world),
    buildingId: head.buildingId,
    targetLevel: head.targetLevel,
    startedAt: world.nowMs,
    finishAt: world.nowMs + durationMs,
    durationMs,
    costPaid: costMilli,
  };
  planet.buildingQueue.push(order);
  planet.preorderCheckAtMs = null;
  schedule(
    world,
    { kind: 'buildingDone', planetId: planet.id, orderId: order.id, finishAt: order.finishAt },
    order.finishAt,
  );
  return true;
}

/**
 * Réévalue les pré-commandes de toutes les planètes. Appelé à basse fréquence
 * par le moteur : une entrée sans contrôle armé (production nulle, stockage
 * insuffisant) est retentée, sans jamais créer d'événement récurrent.
 */
export function reconcilePreorders(world: World, cat: Catalog): void {
  for (const planet of world.planets) {
    if (planet.buildingPreorders.length === 0) continue;
    if (planet.preorderCheckAtMs !== null) continue;
    tryStartNextPreorder(world, cat, planet);
  }
}

/**
 * Réévalue immédiatement les pré-commandes d'un empire après une commande qui
 * peut changer ses ressources (récompense, annulation, décret, dépense).
 */
export function reconcileEmpirePreorders(
  world: World,
  cat: Catalog,
  empireId: number,
): void {
  for (const planet of world.planets) {
    if (planet.ownerId !== empireId || planet.buildingPreorders.length === 0) continue;
    tryStartNextPreorder(world, cat, planet);
  }
}

/** Met une pré-commande en file et débite les Tokens. */
export function queueBuildingPreorder(
  world: World,
  cat: Catalog,
  planet: Planet,
  id: BuildingId,
): BuildingPreorder {
  const empire = world.empires[planet.ownerId];
  if (empire !== undefined) {
    accruePlanetWithRetention(world, cat, planet, empire.research, world.nowMs);
  }
  const quote = preorderQuote(world, cat, planet, id);
  if (!quote.ok) throw new Error(quote.message);
  if (empire === undefined) throw new Error('Empire inconnu');
  empire.tokens -= quote.tokensCost * 1_000;
  const entry: BuildingPreorder = {
    id: world.nextPreorderId,
    buildingId: id,
    targetLevel: quote.targetLevel,
    tokensPaid: quote.tokensCost * 1_000,
    queuedAtMs: world.nowMs,
  };
  world.nextPreorderId += 1;
  planet.buildingPreorders.push(entry);
  tryStartNextPreorder(world, cat, planet);
  return entry;
}

/**
 * Annule une pré-commande et les suivantes du même bâtiment (leurs niveaux
 * cibles dépendraient de l'entrée retirée). Rembourse 50 % des Tokens, sans
 * toucher aux ressources M/C/D, jamais débitées.
 */
export function cancelBuildingPreorder(
  world: World,
  cat: Catalog,
  planet: Planet,
  preorderId: number,
): { removed: number; refunded: number } {
  const index = planet.buildingPreorders.findIndex((entry) => entry.id === preorderId);
  if (index < 0) throw new Error(`Pré-commande ${preorderId} inconnue`);
  const target = planet.buildingPreorders[index];
  if (target === undefined) throw new Error('Pré-commande absente');
  const empire = world.empires[planet.ownerId];
  if (empire === undefined) throw new Error('Empire inconnu');
  accruePlanetWithRetention(world, cat, planet, empire.research, world.nowMs);
  let refunded = 0;
  let removed = 0;
  for (let i = planet.buildingPreorders.length - 1; i >= index; i -= 1) {
    const entry = planet.buildingPreorders[i];
    if (entry === undefined || entry.buildingId !== target.buildingId) continue;
    planet.buildingPreorders.splice(i, 1);
    removed += 1;
    refunded += refundTokens(world, empire, Math.floor(entry.tokensPaid / 2));
  }
  tryStartNextPreorder(world, cat, planet);
  return { removed, refunded };
}

/**
 * Démarrages estimés des pré-commandes, dans l'ordre. Estimation pour l'UI :
 * la réservation de toutes les pré-commandes est supposée atteinte avant le
 * premier démarrage, puis les durées s'enchaînent.
 */
export function preorderStartEstimates(
  world: World,
  cat: Catalog,
  planet: Planet,
): GameMs[] {
  if (planet.buildingPreorders.length === 0) return [];
  const empire = world.empires[planet.ownerId];
  if (empire === undefined) return [];
  const lastOrder = planet.buildingQueue[planet.buildingQueue.length - 1];
  let cursor = lastOrder === undefined ? world.nowMs : Math.max(world.nowMs, lastOrder.finishAt);
  const reserved = sumPreorderCost(cat, planet);
  const caps = planetCapacity(cat, planet);
  const economy = computePlanetEconomy(cat, planet, empire.research, undefined, world.tuning, world.adminEvents);
  let waitMs = 0;
  let blocked = false;
  for (const entry of planet.buildingPreorders) {
    const cost = preorderCost(cat, entry);
    if (cost.metal > caps.metal || cost.crystal > caps.crystal || cost.deuterium > caps.deuterium) {
      blocked = true;
      break;
    }
  }
  for (const key of RESOURCE_KEYS) {
    if (blocked) break;
    const projected = planet.resources[key] - reserved[key];
    if (projected >= 0) continue;
    const rate = economy.ratesMilli[key];
    if (rate <= 0) {
      blocked = true;
      break;
    }
    waitMs = Math.max(waitMs, msForDeltaCeil(-projected, rate));
  }
  if (blocked) {
    return planet.buildingPreorders.map(() => Number.MAX_SAFE_INTEGER);
  }
  cursor = Math.max(cursor, world.nowMs + waitMs);
  const starts: GameMs[] = [];
  for (const entry of planet.buildingPreorders) {
    starts.push(cursor);
    cursor += preorderDuration(world, cat, planet, entry);
  }
  return starts;
}

/** true si la planète a au moins une pré-commande. */
export function hasPreorders(planet: Planet): boolean {
  return planet.buildingPreorders.length > 0;
}
