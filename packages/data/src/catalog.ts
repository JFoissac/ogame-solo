import { buildings } from './buildings.ts';
import { planetFieldsByPosition, planetTempByPosition, storageCapacity } from './capacity.ts';
import { defenses } from './defenses.ts';
import { DEFENSE_IDS, SHIP_IDS, isDefenseId, isShipId } from './ids.ts';
import type { BuildingId, DefenseId, ItemId, ResearchId, ShipId, UnitId } from './ids.ts';
import { items } from './items.ts';
import { research } from './research.ts';
import { ships } from './ships.ts';
import type { BuildingDef, Catalog, DefenseDef, ItemDef, ResearchDef, ShipDef } from './types.ts';

/** Version du ruleset : à incrémenter dès qu'une valeur du catalogue change. */
export const CATALOG_VERSION = 'ruleset-4';

/**
 * Catalogue complet et figé du jeu.
 *
 * `satisfies Catalog` garantit à la compilation que chaque `Record` couvre tous
 * les ids (un id manquant est une erreur de type) et que le contrat de
 * `Catalog` est respecté.
 */
export const catalog = {
  version: CATALOG_VERSION,
  buildings,
  research,
  ships,
  defenses,
  items,
  storageCapacity,
  planetFieldsByPosition,
  planetTempByPosition,
  // Production de base d'une planète, non coupée par le manque d'énergie
  // (MECANIQUES §2.1). Relevée pour le début de partie : 120 métal,
  // 90 cristal et 40 deutérium par heure.
  baseProductionPerHour: { metal: 120, crystal: 90, deuterium: 40 },
} satisfies Catalog;

/** Tous les ids d'unités constructibles au chantier : vaisseaux puis défenses. */
export const allUnitIds: readonly UnitId[] = [...SHIP_IDS, ...DEFENSE_IDS];

export function getBuilding(id: BuildingId): BuildingDef {
  return catalog.buildings[id];
}

export function getResearch(id: ResearchId): ResearchDef {
  return catalog.research[id];
}

export function getShip(id: ShipId): ShipDef {
  return catalog.ships[id];
}

export function getDefense(id: DefenseId): DefenseDef {
  return catalog.defenses[id];
}

export function getItem(id: ItemId): ItemDef {
  return catalog.items[id];
}

/** Retourne la définition d'un vaisseau ou d'une défense. */
export function getUnit(id: UnitId): ShipDef | DefenseDef {
  if (isShipId(id)) return catalog.ships[id];
  if (isDefenseId(id)) return catalog.defenses[id];
  throw new Error(`Unité inconnue : ${String(id)}`);
}

/** true si l'unité est un vaisseau (et non une défense). */
export function isShipUnit(id: UnitId): id is ShipId {
  return isShipId(id);
}
