import { describe, expect, it } from 'vitest';
import { catalog } from '@ogame/data';
import {
  createWorld,
  DEFAULT_CONFIG,
  DEFAULT_GAME_TUNING,
  hashWorld,
  migrateWorld,
  validateWorldV9,
} from '../src/index.ts';
import type { MissionReport, World } from '../src/types.ts';

function v2World(): World {
  const world = createWorld({ ...DEFAULT_CONFIG, seed: 42, empireCount: 10 }, catalog);
  const clone = JSON.parse(JSON.stringify(world)) as World;
  clone.saveVersion = 2;
  delete (clone as Partial<World>).ai;
  delete (clone as Partial<World>).director;
  for (const empire of clone.empires) {
    const raw = empire as Partial<typeof empire>;
    delete raw.intel;
    delete raw.memory;
    delete raw.plan;
    delete raw.foundedAt;
    delete raw.lastFleetAt;
    delete raw.lastCombatAt;
    delete raw.lastColonyAt;
    delete raw.lastTransportAt;
    for (const relation of Object.values(empire.relations)) {
      delete (relation as Partial<typeof relation>).lastBetrayalAt;
    }
  }
  return clone;
}

describe('migration v2/v3/v4/v5 → v6', () => {
  it('ajoute les champs IA sans perdre planètes, files ni flottes', () => {
    const v2 = v2World();
    const planetIds = v2.planets.map((planet) => planet.id);
    const migrated = migrateWorld(v2);
    expect(migrated.world.saveVersion).toBe(19);
    expect(migrated.world.planets.map((planet) => planet.id)).toEqual(planetIds);
    expect(migrated.world.ai).toEqual({ perception: 'estimated', director: true });
    expect(migrated.world.director).toEqual({ lastRunAt: 0, lastIncidentAt: null, incidents: 0 });
    for (const empire of migrated.world.empires) {
      expect(empire.memory).toEqual([]);
      expect(empire.plan).toBeNull();
      expect(empire.foundedAt).toBe(0);
      expect(empire.lastFleetAt).toBeNull();
      expect(Object.keys(empire.intel)).toHaveLength(9);
      for (const relation of Object.values(empire.relations)) {
        expect(relation.lastBetrayalAt).toBeNull();
      }
    }
    expect(migrated.warnings[0]).toContain('v2 migrée en v3');
    expect(migrated.warnings.some((warning) => warning.includes('v4'))).toBe(true);
    expect(migrated.warnings.some((warning) => warning.includes('v5'))).toBe(true);
    expect(migrated.warnings.some((warning) => warning.includes('v6'))).toBe(true);
  });

  it('est stable après migration et re-sérialisation', () => {
    const migrated = migrateWorld(v2World());
    const first = hashWorld(migrated.world);
    const second = hashWorld(migrateWorld(JSON.parse(JSON.stringify(migrated.world))).world);
    expect(second).toBe(first);
  });

  it('complète les champs de flotte absents d’une v3', () => {
    const v3 = JSON.parse(JSON.stringify(v2World())) as World;
    v3.saveVersion = 3;
    v3.fleets.push({ id: 999 } as unknown as World['fleets'][number]);
    const migrated = migrateWorld(v3);
    expect(migrated.world.fleets[0]?.fuelRefunded).toBe(false);
    expect(migrated.world.fleets[0]?.stationedAt).toBeNull();
  });

  it('refuse les versions inconnues', () => {
    expect(() => migrateWorld({ saveVersion: 1, empires: [], planets: [] })).toThrow(
      /incompatible/,
    );
    expect(() => migrateWorld({ saveVersion: 99, empires: [], planets: [] })).toThrow(
      /incompatible/,
    );
  });

  it('migre une sauvegarde v3 et ajoute les champs de débris et rapports', () => {
    const v3 = JSON.parse(JSON.stringify(v2World())) as World;
    v3.saveVersion = 3;
    const migrated = migrateWorld(v3);
    expect(migrated.world.saveVersion).toBe(19);
    expect(migrated.world.ai.director).toBe(true);
    expect(migrated.world.empires[0]?.memory).toEqual([]);
    expect(migrated.world.debrisFields).toEqual([]);
    expect(migrated.world.missionReports).toEqual([]);
    expect(migrated.world.nextReportId).toBe(1);
    expect(migrated.world.combatJournals).toEqual([]);
    expect(migrated.world.phalanxReports).toEqual([]);
    expect(migrated.world.planets[0]?.jumpGateReadyAt).toBe(0);
    expect(migrated.world.planets[0]?.moonDiameter).toBeNull();
    for (const empire of migrated.world.empires) {
      for (const relation of Object.values(empire.relations)) {
        expect(relation.proposal).toBeNull();
      }
    }
  });
  it('migre une v5 réelle en v6 sans perdre planètes, flottes, combats ni rapports', () => {
    const v5 = JSON.parse(
      JSON.stringify(createWorld({ ...DEFAULT_CONFIG, seed: 42, empireCount: 2 }, catalog)),
    ) as World;
    v5.saveVersion = 5;
    for (const empire of v5.empires) {
      for (const relation of Object.values(empire.relations)) {
        delete (relation as Partial<typeof relation>).proposal;
      }
    }
    // Rapport au format v5 : sans les champs de retour ajoutés en v13.
    v5.missionReports.push({
      id: v5.nextReportId,
      at: 0,
      empireId: 0,
      fleetId: 1,
      mission: 'transport',
      originPlanetId: v5.planets[0]!.id,
      targetCoord: v5.planets[1]!.coord,
      outcome: 'success',
      title: 'Transport',
      text: 'Cargaison livrée.',
      resources: { metal: 1000, crystal: 0, deuterium: 0 },
      shipsLost: {},
      shipsGained: {},
    } as unknown as MissionReport);
    v5.nextReportId += 1;
    const planetIds = v5.planets.map((planet) => planet.id);
    const reportIds = v5.missionReports.map((report) => report.id);
    const migrated = migrateWorld(v5);
    expect(migrated.world.saveVersion).toBe(19);
    expect(migrated.world.planets.map((planet) => planet.id)).toEqual(planetIds);
    expect(migrated.world.missionReports.map((report) => report.id)).toEqual(reportIds);
    expect(
      migrated.world.empires.every((empire) =>
        Object.values(empire.relations).every((relation) => relation.proposal === null),
      ),
    ).toBe(true);
    expect(migrated.warnings.some((warning) => warning.includes('v6'))).toBe(true);
  });

  it('refuse une v6 incohérente (planète dupliquée)', () => {
    const v6 = JSON.parse(
      JSON.stringify(createWorld({ ...DEFAULT_CONFIG, seed: 42, empireCount: 2 }, catalog)),
    ) as World;
    v6.planets.push(JSON.parse(JSON.stringify(v6.planets[0])));
    expect(() => migrateWorld(v6)).toThrow(/dupliquée/);
  });

  it('retire le dépôt d’alliance d’une sauvegarde antérieure', () => {
    const world = JSON.parse(
      JSON.stringify(createWorld({ ...DEFAULT_CONFIG, seed: 42, empireCount: 2 }, catalog)),
    ) as World;
    const planet = world.planets[0]!;
    (planet.buildings as unknown as Record<string, number>)['allianceDepot'] = 2;
    planet.buildingQueue.push({
      id: world.nextOrderId,
      buildingId: 'allianceDepot' as never,
      targetLevel: 3,
      startedAt: 0,
      finishAt: 1_000,
      durationMs: 1_000,
      costPaid: { metal: 0, crystal: 0, deuterium: 0 },
    });
    world.nextOrderId += 1;
    const migrated = migrateWorld(world);
    expect(
      (migrated.world.planets[0]!.buildings as unknown as Record<string, number>)['allianceDepot'],
    ).toBeUndefined();
    expect(migrated.world.planets[0]!.buildingQueue).toEqual([]);
    expect(migrated.warnings.some((warning) => warning.includes('Dépôt d’alliance'))).toBe(true);
  });

  it('migre une v4 en v6 sans perdre planètes, flottes ni combats', () => {
    const v4 = JSON.parse(
      JSON.stringify(createWorld({ ...DEFAULT_CONFIG, seed: 42, empireCount: 2 }, catalog)),
    ) as World;
    v4.saveVersion = 4;
    delete (v4 as Partial<World>).combatJournals;
    delete (v4 as Partial<World>).phalanxReports;
    for (const planet of v4.planets) {
      delete (planet as Partial<World['planets'][number]>).jumpGateReadyAt;
      delete (planet as Partial<World['planets'][number]>).moonDiameter;
    }
    delete (v4.stats as Partial<World['stats']>).moonsCreated;
    delete (v4.stats as Partial<World['stats']>).moonsDestroyed;
    const planetIds = v4.planets.map((planet) => planet.id);
    const stats = { ...v4.stats };
    const migrated = migrateWorld(v4);
    expect(migrated.world.saveVersion).toBe(19);
    expect(migrated.world.planets.map((planet) => planet.id)).toEqual(planetIds);
    expect(migrated.world.stats.combats).toBe(stats.combats);
    expect(migrated.world.stats.moonsCreated).toBe(0);
    expect(migrated.world.combatJournals).toEqual([]);
    expect(migrated.world.phalanxReports).toEqual([]);
    expect(migrated.world.planets.every((planet) => planet.jumpGateReadyAt === 0)).toBe(true);
  });
});

 describe('migration v9 -> v10', () => {
  it('realigne la version sans toucher au monde', () => {
    const world = createWorld({ ...DEFAULT_CONFIG, seed: 42, empireCount: 10 }, catalog);
    const clone = JSON.parse(JSON.stringify(world)) as World;
    clone.saveVersion = 9;
    const migrated = migrateWorld(clone);
    expect(migrated.world.saveVersion).toBe(19);
    expect(migrated.world.planets.map((planet) => planet.id)).toEqual(
      clone.planets.map((planet) => planet.id),
    );
  });
});

