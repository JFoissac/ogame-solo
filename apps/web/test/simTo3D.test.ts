import { describe, expect, it } from 'vitest';
import { journalToReplayLog, zeroShips } from '@ogame/sim';
import type { CombatJournal, CombatRecord, World } from '@ogame/sim';
import {
  worldViewToGalaxySnapshot,
  worldViewToSystemSnapshot,
} from '../src/render/simTo3DAdapter.ts';

function worldStub(): World {
  const planet = (id: number, system: number, position: number, ownerId: number) => ({
    id,
    ownerId,
    name: `P${id}`,
    coord: { galaxy: 1, system, position },
    isMoon: false,
    moonDiameter: null,
    fields: 100,
    maxTemp: 40,
    minTemp: -10,
    buildings: {},
    defenses: { rocketLauncher: 2 },
    ships: { lightFighter: 5 },
    resources: { metal: 1_000_000, crystal: 500_000, deuterium: 100_000 },
    accrualRemainder: { metal: 0, crystal: 0, deuterium: 0 },
    overflowLost: { metal: 0, crystal: 0, deuterium: 0 },
    lastAccrualMs: 0,
    buildingQueue: [],
    shipyardQueue: [],
    colonizedAt: 0,
    jumpGateReadyAt: 0,
  });
  return {
    seed: 7,
    catalogVersion: 'ruleset-2',
    saveVersion: 8,
    humanEmpireId: 0,
    nowMs: 1_000,
    plannedEndMs: 0,
    nextEntityId: 100,
    nextOrderId: 100,
    nextEventSeq: 1000,
    nextCombatId: 10,
    nextReportId: 10,
    empires: [
      { id: 0, name: 'Moi', relations: { '1': { state: 'war' } }, lastPower: 432_000 },
      { id: 1, name: 'Rival', relations: {}, lastPower: 1_000 },
    ],
    planets: [planet(1, 1, 3, 0), planet(2, 1, 7, 1), planet(3, 4, 9, 1)],
    fleets: [
      {
        id: 5,
        ownerId: 0,
        originPlanetId: 1,
        targetPlanetId: 2,
        targetCoord: { galaxy: 1, system: 1, position: 7 },
        mission: 'attack',
        ships: { lightFighter: 4 },
        cargo: { metal: 0, crystal: 0, deuterium: 0 },
        departAt: 100,
        arriveAt: 500,
        returnAt: null,
        status: 'outbound',
        fuelMilli: 0,
        speedPercent: 100,
        slowestSpeed: 10,
        combatId: null,
        fuelRefunded: false,
        stationedAt: null,
      },
    ],
    debrisFields: [{ galaxy: 1, system: 1, position: 7, metal: 10, crystal: 5 }],
  } as unknown as World;
}

