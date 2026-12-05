/**
 * Adaptateur pur entre la vue de session et les contrats de rendu 3D.
 * Aucun import de three.js ici : seulement des types et des fonctions pures.
 */
import type { World, Planet, Fleet, EmpireId } from '@ogame/sim';
import { phalanxDistance, phalanxRange, zeroResearch } from '@ogame/sim';
import {
  computePlayerRangeSystems,
  getGalaxySystemCount,
  getSectors,
  isSectorUnlocked,
  sectorForSystem,
  sectorUnlockHint,
} from '../galaxy/sectors.ts';
import type {
  EmpireRelationTone,
  Fleet3DNode,
  Galaxy3DSnapshot,
  Planet3DNode,
  Sector3DInfo,
  StarSystemNode,
  System3DSnapshot,
  SystemDebris3DNode,
} from './contracts.ts';

interface AdapterView {
  readonly world: World;
  readonly playerEmpireId: number;
  readonly selectedPlanetId: number;
}

function relationOf(world: World, playerId: EmpireId, otherId: EmpireId | null): EmpireRelationTone {
  if (otherId === null) return 'unknown';
  if (otherId === playerId) return 'player';
  const empire = world.empires[playerId];
  const relation = empire?.relations[String(otherId)];
  switch (relation?.state) {
    case 'alliance':
      return 'ally';
    case 'war':
      return 'war';
    case 'hostile':
      return 'hostile';
    default:
      return 'neutral';
  }
}

function ownerNameOf(world: World, ownerId: EmpireId): string | null {
  return world.empires[ownerId]?.name ?? null;
}

const STAR_SPECTRAL_COLORS = [
  0x9bb0ff, // O
  0xaabfff, // B
  0xcad7ff, // A
  0xf8f7ff, // F
  0xffd993, // G
  0xffb86c, // K
  0xff884d, // M
] as const;

function archetypeForPlanetNode(planet: Planet): Planet3DNode['archetype'] {
  if (planet.maxTemp >= 70) return 'desert';
  if (planet.maxTemp <= -25) return planet.coord.position % 2 === 0 ? 'gas' : 'ice';
  if (planet.coord.position >= 10 && planet.coord.position <= 12) return 'gas';
  if (planet.coord.position % 3 === 0) return 'ocean';
  return 'terrestrial';
}

function shipCount(fleet: Fleet): number {
  return Object.values(fleet.ships).reduce<number>((total, count) => total + (count ?? 0), 0);
}

/** Indique si le joueur dispose du matériel de détection de raids en approche (Espionnage ≥ 1 ou Phalange lunaire ≥ 1). */
export function hasHostileDetection(world: World, playerId: EmpireId): boolean {
  const research = world.empires[playerId]?.research;
  if ((research?.espionageTechnology ?? 0) >= 1) return true;
  return world.planets.some(
    (planet) =>
      planet.ownerId === playerId &&
      planet.isMoon &&
      (planet.buildings.sensorPhalanx ?? 0) >= 1,
  );
}

/** Détermine si une flotte en vol est visible sur la table galactique du joueur. */
export function isFleetDetectedByPlayer(
  world: World,
  playerId: EmpireId,
  fleet: Fleet,
): boolean {
  if (fleet.ownerId === playerId) return true;

  const playerMoons = world.planets.filter(
    (planet) =>
      planet.ownerId === playerId &&
      planet.isMoon &&
      (planet.buildings.sensorPhalanx ?? 0) >= 1,
  );
  const origin = world.planets.find((planet) => planet.id === fleet.originPlanetId);
  for (const moon of playerMoons) {
    const range = phalanxRange(moon.buildings.sensorPhalanx ?? 0);
    if (
      phalanxDistance(moon, fleet.targetCoord.system) <= range ||
      (origin !== undefined && phalanxDistance(moon, origin.coord.system) <= range)
    ) {
      return true;
    }
  }

  if (fleet.status === 'outbound' && (fleet.mission === 'attack' || fleet.mission === 'espionage')) {
    const targetsPlayerPlanet = world.planets.some(
      (planet) =>
        planet.ownerId === playerId &&
        (planet.id === fleet.targetPlanetId ||
          (planet.coord.galaxy === fleet.targetCoord.galaxy &&
            planet.coord.system === fleet.targetCoord.system &&
            planet.coord.position === fleet.targetCoord.position)),
    );
    if (targetsPlayerPlanet) {
      return hasHostileDetection(world, playerId);
    }
  }

  return false;
}

const RELATION_PRIORITY: Record<EmpireRelationTone, number> = {
  player: 6,
  war: 5,
  hostile: 4,
  pirate: 3,
  ally: 2,
  neutral: 1,
  unknown: 0,
};

