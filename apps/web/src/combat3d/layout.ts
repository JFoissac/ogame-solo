import type { Catalog, UnitId } from '@ogame/data';
import { isDefenseId, isShipId } from '@ogame/data';

/**
 * Silhouettes procédurales du combat 3D.
 *
 * Le choix ne crée aucune règle : il ne fait que traduire en forme les
 * catégories déjà présentes dans le catalogue (`kind` des vaisseaux et `role`
 * des vaisseaux/défenses). Aucun type d'unité n'est inventé.
 */
export type Silhouette = 'screen' | 'fighter' | 'capital' | 'siege' | 'utility' | 'defense';

export function silhouetteForUnit(cat: Catalog, id: UnitId): Silhouette {
  if (isDefenseId(id) && cat.defenses[id] !== undefined) return 'defense';
  if (isShipId(id)) {
    const ship = cat.ships[id];
    if (ship === undefined) return 'fighter';
    if (ship.kind === 'civil') return 'utility';
    switch (ship.role) {
      case 'Écran':
        return 'screen';
      case 'Ligne':
      case 'Anti-écran':
        return 'fighter';
      case 'Anti-capitale':
      case 'Ultime':
        return 'capital';
      case 'Siège':
      case 'Siège lourd':
        return 'siege';
      default:
        return 'fighter';
    }
  }
  return 'fighter';
}

/** Nombre de colonnes d'un bloc d'escadron pour un effectif donné. */
export function formationColumns(count: number): number {
  if (count <= 1) return 1;
  return Math.ceil(Math.sqrt(count));
}