describe('migration v11 -> v14', () => {
  it('initialise Diplomatie artificielle, Comptoir diplomatique et Radar sans perdre le reste', () => {
    const world = JSON.parse(
      JSON.stringify(createWorld({ ...DEFAULT_CONFIG, seed: 42, empireCount: 3 }, catalog)),
    ) as World;
    world.saveVersion = 11;
    // Une v11 réelle précède v12, v13 et v14 : on retire les champs ajoutés.
    for (const empire of world.empires) {
      const research = empire.research as unknown as Record<string, number>;
      delete research['orbitalBallistics'];
      delete research['hypervelocityKinetics'];
      delete research['artificialDiplomacy'];
      empire.research.energyTechnology = 7;
    }
    for (const planet of world.planets) {
      const buildings = planet.buildings as unknown as Record<string, number>;
      delete buildings['diplomaticOutpost'];
      const defenses = planet.defenses as unknown as Record<string, number>;
      delete defenses['orbitalSentinel'];
      delete defenses['radar'];
      planet.buildings.metalMine = 9;
    }
    const planetIds = world.planets.map((planet) => planet.id);
    const resources = world.planets.map((planet) => planet.resources);

    const first = migrateWorld(world);
    expect(first.world.saveVersion).toBe(19);
    expect(first.world.planets.map((planet) => planet.id)).toEqual(planetIds);
    expect(first.world.planets.map((planet) => planet.resources)).toEqual(resources);
    for (const empire of first.world.empires) {
      expect(empire.research.artificialDiplomacy).toBe(0);
      expect(empire.research.energyTechnology).toBe(7);
    }
    for (const planet of first.world.planets) {
      expect(planet.buildings.diplomaticOutpost).toBe(0);
      expect(planet.buildings.metalMine).toBe(9);
      expect(planet.defenses.radar).toBe(0);
    }
    expect(first.warnings.some((warning) => warning.includes('v14'))).toBe(true);

    const again = migrateWorld(JSON.parse(JSON.stringify(first.world)));
    expect(again.world.saveVersion).toBe(19);
    expect(hashWorld(again.world)).toBe(hashWorld(first.world));
    expect(again.warnings.filter((warning) => warning.includes('v14'))).toHaveLength(0);
  });
});

