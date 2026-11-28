import type { Catalog } from '@ogame/data';
import { totalResourceValue } from '../economy.ts';
import type {
  Empire,
  EmpireIntel,
  GameMs,
  MemoryEntry,
  MemoryKind,
  Planet,
  PlanetIntel,
} from '../types.ts';

const DAY = 86_400_000;
const MAX_PLANET_INTEL = 12;
const MAX_MEMORY = 5;

/** Portée de raid, dépendante de l'ordinateur. Hypothèse de simulation (D37). */
export function raidRange(computerTechnology: number): number {
  return Math.min(12_000, 6_000 + 300 * Math.max(0, computerTechnology));
}

/** Protection de début : 7 jours après la fondation, tous empires (D37). */
export function isStartingProtected(nowMs: GameMs, foundedAt: GameMs): boolean {
  return nowMs - foundedAt < 7 * DAY;
}

export function emptyEmpireIntel(empireId: number, planets = 1): EmpireIntel {
  return { empireId, power: 0, planets, updatedAt: 0, planetsIntel: {} };
}

/**
 * Estimation de puissance d'une planète à partir de la dernière observation.
 * Coefficients = hypothèses de simulation, pas des règles OGame (D19/D37).
 */
export function estimatePlanetPower(
  intel: PlanetIntel | undefined,
  empireIntel: EmpireIntel,
  nowMs: GameMs,
): number {
  if (intel === undefined) {
    const perPlanet = empireIntel.power / Math.max(1, empireIntel.planets);
    return Math.floor((perPlanet * 120) / 100);
  }
  const ageDays = Math.max(0, Math.floor((nowMs - intel.observedAt) / DAY));
  let factor = 115;
  if (ageDays >= 2 && ageDays <= 7) factor = 115 + 5 * ageDays;
  else if (ageDays > 7) factor = 150;
  return Math.floor((intel.militaryPower * factor) / 100);
}

/** Butin espéré en milli-unités. Le butin réel n'est connu qu'après le raid. */
export function estimateLoot(intel: PlanetIntel | undefined, cargoCapacityUnits: number): number {
  const capacityMilli = Math.max(0, cargoCapacityUnits) * 1000;
  if (intel === undefined) return Math.floor((capacityMilli * 25) / 100);
  return Math.min(
    capacityMilli,
    Math.max(5_000, Math.floor((intel.resources * 50) / 100)) * 1000,
  );
}

/** Rafraîchit uniquement les informations publiques d'un rival. */
export function refreshPublicIntel(
  empire: Empire,
  other: Empire,
  planets: number,
  nowMs: GameMs,
): void {
  const entry = empire.intel[String(other.id)] ?? emptyEmpireIntel(other.id, planets);
  entry.empireId = other.id;
  entry.power = other.lastPower;
  entry.planets = Math.max(1, planets);
  entry.updatedAt = nowMs;
  empire.intel[String(other.id)] = entry;
}

/** Enregistre une observation privée, bornée à 12 planètes par rival. */
export function observePlanet(
  empire: Empire,
  target: Planet,
  militaryPower: number,
  resources: number,
  nowMs: GameMs,
): void {
  const key = String(target.ownerId);
  const entry = empire.intel[key] ?? emptyEmpireIntel(target.ownerId);
  entry.planetsIntel[String(target.id)] = {
    planetId: target.id,
    observedAt: nowMs,
    militaryPower,
    // Précision volontairement grossière : une observation ne doit pas
    // dépendre des fractions de production perdues au plafond entre deux
    // découpages de rattrapage.
    resources: Math.floor(resources / 1000) * 1000,
  };
  const ids = Object.keys(entry.planetsIntel);
  if (ids.length > MAX_PLANET_INTEL) {
    ids.sort((a, b) => {
      const pa = entry.planetsIntel[a];
      const pb = entry.planetsIntel[b];
      if (pa === undefined || pb === undefined) return a.localeCompare(b);
      return pa.observedAt === pb.observedAt
        ? pa.planetId - pb.planetId
        : pa.observedAt - pb.observedAt;
    });
    for (const id of ids.slice(0, ids.length - MAX_PLANET_INTEL)) {
      delete entry.planetsIntel[id];
    }
  }
  empire.intel[key] = entry;
}

export function planetIntelOf(empire: Empire, target: Planet): PlanetIntel | undefined {
  return empire.intel[String(target.ownerId)]?.planetsIntel[String(target.id)];
}

export function addMemory(empire: Empire, entry: MemoryEntry): void {
  empire.memory.push(entry);
  while (empire.memory.length > MAX_MEMORY) empire.memory.shift();
}

export function hasRecentMemory(
  empire: Empire,
  kind: MemoryKind,
  otherId: number | null,
  nowMs: GameMs,
  withinMs: number,
): boolean {
  return empire.memory.some(
    (entry) =>
      entry.kind === kind &&
      (otherId === null || entry.otherId === otherId) &&
      nowMs - entry.at <= withinMs,
  );
}

/** Helper de rapport : total des ressources d'une planète, sans mutation. */
export function observedResources(target: Planet): number {
  return totalResourceValue(target.resources);
}

/** Conserve l'import Catalog pour les appelants qui construisent l'intel. */
export type IntelCatalog = Catalog;
