import {
  BUILDING_IDS,
  DEFENSE_IDS,
  RESEARCH_IDS,
  SHIP_IDS,
  type BuildingId,
  type Catalog,
  type DefenseId,
  type ResearchId,
  type ShipId,
} from '@ogame/data';
import { nextEliminationCheckAt, schedule } from './events.ts';
import { initRetention } from './retention.ts';
import { deriveRng, nextInt, nextRange } from './rng.ts';
import { DEFAULT_GAME_TUNING } from './tuning.ts';
import { scheduleNextWorldEvent } from './worldEvents.ts';
import type {
  BuildingLevels,
  DefenseCounts,
  Empire,
  PersonalityId,
  Planet,
  ResearchLevels,
  ResourcesMilli,
  ShipCounts,
  SimConfig,
  World,
} from './types.ts';

const EMPIRE_NAMES = [
  'Dominion Aldébaran',
  'Consortium de Véga',
  'Ligue de Proxima',
  'Hégémonie de Rigel',
  'Cercle de Taygeta',
  'Sultanat d’Antarès',
  'Confédération de Deneb',
  'Ordre de Canopus',
  'Cartel de Sirius',
  'République d’Altair',
];

const PERSONALITY_CYCLE: readonly PersonalityId[] = [
  'miner',
  'raider',
  'explorer',
  'builder',
  'opportunist',
  'miner',
  'raider',
  'explorer',
  'builder',
  'opportunist',
];

export function zeroBuildings(): BuildingLevels {
  const record = {} as BuildingLevels;
  for (const id of BUILDING_IDS) record[id] = 0;
  return record;
}

export function zeroResearch(): ResearchLevels {
  const record = {} as ResearchLevels;
  for (const id of RESEARCH_IDS) record[id] = 0;
  return record;
}

export function zeroShips(): ShipCounts {
  const record = {} as ShipCounts;
  for (const id of SHIP_IDS) record[id] = 0;
  return record;
}

export function zeroDefenses(): DefenseCounts {
  const record = {} as DefenseCounts;
  for (const id of DEFENSE_IDS) record[id] = 0;
  return record;
}

export function zeroMilli(): ResourcesMilli {
  return { metal: 0, crystal: 0, deuterium: 0 };
}

/** Valeurs de départ, TODO(source) — DECISIONS D15. */
export const DEFAULT_CONFIG: SimConfig = {
  seed: 42,
  empireCount: 10,
  galaxySystems: 80,
  positions: 15,
  start: {
    metal: 5_000,
    crystal: 3_000,
    deuterium: 1_000,
    buildings: {
      metalMine: 3,
      crystalMine: 2,
      solarPlant: 3,
      roboticsFactory: 1,
    },
  },
  humanEmpireId: null,
  aiPerception: 'estimated',
  aiDirector: true,
  journalLimit: 30_000,
};

function createEmpire(id: number, cat: Catalog): Empire {
  void cat;
  const relations: Empire['relations'] = {};
  return {
    id,
    name: EMPIRE_NAMES[id % EMPIRE_NAMES.length] ?? `Empire ${id + 1}`,
    personality: PERSONALITY_CYCLE[id % PERSONALITY_CYCLE.length] ?? 'miner',
    posture: 'expand',
    research: zeroResearch(),
    researchOrder: null,
    researchQueue: [],
    relations,
    stats: {
      shipsBuilt: 0,
      shipsLost: 0,
      defensesBuilt: 0,
      defensesLost: 0,
      attacksLaunched: 0,
      attacksWon: 0,
      attacksLost: 0,
      raidsSurvived: 0,
      coloniesFounded: 0,
      resourcesLooted: 0,
      resourcesLost: 0,
      peakPower: 0,
      declaredWars: 0,
    },
    lastPower: 0,
    lastAttackedAt: null,
    lastAttackerId: null,
    lastRaidAt: null,
    lastRaidTargetId: null,
    lastRaidTargetAt: null,
    intel: {},
    memory: [],
    plan: null,
    foundedAt: 0,
    lastFleetAt: null,
    lastCombatAt: null,
    lastColonyAt: null,
    lastTransportAt: null,
    alive: true,
    tokens: 0,
    tokenRemainder: 0,
    tokenAccrualAtMs: 0,
  };
}