describe('adaptateur sim → 3D', () => {
  it('mappe les systèmes, la relation de guerre et les flottes', () => {
    const snapshot = worldViewToGalaxySnapshot({
      world: worldStub(),
      playerEmpireId: 0,
      selectedPlanetId: 1,
    });
    expect(snapshot.systems).toHaveLength(80);
    expect(snapshot.sectors).toHaveLength(4);
    expect(snapshot.playerRangeSystems).toBeGreaterThanOrEqual(20);
    expect(snapshot.systems[0]?.sectorId).toBe(1);
    expect(snapshot.systems[0]?.sectorLocked).toBe(false);
    expect(snapshot.systems[25]?.sectorId).toBe(2);
    expect(snapshot.systems[25]?.sectorLocked).toBe(true);
    expect(snapshot.systems[0]?.relation).toBe('player');
    expect(snapshot.systems[0]?.hasActiveWar).toBe(true);
    // Chaque propriétaire compte une fois : 432 000 + 1 000.
    expect(snapshot.systems[0]?.publicPower).toBe(433_000);
    expect(snapshot.fleets).toHaveLength(1);
    expect(snapshot.fleets[0]?.shipCount).toBe(4);
  });

  it('mappe un système avec ses planètes et son champ de débris', () => {
    const snapshot = worldViewToSystemSnapshot(
      { world: worldStub(), playerEmpireId: 0, selectedPlanetId: 1 },
      1,
    );
    expect(snapshot.systemIndex).toBe(1);
    expect(snapshot.planets).toHaveLength(2);
    expect(snapshot.planets[1]?.debrisTotal).toBe(15);
    expect(snapshot.planets[1]?.relation).toBe('war');
    expect(snapshot.planets[0]?.minTemp).toBe(-10);
    expect(snapshot.planets[0]?.maxTemp).toBe(40);
    expect(snapshot.planets[1]?.fogged).toBe(true);
    expect(snapshot.planets[1]?.defensePower).toBe(0);
    expect(snapshot.fleets).toHaveLength(1);
  });

  it('gère les flottes en retour, les débris vides et le filtrage par système', () => {
    const w = worldStub();
    w.fleets.push({
      id: 6,
      ownerId: 0,
      originPlanetId: 1,
      targetPlanetId: 3,
      targetCoord: { galaxy: 1, system: 4, position: 9 },
      mission: 'attack',
      ships: { ...zeroShips(), cruiser: 2 },
      cargo: { metal: 0, crystal: 0, deuterium: 0 },
      departAt: 100,
      arriveAt: 500,
      returnAt: 900,
      status: 'returning',
      fuelMilli: 0,
      speedPercent: 100,
      slowestSpeed: 10,
      combatId: null,
      fuelRefunded: false,
      stationedAt: null,
    });
    w.debrisFields.push({ galaxy: 1, system: 2, position: 5, metal: 0, crystal: 0 });
    // Ajoute une planète joueur après la planète rivale dans le système 4
    w.planets.push({
      ...w.planets[0],
      id: 4,
      ownerId: 0,
      name: 'Colonie S4',
      coord: { galaxy: 1, system: 4, position: 12 },
    } as unknown as World['planets'][number]);

    const gal = worldViewToGalaxySnapshot({
      world: w,
      playerEmpireId: 0,
      selectedPlanetId: 1,
    });
    const returningFleet = gal.fleets.find((f) => f.fleetId === 'fleet:6');
    expect(returningFleet?.returning).toBe(true);
    expect(returningFleet?.departedAtMs).toBe(500);
    expect(returningFleet?.arrivesAtMs).toBe(900);
    expect(gal.systems[1]?.hasDebris).toBe(false);
    expect(gal.systems[3]?.relation).toBe('player');
    expect(gal.systems[3]?.hasActiveWar).toBe(true);

    const sys2 = worldViewToSystemSnapshot(
      { world: w, playerEmpireId: 0, selectedPlanetId: 1 },
      2,
    );
    expect(sys2.fleets).toHaveLength(0);
  });
});

describe('conversion du journal en rejeu', () => {
  it('produit groupes, tirs et explosions sans hasard', () => {
    const record = {
      id: 3,
      at: 1_000,
      seed: 11,
      winner: 'attacker',
      attackerShipsBefore: { lightFighter: 2 },
      defenderShipsBefore: { cruiser: 1 },
      defenderDefensesBefore: {},
      loot: { metal: 1, crystal: 2, deuterium: 3 },
      debris: { metal: 4, crystal: 5 },
    } as unknown as CombatRecord;
    const journal = {
      version: 1,
      truncated: false,
      totalShots: 1,
      rounds: 1,
      winner: 'attacker',
      attackerShipsBefore: { lightFighter: 2 },
      defenderShipsBefore: { cruiser: 1 },
      defenderDefensesBefore: {},
      defensesRebuilt: {},
      events: [
        {
          round: 1,
          side: 'attacker',
          shooter: 'lightFighter',
          target: 'cruiser',
          attack: 500,
          shieldAbsorbed: 100,
          hullDamage: 300,
          killed: true,
          exploded: false,
          rapid: false,
        },
      ],
    } as unknown as CombatJournal;
    const log = journalToReplayLog(record, journal, {
      attackerName: 'Moi',
      defenderName: 'Rival',
      location: { galaxy: 1, system: 1, position: 7, planetName: 'P2', planetArchetype: 'ocean' },
      moonCreated: false,
    });
    expect(log.groups).toHaveLength(2);
    expect(log.events.filter((event) => event.type === 'shot')).toHaveLength(1);
    expect(log.events.filter((event) => event.type === 'explode')).toHaveLength(1);
    expect(log.sampled).toBe(true);
    expect(log.rounds[0]?.defenderPowerEnd).toBe(0);
  });
});
