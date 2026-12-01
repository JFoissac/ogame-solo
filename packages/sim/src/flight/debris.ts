import { planetCapacity } from '../economy.ts';
import type { Catalog } from '@ogame/data';
import type { DebrisField, Planet, ResourcesMilli, World } from '../types.ts';
import type { FleetTarget } from './navigation.ts';

/** Champs de débris et crédit plafonné sur une planète. Extrait de `flight.ts`. */

export function findDebrisField(
  world: World,
  coord: FleetTarget['coord'],
): DebrisField | undefined {
  return world.debrisFields.find(
    (field) =>
      field.galaxy === coord.galaxy &&
      field.system === coord.system &&
      field.position === coord.position,
  );
}

export function debrisValue(field: DebrisField): number {
  return field.metal + field.crystal;
}

/** Ajoute (ou crée) un champ de débris à une coordonnée, en unités. */
export function addDebris(
  world: World,
  coord: FleetTarget['coord'],
  metal: number,
  crystal: number,
): void {
  if (metal <= 0 && crystal <= 0) return;
  const existing = findDebrisField(world, coord);
  if (existing !== undefined) {
    existing.metal += Math.max(0, metal);
    existing.crystal += Math.max(0, crystal);
    return;
  }
  world.debrisFields.push({
    galaxy: coord.galaxy,
    system: coord.system,
    position: coord.position,
    metal: Math.max(0, metal),
    crystal: Math.max(0, crystal),
  });
}

/** Crédite des ressources sur une planète, en clampant au stockage. */
export function creditToPlanet(
  cat: Catalog,
  planet: Planet,
  resources: ResourcesMilli,
): ResourcesMilli {
  const caps = planetCapacity(cat, planet);
  const credited = {
    metal: Math.max(0, Math.min(caps.metal - planet.resources.metal, resources.metal)),
    crystal: Math.max(0, Math.min(caps.crystal - planet.resources.crystal, resources.crystal)),
    deuterium: Math.max(
      0,
      Math.min(caps.deuterium - planet.resources.deuterium, resources.deuterium),
    ),
  };
  planet.resources.metal += credited.metal;
  planet.resources.crystal += credited.crystal;
  planet.resources.deuterium += credited.deuterium;
  planet.overflowLost.metal += resources.metal - credited.metal;
  planet.overflowLost.crystal += resources.crystal - credited.crystal;
  planet.overflowLost.deuterium += resources.deuterium - credited.deuterium;
  return credited;
}
