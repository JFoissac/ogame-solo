import type { Catalog, ShipId } from '@ogame/data';
import { createCombatJournal, resolveCombat } from './combat.ts';
import { resolveExpedition } from './expeditions.ts';
import {
  computePlanetEconomy,
  planetCapacity,
  planetPowerMilli,
  subtractResources,
  totalResourceValue,
  zeroResources,
} from './economy.ts';
import { schedule } from './events.ts';
import { fleetSlowestSpeed, shipEffectiveStats, totalShips, astrophysicsForPosition } from './formulas.ts';
import { distance, flightTimeMs, fuelCostMilli } from './math.ts';
import { log, milestone } from './journal.ts';
import { archetypeForPlanet, CombatTrace, traceToReplayLog } from './combatReplay.ts';
import { deriveRng, mix32, nextRange } from './rng.ts';
import { canColonize, activeFleetCount, fleetSlots } from './rules.ts';
import { maybeCreateMoon, maybeDestroyMoon, parentPlanetOf } from './moon.ts';
import { captureEspionage, sumDefenses, sumShips } from './espionage.ts';
import {
  findFleet,
  nextId,
  nextReportId,
  planetById,
  zeroBuildings,
  zeroDefenses,
  zeroShips,
} from './state.ts';
import { accruePlanetWithRetention, activeDecree, isProtected, retentionOf } from './retention.ts';
import { addMemory, observePlanet } from './ai/perception.ts';
import { fleetPowerMilli } from './ai/power.ts';
import type {
  CombatJournal,
  CombatRecord,
  DebrisField,
  Fleet,
  GameMs,
  Mission,
  MissionOutcome,
  MissionReport,
  Planet,
  ResearchLevels,
  ResourcesMilli,
  ShipCounts,
  World,
} from './types.ts';

export type MissionReportKind = Mission | 'recall';

export interface FleetTarget {
  planetId: number | null;
  coord: { galaxy: number; system: number; position: number };
}

export interface FlightPreview {
  distance: number;
  slowestSpeed: number;
  travelMs: number;
  returnMs: number;
  fuelMilli: number;
  cargoCapacityMilli: number;
}

/**
 * Aperçu pur d'un vol, utilisé par `launchFleet` et par l'UI. Aucune mutation.
 */
export function previewFlight(
  cat: Catalog,
  research: ResearchLevels,
  origin: { galaxy: number; system: number; position: number },
  target: { galaxy: number; system: number; position: number },
  ships: Partial<Record<ShipId, number>>,
  speedPercent = 100,
): FlightPreview {
  if (!Number.isInteger(speedPercent) || speedPercent < 10 || speedPercent > 100) {
    throw new Error(`previewFlight: vitesse invalide ${speedPercent}`);
  }
  let count = 0;
  for (const [id, value] of Object.entries(ships) as [ShipId, number][]) {
    if (!Number.isInteger(value) || value < 0) {
      throw new Error(`previewFlight: effectif invalide ${id}=${value}`);
    }
    count += value;
  }
  if (count === 0) throw new Error('previewFlight: flotte vide');
  const slowest = fleetSlowestSpeed(cat, ships, research);
  if (slowest <= 0) throw new Error('previewFlight: vitesse nulle');
  const dist = distance(origin, target);
  const shipList: { count: number; fuel: number; speed: number }[] = [];
  for (const [id, value] of Object.entries(ships) as [ShipId, number][]) {
    if (value <= 0) continue;
    const stats = shipEffectiveStats(cat, id, research);
    shipList.push({ count: value, fuel: stats.fuel, speed: stats.speed });
  }
  const travelMs = flightTimeMs(dist, slowest, speedPercent);
  return {
    distance: dist,
    slowestSpeed: slowest,
    travelMs,
    returnMs: travelMs,
    fuelMilli: fuelCostMilli(shipList, slowest, dist, speedPercent),
    cargoCapacityMilli: cargoCapacity(cat, ships) * 1000,
  };
}

export function findPlanetAt(world: World, coord: FleetTarget['coord']): Planet | undefined {
  return world.planets.find(
    (planet) =>
      !planet.isMoon &&
      planet.coord.galaxy === coord.galaxy &&
      planet.coord.system === coord.system &&
      planet.coord.position === coord.position,
  );
}

export function cargoCapacity(cat: Catalog, ships: Partial<Record<ShipId, number>>): number {
  let capacity = 0;
  for (const [id, count] of Object.entries(ships) as [ShipId, number][]) {
    if (count === undefined || count <= 0) continue;
    capacity += cat.ships[id].cargo * count;
  }
  return capacity;
}

export function fleetCargo(cat: Catalog, fleet: Fleet): number {
  return cargoCapacity(cat, fleet.ships);
}

function assertCoordinate(
  coord: FleetTarget['coord'],
  maxSystem: number,
  allowExpedition = false,
): void {
  if (!Number.isInteger(coord.system) || coord.system < 1 || coord.system > maxSystem) {
    throw new Error(`coordonnée système invalide ${coord.system}`);
  }
  const maxPosition = allowExpedition ? 16 : 15;
  if (!Number.isInteger(coord.position) || coord.position < 1 || coord.position > maxPosition) {
    throw new Error(`coordonnée position invalide ${coord.position}`);
  }
  if (!Number.isInteger(coord.galaxy) || coord.galaxy < 1) {
    throw new Error(`coordonnée galaxie invalide ${coord.galaxy}`);
  }
}

/** Vrai si aucune planète n'occupe ces coordonnées. */
export function isFreeCoordinate(world: World, coord: FleetTarget['coord']): boolean {
  return findPlanetAt(world, coord) === undefined;
}

function normalizeShips(ships: Partial<Record<ShipId, number>>): ShipCounts {
  const result = zeroShips();
  for (const [id, value] of Object.entries(ships) as [ShipId, number][]) {
    result[id] = value > 0 ? value : 0;
  }
  return result;
}

function countDestroyed(before: Record<string, number>, after: Record<string, number>): number {
  let lost = 0;
  for (const id of Object.keys(before)) {
    lost += Math.max(0, (before[id] ?? 0) - (after[id] ?? 0));
  }
  return lost;
}

function lossShips(before: ShipCounts, after: ShipCounts): ShipCounts {
  const losses = zeroShips();
  for (const id of Object.keys(before) as ShipId[]) {
    losses[id] = Math.max(0, before[id] - after[id]);
  }
  return losses;
}

function nonZeroCounts(counts: Record<string, number>): Partial<Record<string, number>> {
  const result: Partial<Record<string, number>> = {};
  for (const [id, count] of Object.entries(counts)) {
    if (count > 0) result[id] = count;
  }
  return result;
}

function lossDefenses(before: Planet['defenses'], after: Planet['defenses']): Planet['defenses'] {
  const losses = zeroDefenses();
  for (const id of Object.keys(before) as (keyof Planet['defenses'])[]) {
    losses[id] = Math.max(0, before[id] - after[id]);
  }
  return losses;
}

