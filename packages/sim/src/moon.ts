import type { Catalog, ShipId } from '@ogame/data';
import { SHIP_IDS } from '@ogame/data';
import { subtractResources } from './economy.ts';
import { log } from './journal.ts';
import { isqrt, roundHalfUp } from './math.ts';
import { accruePlanetWithRetention } from './retention.ts';
import { deriveRng, nextRange, nextU32 } from './rng.ts';
import {
  nextId,
  nextReportId,
  planetById,
  zeroBuildings,
  zeroDefenses,
  zeroMilli,
  zeroShips,
} from './state.ts';
import type {
  Coord,
  GameMs,
  PhalanxFleetEntry,
  PhalanxReport,
  Planet,
  ShipCounts,
  World,
} from './types.ts';

const U32_SCALE = 4_294_967_296;
/** Coût d'un scan phalange, 5 000 deutérium (MECANIQUES §9.3). */
export const PHALANX_SCAN_DEUT_MILLI = 5_000_000;
/** Recharge de la porte spatiale : 1 h (MECANIQUES §9.3). */
export const JUMP_GATE_COOLDOWN_MS = 3_600_000;
/** Nombre de scans phalange conservés. */
const MAX_PHALANX_REPORTS = 50;

/** Chance de lune, en pourcentage : min(débris / 100 000, 20). */
export function moonChancePercent(debrisUnits: number): number {
  return Math.min(Math.max(0, debrisUnits) / 100_000, 20);
}

/** Coordonnée identique (galaxie, système, position). */
function sameCoord(a: Coord, b: Coord): boolean {
  return a.galaxy === b.galaxy && a.system === b.system && a.position === b.position;
}

export function moonAt(world: World, coord: Coord): Planet | undefined {
  return world.planets.find((planet) => planet.isMoon && sameCoord(planet.coord, coord));
}

export function parentPlanetOf(world: World, moon: Planet): Planet | undefined {
  return world.planets.find((planet) => !planet.isMoon && sameCoord(planet.coord, moon.coord));
}

/**
 * Crée une lune déterministe à partir des débris d'un combat, si le tirage
 * passe. Une seule lune par coordonnée. Le flux RNG est dédié : il ne perturbe
 * jamais le flux du monde ni celui des autres combats.
 */
export function maybeCreateMoon(
  world: World,
  planet: Planet,
  debrisMetal: number,
  debrisCrystal: number,
  combatId: number,
): Planet | null {
  if (planet.isMoon) return null;
  if (moonAt(world, planet.coord) !== undefined) return null;
  const debris = Math.max(0, debrisMetal) + Math.max(0, debrisCrystal);
  const chance = moonChancePercent(debris);
  if (chance <= 0) return null;
  const rng = deriveRng(world.seed, 700 + planet.id, combatId);
  if ((nextU32(rng) / U32_SCALE) * 100 >= chance) return null;

  let diameter = nextRange(rng, 2_000, 8_944);
  if (chance >= 20 && diameter < 8_366) diameter = 8_366;
  const fields = Math.max(1, Math.floor(diameter / 100));
  const moon: Planet = {
    id: nextId(world),
    ownerId: planet.ownerId,
    name: `${planet.name} — Lune`,
    coord: { ...planet.coord },
    isMoon: true,
    moonDiameter: diameter,
    fields,
    maxTemp: -20,
    minTemp: -60,
    buildings: zeroBuildings(),
    defenses: zeroDefenses(),
    ships: zeroShips(),
    resources: zeroMilli(),
    accrualRemainder: zeroMilli(),
    overflowLost: zeroMilli(),
    lastAccrualMs: world.nowMs,
    buildingQueue: [],
    buildingPreorders: [],
    preorderCheckAtMs: null,
    shipyardQueue: [],
    colonizedAt: world.nowMs,
    jumpGateReadyAt: 0,
  };
  world.planets.push(moon);
  world.stats.moonsCreated += 1;
  log(world, world.nowMs, 'milestone', `Une lune se forme autour de ${planet.name}.`, {
    empireId: planet.ownerId,
    planetId: moon.id,
  });
  return moon;
}

export interface MoonDestructionResult {
  destroyed: boolean;
  moonId: number;
  parentPlanetId: number | null;
  chancePercent: number;
}

/**
 * Destruction d'une lune par des étoiles de la mort. Formule non fournie par
 * la doc : `min(100, round((100 − √diamètre) × √étoiles))` (D70, Q41).
 * Les flottes en vol sont redirigées vers la planète parente, les flottes
 * stationnées sur la lune sont détruites, pour ne laisser aucun événement
 * orphelin.
 */