describe('migration v15 -> v16', () => {
  it('ajoute le tuning par défaut sans toucher aux accruals ni aux files, idempotente', () => {
    const world = JSON.parse(
      JSON.stringify(createWorld({ ...DEFAULT_CONFIG, seed: 7, empireCount: 3, humanEmpireId: 0 }, catalog)),
    ) as World;
    world.saveVersion = 15;
    delete (world as Partial<World>).tuning;
    world.planets[0]!.lastAccrualMs = 1_234;
    const accruals = world.planets.map((planet) => planet.lastAccrualMs);
    const queues = world.planets.map((planet) => [planet.buildingQueue, planet.shipyardQueue]);
    const resources = world.planets.map((planet) => planet.resources);

    const first = migrateWorld(world);
    expect(first.world.saveVersion).toBe(19);
    expect(first.world.tuning).toEqual(DEFAULT_GAME_TUNING);
    expect(first.world.planets.map((planet) => planet.lastAccrualMs)).toEqual(accruals);
    expect(first.world.planets.map((planet) => [planet.buildingQueue, planet.shipyardQueue])).toEqual(queues);
    expect(first.world.planets.map((planet) => planet.resources)).toEqual(resources);
    expect(first.warnings.some((warning) => warning.includes('v16'))).toBe(true);

    const again = migrateWorld(JSON.parse(JSON.stringify(first.world)));
    expect(again.world.tuning).toEqual(DEFAULT_GAME_TUNING);
    expect(hashWorld(again.world)).toBe(hashWorld(first.world));
    expect(again.warnings.filter((warning) => warning.includes('v16'))).toHaveLength(0);
  });

  it('validateWorldV9 refuse un tuning absent, hors bornes ou non entier', () => {
    const world = createWorld({ ...DEFAULT_CONFIG, seed: 7, empireCount: 3 }, catalog);
    expect(() => validateWorldV9(world)).not.toThrow();

    const missing = JSON.parse(JSON.stringify(world)) as World;
    delete (missing as Partial<World>).tuning;
    expect(() => validateWorldV9(missing)).toThrow('tuning absent');

    const tooHigh = JSON.parse(JSON.stringify(world)) as World;
    tooHigh.tuning.economyPct = 9_000;
    expect(() => validateWorldV9(tooHigh)).toThrow('tuning economyPct invalide');

    const notInt = JSON.parse(JSON.stringify(world)) as World;
    notInt.tuning.fleetSpeedPct = 150.5;
    expect(() => validateWorldV9(notInt)).toThrow('tuning fleetSpeedPct invalide');
  });
});