export function findDebrisField(
  world: World,
  coord: FleetTarget['coord'],
): DebrisField | undefined {
  return world.debrisFields.find(
    (field) =>
      field.galaxy === coord.galaxy &&
      field.system === coord.system &&
      field.position === coord.position,
  );
}

export function debrisValue(field: DebrisField): number {
  return field.metal + field.crystal;
}

/** Ajoute (ou crée) un champ de débris à une coordonnée, en unités. */
export function addDebris(
  world: World,
  coord: FleetTarget['coord'],
  metal: number,
  crystal: number,
): void {
  if (metal <= 0 && crystal <= 0) return;
  const existing = findDebrisField(world, coord);
  if (existing !== undefined) {
    existing.metal += Math.max(0, metal);
    existing.crystal += Math.max(0, crystal);
    return;
  }
  world.debrisFields.push({
    galaxy: coord.galaxy,
    system: coord.system,
    position: coord.position,
    metal: Math.max(0, metal),
    crystal: Math.max(0, crystal),
  });
}

/** Crédite des ressources sur une planète, en clampant au stockage. */
function creditToPlanet(
  cat: Catalog,
  planet: Planet,
  resources: ResourcesMilli,
): ResourcesMilli {
  const caps = planetCapacity(cat, planet);
  const credited = {
    metal: Math.max(0, Math.min(caps.metal - planet.resources.metal, resources.metal)),
    crystal: Math.max(0, Math.min(caps.crystal - planet.resources.crystal, resources.crystal)),
    deuterium: Math.max(
      0,
      Math.min(caps.deuterium - planet.resources.deuterium, resources.deuterium),
    ),
  };
  planet.resources.metal += credited.metal;
  planet.resources.crystal += credited.crystal;
  planet.resources.deuterium += credited.deuterium;
  planet.overflowLost.metal += resources.metal - credited.metal;
  planet.overflowLost.crystal += resources.crystal - credited.crystal;
  planet.overflowLost.deuterium += resources.deuterium - credited.deuterium;
  return credited;
}

const MISSION_TITLES: Record<MissionReportKind, string> = {
  attack: 'Attaque',
  transport: 'Transport',
  colonize: 'Colonisation',
  espionage: 'Espionnage',
  station: 'Stationnement',
  recycle: 'Recyclage',
  expedition: 'Expédition',
  recall: 'Rappel de flotte',
};

export function missionTitle(mission: MissionReportKind): string {
  return MISSION_TITLES[mission];
}

/** Ajoute un rapport borné (500 derniers). */
export function recordMission(
  world: World,
  input: {
    empireId: number;
    fleetId: number;
    mission: MissionReportKind;
    originPlanetId: number;
    targetCoord: FleetTarget['coord'];
    outcome: MissionOutcome;
    text: string;
    resources?: ResourcesMilli;
    shipsLost?: Partial<Record<string, number>>;
    shipsGained?: Partial<Record<string, number>>;
    espionage?: MissionReport['espionage'];
    items?: MissionReport['items'];
    relics?: MissionReport['relics'];
    delayMultiplier?: MissionReport['delayMultiplier'];
    ambush?: MissionReport['ambush'];
  },
): MissionReport {
  const report: MissionReport = {
    id: nextReportId(world),
    at: world.nowMs,
    empireId: input.empireId,
    fleetId: input.fleetId,
    mission: input.mission,
    originPlanetId: input.originPlanetId,
    targetCoord: { ...input.targetCoord },
    outcome: input.outcome,
    title: MISSION_TITLES[input.mission],
    text: input.text,
    resources: input.resources ?? zeroResources(),
    shipsLost: input.shipsLost ?? {},
    shipsGained: input.shipsGained ?? {},
  };
  if (input.espionage !== undefined) report.espionage = input.espionage;
  world.missionReports.push(report);
  if (world.missionReports.length > 500) world.missionReports.splice(0, 500);
  return report;
}