function createHomeworld(
  empire: Empire,
  cat: Catalog,
  id: number,
  coord: { galaxy: number; system: number; position: number },
  start: SimConfig['start'],
  rng: { s: number },
): Planet {
  const temp = cat.planetTempByPosition[coord.position];
  if (temp === undefined) throw new Error(`createHomeworld: position ${coord.position} hors table`);
  const maxTemp = nextRange(rng, temp.min, temp.max);
  const buildings = zeroBuildings();
  for (const [key, level] of Object.entries(start.buildings) as [BuildingId, number][]) {
    buildings[key] = level;
  }
  return {
    id,
    ownerId: empire.id,
    name: `${empire.name} — Capitale`,
    coord,
    isMoon: false,
    moonDiameter: null,
    fields: 163,
    maxTemp,
    minTemp: maxTemp - 40,
    buildings,
    defenses: zeroDefenses(),
    ships: zeroShips(),
    resources: {
      metal: start.metal * 1000,
      crystal: start.crystal * 1000,
      deuterium: start.deuterium * 1000,
    },
    accrualRemainder: zeroMilli(),
    overflowLost: zeroMilli(),
    lastAccrualMs: 0,
    buildingQueue: [],
    buildingPreorders: [],
    preorderCheckAtMs: null,
    shipyardQueue: [],
    colonizedAt: 0,
    jumpGateReadyAt: 0,
  };
}

export function createWorld(config: SimConfig, cat: Catalog): World {
  if (!Number.isInteger(config.seed)) throw new Error('createWorld: graine non entière');
  if (config.empireCount < 1) throw new Error('createWorld: empireCount doit être >= 1');
  if (config.empireCount > PERSONALITY_CYCLE.length) {
    throw new Error(`createWorld: au plus ${PERSONALITY_CYCLE.length} empires`);
  }
  if (config.galaxySystems < config.empireCount * 3) {
    throw new Error('createWorld: galaxie trop petite pour les empires');
  }
  if (config.galaxySystems < 64) {
    throw new Error('createWorld: la disposition des capitales exige au moins 64 systèmes (D46)');
  }
  const humanEmpireId = config.humanEmpireId ?? null;
  if (
    humanEmpireId !== null &&
    (!Number.isInteger(humanEmpireId) || humanEmpireId < 0 || humanEmpireId >= config.empireCount)
  ) {
    throw new Error(
      `createWorld: humanEmpireId ${humanEmpireId} hors bornes 0..${config.empireCount - 1}`,
    );
  }

  const world: World = {
    seed: config.seed,
    catalogVersion: cat.version,
    saveVersion: 19,
    tuning: { ...DEFAULT_GAME_TUNING },
    adminEvents: [],
    humanEmpireId,
    nowMs: 0,
    plannedEndMs: 0,
    nextEntityId: 1,
    nextOrderId: 1,
    nextPreorderId: 1,
    nextEventSeq: 1,
    nextCombatId: 1,
    nextReportId: 1,
    empires: [],
    planets: [],
    fleets: [],
    queue: [],
    rng: deriveRng(config.seed, 0, 0),
    stats: {
      combats: 0,
      shipsDestroyed: 0,
      debrisMetal: 0,
      debrisCrystal: 0,
      resourcesLooted: 0,
      coloniesFounded: 0,
      warsDeclared: 0,
      peacesSigned: 0,
      storageFullEvents: 0,
      energyCrises: 0,
      aiDecisionErrors: 0,
      moonsCreated: 0,
      moonsDestroyed: 0,
    },
    journal: [],
    combats: [],
    combatJournals: [],
    debrisFields: [],
    phalanxReports: [],
    missionReports: [],
    milestones: [],
    aiLastError: null,
    ai: {
      perception: config.aiPerception ?? 'estimated',
      director: config.aiDirector ?? true,
    },
    director: { lastRunAt: 0, lastIncidentAt: null, incidents: 0 },
    retention: {},
    worldEvents: [],
    nextWorldEventAtMs: null,
    nextWorldEventSeq: 1,
  };

  for (let i = 0; i < config.empireCount; i += 1) {
    const empire = createEmpire(i, cat);
    if (i === humanEmpireId) empire.tokens = 180_000;
    world.empires.push(empire);

    const rng = deriveRng(config.seed, 1, i);
    // D46 : les dix capitales vivent dans les systèmes 1..64, espacées de 7.
    // Toutes les paires restent <= 8 685 (portée Ordinateur 10 = 9 000), et
    // chaque capitale atteint au moins trois rivales à portée Ordinateur 0 (6 000).
    const system = 1 + i * 7;
    const position = nextRange(rng, 4, 12);
    const planetId = world.nextEntityId;
    world.nextEntityId += 1;
    const planet = createHomeworld(
      empire,
      cat,
      planetId,
      { galaxy: 1, system, position },
      config.start,
      deriveRng(config.seed, 2, i),
    );
    world.planets.push(planet);

    if (i !== humanEmpireId) {
      schedule(
        world,
        { kind: 'aiOps', empireId: i },
        nextInt(deriveRng(config.seed, 3, i), 1_800_000),
      );
      schedule(
        world,
        { kind: 'aiStrategy', empireId: i },
        3_600_000 + nextInt(deriveRng(config.seed, 4, i), 18_000_000),
      );
      schedule(
        world,
        { kind: 'aiDiplomacy', empireId: i },
        21_600_000 + nextInt(deriveRng(config.seed, 5, i), 21_600_000),
      );
    }
  }

  // Relations initiales : tout le monde neutre.
  for (const a of world.empires) {
    for (const b of world.empires) {
      if (a.id === b.id) continue;
      a.relations[String(b.id)] = {
        state: 'neutral',
        score: 0,
        grudge: 0,
        lastChangeAt: 0,
        warsDeclared: 0,
        peaceOffers: 0,
        lastBetrayalAt: null,
        proposal: null,
      };
    }
  }

  if (world.ai.director) {
    schedule(world, { kind: 'director' }, 7 * 86_400_000);
  }

  // Intel initiale : uniquement les informations publiques minimales.
  for (const a of world.empires) {
    for (const b of world.empires) {
      if (a.id === b.id) continue;
      a.intel[String(b.id)] = {
        empireId: b.id,
        power: 0,
        planets: 1,
        updatedAt: 0,
        planetsIntel: {},
      };
    }
  }

  world.retention = initRetention(world);
  scheduleNextWorldEvent(world);
  schedule(world, { kind: 'eliminationCheck' }, nextEliminationCheckAt(0));
  return world;
}