function dominantSystemRelation(
  world: World,
  playerId: EmpireId,
  planets: readonly Planet[],
): { ownerEmpireId: EmpireId | null; relation: EmpireRelationTone } {
  let bestOwner: EmpireId | null = null;
  let bestRel: EmpireRelationTone = 'unknown';
  let bestScore = -1;
  for (const planet of planets) {
    const rel = relationOf(world, playerId, planet.ownerId);
    const score = RELATION_PRIORITY[rel];
    if (score > bestScore) {
      bestScore = score;
      bestOwner = planet.ownerId;
      bestRel = rel;
    }
  }
  return { ownerEmpireId: bestOwner, relation: bestRel };
}

function toFleet3DNode(
  world: World,
  playerId: EmpireId,
  fleet: Fleet,
  fallbackSystem: number,
): Fleet3DNode {
  const origin = world.planets.find((planet) => planet.id === fleet.originPlanetId);
  const returning = fleet.status === 'returning';
  const departedAtMs = returning ? fleet.arriveAt : fleet.departAt;
  const arrivesAtMs = returning && fleet.returnAt !== null ? fleet.returnAt : fleet.arriveAt;
  return {
    fleetId: `fleet:${fleet.id}`,
    relation: relationOf(world, playerId, fleet.ownerId),
    mission: fleet.mission === 'station' ? 'transport' : fleet.mission,
    originSystem: origin?.coord.system ?? fallbackSystem,
    targetSystem: fleet.targetCoord.system,
    originPosition: origin?.coord.position,
    targetPosition: fleet.targetCoord.position,
    departedAtMs,
    arrivesAtMs,
    shipCount: shipCount(fleet),
    returning,
  };
}

/** Galaxie complète : un nœud par système (80 par défaut, 4 secteurs), flottes en vol et portée. */
export function worldViewToGalaxySnapshot(view: AdapterView): Galaxy3DSnapshot {
  const world = view.world;
  const playerId = view.playerEmpireId;
  const playerEmpire = world.empires[playerId];
  const research = playerEmpire?.research ?? zeroResearch();
  const home = world.planets.find((planet) => planet.ownerId === playerId && !planet.isMoon);
  const galaxyIndex = home?.coord.galaxy ?? 1;
  const total = getGalaxySystemCount(world);
  const sectorDefs = getSectors(total);
  const sectors: Sector3DInfo[] = sectorDefs.map((sector) => ({
    id: sector.id,
    code: sector.code,
    name: sector.name,
    minSystem: sector.minSystem,
    maxSystem: sector.maxSystem,
    unlocked: isSectorUnlocked(sector, research),
    unlockHint: sectorUnlockHint(sector),
    accentHex: sector.accentHex,
    accentCss: sector.accentCss,
  }));
  const unlockedBySectorId = new Map<number, boolean>(
    sectors.map((sector) => [sector.id, sector.unlocked]),
  );
  const dailySectorSystem =
    world.retention?.[String(playerId)]?.sector?.coord.system ?? null;

  const bySystem = new Map<number, Planet[]>();
  for (const planet of world.planets) {
    const list = bySystem.get(planet.coord.system) ?? [];
    list.push(planet);
    bySystem.set(planet.coord.system, list);
  }
  const systems: StarSystemNode[] = [];
  for (let system = 1; system <= total; system += 1) {
    const planets = bySystem.get(system) ?? [];
    const owned = planets.filter((planet) => !planet.isMoon);
    const { ownerEmpireId: primaryOwner, relation } = dominantSystemRelation(world, playerId, owned);
    const playerPlanet = owned.some((planet) => planet.ownerId === playerId);
    const sectorDef = sectorForSystem(system, total);
    const sectorUnlocked = unlockedBySectorId.get(sectorDef.id) ?? true;
    const isDailySector = dailySectorSystem === system;
    const sectorLocked = !sectorUnlocked && !playerPlanet;
    systems.push({
      systemIndex: system,
      ownerEmpireId: primaryOwner,
      ownerName: primaryOwner === null ? null : ownerNameOf(world, primaryOwner),
      relation,
      planetCount: owned.length,
      militaryPower: owned.reduce(
        (totalPower, planet) =>
          totalPower +
          Object.values(planet.ships).reduce<number>((sum, count) => sum + (count ?? 0), 0),
        0,
      ),
      // Même sémantique que l'ancienne Heatmap : chaque propriétaire compte
      // une fois par système, avec sa puissance publique (`lastPower`).
      publicPower: [...new Set(owned.map((planet) => planet.ownerId))].reduce(
        (sum, ownerId) => sum + (world.empires[ownerId]?.lastPower ?? 0),
        0,
      ),
      economyScore: owned.reduce(
        (totalScore, planet) =>
          totalScore +
          (planet.resources.metal + planet.resources.crystal + planet.resources.deuterium) /
            1_000_000,
        0,
      ),
      recentActivity: 0,
      fogged: sectorLocked || (!playerPlanet && owned.length === 0),
      hasPlayerPlanet: playerPlanet,
      hasActiveWar: owned.some((planet) => relationOf(world, playerId, planet.ownerId) === 'war'),
      hasDebris: world.debrisFields.some(
        (field) =>
          field.galaxy === galaxyIndex &&
          field.system === system &&
          field.metal + field.crystal > 0,
      ),
      hasPirateNest: false,
      sectorId: sectorDef.id,
      sectorLocked,
      isDailySector,
    });
  }

  const fleets: Fleet3DNode[] = world.fleets
    .filter(
      (fleet) =>
        (fleet.status === 'outbound' || fleet.status === 'returning') &&
        isFleetDetectedByPlayer(world, playerId, fleet),
    )
    .map((fleet) => toFleet3DNode(world, playerId, fleet, fleet.targetCoord.system));

  return {
    nowMs: world.nowMs,
    galaxyIndex,
    playerHomeSystem: home?.coord.system ?? 1,
    playerRangeSystems: computePlayerRangeSystems(research, total),
    systems,
    fleets,
    sectors,
    dailySectorSystem,
  };
}

