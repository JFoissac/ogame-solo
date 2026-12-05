import type {
  BuildingId,
  Catalog,
  Cost,
  DefenseId,
  Requirement,
  ResearchId,
  ShipId,
  UnitId,
} from '@ogame/data';
import type { QueuedResearch, ResourcesMilli } from './types.ts';
import {
  computePlanetEconomy,
  miningDroneCap,
  planetCapacity,
  resourcesAtLeast,
  subtractResources,
  addResources,
} from './economy.ts';
import {
  buildingCost,
  buildingTimeMs,
  researchCost,
  researchTimeMs,
  toMilli,
  unitCost,
  unitTimeMs,
} from './formulas.ts';
import {
  MAX_EXEMPLARS,
  copyCost,
  exemplarCount,
  extraFieldsUsed,
  isMultiBuilding,
  lowestProjectedExemplar,
  projectedExemplars,
  queuedFieldReservation,
} from './exemplars.ts';
import { schedule } from './events.ts';
import { empirePlanets, nextOrderId } from './state.ts';
import { accruePlanetWithRetention, activeDecree, retentionOf } from './retention.ts';
import { divPctFloor } from './tuning.ts';
import { modifierPctAt } from './liveops.ts';
import type {
  BuildingOrder,
  Empire,
  GameMs,
  Planet,
  ResearchOrder,
  ShipyardOrder,
  World,
} from './types.ts';

/** Durée de construction après tuning admin puis boost `buildSpeedBoost` actif. */
export function buildingDurationMs(world: World, base: number): number {
  const duration = divPctFloor(base, world.tuning.buildSpeedPct);
  const pct = modifierPctAt(world.adminEvents, 'buildSpeedBoost', world.nowMs);
  return pct === 0 ? duration : divPctFloor(duration, 100 + pct);
}

/** Niveau de laboratoire effectif d'un empire : le meilleur labo de ses planètes. */
/**
 * Niveau de laboratoire effectif avec le Réseau de recherche intergalactique :
 * somme des laboratoires éligibles (niveau >= minimum requis), limitée à
 * 1 + niveau IRN. Sans IRN, on garde le meilleur laboratoire (comportement v3).
 */
export function computeEffectiveLabLevel(
  labLevels: readonly number[],
  minLabRequired: number,
  irnLevel: number,
): number {
  const eligible = labLevels
    .filter((level) => level >= minLabRequired)
    .sort((a, b) => b - a);
  if (eligible.length === 0) return 0;
  const linked = 1 + Math.max(0, irnLevel);
  return eligible.slice(0, linked).reduce((sum, level) => sum + level, 0);
}

export function laboratoryLevel(world: World, empireId: number, minLabRequired = 1): number {
  const empire = world.empires[empireId];
  if (empire === undefined) return 0;
  const levels: number[] = [];
  for (const planet of world.planets) {
    if (planet.ownerId !== empireId) continue;
    levels.push(planet.buildings.researchLab);
  }
  return computeEffectiveLabLevel(levels, minLabRequired, empire.research.intergalacticResearchNetwork);
}

export function capitalPlanet(world: World, empireId: number): Planet {
  let best: Planet | undefined;
  for (const planet of world.planets) {
    if (planet.ownerId !== empireId) continue;
    if (best === undefined || planet.id < best.id) best = planet;
  }
  if (best === undefined) throw new Error(`capitalPlanet: empire ${empireId} sans planète`);
  return best;
}

export function meetsRequirements(
  _cat: Catalog,
  empire: Empire,
  planet: Planet,
  requirements: readonly Requirement[],
): boolean {
  for (const req of requirements) {
    if (req.kind === 'building' && planet.buildings[req.id] < req.level) return false;
    if (req.kind === 'research' && empire.research[req.id] < req.level) return false;
    if (req.kind === 'moon' && !planet.isMoon) return false;
  }
  return true;
}

function missingRequirement(
  _cat: Catalog,
  empire: Empire,
  planet: Planet,
  requirements: readonly Requirement[],
): string | null {
  for (const req of requirements) {
    if (req.kind === 'building' && planet.buildings[req.id] < req.level) {
      return `bâtiment ${req.id} niveau ${req.level} requis`;
    }
    if (req.kind === 'research' && empire.research[req.id] < req.level) {
      return `recherche ${req.id} niveau ${req.level} requise`;
    }
    if (req.kind === 'moon' && !planet.isMoon) return 'lune requise';
  }
  return null;
}

/** Champs occupés par les bâtiments terminés. */
export function usedFields(planet: Planet): number {
  let used = 0;
  for (const level of Object.values(planet.buildings)) used += level;
  // Un champ par exemplaire supplémentaire, quel que soit son niveau (D129).
  used += extraFieldsUsed(planet);
  return used;
}

/** Capacité totale de champs : base + terraformeur + base lunaire (3/niveau). */
export function totalFields(planet: Planet): number {
  const lunar = planet.isMoon ? 3 * planet.buildings.lunarBase : 0;
  return planet.fields + 5 * planet.buildings.terraformer + lunar;
}