export function launchFleet(
  world: World,
  cat: Catalog,
  empireId: number,
  originPlanetId: number,
  target: FleetTarget,
  mission: Mission,
  ships: Partial<Record<ShipId, number>>,
  cargo: ResourcesMilli = zeroResources(),
  speedPercent = 100,
  maxSystem = 250,
): Fleet {
  const origin = planetById(world, originPlanetId);
  if (origin.ownerId !== empireId) throw new Error('launchFleet: planète d’origine étrangère');
  const empire = world.empires[empireId];
  if (empire === undefined) throw new Error('launchFleet: empire inconnu');
  assertCoordinate(target.coord, maxSystem, mission === 'expedition');

  let count = 0;
  for (const [id, value] of Object.entries(ships) as [ShipId, number][]) {
    if (!Number.isInteger(value) || value < 0) {
      throw new Error(`launchFleet: effectif invalide ${id}=${value}`);
    }
    if (value > origin.ships[id]) {
      throw new Error(`launchFleet: ${value} ${id} absents de la planète`);
    }
    count += value;
  }
  if (count === 0) throw new Error('launchFleet: flotte vide');
  if (activeFleetCount(world, empireId) >= fleetSlots(empire)) {
    throw new Error('launchFleet: aucun slot de flotte libre');
  }
  for (const key of ['metal', 'crystal', 'deuterium'] as const) {
    const value = cargo[key];
    if (!Number.isInteger(value) || value < 0) {
      throw new Error(`launchFleet: cargaison invalide ${key}=${value}`);
    }
  }
  if (mission !== 'transport' && (cargo.metal > 0 || cargo.crystal > 0 || cargo.deuterium > 0)) {
    throw new Error('launchFleet: cargaison uniquement pour un transport');
  }

  const targetPlanet =
    target.planetId === null ? undefined : planetById(world, target.planetId);

  if (mission === 'colonize') {
    if ((ships.colonyShip ?? 0) < 1) throw new Error('launchFleet: vaisseau colon requis');
    if (target.planetId !== null) throw new Error('launchFleet: cible de colonisation occupée');
    if (!isFreeCoordinate(world, target.coord)) {
      throw new Error('launchFleet: coordonnée déjà habitée');
    }
    const required = astrophysicsForPosition(target.coord.position);
    if (empire.research.astrophysics < required) {
      throw new Error(`launchFleet: astrophysique ${required} requise pour la position ${target.coord.position}`);
    }
    if (!canColonize(world, empire)) throw new Error('launchFleet: limite de colonies atteinte');
  } else if (mission === 'expedition') {
    if (target.planetId !== null) throw new Error('launchFleet: expédition sans planète cible');
    if (target.coord.position !== 16) {
      throw new Error('launchFleet: expédition vers la position 16 uniquement');
    }
  } else if (mission === 'recycle') {
    if ((ships.recycler ?? 0) < 1) throw new Error('launchFleet: recycleur requis');
    if (target.coord.position === 16) {
      throw new Error('launchFleet: aucun champ de débris à la position 16');
    }
    const field = findDebrisField(world, target.coord);
    if (field === undefined || debrisValue(field) <= 0) {
      throw new Error('launchFleet: aucun champ de débris à cette coordonnée');
    }
  } else if (mission === 'station') {
    if (targetPlanet === undefined) throw new Error('launchFleet: cible sans planète');
    if (targetPlanet.ownerId !== empireId) {
      const relation = empire.relations[String(targetPlanet.ownerId)];
      if (relation?.state !== 'alliance') {
        throw new Error('launchFleet: stationnement réservé à une planète alliée ou à la sienne');
      }
    }
  } else if (mission === 'espionage') {
    if (targetPlanet === undefined) throw new Error('launchFleet: cible sans planète');
    if (targetPlanet.ownerId === empireId) {
      throw new Error('launchFleet: espionnage de sa propre planète');
    }
    if ((ships.espionageProbe ?? 0) < 1) throw new Error('launchFleet: sonde requise');
  } else {
    if (targetPlanet === undefined) throw new Error('launchFleet: cible sans planète');
    if (mission === 'attack' && targetPlanet.ownerId === empireId) {
      throw new Error('launchFleet: attaque de sa propre planète');
    }
  }

  const slowest = fleetSlowestSpeed(cat, ships, empire.research);
  if (slowest <= 0) throw new Error('launchFleet: vitesse nulle');
  const preview = previewFlight(cat, empire.research, origin.coord, target.coord, ships, speedPercent);
  const travelMs = preview.travelMs;

  accruePlanetWithRetention(world, cat, origin, empire.research, world.nowMs);
  const decree = activeDecree(retentionOf(world), world.nowMs);
  const fuel =
    decree === 'fuel' && empireId === world.humanEmpireId
      ? Math.max(1, Math.floor((preview.fuelMilli * 80) / 100))
      : preview.fuelMilli;
  if (origin.resources.deuterium < fuel) throw new Error('launchFleet: carburant insuffisant');

  if (mission === 'transport') {
    const capacity = preview.cargoCapacityMilli;
    const total = cargo.metal + cargo.crystal + cargo.deuterium;
    if (total > capacity) throw new Error('launchFleet: cargaison au-delà de la soute');
    if (
      cargo.metal > origin.resources.metal ||
      cargo.crystal > origin.resources.crystal ||
      cargo.deuterium > origin.resources.deuterium
    ) {
      throw new Error('launchFleet: cargaison indisponible sur la planète');
    }
    subtractResources(origin.resources, cargo);
  }

  subtractResources(origin.resources, { metal: 0, crystal: 0, deuterium: fuel });

  const remaining = { ...origin.ships };
  for (const [id, value] of Object.entries(ships) as [ShipId, number][]) {
    remaining[id] -= value;
  }
  origin.ships = remaining;
  empire.lastFleetAt = world.nowMs;
  if (mission === 'transport') empire.lastTransportAt = world.nowMs;

  const fleet: Fleet = {
    id: nextId(world),
    ownerId: empireId,
    originPlanetId: origin.id,
    targetPlanetId: target.planetId,
    targetCoord: { ...target.coord },
    mission,
    ships: normalizeShips(ships),
    cargo: { ...cargo },
    departAt: world.nowMs,
    arriveAt: world.nowMs + travelMs,
    returnAt: null,
    status: 'outbound',
    fuelMilli: fuel,
    speedPercent,
    slowestSpeed: slowest,
    combatId: null,
    fuelRefunded: false,
    stationedAt: null,
  };
  world.fleets.push(fleet);
  schedule(world, { kind: 'fleetArrive', fleetId: fleet.id }, fleet.arriveAt);
  return fleet;
}

function lootPlanet(target: Planet, capacityMilli: number): ResourcesMilli {
  const loot = zeroResources();
  let remaining = capacityMilli;
  const take = (available: number, share: number): number => Math.min(available, share);

  const metal = take(Math.floor(target.resources.metal / 2), Math.floor(remaining / 3));
  loot.metal = metal;
  remaining -= metal;

  const crystal = take(Math.floor(target.resources.crystal / 2), Math.floor(remaining / 2));
  loot.crystal = crystal;
  remaining -= crystal;

  const deut = take(Math.floor(target.resources.deuterium / 2), remaining);
  loot.deuterium = deut;
  remaining -= deut;

  if (remaining > 0) {
    const extraMetal = take(Math.floor(target.resources.metal / 2) - loot.metal, remaining);
    loot.metal += extraMetal;
    remaining -= extraMetal;
  }
  if (remaining > 0) {
    const extraCrystal = take(Math.floor(target.resources.crystal / 2) - loot.crystal, remaining);
    loot.crystal += extraCrystal;
  }

  target.resources.metal -= loot.metal;
  target.resources.crystal -= loot.crystal;
  target.resources.deuterium -= loot.deuterium;
  return loot;
}

function startReturn(world: World, cat: Catalog, fleet: Fleet): void {
  const empire = world.empires[fleet.ownerId];
  if (empire === undefined) throw new Error('startReturn: empire inconnu');
  if (totalShips(fleet.ships) === 0) {
    world.fleets = world.fleets.filter((item) => item.id !== fleet.id);
    return;
  }
  const origin = planetById(world, fleet.originPlanetId);
  const slowest = fleet.slowestSpeed > 0 ? fleet.slowestSpeed : fleetSlowestSpeed(cat, fleet.ships, empire.research);
  const travelMs = flightTimeMs(distance(origin.coord, fleet.targetCoord), slowest, fleet.speedPercent);
  fleet.status = 'returning';
  const returnAt = world.nowMs + travelMs;
  fleet.returnAt = returnAt;
  schedule(world, { kind: 'fleetReturn', fleetId: fleet.id }, returnAt);
}

/**
 * Rappel d'une flotte. En vol, le carburant de la portion non parcourue est
 * remboursé une seule fois ; stationnée, la flotte revient sans nouveau
 * carburant. Le slot n'est libéré qu'à l'arrivée du retour.
 */
