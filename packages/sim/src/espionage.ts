import { DEFENSE_IDS, SHIP_IDS, type DefenseId, type ShipId } from '@ogame/data';
import type {
  Coord,
  Empire,
  EspionageDetail,
  GameMs,
  MissionReport,
  Planet,
  ResourcesMilli,
  World,
} from './types.ts';

/**
 * Brouillard joueur (B15) et espionnage détaillé (B3).
 *
 * L'observation du joueur est dérivée **uniquement** de ses propres rapports
 * d'espionnage. Elle ne lit jamais `empire.intel` (l'estimation des IA) et ne
 * modifie pas le monde : c'est une projection en lecture seule, qui ne change
 * donc pas le hash de simulation.
 */

function nonZeroShips(planet: Planet): Partial<Record<ShipId, number>> {
  const ships: Partial<Record<ShipId, number>> = {};
  for (const id of SHIP_IDS) {
    const count = planet.ships[id];
    if (count > 0) ships[id] = count;
  }
  return ships;
}

function nonZeroDefenses(planet: Planet): Partial<Record<DefenseId, number>> {
  const defenses: Partial<Record<DefenseId, number>> = {};
  for (const id of DEFENSE_IDS) {
    const count = planet.defenses[id];
    if (count > 0) defenses[id] = count;
  }
  return defenses;
}

function copyResources(resources: ResourcesMilli): ResourcesMilli {
  return {
    metal: resources.metal,
    crystal: resources.crystal,
    deuterium: resources.deuterium,
  };
}

/** Capture statique au moment du scan : aucune flotte en vol, aucune prédiction. */
export function captureEspionage(
  planet: Planet,
  fleetId: number,
  observedAt: GameMs,
): EspionageDetail {
  return {
    planetId: planet.id,
    ownerId: planet.ownerId,
    coord: { ...planet.coord },
    observedAt,
    source: 'espionage',
    fleetId,
    ships: nonZeroShips(planet),
    defenses: nonZeroDefenses(planet),
    resources: copyResources(planet.resources),
  };
}

export interface PlayerObservation {
  detail: EspionageDetail;
  /** Âge de l'observation, en ms de jeu. Toujours >= 0. */
  ageMs: GameMs;
  reportId: number;
}

function isEspionageReport(report: MissionReport): report is MissionReport & {
  espionage: EspionageDetail;
} {
  return report.mission === 'espionage' && report.espionage !== undefined;
}

/**
 * Dernière observation du joueur sur une planète. `null` = jamais observée :
 * aucune flotte, défense ni ressource ne doit être affichée.
 */
export function playerObservationForPlanet(
  world: World,
  playerEmpireId: number,
  planetId: number,
  nowMs: GameMs = world.nowMs,
): PlayerObservation | null {
  let best: (MissionReport & { espionage: EspionageDetail }) | undefined;
  for (const report of world.missionReports) {
    if (report.empireId !== playerEmpireId) continue;
    if (!isEspionageReport(report)) continue;
    if (report.espionage.planetId !== planetId) continue;
    if (
      best === undefined ||
      report.at > best.at ||
      (report.at === best.at && report.id > best.id)
    ) {
      best = report;
    }
  }
  if (best === undefined) return null;
  return {
    detail: best.espionage,
    ageMs: Math.max(0, nowMs - best.espionage.observedAt),
    reportId: best.id,
  };
}

/** Variante par coordonnée, pour les écrans qui n'ont pas encore l'id. */
export function playerObservationForCoord(
  world: World,
  playerEmpireId: number,
  coord: Coord,
  nowMs: GameMs = world.nowMs,
): PlayerObservation | null {
  let best: (MissionReport & { espionage: EspionageDetail }) | undefined;
  for (const report of world.missionReports) {
    if (report.empireId !== playerEmpireId) continue;
    if (!isEspionageReport(report)) continue;
    const observed = report.espionage.coord;
    if (
      observed.galaxy !== coord.galaxy ||
      observed.system !== coord.system ||
      observed.position !== coord.position
    ) {
      continue;
    }
    if (
      best === undefined ||
      report.at > best.at ||
      (report.at === best.at && report.id > best.id)
    ) {
      best = report;
    }
  }
  if (best === undefined) return null;
  return {
    detail: best.espionage,
    ageMs: Math.max(0, nowMs - best.espionage.observedAt),
    reportId: best.id,
  };
}

export function sumShips(ships: Partial<Record<ShipId, number>>): number {
  let total = 0;
  for (const id of SHIP_IDS) total += ships[id] ?? 0;
  return total;
}

export function sumDefenses(defenses: Partial<Record<DefenseId, number>>): number {
  let total = 0;
  for (const id of DEFENSE_IDS) total += defenses[id] ?? 0;
  return total;
}

/** Source lisible, sans exposer d'identifiant interne brut à l'écran. */
export function espionageSourceLabel(source: EspionageDetail['source']): string {
  return source === 'espionage' ? 'Sonde d’espionnage' : source;
}

/** Utilitaire de test/UI : vrai si le joueur a déjà observé cette planète. */
export function hasObservedPlanet(world: World, playerEmpireId: number, planetId: number): boolean {
  return playerObservationForPlanet(world, playerEmpireId, planetId) !== null;
}

/** Garde le type `Empire` importé pour les appelants qui projettent l'UI. */
export type ObservationEmpire = Empire;