const PHASE2_KEYS = ['calmDayProbPct', 'expeditionAmbushPct', 'rareDropChancePct', 'dailyRewardMultPct'] as const;

function v16World(): World {
  const world = JSON.parse(
    JSON.stringify(createWorld({ ...DEFAULT_CONFIG, seed: 42, empireCount: 10, humanEmpireId: 0 }, catalog)),
  ) as World;
  world.saveVersion = 16;
  delete (world as Partial<World>).adminEvents;
  for (const state of Object.values(world.retention)) delete (state as Partial<typeof state>).adminGifts;
  for (const key of PHASE2_KEYS) delete (world.tuning as Partial<typeof world.tuning>)[key];
  world.tuning.economyPct = 150;
  world.tuning.aiBluffTolerancePct = 60;
  world.planets[0]!.lastAccrualMs = 1_234;
  return world;
}

describe('migration v16 -> v17', () => {
  it('ajoute adminEvents, adminGifts et le tuning de phase 2 sans toucher au reste', () => {
    const world = v16World();
    const phase1 = { ...world.tuning };
    const accruals = world.planets.map((planet) => planet.lastAccrualMs);
    const resources = JSON.stringify(world.planets.map((planet) => planet.resources));
    const queues = JSON.stringify(world.planets.map((planet) => [planet.buildingQueue, planet.shipyardQueue]));
    const fleets = JSON.stringify(world.fleets);

    const { world: migrated, warnings } = migrateWorld(world);
    expect(migrated.saveVersion).toBe(19);
    expect(migrated.adminEvents).toEqual([]);
    expect(Object.keys(migrated.retention).length).toBeGreaterThan(0);
    for (const state of Object.values(migrated.retention)) expect(state.adminGifts).toEqual([]);
    for (const key of PHASE2_KEYS) expect(migrated.tuning[key]).toBe(DEFAULT_GAME_TUNING[key]);
    expect(migrated.tuning).toEqual({ ...DEFAULT_GAME_TUNING, ...phase1 });
    expect(migrated.planets.map((planet) => planet.lastAccrualMs)).toEqual(accruals);
    expect(JSON.stringify(migrated.planets.map((planet) => planet.resources))).toBe(resources);
    expect(JSON.stringify(migrated.planets.map((planet) => [planet.buildingQueue, planet.shipyardQueue]))).toBe(queues);
    expect(JSON.stringify(migrated.fleets)).toBe(fleets);
    expect(warnings.some((warning) => warning.includes('v17'))).toBe(true);
    expect(() => validateWorldV9(migrated)).not.toThrow();
  });

  it('idempotente : seconde migration sans avertissement ni changement', () => {
    const first = migrateWorld(v16World()).world;
    const json = JSON.stringify(first);
    const again = migrateWorld(JSON.parse(json));
    expect(again.warnings).toEqual([]);
    expect(JSON.stringify(again.world)).toBe(json);
    expect(again.world.planets[0]!.lastAccrualMs).toBe(1_234);
  });

  it('validateWorldV9 refuse adminEvents ou adminGifts absents', () => {
    const world = createWorld({ ...DEFAULT_CONFIG, seed: 42, empireCount: 10, humanEmpireId: 0 }, catalog);
    const noEvents = JSON.parse(JSON.stringify(world)) as World;
    delete (noEvents as Partial<World>).adminEvents;
    expect(() => validateWorldV9(noEvents)).toThrow('événements admin absents');
    const noGifts = JSON.parse(JSON.stringify(world)) as World;
    const state = Object.values(noGifts.retention)[0]!;
    delete (state as Partial<typeof state>).adminGifts;
    expect(() => validateWorldV9(noGifts)).toThrow('cadeaux admin absents');
  });

  it('clé de tuning inconnue ignorée sans crash, aiBluffTolerancePct conservé', () => {
    const world = v16World();
    (world.tuning as unknown as Record<string, number>)['cleInconnue'] = 7;
    const { world: migrated } = migrateWorld(world);
    expect(migrated.tuning.aiBluffTolerancePct).toBe(60);
    expect('cleInconnue' in migrated.tuning).toBe(false);
    expect(() => validateWorldV9(migrated)).not.toThrow();
  });
});