export function availableFields(planet: Planet): number {
  return totalFields(planet) - usedFields(planet);
}

export function queuedBuildingLevels(planet: Planet, id: BuildingId): number {
  let count = 0;
  for (const order of planet.buildingQueue) {
    if (order.buildingId !== id) continue;
    // Une copie ne change pas le niveau de l'exemplaire 1.
    if (order.mode === 'copy') continue;
    count += 1;
  }
  return count;
}

export function nextBuildingLevel(planet: Planet, id: BuildingId): number {
  return planet.buildings[id] + queuedBuildingLevels(planet, id) + 1;
}

/** Plafond de duree applique aux commandes passees pendant le tutoriel. */
export const TUTORIAL_ASSIST_MS = 6_000;

export interface BuildCheck {
  ok: boolean;
  reason?: string;
  cost?: Cost;
  durationMs?: number;
}

export function checkBuilding(
  world: World,
  cat: Catalog,
  planet: Planet,
  id: BuildingId,
  assist = false,
): BuildCheck {
  const empire = world.empires[planet.ownerId];
  if (empire === undefined) throw new Error(`checkBuilding: empire ${planet.ownerId} inconnu`);
  if (id === 'diplomaticOutpost') {
    if (nextBuildingLevel(planet, id) > 1) {
      return { ok: false, reason: 'Comptoir diplomatique déjà construit' };
    }
    if (world.nowMs - empire.foundedAt < 10 * 86_400_000) {
      return { ok: false, reason: 'empire fondé depuis moins de 10 jours' };
    }
  }
  if (id === 'llmCore' && capitalPlanet(world, empire.id).id !== planet.id) {
    return { ok: false, reason: 'capitale uniquement' };
  }
  const def = cat.buildings[id];
  const missing = missingRequirement(cat, empire, planet, def.prerequisites);
  if (missing !== null) return { ok: false, reason: missing };
  // Empilement autorisé : le niveau visé tient compte de la file.
  const target = nextBuildingLevel(planet, id);
  const extraField = id === 'terraformer' ? 4 : 0;
  if (
    usedFields(planet) + queuedFieldReservation(planet) + 1 >
    totalFields(planet) + extraField
  ) {
    return { ok: false, reason: 'champs insuffisants' };
  }
  const cost = buildingCost(cat, id, target);
  const costMilli = toMilli(cost);
  accruePlanetWithRetention(world, cat, planet, empire.research, world.nowMs);
  if (!assist && !resourcesAtLeast(planet.resources, costMilli)) {
    return { ok: false, reason: 'ressources insuffisantes', cost, durationMs: 0 };
  }
  const duration = buildingDurationMs(
    world,
    buildingTimeMs(
      cat,
      id,
      target,
      planet.buildings.roboticsFactory,
      planet.buildings.naniteFactory,
    ),
  );
  return { ok: true, cost, durationMs: duration };
}

export function enqueueBuilding(
  world: World,
  cat: Catalog,
  planet: Planet,
  id: BuildingId,
  assist = false,
): BuildingOrder {
  const check = checkBuilding(world, cat, planet, id, assist);
  if (!check.ok || check.cost === undefined || check.durationMs === undefined) {
    throw new Error(`enqueueBuilding(${id}): ${check.reason ?? 'refusé'}`);
  }
  const empire = world.empires[planet.ownerId];
  if (empire === undefined) throw new Error(`enqueueBuilding: empire inconnu`);
  const target = nextBuildingLevel(planet, id);
  if (!assist) subtractResources(planet.resources, toMilli(check.cost));
  const last = planet.buildingQueue[planet.buildingQueue.length - 1];
  const startAt = last === undefined ? world.nowMs : last.finishAt;
  const durationMs = assist ? Math.min(check.durationMs, TUTORIAL_ASSIST_MS) : check.durationMs;
  const order: BuildingOrder = {
    id: nextOrderId(world),
    buildingId: id,
    targetLevel: target,
    startedAt: startAt,
    finishAt: startAt + durationMs,
    durationMs,
    costPaid: assist ? { metal: 0, crystal: 0, deuterium: 0 } : toMilli(check.cost),
  };
  planet.buildingQueue.push(order);
  schedule(world, { kind: 'buildingDone', planetId: planet.id, orderId: order.id, finishAt: order.finishAt }, order.finishAt);
  return order;
}

export interface CopyCheck {
  ok: boolean;
  reason?: string;
  /** Coût total des exemplaires demandés. */
  cost?: Cost;
  count?: number;
  durationMs?: number;
}

/**
 * Achat de `count` exemplaires supplémentaires (D129) : niveau 1, coût
 * `niveau 1 × 1,25^(N−1)`, un champ par exemplaire.
 */
