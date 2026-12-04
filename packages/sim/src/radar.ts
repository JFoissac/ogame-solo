import type { EmpireId, Fleet, World } from './types.ts';

/** Portée du radar : un niveau par système, borné entre 0 et 5. */
export function radarRange(level: number): number {
  if (!Number.isFinite(level)) return 0;
  const floored = Math.floor(level);
  if (floored <= 0) return 0;
  return Math.min(5, floored);
}

/**
 * Un raid est détecté si la planète ciblée a un radar ≥ 1, dans la même
 * galaxie, et si |système cible − système d'origine| ≤ niveau du radar.
 */
export function isRaidDetected(world: World, fleet: Fleet): boolean {
  if (fleet.targetPlanetId === null) return false;
  const target = world.planets.find((planet) => planet.id === fleet.targetPlanetId);
  if (target === undefined) return false;
  const level = radarRange(target.defenses.radar);
  if (level < 1) return false;
  const origin = world.planets.find((planet) => planet.id === fleet.originPlanetId);
  if (origin === undefined) return false;
  if (origin.coord.galaxy !== target.coord.galaxy) return false;
  return Math.abs(target.coord.system - origin.coord.system) <= level;
}

/**
 * Raids ennemis vers les planètes de `empireId`, vus par le radar de la
 * planète ciblée. Même filtre que le bandeau : propriétaire ≠ empire,
 * mission `attack`, statut `outbound`, cible possédée.
 */
export function detectedRaids(world: World, empireId: EmpireId): Fleet[] {
  const ownIds = new Set(
    world.planets.filter((planet) => planet.ownerId === empireId).map((planet) => planet.id),
  );
  return world.fleets
    .filter(
      (fleet) =>
        fleet.ownerId !== empireId &&
        fleet.mission === 'attack' &&
        fleet.status === 'outbound' &&
        fleet.targetPlanetId !== null &&
        ownIds.has(fleet.targetPlanetId),
    )
    .filter((fleet) => isRaidDetected(world, fleet))
    .sort((a, b) => a.arriveAt - b.arriveAt);
}
