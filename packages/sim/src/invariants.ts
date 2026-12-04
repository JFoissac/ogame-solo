import { totalShips } from './formulas.ts';
import type { World } from './types.ts';

/**
 * Invariants de flotte (lot A, v13).
 *
 * Une flotte qui contient au moins un vaisseau doit toujours avoir une suite :
 * - `outbound` : un événement `fleetArrive` planifié à son heure d'arrivée ;
 * - `returning` : une heure de retour et l'événement `fleetReturn` correspondant ;
 * - `stationed` : un instant de stationnement.
 *
 * Une flotte sans vaisseau est transitoire (elle vient d'être détruite) et ne
 * doit pas survivre à la résolution de l'arrivée. Ces contrôles sont en lecture
 * seule : ils ne modifient ni le monde ni le hash de simulation.
 */
export function fleetInvariantViolations(world: World): string[] {
  const violations: string[] = [];
  const arrivals = new Set<number>();
  const returns = new Set<number>();
  for (const event of world.queue) {
    if (event.kind === 'fleetArrive') arrivals.add(event.fleetId);
    else if (event.kind === 'fleetReturn') returns.add(event.fleetId);
  }
  for (const fleet of world.fleets) {
    if (totalShips(fleet.ships) === 0) continue;
    if (fleet.status === 'stationed') {
      if (fleet.stationedAt === null) {
        violations.push(`flotte ${fleet.id} stationnée sans instant de stationnement`);
      }
      continue;
    }
    if (fleet.status === 'returning') {
      if (fleet.returnAt === null) {
        violations.push(`flotte ${fleet.id} en retour sans heure de retour`);
      } else if (!returns.has(fleet.id)) {
        violations.push(`flotte ${fleet.id} en retour sans événement fleetReturn`);
      }
      continue;
    }
    if (!arrivals.has(fleet.id)) {
      violations.push(`flotte ${fleet.id} en vol sans événement fleetArrive`);
    }
  }
  return violations;
}

/** Lève si le monde viole un invariant de flotte ; message lisible pour `verify`. */
export function assertFleetInvariants(world: World): void {
  const violations = fleetInvariantViolations(world);
  if (violations.length > 0) {
    throw new Error(`Invariant de flotte violé : ${violations.join(' ; ')}`);
  }
}