export function recallFleet(
  world: World,
  cat: Catalog,
  empireId: number,
  fleetId: number,
): { feesRefunded: ResourcesMilli; returnAt: GameMs } {
  const fleet = findFleet(world, fleetId);
  if (fleet === undefined) throw new Error('recallFleet: flotte inconnue');
  if (fleet.ownerId !== empireId) throw new Error('recallFleet: flotte étrangère');
  if (fleet.status === 'returning') throw new Error('recallFleet: flotte déjà en retour');
  const empire = world.empires[fleet.ownerId];
  if (empire === undefined) throw new Error('recallFleet: empire inconnu');
  const origin = planetById(world, fleet.originPlanetId);
  const refund = zeroResources();

  if (fleet.status === 'stationed') {
    const travelMs = flightTimeMs(
      distance(origin.coord, fleet.targetCoord),
      fleet.slowestSpeed > 0
        ? fleet.slowestSpeed
        : fleetSlowestSpeed(cat, fleet.ships, empire.research),
      fleet.speedPercent,
    );
    fleet.status = 'returning';
    fleet.stationedAt = null;
    fleet.returnAt = world.nowMs + travelMs;
    schedule(world, { kind: 'fleetReturn', fleetId: fleet.id }, fleet.returnAt);
    recordMission(world, {
      empireId,
      fleetId: fleet.id,
      mission: 'recall',
      originPlanetId: fleet.originPlanetId,
      targetCoord: fleet.targetCoord,
      outcome: 'success',
      text: `Flotte stationnée rappelée vers ${coordLabel(origin.coord)}.`,
    });
    return { feesRefunded: refund, returnAt: fleet.returnAt };
  }

  const total = fleet.arriveAt - fleet.departAt;
  const elapsed = world.nowMs - fleet.departAt;
  if (elapsed < 0 || elapsed >= total) throw new Error('recallFleet: flotte déjà arrivée');
  if (!fleet.fuelRefunded) {
    const refundMilli = Math.floor((fleet.fuelMilli * (total - elapsed)) / total);
    refund.deuterium = refundMilli;
    if (refundMilli > 0) {
      accruePlanetWithRetention(world, cat, origin, empire.research, world.nowMs);
      creditToPlanet(cat, origin, refund);
    }
    fleet.fuelRefunded = true;
  }
  const returnMs = elapsed;
  fleet.status = 'returning';
  fleet.returnAt = world.nowMs + returnMs;
  schedule(world, { kind: 'fleetReturn', fleetId: fleet.id }, fleet.returnAt);
  recordMission(world, {
    empireId,
    fleetId: fleet.id,
    mission: 'recall',
    originPlanetId: fleet.originPlanetId,
    targetCoord: fleet.targetCoord,
    outcome: 'success',
    resources: refund,
    text:
      `Flotte rappelée à ${Math.floor((elapsed * 100) / total)} % du trajet ; ` +
      `${Math.floor(refundMilliLabel(refund))} deutérium remboursés.`,
  });
  return { feesRefunded: refund, returnAt: fleet.returnAt };
}

function refundMilliLabel(resources: ResourcesMilli): number {
  return Math.floor(resources.deuterium / 1000);
}

function handleExpeditionArrival(
  world: World,
  cat: Catalog,
  fleet: Fleet,
  empire: World['empires'][number],
): void {
  const result = resolveExpedition(cat, world, fleet, empire);
  if (result.resources !== undefined) {
    fleet.cargo = {
      metal: fleet.cargo.metal + result.resources.metal,
      crystal: fleet.cargo.crystal + result.resources.crystal,
      deuterium: fleet.cargo.deuterium + result.resources.deuterium,
    };
  }
  const items = result.itemId === undefined ? undefined : [result.itemId];
  if (result.destroyed === true) {
    recordMission(world, {
      empireId: empire.id,
      fleetId: fleet.id,
      mission: 'expedition',
      originPlanetId: fleet.originPlanetId,
      targetCoord: fleet.targetCoord,
      outcome: 'failure',
      text: result.text,
      shipsLost: result.shipsLost ?? { ...fleet.ships },
      ...(result.ambush === undefined ? {} : { ambush: result.ambush }),
    });
    const index = world.fleets.findIndex((item) => item.id === fleet.id);
    if (index >= 0) world.fleets.splice(index, 1);
    log(world, world.nowMs, 'milestone', `${empire.name} perd une flotte en expédition.`, {
      empireId: empire.id,
    });
    return;
  }
  recordMission(world, {
    empireId: empire.id,
    fleetId: fleet.id,
    mission: 'expedition',
    originPlanetId: fleet.originPlanetId,
    targetCoord: fleet.targetCoord,
    outcome: result.kind === 'empty' ? 'nothing' : 'success',
    text: result.text,
    ...(result.resources === undefined ? {} : { resources: result.resources }),
    ...(result.shipsGained === undefined ? {} : { shipsGained: result.shipsGained }),
    ...(result.shipsLost === undefined ? {} : { shipsLost: result.shipsLost }),
    ...(items === undefined ? {} : { items }),
    ...(result.relics === undefined ? {} : { relics: result.relics }),
    ...(result.delayMultiplier === undefined ? {} : { delayMultiplier: result.delayMultiplier }),
    ...(result.ambush === undefined ? {} : { ambush: result.ambush }),
  });
  if (result.kind !== 'empty') {
    log(world, world.nowMs, 'milestone', `${empire.name} : ${result.text}`, {
      empireId: empire.id,
    });
  }
  startReturn(world, cat, fleet);
  if (result.delayMultiplier !== undefined && fleet.returnAt !== null) {
    const remaining = Math.max(0, fleet.returnAt - world.nowMs);
    fleet.returnAt = world.nowMs + Math.floor(remaining * result.delayMultiplier);
  }
}

function handleRecycleArrival(
  world: World,
  cat: Catalog,
  fleet: Fleet,
  empire: World['empires'][number],
): void {
  const field = findDebrisField(world, fleet.targetCoord);
  if (field === undefined || debrisValue(field) <= 0) {
    recordMission(world, {
      empireId: empire.id,
      fleetId: fleet.id,
      mission: 'recycle',
      originPlanetId: fleet.originPlanetId,
      targetCoord: fleet.targetCoord,
      outcome: 'nothing',
      text: `Recyclage en ${coordLabel(fleet.targetCoord)} : le champ de débris est vide.`,
    });
    startReturn(world, cat, fleet);
    return;
  }
  const capacity = cargoCapacity(cat, fleet.ships) * 1000;
  let remaining = capacity;
  const metal = Math.min(field.metal * 1000, remaining);
  remaining -= metal;
  const crystal = Math.min(field.crystal * 1000, remaining);
  field.metal -= Math.floor(metal / 1000);
  field.crystal -= Math.floor(crystal / 1000);
  if (debrisValue(field) <= 0) {
    world.debrisFields = world.debrisFields.filter((entry) => entry !== field);
  }
  fleet.cargo = { metal, crystal, deuterium: 0 };
  const harvested = metal + crystal;
  recordMission(world, {
    empireId: empire.id,
    fleetId: fleet.id,
    mission: 'recycle',
    originPlanetId: fleet.originPlanetId,
    targetCoord: fleet.targetCoord,
    outcome: harvested > 0 ? 'success' : 'nothing',
    resources: fleet.cargo,
    text:
      harvested > 0
        ? `Recyclage en ${coordLabel(fleet.targetCoord)} : cargaison de débris récupérée.`
        : `Recyclage en ${coordLabel(fleet.targetCoord)} : soute déjà pleine.`,
  });
  startReturn(world, cat, fleet);
}