export function checkCopyBuilding(
  world: World,
  cat: Catalog,
  planet: Planet,
  id: BuildingId,
  count: number,
  assist = false,
): CopyCheck {
  if (!isMultiBuilding(id)) return { ok: false, reason: 'bâtiment unique' };
  if (!Number.isInteger(count) || count < 1) return { ok: false, reason: 'quantité invalide' };
  const empire = world.empires[planet.ownerId];
  if (empire === undefined) return { ok: false, reason: 'empire inconnu' };
  const def = cat.buildings[id];
  const missing = missingRequirement(cat, empire, planet, def.prerequisites);
  if (missing !== null) return { ok: false, reason: missing };
  const queued = planet.buildingQueue.filter(
    (order) => order.buildingId === id && order.mode === 'copy',
  ).length;
  const current = exemplarCount(planet, id) + queued;
  if (current + count > MAX_EXEMPLARS) {
    return { ok: false, reason: `plafond de ${MAX_EXEMPLARS} exemplaires` };
  }
  if (usedFields(planet) + queuedFieldReservation(planet) + count > totalFields(planet)) {
    return { ok: false, reason: 'champs insuffisants' };
  }
  let totalMetal = 0;
  let totalCrystal = 0;
  let totalDeuterium = 0;
  for (let index = 1; index <= count; index += 1) {
    const cost = copyCost(cat, id, current + index);
    totalMetal += cost.metal;
    totalCrystal += cost.crystal;
    totalDeuterium += cost.deuterium;
  }
  const total: Cost = { metal: totalMetal, crystal: totalCrystal, deuterium: totalDeuterium };
  accruePlanetWithRetention(world, cat, planet, empire.research, world.nowMs);
  if (!assist && !resourcesAtLeast(planet.resources, toMilli(total))) {
    return { ok: false, reason: 'ressources insuffisantes', cost: total };
  }
  return {
    ok: true,
    cost: total,
    count,
    durationMs: buildingDurationMs(
      world,
      buildingTimeMs(cat, id, 1, planet.buildings.roboticsFactory, planet.buildings.naniteFactory),
    ),
  };
}

export function enqueueCopies(
  world: World,
  cat: Catalog,
  planet: Planet,
  id: BuildingId,
  count: number,
): BuildingOrder[] {
  const check = checkCopyBuilding(world, cat, planet, id, count);
  if (!check.ok || check.cost === undefined || check.durationMs === undefined) {
    throw new Error(`enqueueCopies(${id}): ${check.reason ?? 'refusé'}`);
  }
  subtractResources(planet.resources, toMilli(check.cost));
  const orders: BuildingOrder[] = [];
  for (let index = 0; index < count; index += 1) {
    const last = planet.buildingQueue[planet.buildingQueue.length - 1];
    const startAt = last === undefined ? world.nowMs : last.finishAt;
    const order: BuildingOrder = {
      id: nextOrderId(world),
      buildingId: id,
      targetLevel: 1,
      startedAt: startAt,
      finishAt: startAt + check.durationMs,
      durationMs: check.durationMs,
      costPaid: toMilli(copyCost(cat, id, exemplarCount(planet, id) + index + 1)),
      mode: 'copy',
    };
    planet.buildingQueue.push(order);
    schedule(
      world,
      { kind: 'buildingDone', planetId: planet.id, orderId: order.id, finishAt: order.finishAt },
      order.finishAt,
    );
    orders.push(order);
  }
  return orders;
}

export interface ModernizeCheck {
  ok: boolean;
  reason?: string;
  cost?: Cost;
  durationMs?: number;
  exemplar?: number;
  /** Niveau actuel de l'exemplaire ciblé. */
  level?: number;
  targetLevel?: number;
}

/**
 * Modernisation de l'exemplaire au niveau le plus bas : coût et durée du
 * niveau suivant, aucun champ, exemplaire à l'arrêt pendant l'ordre (D130).
 */
export function checkModernize(
  world: World,
  cat: Catalog,
  planet: Planet,
  id: BuildingId,
  assist = false,
): ModernizeCheck {
  if (!isMultiBuilding(id)) return { ok: false, reason: 'bâtiment unique' };
  const empire = world.empires[planet.ownerId];
  if (empire === undefined) return { ok: false, reason: 'empire inconnu' };
  const def = cat.buildings[id];
  const missing = missingRequirement(cat, empire, planet, def.prerequisites);
  if (missing !== null) return { ok: false, reason: missing };
  const lowest = lowestProjectedExemplar(planet, id);
  const targetLevel = lowest.level + 1;
  const cost = buildingCost(cat, id, targetLevel);
  accruePlanetWithRetention(world, cat, planet, empire.research, world.nowMs);
  if (!assist && !resourcesAtLeast(planet.resources, toMilli(cost))) {
    return { ok: false, reason: 'ressources insuffisantes', cost };
  }
  return {
    ok: true,
    cost,
    durationMs: buildingDurationMs(
      world,
      buildingTimeMs(cat, id, targetLevel, planet.buildings.roboticsFactory, planet.buildings.naniteFactory),
    ),
    exemplar: lowest.index,
    level: lowest.level,
    targetLevel,
  };
}

