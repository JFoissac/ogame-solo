import type { Catalog, UnitId, BuildingId, ResearchId, ShipId } from '@ogame/data';
import {
  enqueueBuilding,
  enqueueCopies,
  enqueueModernize,
  enqueueModernizeWave,
  cancelBuilding,
  enqueueResearch,
  cancelResearch,
  queueResearch,
  cancelQueuedResearch,
  moveQueuedResearch,
  enqueueUnit,
  cancelUnit,
  accelerate,
  type BoostTarget,
} from './rules.ts';
import { launchFleet, recallFleet } from './flight.ts';
import { jumpFleet, scanPhalanx } from './moon.ts';
import {
  cancelBuildingPreorder,
  queueBuildingPreorder as queuePreorder,
  reconcileEmpirePreorders,
} from './preorders.ts';
import { declareWar, proposeAlliance, proposePeace, respondProposal } from './playerDiplomacy.ts';
import {
  claimAdminGift,
  claimDailyGift,
  claimEvent,
  claimOrder,
  claimReturnPack,
  chooseDecree,
  forgeFromRelics,
  raidPirateNest,
  replaceOrders,
  useRetentionItem,
  type RelicForgeRecipe,
} from './retention.ts';
import { buyModule } from './modules.ts';
import type { DecreeBuff, ItemId, MicroModuleId } from './types.ts';
import { resolveWorldEventChoice } from './worldEvents.ts';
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
  | 'RETENTION'
  | 'TOKENS'
  | 'WORLD_EVENT'
  | 'ELIMINATED'
  | 'UNKNOWN';

export type PlayerCommand =
  | { type: 'selectPlanet'; planetId: number }
  | { type: 'enqueueBuilding'; planetId: number; buildingId: BuildingId; assist?: boolean }
  | { type: 'copyBuilding'; planetId: number; buildingId: BuildingId; count?: number }
  | { type: 'modernizeBuilding'; planetId: number; buildingId: BuildingId; assist?: boolean; wave?: boolean }
  | { type: 'buyModule'; moduleId: MicroModuleId; planetId?: number }
  | { type: 'cancelBuilding'; planetId: number; orderId: number }
  | { type: 'queueBuildingPreorder'; planetId: number; buildingId: BuildingId }
  | { type: 'cancelBuildingPreorder'; planetId: number; preorderId: number }
  | { type: 'enqueueResearch'; researchId: ResearchId; assist?: boolean }
  | { type: 'cancelResearch' }
  | { type: 'queueResearch'; researchId: ResearchId }
  | { type: 'cancelQueuedResearch'; queueId: number }
  | { type: 'moveQueuedResearch'; queueId: number; direction: -1 | 1 }
  | { type: 'accelerate'; target: BoostTarget; planetId?: number }
  | { type: 'enqueueUnit'; planetId: number; unitId: UnitId; count: number; assist?: boolean }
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
  | { type: 'respondProposal'; targetEmpireId: number; accept: boolean }
  | { type: 'claimDailyGift' }
  | { type: 'claimOrder'; orderId: string }
  | { type: 'replaceOrders' }
  | { type: 'chooseDecree'; buff: DecreeBuff }
  | { type: 'claimReturnPack' }
  | { type: 'claimEvent' }
  | { type: 'raidPirateNest'; planetId: number }
  | { type: 'claimAdminGift'; giftId: string }
  | { type: 'useItem'; itemId: ItemId; planetId?: number }
  | { type: 'forgeRelic'; recipe: RelicForgeRecipe }
  | { type: 'resolveWorldEvent'; eventId: string; optionId: string };

export type CommandResult =
  | { ok: true; at: GameMs }
  | { ok: false; code: CommandErrorCode; message: string };