function handleStationArrival(
  world: World,
  cat: Catalog,
  fleet: Fleet,
  empire: World['empires'][number],
  targetPlanet: Planet | undefined,
): void {
  if (targetPlanet === undefined) {
    recordMission(world, {
      empireId: empire.id,
      fleetId: fleet.id,
      mission: 'station',
      originPlanetId: fleet.originPlanetId,
      targetCoord: fleet.targetCoord,
      outcome: 'failure',
      text: 'Stationnement impossible : planète cible absente.',
    });
    startReturn(world, cat, fleet);
    return;
  }
  const own = targetPlanet.ownerId === empire.id;
  const allied = empire.relations[String(targetPlanet.ownerId)]?.state === 'alliance';
  if (!own && !allied) {
    recordMission(world, {
      empireId: empire.id,
      fleetId: fleet.id,
      mission: 'station',
      originPlanetId: fleet.originPlanetId,
      targetCoord: fleet.targetCoord,
      outcome: 'failure',
      text: `Stationnement refusé en ${coordLabel(fleet.targetCoord)} : planète non alliée.`,
    });
    startReturn(world, cat, fleet);
    return;
  }
  // Stationnement sur une planète du même empire : la flotte est intégrée à la
  // planète (vaisseaux + soute) et sort de world.fleets. Un stationnement à
  // domicile ne doit ni bloquer un emplacement ni rester en orbite.
  if (own) {
    accruePlanetWithRetention(world, cat, targetPlanet, empire.research, world.nowMs);
    const caps = planetCapacity(cat, targetPlanet);
    const delivered = {
      metal: Math.max(0, Math.min(caps.metal - targetPlanet.resources.metal, fleet.cargo.metal)),
      crystal: Math.max(
        0,
        Math.min(caps.crystal - targetPlanet.resources.crystal, fleet.cargo.crystal),
      ),
      deuterium: Math.max(
        0,
        Math.min(caps.deuterium - targetPlanet.resources.deuterium, fleet.cargo.deuterium),
      ),
    };
    targetPlanet.resources.metal += delivered.metal;
    targetPlanet.resources.crystal += delivered.crystal;
    targetPlanet.resources.deuterium += delivered.deuterium;
    for (const [unitId, count] of Object.entries(fleet.ships) as [ShipId, number | undefined][]) {
      if (count === undefined || count <= 0) continue;
      targetPlanet.ships[unitId] += count;
    }
    const index = world.fleets.findIndex((item) => item.id === fleet.id);
    if (index >= 0) world.fleets.splice(index, 1);
    recordMission(world, {
      empireId: empire.id,
      fleetId: fleet.id,
      mission: 'station',
      originPlanetId: fleet.originPlanetId,
      targetCoord: fleet.targetCoord,
      outcome: 'success',
      text: `Flotte intégrée à ${targetPlanet.name} (${coordLabel(fleet.targetCoord)}).`,
    });
    log(
      world,
      world.nowMs,
      'milestone',
      `${empire.name} intègre une flotte stationnée à ${coordLabel(fleet.targetCoord)}.`,
      { empireId: empire.id, planetId: targetPlanet.id },
    );
    return;
  }

  fleet.status = 'stationed';
  fleet.stationedAt = world.nowMs;
  fleet.returnAt = null;
  recordMission(world, {
    empireId: empire.id,
    fleetId: fleet.id,
    mission: 'station',
    originPlanetId: fleet.originPlanetId,
    targetCoord: fleet.targetCoord,
    outcome: 'success',
    text: `Flotte stationnée en ${coordLabel(fleet.targetCoord)}.`,
  });
  log(
    world,
    world.nowMs,
    'milestone',
    `${empire.name} stationne une flotte en ${coordLabel(fleet.targetCoord)}.`,
    { empireId: empire.id, planetId: targetPlanet.id },
  );
}