export function maybeDestroyMoon(
  world: World,
  moon: Planet,
  deathstars: number,
  combatId: number,
): MoonDestructionResult {
  if (!moon.isMoon) return { destroyed: false, moonId: moon.id, parentPlanetId: null, chancePercent: 0 };
  const parent = parentPlanetOf(world, moon);
  const diameter = moon.moonDiameter ?? 8_000;
  const SCALE = 1_000_000n;
  const sqrtDiam = isqrt(BigInt(Math.max(0, diameter)) * SCALE * SCALE);
  const diff = 100n * SCALE > sqrtDiam ? 100n * SCALE - sqrtDiam : 0n;
  const sqrtDs = isqrt(BigInt(Math.max(0, deathstars)) * SCALE * SCALE);
  const chance = Math.min(100, Number(roundHalfUp(diff * sqrtDs, SCALE * SCALE)));
  if (deathstars <= 0 || chance <= 0) {
    return { destroyed: false, moonId: moon.id, parentPlanetId: parent?.id ?? null, chancePercent: 0 };
  }
  const rng = deriveRng(world.seed, 800 + moon.id, combatId);
  if ((nextU32(rng) / U32_SCALE) * 100 >= chance) {
    return {
      destroyed: false,
      moonId: moon.id,
      parentPlanetId: parent?.id ?? null,
      chancePercent: chance,
    };
  }

  const surviving: World['fleets'] = [];
  for (const fleet of world.fleets) {
    if (fleet.status === 'stationed' && fleet.targetPlanetId === moon.id) {
      // Une flotte stationnée sur la lune est détruite avec elle : les pertes
      // doivent être comptées, sinon le rapport d'empire sous-estime la flotte.
      const owner = world.empires[fleet.ownerId];
      if (owner !== undefined) {
        let lost = 0;
        for (const id of SHIP_IDS) lost += fleet.ships[id] ?? 0;
        owner.stats.shipsLost += lost;
        log(
          world,
          world.nowMs,
          'combat',
          `${lost} vaisseau(x) de ${owner.name} détruits avec la lune de ${parent?.name ?? 'la planète'}.`,
          { empireId: owner.id, planetId: parent?.id },
        );
      }
      continue;
    }
    if (fleet.targetPlanetId === moon.id) {
      if (parent === undefined) continue;
      fleet.targetPlanetId = parent.id;
      fleet.targetCoord = { ...parent.coord };
    }
    if (fleet.originPlanetId === moon.id) {
      if (parent === undefined) continue;
      fleet.originPlanetId = parent.id;
    }
    surviving.push(fleet);
  }
  world.fleets = surviving;
  world.planets = world.planets.filter((planet) => planet.id !== moon.id);
  world.stats.moonsDestroyed += 1;
  log(
    world,
    world.nowMs,
    'combat',
    `La lune autour de ${parent?.name ?? 'la planète'} est détruite (${chance} % de chance).`,
    { empireId: moon.ownerId, planetId: parent?.id },
  );
  return {
    destroyed: true,
    moonId: moon.id,
    parentPlanetId: parent?.id ?? null,
    chancePercent: chance,
  };
}