export function planetById(world: World, id: number): Planet {
  const planet = world.planets.find((p) => p.id === id);
  if (planet === undefined) throw new Error(`planetById: planète inconnue ${id}`);
  return planet;
}

export function empireById(world: World, id: number): Empire {
  const empire = world.empires.find((e) => e.id === id);
  if (empire === undefined) throw new Error(`empireById: empire inconnu ${id}`);
  return empire;
}

export function findFleet(world: World, id: number): World['fleets'][number] | undefined {
  return world.fleets.find((fleet) => fleet.id === id);
}

export function empirePlanets(world: World, empireId: number): Planet[] {
  // Les lunes ne comptent ni comme colonies, ni dans les boucles IA : elles
  // restent visibles via `world.planets` pour l'UI et les flottes.
  return world.planets.filter(
    (planet) => planet.ownerId === empireId && !planet.isMoon && planet.ruined !== true,
  );
}

export function nextId(world: World): number {
  const id = world.nextEntityId;
  world.nextEntityId += 1;
  return id;
}

export function nextOrderId(world: World): number {
  const id = world.nextOrderId;
  world.nextOrderId += 1;
  return id;
}

export function nextReportId(world: World): number {
  const id = world.nextReportId;
  world.nextReportId += 1;
  return id;
}

/** Sous-ensemble typé d'un record de niveaux, sans zéro. */
export function levelsOf(record: BuildingLevels | ResearchLevels): [string, number][] {
  return Object.entries(record).filter(([, level]) => level > 0);
}

export function shipIds(): readonly ShipId[] {
  return SHIP_IDS;
}

export function defenseIds(): readonly DefenseId[] {
  return DEFENSE_IDS;
}

export function researchIds(): readonly ResearchId[] {
  return RESEARCH_IDS;
}
