import { describe, expect, it } from 'vitest';
import {
  zeroBuildings,
  zeroDefenses,
  zeroResearch,
  zeroShips,
  type Fleet,
  type Planet,
  type World,
} from '@ogame/sim';
import { hasHostileDetection, worldViewToGalaxySnapshot } from '../src/render/simTo3DAdapter.ts';

function makePlanet(opts: {
  id: number;
  ownerId: number;
  system: number;
  position: number;
  isMoon?: boolean;
  sensorPhalanx?: number;
}): Planet {
  const buildings = zeroBuildings();
  if (opts.sensorPhalanx !== undefined) {
    buildings.sensorPhalanx = opts.sensorPhalanx;
  }
  return {
    id: opts.id,
    ownerId: opts.ownerId,
    name: `P${opts.id}`,
    coord: { galaxy: 1, system: opts.system, position: opts.position },
    isMoon: opts.isMoon ?? false,
    moonDiameter: opts.isMoon ? 6000 : null,
    fields: 120,
    maxTemp: 40,
    minTemp: -10,
    buildings,
    defenses: zeroDefenses(),
    ships: zeroShips(),
    resources: { metal: 100_000, crystal: 100_000, deuterium: 100_000 },
    accrualRemainder: { metal: 0, crystal: 0, deuterium: 0 },
    overflowLost: { metal: 0, crystal: 0, deuterium: 0 },
    lastAccrualMs: 0,
    buildingQueue: [],
    buildingPreorders: [],
    preorderCheckAtMs: 0,
    shipyardQueue: [],
    colonizedAt: 0,
    jumpGateReadyAt: 0,
  };
}

function makeFleet(opts: {
  id: number;
  ownerId: number;
  originPlanetId: number;
  targetPlanetId: number | null;
  targetSystem: number;
  targetPosition: number;
  mission: Fleet['mission'];
  status?: Fleet['status'];
}): Fleet {
  return {
    id: opts.id,
    ownerId: opts.ownerId,
    originPlanetId: opts.originPlanetId,
    targetPlanetId: opts.targetPlanetId,
    targetCoord: { galaxy: 1, system: opts.targetSystem, position: opts.targetPosition },
    mission: opts.mission,
    ships: { ...zeroShips(), lightFighter: 3 },
    cargo: { metal: 0, crystal: 0, deuterium: 0 },
    departAt: 100,
    arriveAt: 500,
    returnAt: null,
    status: opts.status ?? 'outbound',
    fuelMilli: 0,
    speedPercent: 100,
    slowestSpeed: 10,
    combatId: null,
    fuelRefunded: false,
    stationedAt: null,
  };
}

function buildTestWorld(espionageLevel: number, moonPhalanxLevel = 0): World {
  const research = zeroResearch();
  research.espionageTechnology = espionageLevel;
  const planets: Planet[] = [
    makePlanet({ id: 1, ownerId: 0, system: 2, position: 4 }),
    makePlanet({ id: 2, ownerId: 1, system: 6, position: 7 }),
    makePlanet({ id: 3, ownerId: 2, system: 8, position: 5 }),
  ];
  if (moonPhalanxLevel > 0) {
    planets.push(
      makePlanet({
        id: 4,
        ownerId: 0,
        system: 2,
        position: 4,
        isMoon: true,
        sensorPhalanx: moonPhalanxLevel,
      }),
    );
  }
  const fleets: Fleet[] = [
    // Flotte d'exploration du joueur : toujours visible.
    makeFleet({
      id: 10,
      ownerId: 0,
      originPlanetId: 1,
      targetPlanetId: null,
      targetSystem: 2,
      targetPosition: 16,
      mission: 'expedition',
    }),
    // Raid ennemi visant la planète du joueur : soumis à la détection.
    makeFleet({
      id: 11,
      ownerId: 1,
      originPlanetId: 2,
      targetPlanetId: 1,
      targetSystem: 2,
      targetPosition: 4,
      mission: 'attack',
    }),
    // Flotte tierce (empire 1 -> empire 2 en système 8) : visible uniquement à portée de phalange.
    makeFleet({
      id: 12,
      ownerId: 1,
      originPlanetId: 2,
      targetPlanetId: 3,
      targetSystem: 8,
      targetPosition: 5,
      mission: 'attack',
    }),
  ];
  return {
    seed: 1,
    catalogVersion: 'ruleset-2',
    saveVersion: 18,
    humanEmpireId: 0,
    nowMs: 200,
    plannedEndMs: 0,
    nextEntityId: 100,
    nextOrderId: 100,
    nextEventSeq: 1000,
    nextCombatId: 10,
    nextReportId: 10,
    empires: [
      { id: 0, name: 'Commandant', relations: { '1': { state: 'war' } }, research, lastPower: 1000 },
      { id: 1, name: 'Corsaires', relations: {}, research: zeroResearch(), lastPower: 2000 },
      { id: 2, name: 'Voisins', relations: {}, research: zeroResearch(), lastPower: 500 },
    ],
    planets,
    fleets,
    debrisFields: [],
  } as unknown as World;
}

describe('détection et surbrillance Galaxie 3D', () => {
  it('masque les raids hostiles sans Espionnage ni Phalange, mais conserve les missions du joueur', () => {
    const world = buildTestWorld(0, 0);
    expect(hasHostileDetection(world, 0)).toBe(false);

    const snapshot = worldViewToGalaxySnapshot({
      world,
      playerEmpireId: 0,
      selectedPlanetId: 1,
    });
    expect(snapshot.fleets.map((f) => f.fleetId)).toEqual(['fleet:10']);
    expect(snapshot.systems[1]?.hasPlayerPlanet).toBe(true);
  });

  it('révèle les raids entrants vers nos planètes dès Technologie Espionnage ≥ 1', () => {
    const world = buildTestWorld(1, 0);
    expect(hasHostileDetection(world, 0)).toBe(true);

    const snapshot = worldViewToGalaxySnapshot({
      world,
      playerEmpireId: 0,
      selectedPlanetId: 1,
    });
    expect(snapshot.fleets.map((f) => f.fleetId)).toEqual(['fleet:10', 'fleet:11']);
  });

  it('révèle aussi les flottes tierces couvertes par la portée dune Phalange lunaire', () => {
    // Phalange niveau 3 sur lune en 1:2 => portée 3^2 - 1 = 8 systèmes (couvre 1:6 et 1:8).
    const world = buildTestWorld(0, 3);
    expect(hasHostileDetection(world, 0)).toBe(true);

    const snapshot = worldViewToGalaxySnapshot({
      world,
      playerEmpireId: 0,
      selectedPlanetId: 1,
    });
    expect(snapshot.fleets.map((f) => f.fleetId)).toEqual(['fleet:10', 'fleet:11', 'fleet:12']);
  });
});
