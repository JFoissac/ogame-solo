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
import type { ResourcesMilli } from './types.ts';
import { computePlanetEconomy, planetCapacity, resourcesAtLeast, subtractResources, addResources } from './economy.ts';
import {
  buildingCost,
  buildingTimeMs,
  researchCost,
  researchTimeMs,
  toMilli,
  unitCost,
  unitTimeMs,
} from './formulas.ts';
import { schedule } from './events.ts';
import { empirePlanets, nextOrderId } from './state.ts';
import { accruePlanetWithRetention, activeDecree, retentionOf } from './retention.ts';
import type {
  BuildingOrder,
  Empire,
  Planet,
  ResearchOrder,
  ShipyardOrder,
  World,
} from './types.ts';

/** Niveau de laboratoire effectif d'un empire : le meilleur labo de ses planètes. */
export function laboratoryLevel(world: World, empireId: number): number {
  let best = 0;
  for (const planet of world.planets) {
    if (planet.ownerId !== empireId) continue;
    if (planet.buildings.researchLab > best) best = planet.buildings.researchLab;
  }
  return best;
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
  for (const order of planet.buildingQueue) if (order.buildingId === id) count += 1;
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
  const def = cat.buildings[id];
  const missing = missingRequirement(cat, empire, planet, def.prerequisites);
  if (missing !== null) return { ok: false, reason: missing };
  if (queuedBuildingLevels(planet, id) > 0) {
    return { ok: false, reason: 'amélioration déjà en file' };
  }
  const target = planet.buildings[id] + 1;
  const extraField = id === 'terraformer' ? 4 : 0;
  if (usedFields(planet) + planet.buildingQueue.length + 1 > totalFields(planet) + extraField) {
    return { ok: false, reason: 'champs insuffisants' };
  }
  const cost = buildingCost(cat, id, target);
  const costMilli = toMilli(cost);
  accruePlanetWithRetention(world, cat, planet, empire.research, world.nowMs);
  if (!assist && !resourcesAtLeast(planet.resources, costMilli)) {
    return { ok: false, reason: 'ressources insuffisantes', cost, durationMs: 0 };
  }
  const duration = buildingTimeMs(
    cat,
    id,
    target,
    planet.buildings.roboticsFactory,
    planet.buildings.naniteFactory,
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
): BuildCheck {
  const def = cat.research[id];
  const missing = missingRequirement(cat, empire, capitalPlanet(world, empire.id), def.prerequisites);
  if (missing !== null) return { ok: false, reason: missing };
  if (laboratoryLevel(world, empire.id) < def.laboratory) {
    return { ok: false, reason: `laboratoire niveau ${def.laboratory} requis` };
  }
  if (empire.researchOrder !== null) return { ok: false, reason: 'recherche déjà en cours' };
  const target = empire.research[id] + 1;
  const cost = researchCost(cat, id, target);
  const capital = capitalPlanet(world, empire.id);
  accruePlanetWithRetention(world, cat, capital, empire.research, world.nowMs);
  if (id === 'gravitonTechnology') {
    const eco = computePlanetEconomy(cat, capital, empire.research);
    const net = eco.energyProduced - eco.energyConsumed;
    if (net < 100_000) {
      return { ok: false, reason: '100 000 énergie nette requise' };
    }
  }
  if (!assist && !resourcesAtLeast(capital.resources, toMilli(cost))) {
    return { ok: false, reason: 'ressources insuffisantes', cost };
  }
  const baseDuration = researchTimeMs(cat, id, target, laboratoryLevel(world, empire.id));
  const decree = activeDecree(retentionOf(world), world.nowMs);
  const duration =
    decree === 'research' && empire.id === world.humanEmpireId
      ? Math.max(1, Math.floor((baseDuration * 80) / 100))
      : baseDuration;
  return { ok: true, cost, durationMs: duration };
}

export function enqueueResearch(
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

export function cancelResearch(world: World, cat: Catalog, empire: Empire): void {
  const order = empire.researchOrder;
  if (order === null) throw new Error('cancelResearch: aucune recherche');
  const capital = capitalPlanet(world, empire.id);
  accruePlanetWithRetention(world, cat, capital, empire.research, world.nowMs);
  refund(capital, order.costPaid, cat);
  empire.researchOrder = null;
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
  if (id === 'smallShieldDome' || id === 'largeShieldDome') {
    if (count > 1) return { ok: false, reason: 'un seul dôme de ce type par planète' };
    const queued = planet.shipyardQueue
      .filter((order) => order.unitId === id)
      .reduce((total, order) => total + order.count, 0);
    if (planet.defenses[id] + queued > 0) {
      return { ok: false, reason: 'un seul dôme de ce type par planète' };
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
  const perUnit = unitTimeMs(cat, id, planet.buildings.shipyard, planet.buildings.naniteFactory);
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
  const perUnit = unitTimeMs(cat, id, planet.buildings.shipyard, planet.buildings.naniteFactory);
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
  for (const fleet of world.fleets) if (fleet.ownerId === empireId) count += 1;
  return count;
}

export function planetCount(world: World, empireId: number): number {
  return empirePlanets(world, empireId).length;
}

export function canColonize(world: World, empire: Empire): boolean {
  // La limite de l'astrophysique compte les colonies, pas la planète mère.
  return planetCount(world, empire.id) - 1 < colonyLimit(empire);
}
