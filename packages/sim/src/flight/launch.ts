import type { Catalog, ShipId } from '@ogame/data';
import { subtractResources, zeroResources } from '../economy.ts';
import { schedule } from '../events.ts';
import { astrophysicsForPosition, fleetSlowestSpeed } from '../formulas.ts';
import { cargoBonusPctOf } from '../modules.ts';
import { activeDecree, accruePlanetWithRetention, retentionOf } from '../retention.ts';
import { activeFleetCount, canColonize, fleetSlots } from '../rules.ts';
import { nextId, planetById } from '../state.ts';
import type { Fleet, Mission, ResourcesMilli, World } from '../types.ts';
import { debrisValue, findDebrisField } from './debris.ts';
import {
  assertCoordinate,
  isFreeCoordinate,
  normalizeShips,
  previewFlight,
  type FleetTarget,
} from './navigation.ts';

/** Départ d'une flotte, avec toutes les gardes de mission. Extrait de `flight.ts`. */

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

  if (targetPlanet?.ruined === true) {
    throw new Error('launchFleet: planète libre, elle se colonise au lieu de s’attaquer');
  }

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
  if (slowest <= 0) {
    throw new Error('Flotte immobilisée : satellites solaires et crawlers ne peuvent pas partir.');
  }
  const preview = previewFlight(
    cat,
    empire.research,
    origin.coord,
    target.coord,
    ships,
    speedPercent,
    world.tuning.fleetSpeedPct,
    cargoBonusPctOf(empire),
  );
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
