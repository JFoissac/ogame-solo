import type { Catalog, ShipId } from '@ogame/data';
import { fleetSlowestSpeed, shipEffectiveStats } from '../formulas.ts';
import { distance, flightTimeMs, fuelCostMilli } from '../math.ts';
import { zeroShips } from '../state.ts';
import type { Fleet, Mission, Planet, ResearchLevels, ShipCounts, World } from '../types.ts';

/**
 * Coordonnées, aperçu de vol et soutes. Extrait du god file `flight.ts`.
 */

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
  fleetSpeedPct = 100,
  cargoBonusPct = 0,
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
  if (slowest <= 0) {
    throw new Error('Flotte immobilisée : satellites solaires et crawlers ne peuvent pas partir.');
  }
  const dist = distance(origin, target);
  const shipList: { count: number; fuel: number; speed: number }[] = [];
  for (const [id, value] of Object.entries(ships) as [ShipId, number][]) {
    if (value <= 0) continue;
    const stats = shipEffectiveStats(cat, id, research);
    shipList.push({ count: value, fuel: stats.fuel, speed: stats.speed });
  }
  const travelMs = flightTimeMs(dist, slowest, speedPercent, 1, fleetSpeedPct);
  return {
    distance: dist,
    slowestSpeed: slowest,
    travelMs,
    returnMs: travelMs,
    fuelMilli: fuelCostMilli(shipList, slowest, dist, speedPercent),
    cargoCapacityMilli: cargoCapacity(cat, ships, cargoBonusPct) * 1000,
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

export function cargoCapacity(
  cat: Catalog,
  ships: Partial<Record<ShipId, number>>,
  cargoBonusPct = 0,
): number {
  let capacity = 0;
  for (const [id, count] of Object.entries(ships) as [ShipId, number][]) {
    if (count === undefined || count <= 0) continue;
    capacity += cat.ships[id].cargo * count;
  }
  return cargoBonusPct > 0 ? Math.floor((capacity * (100 + cargoBonusPct)) / 100) : capacity;
}

export function fleetCargo(cat: Catalog, fleet: Fleet, cargoBonusPct = 0): number {
  return cargoCapacity(cat, fleet.ships, cargoBonusPct);
}

export function assertCoordinate(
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
  const planet = findPlanetAt(world, coord);
  return planet === undefined || planet.ruined === true;
}

export function normalizeShips(ships: Partial<Record<ShipId, number>>): ShipCounts {
  const result = zeroShips();
  for (const [id, value] of Object.entries(ships) as [ShipId, number][]) {
    result[id] = value > 0 ? value : 0;
  }
  return result;
}

export function coordLabel(coord: { galaxy: number; system: number; position: number }): string {
  return `${coord.galaxy}:${coord.system}:${coord.position}`;
}