export interface ModernizeWaveCheck {
  ok: boolean;
  reason?: string;
  cost?: Cost;
  unitCost?: Cost;
  unitDurationMs?: number;
  durationMs?: number;
  exemplars?: number[];
  level?: number;
  targetLevel?: number;
}

/**
 * Planifie une vague de modernisation en cascade : chaque exemplaire projeté
 * au niveau le plus bas passe au palier supérieur séquentiellement (1 à l'arrêt
 * à la fois, aucun champ consommé).
 */
export function checkModernizeWave(
  world: World,
  cat: Catalog,
  planet: Planet,
  id: BuildingId,
  assist = false,
): ModernizeWaveCheck {
  if (!isMultiBuilding(id)) return { ok: false, reason: 'bâtiment unique' };
  const empire = world.empires[planet.ownerId];
  if (empire === undefined) return { ok: false, reason: 'empire inconnu' };
  const def = cat.buildings[id];
  const missing = missingRequirement(cat, empire, planet, def.prerequisites);
  if (missing !== null) return { ok: false, reason: missing };
  const levels = projectedExemplars(planet, id);
  const minLevel = Math.min(...levels);
  const exemplars: number[] = [];
  for (let idx = 0; idx < levels.length; idx += 1) {
    if (levels[idx] === minLevel) exemplars.push(idx);
  }
  if (exemplars.length === 0) return { ok: false, reason: 'aucun exemplaire éligible' };
  const targetLevel = minLevel + 1;
  const singleCost = buildingCost(cat, id, targetLevel);
  const cost: Cost = {
    metal: singleCost.metal * exemplars.length,
    crystal: singleCost.crystal * exemplars.length,
    deuterium: singleCost.deuterium * exemplars.length,
  };
  const unitDurationMs = buildingDurationMs(
    world,
    buildingTimeMs(cat, id, targetLevel, planet.buildings.roboticsFactory, planet.buildings.naniteFactory),
  );
  accruePlanetWithRetention(world, cat, planet, empire.research, world.nowMs);
  if (!assist && !resourcesAtLeast(planet.resources, toMilli(cost))) {
    return {
      ok: false,
      reason: 'ressources insuffisantes',
      cost,
      unitCost: singleCost,
      unitDurationMs,
      durationMs: unitDurationMs * exemplars.length,
      exemplars,
      level: minLevel,
      targetLevel,
    };
  }
  return {
    ok: true,
    cost,
    unitCost: singleCost,
    unitDurationMs,
    durationMs: unitDurationMs * exemplars.length,
    exemplars,
    level: minLevel,
    targetLevel,
  };
}

export function enqueueModernizeWave(
  world: World,
  cat: Catalog,
  planet: Planet,
  id: BuildingId,
  assist = false,
): BuildingOrder[] {
  const check = checkModernizeWave(world, cat, planet, id, assist);
  if (
    !check.ok ||
    check.cost === undefined ||
    check.unitCost === undefined ||
    check.unitDurationMs === undefined ||
    check.exemplars === undefined ||
    check.targetLevel === undefined
  ) {
    throw new Error(`enqueueModernizeWave(${id}): ${check.reason ?? 'refusé'}`);
  }
  if (!assist) subtractResources(planet.resources, toMilli(check.cost));
  const durationMs = assist ? Math.min(check.unitDurationMs, TUTORIAL_ASSIST_MS) : check.unitDurationMs;
  const unitPaid = assist ? { metal: 0, crystal: 0, deuterium: 0 } : toMilli(check.unitCost);
  const orders: BuildingOrder[] = [];
  for (const exemplar of check.exemplars) {
    const last = planet.buildingQueue[planet.buildingQueue.length - 1];
    const startAt = last === undefined ? world.nowMs : last.finishAt;
    const order: BuildingOrder = {
      id: nextOrderId(world),
      buildingId: id,
      targetLevel: check.targetLevel,
      startedAt: startAt,
      finishAt: startAt + durationMs,
      durationMs,
      costPaid: { ...unitPaid },
      mode: 'modernize',
      exemplar,
    };
    planet.buildingQueue.push(order);
    schedule(
      world,
      { kind: 'buildingDone', planetId: planet.id, orderId: order.id, finishAt: order.finishAt },
      order.finishAt,
    );
    orders.push(order);
  }
  return orders;
}

