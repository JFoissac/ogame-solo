import type { BuildingId, Catalog, Cost } from '@ogame/data';
import { buildingCost } from './formulas.ts';
import type { GameMs, Planet } from './types.ts';

/**
 * Bâtiments multi-exemplaires (D129).
 *
 * L'exemplaire 1 reste `planet.buildings[id]` (compatibilité des sauvegardes) ;
 * les exemplaires 2..N vivent dans `planet.buildingsExtra[id]`. Les autres
 * bâtiments restent uniques.
 */
export const MULTI_BUILDINGS = [
  'metalMine',
  'crystalMine',
  'deuteriumSynthesizer',
  'solarPlant',
] as const satisfies readonly BuildingId[];

/** Plafond d'exemplaires par type, exemplaire 1 compris. */
export const MAX_EXEMPLARS = 15;

export function isMultiBuilding(id: BuildingId): boolean {
  return (MULTI_BUILDINGS as readonly BuildingId[]).includes(id);
}

/** Niveaux de tous les exemplaires, exemplaire 1 en tête. */
export function buildingExemplars(planet: Planet, id: BuildingId): number[] {
  const extra = planet.buildingsExtra?.[id] ?? [];
  return [planet.buildings[id], ...extra];
}

export function exemplarCount(planet: Planet, id: BuildingId): number {
  return buildingExemplars(planet, id).length;
}

/** Exemplaires supplémentaires (2..N), hors exemplaire 1. */
export function extraCount(planet: Planet, id: BuildingId): number {
  return planet.buildingsExtra?.[id]?.length ?? 0;
}

/** Ordres `copy` de ce bâtiment en attente, tête de file comprise. */
export function pendingCopies(planet: Planet, id: BuildingId): number {
  let count = 0;
  for (const order of planet.buildingQueue) {
    if (order.buildingId === id && order.mode === 'copy') count += 1;
  }
  return count;
}

/** Exemplaire en cours de modernisation à l'instant `atMs`, 0-based. */
export function stoppedExemplar(planet: Planet, id: BuildingId, atMs: GameMs): number | null {
  const order = planet.buildingQueue[0];
  if (order === undefined) return null;
  if (order.buildingId !== id || order.mode !== 'modernize') return null;
  if (order.startedAt > atMs || order.finishAt <= atMs) return null;
  return order.exemplar ?? 0;
}

/** Niveaux qui produisent réellement à l'instant `atMs`. */
export function activeExemplarLevels(
  planet: Planet,
  id: BuildingId,
  atMs: GameMs,
): number[] {
  const levels = buildingExemplars(planet, id);
  const stopped = stoppedExemplar(planet, id, atMs);
  if (stopped === null) return levels;
  const out: number[] = [];
  for (let index = 0; index < levels.length; index += 1) {
    const level = levels[index] ?? 0;
    if (index === stopped) out.push(0);
    else out.push(level);
  }
  return out;
}

/**
 * Coût du N-ième exemplaire : coût du niveau 1 × 1,25^(N−1), arrondi entier
 * par défaut (plancher), ressource par ressource.
 */
export function copyCost(cat: Catalog, id: BuildingId, exemplarNumber: number): Cost {
  const base = buildingCost(cat, id, 1);
  const power = Math.max(0, Math.trunc(exemplarNumber) - 1);
  const num = 5 ** power;
  const den = 4 ** power;
  return {
    metal: Math.floor((base.metal * num) / den),
    crystal: Math.floor((base.crystal * num) / den),
    deuterium: Math.floor((base.deuterium * num) / den),
  };
}

/** Index (0-based) de l'exemplaire au niveau le plus bas. */
export function lowestExemplar(planet: Planet, id: BuildingId): {
  index: number;
  level: number;
} {
  const levels = buildingExemplars(planet, id);
  let index = 0;
  let level = levels[0] ?? 0;
  for (let cursor = 1; cursor < levels.length; cursor += 1) {
    const value = levels[cursor] ?? 0;
    if (value < level) {
      level = value;
      index = cursor;
    }
  }
  return { index, level };
}

/**
 * Niveaux projetés des exemplaires existants après prise en compte des ordres
 * `modernize` et `upgrade` déjà en file (hors nouvelles copies).
 */
export function projectedExemplars(planet: Planet, id: BuildingId): number[] {
  const levels = buildingExemplars(planet, id);
  for (const order of planet.buildingQueue) {
    if (order.buildingId !== id) continue;
    if (order.mode === 'modernize') {
      const idx = order.exemplar ?? 0;
      if (idx >= 0 && idx < levels.length) {
        levels[idx] = Math.max(levels[idx] ?? 0, order.targetLevel);
      }
    } else if (order.mode === undefined || order.mode === 'upgrade') {
      levels[0] = Math.max(levels[0] ?? 0, order.targetLevel);
    }
  }
  return levels;
}

/** Exemplaire existant au niveau projeté le plus bas (file incluse). */
export function lowestProjectedExemplar(planet: Planet, id: BuildingId): {
  index: number;
  level: number;
} {
  const levels = projectedExemplars(planet, id);
  let index = 0;
  let level = levels[0] ?? 0;
  for (let cursor = 1; cursor < levels.length; cursor += 1) {
    const value = levels[cursor] ?? 0;
    if (value < level) {
      level = value;
      index = cursor;
    }
  }
  return { index, level };
}

/** Indices 0-based des exemplaires déjà en file de modernisation pour ce bâtiment. */
export function queuedModernizeIndices(planet: Planet, id: BuildingId): number[] {
  const indices: number[] = [];
  for (const order of planet.buildingQueue) {
    if (order.buildingId === id && order.mode === 'modernize') {
      indices.push(order.exemplar ?? 0);
    }
  }
  return indices;
}

/** Nombre de champs occupés par les exemplaires supplémentaires. */
export function extraFieldsUsed(planet: Planet): number {
  let used = 0;
  for (const id of MULTI_BUILDINGS) used += extraCount(planet, id);
  return used;
}

/**
 * Champs réservés par la file : chaque ordre qui ajoute un palier consomme un
 * champ (construction d'un exemplaire ou amélioration), une modernisation non.
 */
export function queuedFieldReservation(planet: Planet): number {
  let count = 0;
  for (const order of planet.buildingQueue) {
    if (order.mode !== 'modernize') count += 1;
  }
  return count;
}
