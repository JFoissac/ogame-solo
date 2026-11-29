import type { Catalog, UnitId, BuildingId, ResearchId, ShipId } from '@ogame/data';
import { enqueueBuilding, cancelBuilding, enqueueResearch, cancelResearch, enqueueUnit, cancelUnit } from './rules.ts';
import { launchFleet, recallFleet } from './flight.ts';
import { jumpFleet, scanPhalanx } from './moon.ts';
import { declareWar, proposeAlliance, proposePeace, respondProposal } from './playerDiplomacy.ts';
import type { Coord, GameMs, ResourcesMilli, World } from './types.ts';

export type CommandErrorCode =
  | 'REQUIREMENTS'
  | 'RESOURCES'
  | 'FIELDS'
  | 'QUEUE'
  | 'FLEET_SLOTS'
  | 'FUEL'
  | 'CARGO'
  | 'TARGET'
  | 'FLEET'
  | 'MOON'
  | 'DIPLOMACY'
  | 'UNKNOWN';

export type PlayerCommand =
  | { type: 'selectPlanet'; planetId: number }
  | { type: 'enqueueBuilding'; planetId: number; buildingId: BuildingId }
  | { type: 'cancelBuilding'; planetId: number; orderId: number }
  | { type: 'enqueueResearch'; researchId: ResearchId }
  | { type: 'cancelResearch' }
  | { type: 'enqueueUnit'; planetId: number; unitId: UnitId; count: number }
  | { type: 'cancelUnit'; planetId: number; orderId: number }
  | {
      type: 'launchFleet';
      planetId: number;
      mission: 'attack' | 'transport' | 'colonize' | 'espionage' | 'station' | 'recycle' | 'expedition';
      target: { planetId: number | null; coord: Coord };
      ships: Partial<Record<ShipId, number>>;
      cargo: ResourcesMilli;
      speedPercent: number;
    }
  | { type: 'recallFleet'; fleetId: number }
  | { type: 'phalanxScan'; moonId: number; system: number }
  | {
      type: 'jumpGate';
      fromMoonId: number;
      toMoonId: number;
      ships: Partial<Record<ShipId, number>>;
    }
  | { type: 'declareWar'; targetEmpireId: number }
  | { type: 'proposePeace'; targetEmpireId: number }
  | { type: 'proposeAlliance'; targetEmpireId: number }
  | { type: 'respondProposal'; targetEmpireId: number; accept: boolean };

export type CommandResult =
  | { ok: true; at: GameMs }
  | { ok: false; code: CommandErrorCode; message: string };

export function mapCommandError(message: string): CommandErrorCode {
  if (/slot/i.test(message)) return 'FLEET_SLOTS';
  if (/phalange|porte spatiale|lune/i.test(message)) return 'MOON';
  if (/diplomatie|guerre|paix|alliance|proposition/i.test(message)) return 'DIPLOMACY';
  if (/flotte|rappel|retour/i.test(message)) return 'FLEET';
  if (/carburant/i.test(message)) return 'FUEL';
  if (/cargaison|soute/i.test(message)) return 'CARGO';
  if (/champs/i.test(message)) return 'FIELDS';
  if (/propre planète|coordonnée|occupée|planète inconnue|cible/i.test(message)) return 'TARGET';
  if (/ressources/i.test(message)) return 'RESOURCES';
  if (/déjà|file|en cours/i.test(message)) return 'QUEUE';
  if (/requis|prérequis|laboratoire|astrophysique|limite|dôme|énergie/i.test(message)) {
    return 'REQUIREMENTS';
  }
  return 'UNKNOWN';
}

function requirePlanet(world: World, playerEmpireId: number, planetId: number): World['planets'][number] {
  const planet = world.planets.find((item) => item.id === planetId);
  if (planet === undefined) throw new Error('Planète inconnue');
  if (planet.ownerId !== playerEmpireId) throw new Error('Planète étrangère');
  return planet;
}

function requirePlayer(world: World, playerEmpireId: number): World['empires'][number] {
  const empire = world.empires[playerEmpireId];
  if (empire === undefined) throw new Error('Empire joueur absent');
  return empire;
}

/**
 * Applique une commande de jeu au monde. `selectPlanet` est une commande
 * d'interface : elle ne modifie pas le monde et reste locale au client.
 */
export function applyCommand(
  world: World,
  cat: Catalog,
  playerEmpireId: number,
  command: PlayerCommand,
): CommandResult {
  try {
    switch (command.type) {
      case 'selectPlanet':
        return { ok: true, at: world.nowMs };
      case 'enqueueBuilding':
        enqueueBuilding(world, cat, requirePlanet(world, playerEmpireId, command.planetId), command.buildingId);
        break;
      case 'cancelBuilding':
        cancelBuilding(
          world,
          cat,
          requirePlanet(world, playerEmpireId, command.planetId),
          command.orderId,
        );
        break;
      case 'enqueueResearch':
        enqueueResearch(world, cat, requirePlayer(world, playerEmpireId), command.researchId);
        break;
      case 'cancelResearch':
        cancelResearch(world, cat, requirePlayer(world, playerEmpireId));
        break;
      case 'enqueueUnit':
        enqueueUnit(
          world,
          cat,
          requirePlanet(world, playerEmpireId, command.planetId),
          command.unitId,
          command.count,
        );
        break;
      case 'cancelUnit':
        cancelUnit(
          world,
          cat,
          requirePlanet(world, playerEmpireId, command.planetId),
          command.orderId,
        );
        break;
      case 'recallFleet':
        recallFleet(world, cat, playerEmpireId, command.fleetId);
        break;
      case 'phalanxScan':
        scanPhalanx(world, cat, playerEmpireId, command.moonId, command.system);
        break;
      case 'jumpGate':
        jumpFleet(world, command.fromMoonId, command.toMoonId, command.ships, playerEmpireId);
        break;
      case 'declareWar':
        declareWar(world, playerEmpireId, command.targetEmpireId);
        break;
      case 'proposePeace':
        proposePeace(world, playerEmpireId, command.targetEmpireId);
        break;
      case 'proposeAlliance':
        proposeAlliance(world, playerEmpireId, command.targetEmpireId);
        break;
      case 'respondProposal':
        respondProposal(world, playerEmpireId, command.targetEmpireId, command.accept);
        break;
      case 'launchFleet':
        launchFleet(
          world,
          cat,
          playerEmpireId,
          requirePlanet(world, playerEmpireId, command.planetId).id,
          { planetId: command.target.planetId, coord: command.target.coord },
          command.mission,
          command.ships,
          command.cargo,
          command.speedPercent,
        );
        break;
    }
    return { ok: true, at: world.nowMs };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, code: mapCommandError(message), message };
  }
}