export function enqueueModernize(
  world: World,
  cat: Catalog,
  planet: Planet,
  id: BuildingId,
  assist = false,
): BuildingOrder {
  const check = checkModernize(world, cat, planet, id, assist);
  if (
    !check.ok ||
    check.cost === undefined ||
    check.durationMs === undefined ||
    check.exemplar === undefined ||
    check.targetLevel === undefined
  ) {
    throw new Error(`enqueueModernize(${id}): ${check.reason ?? 'refusé'}`);
  }
  if (!assist) subtractResources(planet.resources, toMilli(check.cost));
  const last = planet.buildingQueue[planet.buildingQueue.length - 1];
  const startAt = last === undefined ? world.nowMs : last.finishAt;
  const durationMs = assist ? Math.min(check.durationMs, TUTORIAL_ASSIST_MS) : check.durationMs;
  const order: BuildingOrder = {
    id: nextOrderId(world),
    buildingId: id,
    targetLevel: check.targetLevel,
    startedAt: startAt,
    finishAt: startAt + durationMs,
    durationMs,
    costPaid: assist ? { metal: 0, crystal: 0, deuterium: 0 } : toMilli(check.cost),
    mode: 'modernize',
    exemplar: check.exemplar,
  };
  planet.buildingQueue.push(order);
  schedule(
    world,
    { kind: 'buildingDone', planetId: planet.id, orderId: order.id, finishAt: order.finishAt },
    order.finishAt,
  );
  return order;
}

function refund(planet: Planet, costMilli: ResourcesMilli, cat: Catalog): void {
  const caps = planetCapacity(cat, planet);
  addResources(planet.resources, costMilli);
  planet.resources.metal = Math.min(planet.resources.metal, caps.metal);
  planet.resources.crystal = Math.min(planet.resources.crystal, caps.crystal);
  planet.resources.deuterium = Math.min(planet.resources.deuterium, caps.deuterium);
}

export function cancelBuilding(world: World, cat: Catalog, planet: Planet, orderId: number): void {
  const index = planet.buildingQueue.findIndex((order) => order.id === orderId);
  if (index < 0) throw new Error(`cancelBuilding: commande ${orderId} inconnue`);
  const order = planet.buildingQueue[index];
  if (order === undefined) throw new Error('cancelBuilding: commande absente');
  const empire = world.empires[planet.ownerId];
  if (empire === undefined) throw new Error('cancelBuilding: empire inconnu');
  accruePlanetWithRetention(world, cat, planet, empire.research, world.nowMs);
  planet.buildingQueue.splice(index, 1);
  refund(planet, order.costPaid, cat);
  rechainBuildings(world, planet, index);
}

function rechainBuildings(world: World, planet: Planet, fromIndex: number): void {
  let t =
    fromIndex === 0
      ? world.nowMs
      : (planet.buildingQueue[fromIndex - 1]?.finishAt ?? world.nowMs);
  for (let i = fromIndex; i < planet.buildingQueue.length; i += 1) {
    const order = planet.buildingQueue[i];
    if (order === undefined) continue;
    order.startedAt = t;
    order.finishAt = t + order.durationMs;
    t = order.finishAt;
    schedule(world, { kind: 'buildingDone', planetId: planet.id, orderId: order.id, finishAt: order.finishAt }, order.finishAt);
  }
}

export function checkResearch(
  world: World,
  cat: Catalog,
  empire: Empire,
  id: ResearchId,
  assist = false,
  allowBusy = false,
): BuildCheck {
  const def = cat.research[id];
  const missing = missingRequirement(cat, empire, capitalPlanet(world, empire.id), def.prerequisites);
  if (missing !== null) return { ok: false, reason: missing };
  const effectiveLab = laboratoryLevel(world, empire.id, def.laboratory);
  if (effectiveLab < def.laboratory) {
    return { ok: false, reason: `laboratoire niveau ${def.laboratory} requis` };
  }
  if (!allowBusy && empire.researchOrder !== null)
    return { ok: false, reason: 'recherche déjà en cours' };
  const target = empire.research[id] + 1;
  const cost = researchCost(cat, id, target);
  const capital = capitalPlanet(world, empire.id);
  accruePlanetWithRetention(world, cat, capital, empire.research, world.nowMs);
  if (id === 'gravitonTechnology') {
    const eco = computePlanetEconomy(cat, capital, empire.research, undefined, world.tuning, world.adminEvents);
    const net = eco.energyProduced - eco.energyConsumed;
    if (net < 100_000) {
      return { ok: false, reason: '100 000 énergie nette requise' };
    }
  }
  if (!assist && !resourcesAtLeast(capital.resources, toMilli(cost))) {
    return { ok: false, reason: 'ressources insuffisantes', cost };
  }
  const baseDuration = divPctFloor(researchTimeMs(cat, id, target, effectiveLab), world.tuning.researchSpeedPct);
  const decree = activeDecree(retentionOf(world), world.nowMs);
  const duration =
    decree === 'research' && empire.id === world.humanEmpireId
      ? Math.max(1, Math.floor((baseDuration * 80) / 100))
      : baseDuration;
  return { ok: true, cost, durationMs: duration };
}

