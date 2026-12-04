import type { Catalog } from '@ogame/data';
import { zeroResources } from '../economy.ts';
import { schedule } from '../events.ts';
import { fleetSlowestSpeed } from '../formulas.ts';
import { distance, flightTimeMs } from '../math.ts';
import { accruePlanetWithRetention } from '../retention.ts';
import { findFleet, planetById } from '../state.ts';
import { totalShips } from '../formulas.ts';
import type { Fleet, GameMs, ResourcesMilli, World } from '../types.ts';
import { creditToPlanet } from './debris.ts';
import { coordLabel } from './navigation.ts';
import { recordMission } from './reports.ts';

/**
 * Retour d'une flotte et rappel en vol, remboursement carburant compris.
 * Extrait de `flight.ts`.
 */

export function startReturn(world: World, cat: Catalog, fleet: Fleet): void {
  const empire = world.empires[fleet.ownerId];
  if (empire === undefined) throw new Error('startReturn: empire inconnu');
  if (totalShips(fleet.ships) === 0) {
    // Aucun vaisseau ne revient : jamais de suppression muette, le joueur
    // reçoit un rapport « détruite » avec le butin perdu.
    recordMission(world, {
      empireId: empire.id,
      fleetId: fleet.id,
      mission: fleet.mission,
      originPlanetId: fleet.originPlanetId,
      targetCoord: fleet.targetCoord,
      outcome: 'destroyed',
      resources: { ...fleet.cargo },
      shipsLost: { ...fleet.ships },
      text: `Flotte détruite en ${coordLabel(fleet.targetCoord)} : aucun vaisseau ne revient.`,
      returnedAt: world.nowMs,
      shipsReturned: 0,
    });
    world.fleets = world.fleets.filter((item) => item.id !== fleet.id);
    return;
  }
  const origin = planetById(world, fleet.originPlanetId);
  const slowest = fleet.slowestSpeed > 0 ? fleet.slowestSpeed : fleetSlowestSpeed(cat, fleet.ships, empire.research);
  const travelMs = flightTimeMs(
    distance(origin.coord, fleet.targetCoord),
    slowest,
    fleet.speedPercent,
    1,
    world.tuning.fleetSpeedPct,
  );
  fleet.status = 'returning';
  const returnAt = world.nowMs + travelMs;
  fleet.returnAt = returnAt;
  schedule(world, { kind: 'fleetReturn', fleetId: fleet.id }, returnAt);
}

/**
 * Rappel d'une flotte. En vol, le carburant de la portion non parcourue est
 * remboursé une seule fois ; stationnée, la flotte revient sans nouveau
 * carburant. Le slot n'est libéré qu'à l'arrivée du retour.
 */
export function recallFleet(
  world: World,
  cat: Catalog,
  empireId: number,
  fleetId: number,
): { feesRefunded: ResourcesMilli; returnAt: GameMs } {
  const fleet = findFleet(world, fleetId);
  if (fleet === undefined) throw new Error('recallFleet: flotte inconnue');
  if (fleet.ownerId !== empireId) throw new Error('recallFleet: flotte étrangère');
  if (fleet.status === 'returning') throw new Error('recallFleet: flotte déjà en retour');
  const empire = world.empires[fleet.ownerId];
  if (empire === undefined) throw new Error('recallFleet: empire inconnu');
  const origin = planetById(world, fleet.originPlanetId);
  const refund = zeroResources();

  if (fleet.status === 'stationed') {
    const travelMs = flightTimeMs(
      distance(origin.coord, fleet.targetCoord),
      fleet.slowestSpeed > 0
        ? fleet.slowestSpeed
        : fleetSlowestSpeed(cat, fleet.ships, empire.research),
      fleet.speedPercent,
      1,
      world.tuning.fleetSpeedPct,
    );
    fleet.status = 'returning';
    fleet.stationedAt = null;
    fleet.returnAt = world.nowMs + travelMs;
    schedule(world, { kind: 'fleetReturn', fleetId: fleet.id }, fleet.returnAt);
    recordMission(world, {
      empireId,
      fleetId: fleet.id,
      mission: 'recall',
      originPlanetId: fleet.originPlanetId,
      targetCoord: fleet.targetCoord,
      outcome: 'success',
      text: `Flotte stationnée rappelée vers ${coordLabel(origin.coord)}.`,
    });
    return { feesRefunded: refund, returnAt: fleet.returnAt };
  }

  const total = fleet.arriveAt - fleet.departAt;
  const elapsed = world.nowMs - fleet.departAt;
  if (elapsed < 0 || elapsed >= total) throw new Error('recallFleet: flotte déjà arrivée');
  if (!fleet.fuelRefunded) {
    const refundMilli = Math.floor((fleet.fuelMilli * (total - elapsed)) / total);
    refund.deuterium = refundMilli;
    if (refundMilli > 0) {
      accruePlanetWithRetention(world, cat, origin, empire.research, world.nowMs);
      creditToPlanet(cat, origin, refund);
    }
    fleet.fuelRefunded = true;
  }
  const returnMs = elapsed;
  fleet.status = 'returning';
  fleet.returnAt = world.nowMs + returnMs;
  schedule(world, { kind: 'fleetReturn', fleetId: fleet.id }, fleet.returnAt);
  recordMission(world, {
    empireId,
    fleetId: fleet.id,
    mission: 'recall',
    originPlanetId: fleet.originPlanetId,
    targetCoord: fleet.targetCoord,
    outcome: 'success',
    resources: refund,
    text:
      `Flotte rappelée à ${Math.floor((elapsed * 100) / total)} % du trajet ; ` +
      `${Math.floor(refundMilliLabel(refund))} deutérium remboursés.`,
  });
  return { feesRefunded: refund, returnAt: fleet.returnAt };
}

function refundMilliLabel(resources: ResourcesMilli): number {
  return Math.floor(resources.deuterium / 1000);
}
