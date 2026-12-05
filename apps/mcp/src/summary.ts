import type { Catalog } from '@ogame/data';
import { DAY_MS, DEFAULT_GAME_TUNING, computePlanetEconomy, type GameTuning, type ResourcesMilli, type World } from '@ogame/sim';

const MAX_PLANETS = 6;
const MAX_QUEUE = 3;

type Units = { metal: number; crystal: number; deuterium: number };

export interface GameSummary {
  day: number;
  gameMs: number;
  hash: string;
  seq: number;
  saveVersion: number;
  started: boolean;
  planets: {
    id: number;
    coord: string;
    name: string;
    resources: Units;
    ratesPerHour: Units | null;
    queue: { b: string; lvl: number; finMs: number }[];
  }[];
  research: { active: string | null; queue: number };
  fleets: { enVol: number; attaquesEntrantes: number };
  retention: {
    jour: number | null;
    cadeauDisponible: boolean;
    cadeauxNonReclames: number;
    evenementDuJour: string | null;
  };
  /** Réglages différents du défaut seulement (budget de tokens). */
  tuning: Partial<GameTuning>;
  llm: { messages: number; cout24h: number };
}

export const units = (milli: ResourcesMilli): Units => ({
  metal: Math.floor(milli.metal / 1000),
  crystal: Math.floor(milli.crystal / 1000),
  deuterium: Math.floor(milli.deuterium / 1000),
});

export function buildSummary(
  world: World,
  cat: Catalog,
  options: { seq?: number; hash?: string; llm?: { messages: number; cout24h: number } } = {},
): GameSummary {
  const human = world.humanEmpireId;
  const empire = human === null ? undefined : world.empires[human];
  const retention = human === null ? undefined : world.retention[String(human)];
  const owned = world.planets.filter((planet) => human !== null && planet.ownerId === human);
  const ownedIds = new Set(owned.map((planet) => planet.id));
  const tuning: Partial<GameTuning> = {};
  for (const key of Object.keys(DEFAULT_GAME_TUNING) as (keyof GameTuning)[]) {
    if (world.tuning[key] !== DEFAULT_GAME_TUNING[key]) tuning[key] = world.tuning[key];
  }
  return {
    day: Math.floor(world.nowMs / DAY_MS),
    gameMs: world.nowMs,
    hash: options.hash ?? '',
    seq: options.seq ?? 0,
    saveVersion: world.saveVersion,
    started: human !== null,
    planets: owned.slice(0, MAX_PLANETS).map((planet) => ({
      id: planet.id,
      coord: `${planet.coord.galaxy}:${planet.coord.system}:${planet.coord.position}`,
      name: planet.name,
      resources: units(planet.resources),
      ratesPerHour:
        empire === undefined
          ? null
          : units(computePlanetEconomy(cat, planet, empire.research, world.nowMs, world.tuning, world.adminEvents).ratesMilli),
      queue: planet.buildingQueue
        .slice(0, MAX_QUEUE)
        .map((order) => ({ b: order.buildingId, lvl: order.targetLevel, finMs: order.finishAt })),
    })),
    research: {
      active: empire?.researchOrder?.researchId ?? null,
      queue: empire?.researchQueue.length ?? 0,
    },
    fleets: {
      enVol: world.fleets.filter((fleet) => fleet.ownerId === human).length,
      attaquesEntrantes: world.fleets.filter(
        (fleet) =>
          fleet.ownerId !== human &&
          fleet.mission === 'attack' &&
          fleet.targetPlanetId !== null &&
          ownedIds.has(fleet.targetPlanetId),
      ).length,
    },
    retention: {
      jour: retention?.day ?? null,
      cadeauDisponible: retention !== undefined && retention.lastClaimedDay !== retention.day,
      cadeauxNonReclames: (retention?.adminGifts ?? []).filter((gift) => gift.claimedAtMs === null).length,
      evenementDuJour: retention?.event?.kind ?? null,
    },
    tuning,
    llm: options.llm ?? { messages: 0, cout24h: 0 },
  };
}

/** Estimation locale (≈ 4 caractères par token), comme l'ordre de grandeur du serveur. */
export function estimateSummaryTokens(summary: unknown): number {
  return Math.ceil(JSON.stringify(summary).length / 4);
}