function startResearch(
  world: World,
  cat: Catalog,
  empire: Empire,
  id: ResearchId,
  assist = false,
): ResearchOrder {
  const check = checkResearch(world, cat, empire, id, assist);
  if (!check.ok || check.cost === undefined || check.durationMs === undefined) {
    throw new Error(`enqueueResearch(${id}): ${check.reason ?? 'refusé'}`);
  }
  const capital = capitalPlanet(world, empire.id);
  if (!assist) subtractResources(capital.resources, toMilli(check.cost));
  const durationMs = assist ? Math.min(check.durationMs, TUTORIAL_ASSIST_MS) : check.durationMs;
  const order: ResearchOrder = {
    id: nextOrderId(world),
    researchId: id,
    targetLevel: empire.research[id] + 1,
    startedAt: world.nowMs,
    finishAt: world.nowMs + durationMs,
    durationMs,
    costPaid: assist ? { metal: 0, crystal: 0, deuterium: 0 } : toMilli(check.cost),
  };
  empire.researchOrder = order;
  schedule(world, { kind: 'researchDone', empireId: empire.id, orderId: order.id, finishAt: order.finishAt }, order.finishAt);
  return order;
}

export function enqueueResearch(
  world: World,
  cat: Catalog,
  empire: Empire,
  id: ResearchId,
  assist = false,
): ResearchOrder {
  return startResearch(world, cat, empire, id, assist);
}

/** Une cellule d'accélération retire 30 min à l'élément actif visé. */
export const BOOST_CELL_MS = 30 * 60 * 1000;

export type BoostTarget = 'research' | 'building' | 'shipyard';

/**
 * Consomme une cellule d'accélération sur l'élément actif :
 * recherche en cours, tête de file de construction ou de chantier.
 * Le temps restant est borné à 0 (fin immédiate dans ce cas).
 */
export function accelerate(
  world: World,
  empire: Empire,
  target: BoostTarget,
  planetId?: number,
): number {
  const state = retentionOf(world);
  if (state === null) throw new Error('accelerate: rétention absente');
  if ((state.items.boostCell ?? 0) < 1) {
    throw new Error('accelerate: aucune cellule d’accélération');
  }
  let order: { id: number; finishAt: GameMs } | undefined;
  let planet: Planet | undefined;
  if (target === 'research') {
    order = empire.researchOrder ?? undefined;
    if (order === undefined) throw new Error('accelerate: aucune recherche active');
  } else {
    planet = world.planets.find((item) => item.id === planetId && item.ownerId === empire.id);
    if (planet === undefined) throw new Error('accelerate: planète inconnue');
    const queue = target === 'building' ? planet.buildingQueue : planet.shipyardQueue;
    order = queue[0];
    if (order === undefined) throw new Error('accelerate: file vide');
  }
  if (order.finishAt <= world.nowMs) {
    throw new Error('accelerate: élément déjà terminé');
  }
  const next = Math.max(world.nowMs, order.finishAt - BOOST_CELL_MS);
  order.finishAt = next;
  if (target === 'research') {
    schedule(
      world,
      { kind: 'researchDone', empireId: empire.id, orderId: order.id, finishAt: next },
      next,
    );
  } else if (planet !== undefined) {
    schedule(
      world,
      target === 'building'
        ? { kind: 'buildingDone', planetId: planet.id, orderId: order.id, finishAt: next }
        : { kind: 'shipyardDone', planetId: planet.id, orderId: order.id, finishAt: next },
      next,
    );
  }
  state.items.boostCell = (state.items.boostCell ?? 0) - 1;
  return next - world.nowMs;
}

/** Taille maximale de la file de recherche (au-delà, le bouton est refusé). */
export const RESEARCH_QUEUE_MAX = 5;

/** Délai de réessai quand la tête de file n'est pas encore finançable. */
export const RESEARCH_RETRY_MS = 60_000;

/** Un seul researchRetry en attente par empire : jamais d'empilement. */
export function scheduleResearchRetry(world: World, empireId: number): void {
  const pending = world.queue.some(
    (event) => event.kind === 'researchRetry' && event.empireId === empireId,
  );
  if (pending) return;
  schedule(world, { kind: 'researchRetry', empireId }, world.nowMs + RESEARCH_RETRY_MS);
}

/**
 * Démarre la tête de file si elle est finançable, sinon planifie le réessai.
 * L'entrée ne quitte la file qu'au démarrage réussi : aucun double débit.
 */
function startOrRetry(world: World, cat: Catalog, empire: Empire): boolean {
  if (empire.researchOrder !== null || empire.researchQueue.length === 0) return false;
  if (startNextResearch(world, cat, empire) !== null) return true;
  scheduleResearchRetry(world, empire.id);
  return false;
}

/**
 * Met une recherche en file, puis la démarre immédiatement si aucune recherche
 * n'est active. Le coût n'est débité qu'au démarrage effectif ; si la tête
 * n'est pas finançable, elle reste en file et un réessai est planifié.
 */