export function handleFleetArrival(world: World, cat: Catalog, fleet: Fleet): void {
  const empire = world.empires[fleet.ownerId];
  if (empire === undefined) throw new Error('handleFleetArrival: empire inconnu');
  const targetPlanet =
    fleet.targetPlanetId === null
      ? undefined
      : world.planets.find((planet) => planet.id === fleet.targetPlanetId);

  // Une flotte rappelée a encore son événement d'arrivée planifié : il ne doit
  // plus rien faire. Même règle pour une flotte déjà stationnée.
  if (fleet.status !== 'outbound') return;

  if (fleet.mission === 'expedition') {
    handleExpeditionArrival(world, cat, fleet, empire);
    return;
  }
  if (fleet.mission === 'recycle') {
    handleRecycleArrival(world, cat, fleet, empire);
    return;
  }
  if (fleet.mission === 'station') {
    handleStationArrival(world, cat, fleet, empire, targetPlanet);
    return;
  }

  if (fleet.mission === 'colonize') {
    if (fleet.targetPlanetId !== null || !isFreeCoordinate(world, fleet.targetCoord)) {
      log(world, world.nowMs, 'colony', 'Colonisation impossible : coordonnée occupée.', {
        empireId: empire.id,
      });
      recordMission(world, {
        empireId: empire.id,
        fleetId: fleet.id,
        mission: 'colonize',
        originPlanetId: fleet.originPlanetId,
        targetCoord: fleet.targetCoord,
        outcome: 'failure',
        text: 'Colonisation impossible : coordonnée déjà occupée.',
      });
      startReturn(world, cat, fleet);
      return;
    }
    const position = fleet.targetCoord.position;
    const required = astrophysicsForPosition(position);
    if (empire.research.astrophysics < required || !canColonize(world, empire)) {
      log(world, world.nowMs, 'colony', 'Colonisation refusée : astrophysique ou limite de colonies.', {
        empireId: empire.id,
      });
      recordMission(world, {
        empireId: empire.id,
        fleetId: fleet.id,
        mission: 'colonize',
        originPlanetId: fleet.originPlanetId,
        targetCoord: fleet.targetCoord,
        outcome: 'failure',
        text: 'Colonisation refusée : astrophysique ou limite de colonies.',
      });
      startReturn(world, cat, fleet);
      return;
    }
    const fields = cat.planetFieldsByPosition[position];
    const temp = cat.planetTempByPosition[position];
    if (fields === undefined || temp === undefined) throw new Error('colonize: position hors table');
    const rng = deriveRng(world.seed, 500 + empire.id, fleet.id);
    const maxTemp = nextRange(rng, temp.min, temp.max);
    const planet: Planet = {
      id: nextId(world),
      ownerId: empire.id,
      name: `${empire.name} — Colonie ${world.planets.filter((p) => p.ownerId === empire.id).length}`,
      coord: { ...fleet.targetCoord },
      isMoon: false,
      moonDiameter: null,
      fields: nextRange(rng, fields.min, fields.max),
      maxTemp,
      minTemp: maxTemp - 40,
      buildings: zeroBuildings(),
      defenses: zeroDefenses(),
      ships: zeroShips(),
      resources: zeroResources(),
      accrualRemainder: zeroResources(),
      overflowLost: zeroResources(),
      lastAccrualMs: world.nowMs,
      buildingQueue: [],
      shipyardQueue: [],
      colonizedAt: world.nowMs,
      jumpGateReadyAt: 0,
    };
    world.planets.push(planet);
    empire.stats.coloniesFounded += 1;
    world.stats.coloniesFounded += 1;
    fleet.ships.colonyShip -= 1;
    empire.lastColonyAt = world.nowMs;
    log(world, world.nowMs, 'colony', `${empire.name} fonde une colonie en ${coordLabel(planet.coord)}.`, {
      empireId: empire.id,
      planetId: planet.id,
    });
    milestone(
      world,
      `colony:${empire.id}`,
      world.nowMs,
      `Première colonie de ${empire.name}.`,
      empire.id,
    );
    recordMission(world, {
      empireId: empire.id,
      fleetId: fleet.id,
      mission: 'colonize',
      originPlanetId: fleet.originPlanetId,
      targetCoord: fleet.targetCoord,
      outcome: 'success',
      shipsLost: { colonyShip: 1 },
      text: `Colonie fondée en ${coordLabel(planet.coord)}.`,
    });
    startReturn(world, cat, fleet);
    return;
  }

  if (targetPlanet === undefined) {
    log(world, world.nowMs, 'combat', 'Cible disparue, flotte renvoyée.', { empireId: empire.id });
    startReturn(world, cat, fleet);
    return;
  }
  const targetOwner = world.empires[targetPlanet.ownerId];
  if (targetOwner === undefined) throw new Error('handleFleetArrival: propriétaire inconnu');

  if (fleet.mission === 'transport') {
    accruePlanetWithRetention(world, cat, targetPlanet, targetOwner.research, world.nowMs);
    const caps = planetCapacity(cat, targetPlanet);
    const delivered = {
      metal: Math.max(0, Math.min(caps.metal - targetPlanet.resources.metal, fleet.cargo.metal)),
      crystal: Math.max(
        0,
        Math.min(caps.crystal - targetPlanet.resources.crystal, fleet.cargo.crystal),
      ),
      deuterium: Math.max(
        0,
        Math.min(caps.deuterium - targetPlanet.resources.deuterium, fleet.cargo.deuterium),
      ),
    };
    targetPlanet.resources.metal += delivered.metal;
    targetPlanet.resources.crystal += delivered.crystal;
    targetPlanet.resources.deuterium += delivered.deuterium;
    targetPlanet.overflowLost.metal += fleet.cargo.metal - delivered.metal;
    targetPlanet.overflowLost.crystal += fleet.cargo.crystal - delivered.crystal;
    targetPlanet.overflowLost.deuterium += fleet.cargo.deuterium - delivered.deuterium;
    const deliveredTotal = delivered.metal + delivered.crystal + delivered.deuterium;
    recordMission(world, {
      empireId: empire.id,
      fleetId: fleet.id,
      mission: 'transport',
      originPlanetId: fleet.originPlanetId,
      targetCoord: fleet.targetCoord,
      outcome: deliveredTotal > 0 ? 'success' : 'nothing',
      resources: delivered,
      text:
        deliveredTotal > 0
          ? `Cargaison livrée en ${coordLabel(targetPlanet.coord)}.`
          : `Cargaison non livrée : stockage cible plein.`,
    });
    fleet.cargo = zeroResources();
    startReturn(world, cat, fleet);
    return;
  }

  if (fleet.mission === 'espionage') {
    accruePlanetWithRetention(world, cat, targetPlanet, targetOwner.research, world.nowMs);
    observePlanet(
      empire,
      targetPlanet,
      planetPowerMilli(cat, targetPlanet, targetOwner.research),
      totalResourceValue(targetPlanet.resources),
      world.nowMs,
    );
    log(
      world,
      world.nowMs,
      'raid',
      `Sonde de ${empire.name} en orbite de ${coordLabel(targetPlanet.coord)}.`,
      { empireId: empire.id, otherId: targetOwner.id, planetId: targetPlanet.id },
    );
    // B3/B15 : capture statique, datée et structurée, au moment exact du scan.
    // Aucune flotte en vol ni mouvement futur n'entre dans le rapport.
    const espionage = captureEspionage(targetPlanet, fleet.id, world.nowMs);
    recordMission(world, {
      empireId: empire.id,
      fleetId: fleet.id,
      mission: 'espionage',
      originPlanetId: fleet.originPlanetId,
      targetCoord: fleet.targetCoord,
      outcome: 'success',
      espionage,
      text:
        `Rapport d’espionnage de ${coordLabel(targetPlanet.coord)} : ` +
        `${sumShips(espionage.ships)} vaisseau(x), ${sumDefenses(espionage.defenses)} défense(s), ` +
        `ressources observées au moment du scan.`,
    });
    startReturn(world, cat, fleet);
    return;
  }

  if (isProtected(world, targetOwner.id, world.nowMs)) {
    recordMission(world, {
      empireId: empire.id,
      fleetId: fleet.id,
      mission: 'attack',
      originPlanetId: fleet.originPlanetId,
      targetCoord: fleet.targetCoord,
      outcome: 'failure',
      text: `Attaque annulée : ${targetOwner.name} est protégé par son pack de retour.`,
    });
    startReturn(world, cat, fleet);
    return;
  }

  // Attaque
  accruePlanetWithRetention(world, cat, targetPlanet, targetOwner.research, world.nowMs);
  const observedPower = planetPowerMilli(cat, targetPlanet, targetOwner.research);
  const observedResources = totalResourceValue(targetPlanet.resources);
  observePlanet(empire, targetPlanet, observedPower, observedResources, world.nowMs);
  const attackerPower = fleetPowerMilli(cat, fleet.ships, empire.research);
  addMemory(targetOwner, {
    at: world.nowMs,
    kind: 'attackedBy',
    otherId: empire.id,
    planetId: targetPlanet.id,
    magnitude: attackerPower,
  });
  const combatSeed = mix32(world.seed, 1_000, world.nextCombatId);
  const combatRng = { s: combatSeed };
  const combatId = world.nextCombatId;
  world.nextCombatId += 1;
  // Le journal détaillé n'est conservé que pour un combat du joueur : les
  // combats IA n'ont pas de visionneuse et ne doivent pas alourdir le monde.
  const keepJournal =
    world.humanEmpireId !== null &&
    (empire.id === world.humanEmpireId || targetOwner.id === world.humanEmpireId);
  const journal: CombatJournal | undefined = keepJournal ? createCombatJournal() : undefined;
  const trace = journal === undefined ? undefined : new CombatTrace();
  const result = resolveCombat(
    cat,
    { ships: fleet.ships, research: empire.research },
    { ships: targetPlanet.ships, defenses: targetPlanet.defenses, research: targetOwner.research },
    combatRng,
    journal === undefined ? undefined : { journal, trace },
  );

  const attackerBefore = { ...fleet.ships };
  const defenderShipsBefore = { ...targetPlanet.ships };
  const defenderDefensesBefore = { ...targetPlanet.defenses };

  fleet.ships = result.attackerSurvivors;
  targetPlanet.ships = result.defenderShipSurvivors;
  targetPlanet.defenses = result.defenderDefenseSurvivors;

  const attackerDestroyed = countDestroyed(attackerBefore, fleet.ships);
  const defenderShipsDestroyed = countDestroyed(defenderShipsBefore, targetPlanet.ships);
  const defenderDefensesDestroyed = countDestroyed(defenderDefensesBefore, targetPlanet.defenses);
  const attackerShipLosses = lossShips(attackerBefore, fleet.ships);
  const defenderShipLosses = lossShips(defenderShipsBefore, targetPlanet.ships);
  const defenderDefenseLosses = lossDefenses(defenderDefensesBefore, targetPlanet.defenses);

  empire.stats.shipsLost += attackerDestroyed;
  empire.stats.attacksLaunched += 1;
  targetOwner.stats.shipsLost += defenderShipsDestroyed;
  targetOwner.stats.defensesLost += defenderDefensesDestroyed;
  targetOwner.stats.raidsSurvived += 1;
  targetOwner.lastAttackedAt = world.nowMs;
  targetOwner.lastAttackerId = empire.id;

  const attackerRelation = empire.relations[String(targetOwner.id)];
  const defenderRelation = targetOwner.relations[String(empire.id)];
  const wasPeace =
    attackerRelation?.state === 'peace' || defenderRelation?.state === 'peace';
  if (attackerRelation !== undefined) {
    attackerRelation.grudge = Math.min(100, attackerRelation.grudge + 15);
    attackerRelation.score = Math.max(-100, attackerRelation.score - 20);
    if (attackerRelation.state !== 'war') attackerRelation.state = 'hostile';
  }
  if (defenderRelation !== undefined) {
    defenderRelation.grudge = Math.min(100, defenderRelation.grudge + 25);
    defenderRelation.score = Math.max(-100, defenderRelation.score - 25);
    if (defenderRelation.state !== 'war') defenderRelation.state = 'hostile';
  }
  if (wasPeace) {
    const now = world.nowMs;
    if (attackerRelation !== undefined) attackerRelation.lastBetrayalAt = now;
    if (defenderRelation !== undefined) defenderRelation.lastBetrayalAt = now;
    addMemory(targetOwner, {
      at: now,
      kind: 'betrayal',
      otherId: empire.id,
      planetId: targetPlanet.id,
      magnitude: 1,
    });
  }
  empire.lastCombatAt = world.nowMs;
  targetOwner.lastCombatAt = world.nowMs;

  // Appel aux armes : les alliés de la cible réagissent immédiatement.
  for (const ally of world.empires) {
    if (!ally.alive || ally.id === empire.id || ally.id === targetOwner.id) continue;
    if (targetOwner.relations[String(ally.id)]?.state !== 'alliance') continue;
    if (ally.relations[String(targetOwner.id)]?.state !== 'alliance') continue;
    const allyRelation = ally.relations[String(empire.id)];
    const attackerRelationToAlly = empire.relations[String(ally.id)];
    if (allyRelation === undefined || attackerRelationToAlly === undefined) continue;
    if (allyRelation.state === 'war' || attackerRelationToAlly.state === 'war') continue;
    if (ally.lastPower >= empire.lastPower * 0.5) {
      allyRelation.state = 'war';
      allyRelation.score = Math.max(-100, allyRelation.score - 40);
      allyRelation.lastChangeAt = world.nowMs;
      attackerRelationToAlly.state = 'war';
      attackerRelationToAlly.score = Math.max(-100, attackerRelationToAlly.score - 40);
      attackerRelationToAlly.lastChangeAt = world.nowMs;
      ally.stats.declaredWars += 1;
      world.stats.warsDeclared += 1;
      addMemory(ally, {
        at: world.nowMs,
        kind: 'war',
        otherId: empire.id,
        planetId: null,
        magnitude: allyRelation.grudge,
      });
      log(
        world,
        world.nowMs,
        'war',
        `${ally.name} déclare la guerre à ${empire.name} pour défendre ${targetOwner.name}.`,
        { empireId: ally.id, otherId: empire.id },
      );
    } else {
      const targetAllyRelation = targetOwner.relations[String(ally.id)];
      const allyTargetRelation = ally.relations[String(targetOwner.id)];
      if (targetAllyRelation === undefined || allyTargetRelation === undefined) continue;
      targetAllyRelation.state = 'neutral';
      allyTargetRelation.state = 'neutral';
      targetAllyRelation.lastBetrayalAt = world.nowMs;
      allyTargetRelation.lastBetrayalAt = world.nowMs;
      addMemory(targetOwner, {
        at: world.nowMs,
        kind: 'betrayal',
        otherId: ally.id,
        planetId: null,
        magnitude: 1,
      });
      log(
        world,
        world.nowMs,
        'alliance',
        `${ally.name} rompt son alliance avec ${targetOwner.name}, trop faible pour l’appel aux armes.`,
        { empireId: ally.id, otherId: targetOwner.id },
      );
    }
  }

  world.stats.combats += 1;
  world.stats.shipsDestroyed += attackerDestroyed + defenderShipsDestroyed;
  world.stats.debrisMetal += result.debris.metal;
  world.stats.debrisCrystal += result.debris.crystal;

  let loot = zeroResources();
  if (result.winner === 'attacker') {
    loot = lootPlanet(targetPlanet, cargoCapacity(cat, fleet.ships) * 1000);
    fleet.cargo = { ...loot };
    empire.stats.attacksWon += 1;
    /* Le butin n'est compté qu'au retour, après le clamp de stockage. */
    const amount = Math.floor((loot.metal + loot.crystal + loot.deuterium) / 1000);
    targetOwner.stats.resourcesLost += amount;
  } else if (result.winner === 'defender') {
    empire.stats.attacksLost += 1;
    milestone(
      world,
      `defense:${targetOwner.id}`,
      world.nowMs,
      `${targetOwner.name} repousse une attaque.`,
      targetOwner.id,
    );
  }

  if (targetOwner.id !== world.humanEmpireId) {
    observePlanet(
      empire,
      targetPlanet,
      planetPowerMilli(cat, targetPlanet, targetOwner.research),
      totalResourceValue(targetPlanet.resources),
      world.nowMs,
    );
  }
  addMemory(empire, {
    at: world.nowMs,
    kind: result.winner === 'attacker' ? 'raidWon' : 'raidLost',
    otherId: targetOwner.id,
    planetId: targetPlanet.id,
    magnitude: attackerDestroyed,
  });
  addMemory(targetOwner, {
    at: world.nowMs,
    kind: result.winner === 'attacker' ? 'raidLost' : 'raidWon',
    otherId: empire.id,
    planetId: targetPlanet.id,
    magnitude: defenderShipsDestroyed,
  });

  const record: CombatRecord = {
    id: combatId,
    at: world.nowMs,
    seed: combatSeed,
    attackerId: empire.id,
    defenderId: targetOwner.id,
    planetId: targetPlanet.id,
    winner: result.winner,
    rounds: result.rounds,
    attackerShipsBefore: { ...attackerBefore },
    defenderShipsBefore: { ...defenderShipsBefore },
    defenderDefensesBefore: { ...defenderDefensesBefore },
    attackerResearch: { ...empire.research },
    defenderResearch: { ...targetOwner.research },
    attackerShipLosses,
    defenderShipLosses,
    defenderDefenseLosses,
    debris: { ...result.debris },
    loot: { ...loot },
    lootCredited: zeroResources(),
  };
  world.combats.push(record);
  if (world.combats.length > 2_000) world.combats.splice(0, 500);
  if (journal !== undefined) {
    world.combatJournals.push({ combatId, at: world.nowMs, journal });
    if (world.combatJournals.length > 20) world.combatJournals.splice(0, world.combatJournals.length - 20);
  }
  fleet.combatId = combatId;

  addDebris(world, targetPlanet.coord, result.debris.metal, result.debris.crystal);
  const createdMoon = maybeCreateMoon(world, targetPlanet, result.debris.metal, result.debris.crystal, combatId);
  if (journal !== undefined && trace !== undefined && trace.shots.length > 0) {
    // Rejeu 3D borné : uniquement pour les combats journalisés du joueur
    // (20 derniers). Slots exacts collectés dans la boucle, sans hasard.
    record.replayLog = traceToReplayLog(record, trace, {
      attackerName: empire.name,
      defenderName: targetOwner.name,
      location: {
        galaxy: targetPlanet.coord.galaxy,
        system: targetPlanet.coord.system,
        position: targetPlanet.coord.position,
        planetName: targetPlanet.name,
        planetArchetype: archetypeForPlanet(targetPlanet.id),
      },
      moonCreated: createdMoon !== null,
    });
  }
  if (targetPlanet.isMoon && result.winner === 'attacker') {
    const deathstars = fleet.ships.deathstar;
    if (deathstars > 0) {
      const destruction = maybeDestroyMoon(world, targetPlanet, deathstars, combatId);
      if (destruction.destroyed) {
        const parent = parentPlanetOf(world, targetPlanet);
        record.planetId = destruction.parentPlanetId ?? parent?.id ?? record.planetId;
      }
    }
  }
  const lootTotal = loot.metal + loot.crystal + loot.deuterium;
  recordMission(world, {
    empireId: empire.id,
    fleetId: fleet.id,
    mission: 'attack',
    originPlanetId: fleet.originPlanetId,
    targetCoord: fleet.targetCoord,
    outcome: result.winner === 'attacker' ? 'success' : 'failure',
    resources: loot,
    shipsLost: nonZeroCounts(attackerShipLosses),
    text:
      `Combat en ${coordLabel(targetPlanet.coord)} contre ${targetOwner.name} : ` +
      `${result.winner}, ${result.rounds} rounds, ` +
      `butin ${Math.floor(lootTotal / 1000)}.`,
  });
  log(
    world,
    world.nowMs,
    'combat',
    `${empire.name} attaque ${coordLabel(targetPlanet.coord)} (${targetOwner.name}) : ` +
      `${result.winner}, ${result.rounds} rounds, ` +
      `vaisseaux perdus ${attackerDestroyed}/${defenderShipsDestroyed}, ` +
      `défenses détruites ${defenderDefensesDestroyed}, ` +
      `butin ${Math.floor((loot.metal + loot.crystal + loot.deuterium) / 1000)}.`,
    { empireId: empire.id, otherId: targetOwner.id, planetId: record.planetId },
  );

  startReturn(world, cat, fleet);
}