describe('migration v17 -> v18 (événements de monde)', () => {
  function v17World(): World {
    const world = createWorld({ ...DEFAULT_CONFIG, seed: 42, empireCount: 6, humanEmpireId: 0 }, catalog);
    const clone = JSON.parse(JSON.stringify(world)) as World;
    clone.saveVersion = 17;
    clone.nowMs = 10 * 86_400_000;
    clone.queue = clone.queue.filter((event) => event.kind !== 'worldEvent');
    const raw = clone as Partial<World>;
    delete raw.worldEvents;
    delete raw.nextWorldEventAtMs;
    delete raw.nextWorldEventSeq;
    return clone;
  }

  it('initialise sans événement rétroactif, planifie le prochain, idempotente', () => {
    const first = migrateWorld(v17World());
    expect(first.world.saveVersion).toBe(19);
    expect(first.world.worldEvents).toEqual([]);
    expect(first.world.nextWorldEventSeq).toBe(1);
    expect(first.world.nextWorldEventAtMs).toBeGreaterThan(first.world.nowMs);
    expect(first.warnings.some((warning) => warning.includes('v18'))).toBe(true);
    const json = JSON.stringify(first.world);
    const again = migrateWorld(JSON.parse(json));
    expect(JSON.stringify(again.world)).toBe(json);
  });

  it('validateWorldV9 refuse un monde v18 sans worldEvents', () => {
    const { world } = migrateWorld(v17World());
    delete (world as Partial<World>).worldEvents;
    expect(() => validateWorldV9(world)).toThrow('événements de monde absents');
  });
});