export function queueResearch(world: World, cat: Catalog, empire: Empire, id: ResearchId): QueuedResearch {
  if (cat.research[id] === undefined) throw new Error(`queueResearch(${id}): recherche inconnue`);
  if (empire.researchQueue.length >= RESEARCH_QUEUE_MAX) {
    throw new Error(`queueResearch: file pleine (${RESEARCH_QUEUE_MAX})`);
  }
  const check = checkResearch(world, cat, empire, id, false, true);
  if (!check.ok && check.reason !== 'ressources insuffisantes') {
    throw new Error(`queueResearch(${id}): ${check.reason ?? 'refusé'}`);
  }
  const item: QueuedResearch = { id: nextOrderId(world), researchId: id };
  empire.researchQueue.push(item);
  if (empire.researchOrder === null) startOrRetry(world, cat, empire);
  return item;
}

export function cancelQueuedResearch(empire: Empire, queueId: number): void {
  const index = empire.researchQueue.findIndex((item) => item.id === queueId);
  if (index < 0) throw new Error(`cancelQueuedResearch(${queueId}): entrée absente`);
  empire.researchQueue.splice(index, 1);
}

/** Réordonne une entrée de la file (−1 = plus tôt, +1 = plus tard). */
export function moveQueuedResearch(empire: Empire, queueId: number, direction: -1 | 1): void {
  const index = empire.researchQueue.findIndex((item) => item.id === queueId);
  if (index < 0) throw new Error(`moveQueuedResearch(${queueId}): entrée absente`);
  const target = index + direction;
  if (target < 0 || target >= empire.researchQueue.length) return;
  const [item] = empire.researchQueue.splice(index, 1);
  if (item !== undefined) empire.researchQueue.splice(target, 0, item);
}

/**
 * Démarre la tête de file si aucune recherche n'est active.
 * @returns l'ordre démarré, ou null si la file est vide ou le démarrage refusé
 * (ressources insuffisantes) : l'entrée reste alors en tête.
 */
export function startNextResearch(world: World, cat: Catalog, empire: Empire): ResearchOrder | null {
  if (empire.researchOrder !== null) return null;
  const next = empire.researchQueue[0];
  if (next === undefined) return null;
  try {
    const order = startResearch(world, cat, empire, next.researchId, false);
    empire.researchQueue.shift();
    return order;
  } catch {
    return null;
  }
}

export function cancelResearch(world: World, cat: Catalog, empire: Empire): void {
  const order = empire.researchOrder;
  if (order === null) throw new Error('cancelResearch: aucune recherche');
  const capital = capitalPlanet(world, empire.id);
  accruePlanetWithRetention(world, cat, capital, empire.research, world.nowMs);
  refund(capital, order.costPaid, cat);
  empire.researchOrder = null;
  // Le remboursement peut financer la tête de file : on l'enchaîne tout de
  // suite, sinon le réessai périodique prendra le relais.
  startOrRetry(world, cat, empire);
}

/**
 * Réconciliation basse fréquence : une sauvegarde interrompue peut laisser une
 * file non vide sans recherche active. Un seul démarrage possible, et un seul
 * réessai en attente par empire.
 */
export function reconcileResearchQueue(world: World, cat: Catalog): void {
  for (const empire of Object.values(world.empires)) {
    startOrRetry(world, cat, empire);
  }
}

export function checkUnit(
  world: World,
  cat: Catalog,
  planet: Planet,
  id: UnitId,
  count: number,
  assist = false,
): BuildCheck {
  if (!Number.isInteger(count) || count < 1) return { ok: false, reason: `quantité invalide ${count}` };
  const empire = world.empires[planet.ownerId];
  if (empire === undefined) throw new Error('checkUnit: empire inconnu');
  const isShip = id in cat.ships;
  const def = isShip ? cat.ships[id as ShipId] : cat.defenses[id as DefenseId];
  const missing = missingRequirement(cat, empire, planet, def.prerequisites);
  if (missing !== null) return { ok: false, reason: missing };
  if (planet.buildings.shipyard < def.shipyard) {
    return { ok: false, reason: `chantier niveau ${def.shipyard} requis` };
  }
  const cap = 'maxPerPlanet' in def ? def.maxPerPlanet : undefined;
  if (cap !== undefined) {
    const queued = planet.shipyardQueue
      .filter((order) => order.unitId === id)
      .reduce((total, order) => total + order.count, 0);
    const owned = planet.defenses[id as DefenseId] ?? 0;
    if (owned + queued + count > cap) {
      return {
        ok: false,
        reason:
          cap === 1
            ? 'un seul dôme de ce type par planète'
            : `${def.name} : ${cap} maximum par planète (${owned + queued} déjà possédée(s) ou en file)`,
      };
    }
  }
  if (id === 'miningDrone') {
    const droneCap = miningDroneCap(planet);
    const queued = planet.shipyardQueue
      .filter((order) => order.unitId === 'miningDrone')
      .reduce((total, order) => total + order.count, 0);
    const owned = planet.ships.miningDrone ?? 0;
    if (owned + queued + count > droneCap) {
      return {
        ok: false,
        reason: `Drone minier : plafond de ${droneCap} atteint (10 × mines, ${owned + queued} déjà possédé(s) ou en file)`,
      };
    }
  }
  const unit = unitCost(cat, id);
  const cost: Cost = {
    metal: unit.metal * count,
    crystal: unit.crystal * count,
    deuterium: unit.deuterium * count,
  };
  accruePlanetWithRetention(world, cat, planet, empire.research, world.nowMs);
  if (!assist && !resourcesAtLeast(planet.resources, toMilli(cost))) {
    return { ok: false, reason: 'ressources insuffisantes', cost };
  }
  const perUnit = divPctFloor(
    unitTimeMs(cat, id, planet.buildings.shipyard, planet.buildings.naniteFactory),
    world.tuning.shipyardSpeedPct,
  );
  return { ok: true, cost, durationMs: perUnit * count };
}