/** Scout phalange : portée `L² − 1` systèmes, coût 5 000 deutérium. */
export function scanPhalanx(
  world: World,
  cat: Catalog,
  empireId: number,
  moonId: number,
  system: number,
): PhalanxReport {
  const moon = world.planets.find((planet) => planet.id === moonId);
  if (moon === undefined || !moon.isMoon) throw new Error('Phalange : lune inconnue');
  if (moon.ownerId !== empireId) throw new Error('Phalange : lune étrangère');
  const empire = world.empires[empireId];
  if (empire === undefined) throw new Error('Phalange : empire inconnu');
  const level = moon.buildings.sensorPhalanx;
  if (level < 1) throw new Error('Phalange : phalange de capteurs niveau 1 requise');
  if (!Number.isInteger(system) || system < 1 || system > 250) {
    throw new Error('Phalange : système cible invalide');
  }
  if (system !== moon.coord.system && Math.abs(system - moon.coord.system) > level * level - 1) {
    throw new Error(`Phalange : système hors portée (${level * level - 1} max)`);
  }
  accruePlanetWithRetention(world, cat, moon, empire.research, world.nowMs);
  if (moon.resources.deuterium < PHALANX_SCAN_DEUT_MILLI) {
    throw new Error('Phalange : 5 000 deutérium requis');
  }
  subtractResources(moon.resources, { metal: 0, crystal: 0, deuterium: PHALANX_SCAN_DEUT_MILLI });

  const inTargetSystem = (coord: Coord): boolean =>
    coord.galaxy === moon.coord.galaxy && coord.system === system;
  const byId = new Map<number, Planet>();
  for (const planet of world.planets) {
    if (!planet.isMoon && inTargetSystem(planet.coord)) byId.set(planet.id, planet);
  }
  const fleets: PhalanxFleetEntry[] = [];
  for (const fleet of world.fleets) {
    if (fleet.status === 'stationed') continue;
    const target = fleet.targetPlanetId === null ? undefined : byId.get(fleet.targetPlanetId);
    const origin = byId.get(fleet.originPlanetId);
    if (target === undefined && origin === undefined) continue;
    fleets.push({
      fleetId: fleet.id,
      ownerId: fleet.ownerId,
      mission: fleet.mission,
      status: fleet.status,
      from: origin?.coord ?? fleet.targetCoord,
      to: target?.coord ?? fleet.targetCoord,
      departAt: fleet.departAt,
      arriveAt: fleet.arriveAt,
    });
  }
  fleets.sort((a, b) => a.arriveAt - b.arriveAt || a.fleetId - b.fleetId);
  const report: PhalanxReport = {
    id: nextReportId(world),
    at: world.nowMs,
    moonId: moon.id,
    galaxy: moon.coord.galaxy,
    system,
    range: level * level - 1,
    fleets,
  };
  world.phalanxReports.push(report);
  if (world.phalanxReports.length > MAX_PHALANX_REPORTS) {
    world.phalanxReports.splice(0, world.phalanxReports.length - MAX_PHALANX_REPORTS);
  }
  return report;
}

/** Porte spatiale : saut instantané de vaisseaux entre deux lunes du joueur. */
export function jumpFleet(
  world: World,
  fromMoonId: number,
  toMoonId: number,
  ships: Partial<Record<ShipId, number>>,
  empireId: number,
): { at: GameMs; moved: number } {
  if (fromMoonId === toMoonId) throw new Error('Porte spatiale : lunes identiques');
  const from = planetById(world, fromMoonId);
  const to = planetById(world, toMoonId);
  if (!from.isMoon || !to.isMoon) throw new Error('Porte spatiale : deux lunes requises');
  if (from.ownerId !== empireId || to.ownerId !== empireId) {
    throw new Error('Porte spatiale : lune étrangère');
  }
  if (from.buildings.jumpGate < 1 || to.buildings.jumpGate < 1) {
    throw new Error('Porte spatiale : niveau 1 requis sur les deux lunes');
  }
  if (from.jumpGateReadyAt > world.nowMs || to.jumpGateReadyAt > world.nowMs) {
    throw new Error('Porte spatiale : encore en recharge');
  }
  let moved = 0;
  for (const id of SHIP_IDS) {
    const count = ships[id] ?? 0;
    if (!Number.isInteger(count) || count < 0) {
      throw new Error(`Porte spatiale : effectif invalide ${id}=${count}`);
    }
    if (count > from.ships[id]) throw new Error(`Porte spatiale : ${count} ${id} absents de la lune`);
    moved += count;
  }
  if (moved <= 0) throw new Error('Porte spatiale : flotte vide');
  for (const id of SHIP_IDS) {
    const count = ships[id] ?? 0;
    if (count <= 0) continue;
    from.ships[id] -= count;
    to.ships[id] += count;
  }
  const readyAt = world.nowMs + JUMP_GATE_COOLDOWN_MS;
  from.jumpGateReadyAt = readyAt;
  to.jumpGateReadyAt = readyAt;
  log(
    world,
    world.nowMs,
    'milestone',
    `Porte spatiale : ${moved} vaisseau(x) sautent de ${from.name} vers ${to.name}.`,
    { empireId, planetId: to.id },
  );
  return { at: world.nowMs, moved };
}

/** Compte des vaisseaux d'un enregistrement, sans validation. */
export function countShips(ships: Partial<ShipCounts>): number {
  let total = 0;
  for (const id of SHIP_IDS) total += ships[id] ?? 0;
  return total;
}

/** Diagnostic de portée, pour l'UI. */
export function phalanxRange(level: number): number {
  return Math.max(0, level * level - 1);
}

/** Distance d'un système à la lune, en systèmes. */
export function phalanxDistance(moon: Planet, system: number): number {
  return Math.abs(moon.coord.system - system);
}

/** Utilitaire de test : matière d'un compte de vaisseaux. */
export function shipCountsTotal(ships: ShipCounts): number {
  let total = 0;
  for (const id of SHIP_IDS) total += ships[id];
  return total;
}