/** Un système : planètes visibles par le joueur, lunes et champs de débris. */
export function worldViewToSystemSnapshot(
  view: AdapterView,
  systemIndex: number,
): System3DSnapshot {
  const world = view.world;
  const playerId = view.playerEmpireId;
  const playerEmpire = world.empires[playerId];
  const planets = world.planets.filter(
    (planet) => planet.coord.system === systemIndex && !planet.isMoon,
  );
  const home = world.planets.find((planet) => planet.ownerId === playerId && !planet.isMoon);
  const galaxyIndex = planets[0]?.coord.galaxy ?? home?.coord.galaxy ?? 1;
  const nodes: Planet3DNode[] = planets.map((planet) => {
    const isMine = planet.ownerId === playerId;
    const relation = relationOf(world, playerId, planet.ownerId);
    const intel = isMine ? undefined : playerEmpire?.intel?.[String(planet.ownerId)]?.planetsIntel?.[String(planet.id)];
    const fogged = !isMine && intel === undefined;
    const debris = world.debrisFields.find(
      (field) =>
        field.galaxy === planet.coord.galaxy &&
        field.system === planet.coord.system &&
        field.position === planet.coord.position,
    );
    const defensePower = isMine
      ? Object.values(planet.defenses).reduce<number>((sum, count) => sum + (count ?? 0), 0)
      : 0;
    const fleetPower = isMine
      ? Object.values(planet.ships).reduce<number>((sum, count) => sum + (count ?? 0), 0)
      : (intel?.militaryPower ?? 0);
    return {
      planetId: `planet:${planet.id}`,
      position: planet.coord.position,
      name: planet.name,
      ownerName: ownerNameOf(world, planet.ownerId),
      relation,
      archetype: archetypeForPlanetNode(planet),
      hasMoon: world.planets.some(
        (moon) =>
          moon.isMoon &&
          moon.coord.galaxy === planet.coord.galaxy &&
          moon.coord.system === planet.coord.system &&
          moon.coord.position === planet.coord.position,
      ),
      debrisTotal: (debris?.metal ?? 0) + (debris?.crystal ?? 0),
      defensePower,
      fleetPower,
      fogged,
      minTemp: planet.minTemp,
      maxTemp: planet.maxTemp,
      shipyardLevel: isMine ? (planet.buildings.shipyard ?? 0) : undefined,
      fields: planet.fields,
    };
  });

  const debrisFields: SystemDebris3DNode[] = world.debrisFields
    .filter(
      (field) =>
        field.galaxy === galaxyIndex &&
        field.system === systemIndex &&
        field.metal + field.crystal > 0,
    )
    .map((field) => ({
      position: field.position,
      metal: field.metal,
      crystal: field.crystal,
    }));

  const fleets: Fleet3DNode[] = world.fleets
    .filter((fleet) => {
      if (fleet.status !== 'outbound' && fleet.status !== 'returning') return false;
      if (!isFleetDetectedByPlayer(world, playerId, fleet)) return false;
      const origin = world.planets.find((planet) => planet.id === fleet.originPlanetId);
      return origin?.coord.system === systemIndex || fleet.targetCoord.system === systemIndex;
    })
    .map((fleet) => toFleet3DNode(world, playerId, fleet, systemIndex));

  return {
    nowMs: world.nowMs,
    galaxyIndex,
    systemIndex,
    starColorHex: STAR_SPECTRAL_COLORS[systemIndex % STAR_SPECTRAL_COLORS.length] ?? 0xffd27f,
    planets: nodes,
    fleets,
    debrisFields,
  };
}