export function enqueueUnit(
  world: World,
  cat: Catalog,
  planet: Planet,
  id: UnitId,
  count: number,
  assist = false,
): ShipyardOrder {
  const check = checkUnit(world, cat, planet, id, count, assist);
  if (!check.ok || check.cost === undefined) throw new Error(`enqueueUnit(${id}): ${check.reason ?? 'refusé'}`);
  const perUnit = divPctFloor(
    unitTimeMs(cat, id, planet.buildings.shipyard, planet.buildings.naniteFactory),
    world.tuning.shipyardSpeedPct,
  );
  if (!assist) subtractResources(planet.resources, toMilli(check.cost));
  const last = planet.shipyardQueue[planet.shipyardQueue.length - 1];
  const startAt = last === undefined ? world.nowMs : last.finishAt;
  const duration = assist ? Math.min(perUnit * count, TUTORIAL_ASSIST_MS) : perUnit * count;
  const order: ShipyardOrder = {
    id: nextOrderId(world),
    unitId: id,
    count,
    startedAt: startAt,
    finishAt: startAt + duration,
    perUnitMs: perUnit,
    durationMs: duration,
    costPaid: assist ? { metal: 0, crystal: 0, deuterium: 0 } : toMilli(check.cost),
  };
  planet.shipyardQueue.push(order);
  schedule(world, { kind: 'shipyardDone', planetId: planet.id, orderId: order.id, finishAt: order.finishAt }, order.finishAt);
  return order;
}

export function cancelUnit(world: World, cat: Catalog, planet: Planet, orderId: number): void {
  const index = planet.shipyardQueue.findIndex((order) => order.id === orderId);
  if (index < 0) throw new Error(`cancelUnit: commande ${orderId} inconnue`);
  const order = planet.shipyardQueue[index];
  if (order === undefined) throw new Error('cancelUnit: commande absente');
  const empire = world.empires[planet.ownerId];
  if (empire === undefined) throw new Error('cancelUnit: empire inconnu');
  accruePlanetWithRetention(world, cat, planet, empire.research, world.nowMs);
  planet.shipyardQueue.splice(index, 1);
  refund(planet, order.costPaid, cat);
  let t =
    index === 0
      ? world.nowMs
      : (planet.shipyardQueue[index - 1]?.finishAt ?? world.nowMs);
  for (let i = index; i < planet.shipyardQueue.length; i += 1) {
    const remaining = planet.shipyardQueue[i];
    if (remaining === undefined) continue;
    remaining.startedAt = t;
    remaining.finishAt = t + remaining.durationMs;
    t = remaining.finishAt;
    schedule(world, { kind: 'shipyardDone', planetId: planet.id, orderId: remaining.id, finishAt: remaining.finishAt }, remaining.finishAt);
  }
}

/** Nombre de colonies autorisées par l'astrophysique (MECANIQUES §9.1). */
export function colonyLimit(empire: Empire): number {
  return Math.floor((empire.research.astrophysics + 1) / 2);
}

/** Slots de flotte : 1 + Ordinateur (MECANIQUES §8.4). */
export function fleetSlots(empire: Empire): number {
  return 1 + empire.research.computerTechnology;
}

export function activeFleetCount(world: World, empireId: number): number {
  let count = 0;
  for (const fleet of world.fleets) {
    if (fleet.ownerId !== empireId) continue;
    // Une flotte stationnée sur une planète du même empire est à domicile :
    // elle ne consomme pas d'emplacement.
    if (fleet.status === 'stationed') {
      const planet = world.planets.find((item) => item.id === fleet.targetPlanetId);
      if (planet !== undefined && planet.ownerId === empireId) continue;
    }
    count += 1;
  }
  return count;
}

export function planetCount(world: World, empireId: number): number {
  return empirePlanets(world, empireId).length;
}

export function canColonize(world: World, empire: Empire): boolean {
  // La limite de l'astrophysique compte les colonies, pas la planète mère.
  return planetCount(world, empire.id) - 1 < colonyLimit(empire);
}