export function handleFleetReturn(world: World, cat: Catalog, fleet: Fleet): void {
  const origin = planetById(world, fleet.originPlanetId);
  const empire = world.empires[fleet.ownerId];
  if (empire === undefined) throw new Error('handleFleetReturn: empire inconnu');
  accruePlanetWithRetention(world, cat, origin, empire.research, world.nowMs);
  const caps = planetCapacity(cat, origin);
  for (const id of Object.keys(fleet.ships) as ShipId[]) {
    origin.ships[id] += fleet.ships[id];
  }
  const credited = {
    metal: Math.max(0, Math.min(caps.metal - origin.resources.metal, fleet.cargo.metal)),
    crystal: Math.max(0, Math.min(caps.crystal - origin.resources.crystal, fleet.cargo.crystal)),
    deuterium: Math.max(
      0,
      Math.min(caps.deuterium - origin.resources.deuterium, fleet.cargo.deuterium),
    ),
  };
  origin.resources.metal += credited.metal;
  origin.resources.crystal += credited.crystal;
  origin.resources.deuterium += credited.deuterium;
  origin.overflowLost.metal += fleet.cargo.metal - credited.metal;
  origin.overflowLost.crystal += fleet.cargo.crystal - credited.crystal;
  origin.overflowLost.deuterium += fleet.cargo.deuterium - credited.deuterium;

  const amount = Math.floor((credited.metal + credited.crystal + credited.deuterium) / 1000);
  if (amount > 0) {
    empire.stats.resourcesLooted += amount;
    world.stats.resourcesLooted += amount;
    log(
      world,
      world.nowMs,
      'raid',
      `Retour de flotte de ${empire.name} : ${amount} ressources créditées.`,
      { empireId: empire.id, planetId: origin.id },
    );
  }
  if (fleet.combatId !== null) {
    const record = world.combats.find((entry) => entry.id === fleet.combatId);
    if (record !== undefined) record.lootCredited = credited;
  }
  world.fleets = world.fleets.filter((item) => item.id !== fleet.id);
}

export function coordLabel(coord: { galaxy: number; system: number; position: number }): string {
  return `${coord.galaxy}:${coord.system}:${coord.position}`;
}

/** Rejoue un combat enregistré : mêmes entrées, même graine, même résultat. */
export function replayCombatRecord(
  cat: Catalog,
  record: CombatRecord,
): ReturnType<typeof resolveCombat> {
  return resolveCombat(
    cat,
    { ships: record.attackerShipsBefore, research: record.attackerResearch },
    {
      ships: record.defenderShipsBefore,
      defenses: record.defenderDefensesBefore,
      research: record.defenderResearch,
    },
    { s: record.seed },
  );
}

/** Énergie courante d'une planète, pour les rapports. */
export function planetEnergy(
  cat: Catalog,
  planet: Planet,
  research: ResearchLevels,
): { produced: number; consumed: number } {
  const economy = computePlanetEconomy(cat, planet, research);
  return { produced: economy.energyProduced, consumed: economy.energyConsumed };
}