export function mapCommandError(message: string): CommandErrorCode {
  if (/éliminé/i.test(message)) return 'ELIMINATED';
  if (/slot/i.test(message)) return 'FLEET_SLOTS';
  if (/phalange|porte spatiale|lune/i.test(message)) return 'MOON';
  if (/diplomatie|guerre|paix|alliance|proposition/i.test(message)) return 'DIPLOMACY';
  if (/événement de monde|option|coût non couvert/i.test(message)) return 'WORLD_EVENT';
  if (/rituel|cadeau|série|ordre|décret|absence|pack|nid pirate|événement|réclam/i.test(message)) {
    return 'RETENTION';
  }
  if (/flotte|rappel|retour/i.test(message)) return 'FLEET';
  if (/Tokens/i.test(message)) return 'TOKENS';
  if (/carburant/i.test(message)) return 'FUEL';
  if (/cargaison|soute/i.test(message)) return 'CARGO';
  if (/champs/i.test(message)) return 'FIELDS';
  if (/propre planète|coordonnée|occupée|planète inconnue|cible/i.test(message)) return 'TARGET';
  if (/ressources/i.test(message)) return 'RESOURCES';
  if (/déjà|file|en cours/i.test(message)) return 'QUEUE';
  if (/requis|prérequis|laboratoire|astrophysique|limite|dôme|énergie|capitale/i.test(message)) {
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
  const player = world.empires[playerEmpireId];
  if (player !== undefined && !player.alive && command.type !== 'selectPlanet') {
    return { ok: false, code: 'ELIMINATED', message: 'Empire éliminé : plus aucune action de jeu.' };
  }
  try {
    switch (command.type) {
      case 'selectPlanet':
        return { ok: true, at: world.nowMs };
      case 'enqueueBuilding':
        enqueueBuilding(
          world,
          cat,
          requirePlanet(world, playerEmpireId, command.planetId),
          command.buildingId,
          command.assist === true,
        );
        break;
      case 'copyBuilding':
        enqueueCopies(
          world,
          cat,
          requirePlanet(world, playerEmpireId, command.planetId),
          command.buildingId,
          command.count ?? 1,
        );
        break;
      case 'modernizeBuilding':
        if (command.wave === true) {
          enqueueModernizeWave(
            world,
            cat,
            requirePlanet(world, playerEmpireId, command.planetId),
            command.buildingId,
            command.assist === true,
          );
        } else {
          enqueueModernize(
            world,
            cat,
            requirePlanet(world, playerEmpireId, command.planetId),
            command.buildingId,
            command.assist === true,
          );
        }
        break;
      case 'buyModule': {
        const empire = requirePlayer(world, playerEmpireId);
        const planet =
          command.planetId === undefined
            ? undefined
            : requirePlanet(world, playerEmpireId, command.planetId);
        buyModule(world, cat, empire, planet, command.moduleId);
        break;
      }
      case 'cancelBuilding':
        cancelBuilding(
          world,
          cat,
          requirePlanet(world, playerEmpireId, command.planetId),
          command.orderId,
        );
        break;
      case 'queueBuildingPreorder':
        queuePreorder(
          world,
          cat,
          requirePlanet(world, playerEmpireId, command.planetId),
          command.buildingId,
        );
        break;
      case 'cancelBuildingPreorder':
        cancelBuildingPreorder(
          world,
          cat,
          requirePlanet(world, playerEmpireId, command.planetId),
          command.preorderId,
        );
        break;
      case 'enqueueResearch':
        enqueueResearch(
          world,
          cat,
          requirePlayer(world, playerEmpireId),
          command.researchId,
          command.assist === true,
        );
        break;
      case 'cancelResearch':
        cancelResearch(world, cat, requirePlayer(world, playerEmpireId));
        break;
      case 'queueResearch':
        queueResearch(world, cat, requirePlayer(world, playerEmpireId), command.researchId);
        break;
      case 'cancelQueuedResearch':
        cancelQueuedResearch(requirePlayer(world, playerEmpireId), command.queueId);
        break;
      case 'moveQueuedResearch':
        moveQueuedResearch(
          requirePlayer(world, playerEmpireId),
          command.queueId,
          command.direction,
        );
        break;
      case 'accelerate':
        accelerate(
          world,
          requirePlayer(world, playerEmpireId),
          command.target,
          command.planetId,
        );
        break;
      case 'enqueueUnit':
        enqueueUnit(
          world,
          cat,
          requirePlanet(world, playerEmpireId, command.planetId),
          command.unitId,
          command.count,
          command.assist === true,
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
      case 'claimDailyGift':
        claimDailyGift(world, cat, playerEmpireId);
        break;
      case 'claimOrder':
        claimOrder(world, cat, command.orderId);
        break;
      case 'replaceOrders':
        replaceOrders(world);
        break;
      case 'chooseDecree':
        chooseDecree(world, command.buff);
        break;
      case 'claimReturnPack':
        claimReturnPack(world, cat);
        break;
      case 'claimEvent':
        claimEvent(world, cat);
        break;
      case 'raidPirateNest':
        raidPirateNest(world, cat, command.planetId);
        break;
      case 'claimAdminGift':
        claimAdminGift(world, cat, command.giftId);
        break;
      case 'useItem':
        useRetentionItem(world, cat, command.itemId, command.planetId);
        break;
      case 'forgeRelic':
        forgeFromRelics(world, command.recipe);
        break;
      case 'resolveWorldEvent':
        requirePlayer(world, playerEmpireId);
        if (world.humanEmpireId !== playerEmpireId) throw new Error('événement de monde réservé au joueur');
        try {
          resolveWorldEventChoice(world, cat, command.eventId, command.optionId);
        } catch (error) {
          // « événement inconnu / déjà résolu » relèveraient sinon de RETENTION.
          return { ok: false, code: 'WORLD_EVENT', message: error instanceof Error ? error.message : String(error) };
        }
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
    reconcileEmpirePreorders(world, cat, playerEmpireId);
    return { ok: true, at: world.nowMs };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, code: mapCommandError(message), message };
  }
}
