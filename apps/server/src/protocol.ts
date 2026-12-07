import type { BuildingId, ResearchId, ShipId, UnitId } from '@ogame/data';
import { isMicroModuleId, type PlayerCommand, type ResourcesMilli } from '@ogame/sim';

/**
 * Trame WebSocket `tick` : au plus une par seconde et par socket. Elle recale
 * l'horloge d'affichage et n'est JAMAIS appliquée comme état (elle ne porte pas
 * de monde) ; seules les trames `state` et `/api/world` font autorité.
 */
export interface TickFrame {
  type: 'tick';
  /** Horloge de jeu du serveur (ms), destinée à `view.world.nowMs`. */
  gameMs: number;
  /** Séquence de commandes du monde : le client ignore un tick d'une autre séquence. */
  seq: number;
}

const COMMAND_TYPES = new Set([
  'selectPlanet',
  'enqueueBuilding',
  'copyBuilding',
  'modernizeBuilding',
  'buyModule',
  'cancelBuilding',
  'queueBuildingPreorder',
  'cancelBuildingPreorder',
  'enqueueResearch',
  'cancelResearch',
  'queueResearch',
  'cancelQueuedResearch',
  'moveQueuedResearch',
  'enqueueUnit',
  'cancelUnit',
  'launchFleet',
  'recallFleet',
  'phalanxScan',
  'jumpGate',
  'declareWar',
  'proposePeace',
  'proposeAlliance',
  'respondProposal',
  'claimDailyGift',
  'claimOrder',
  'replaceOrders',
  'chooseDecree',
  'claimReturnPack',
  'claimEvent',
  'raidPirateNest',
  'claimAdminGift',
  'resolveWorldEvent',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function integer(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

/** Validation structurelle stricte des commandes reçues du réseau. */
export function validatePlayerCommand(value: unknown): PlayerCommand | null {
  if (!isRecord(value) || typeof value['type'] !== 'string' || !COMMAND_TYPES.has(value['type'])) {
    return null;
  }
  switch (value['type']) {
    case 'selectPlanet':
      if (!integer(value['planetId'])) return null;
      return { type: 'selectPlanet', planetId: value['planetId'] };
    case 'enqueueBuilding':
      if (!integer(value['planetId']) || typeof value['buildingId'] !== 'string') return null;
      return {
        type: 'enqueueBuilding',
        planetId: value['planetId'],
        buildingId: value['buildingId'] as BuildingId,
        assist: value['assist'] === true,
      };
    case 'copyBuilding':
      if (
        !integer(value['planetId']) ||
        typeof value['buildingId'] !== 'string' ||
        (value['count'] !== undefined && (!integer(value['count']) || value['count'] < 1 || value['count'] > 5))
      ) {
        return null;
      }
      return {
        type: 'copyBuilding',
        planetId: value['planetId'],
        buildingId: value['buildingId'] as BuildingId,
        count: value['count'] === undefined ? 1 : value['count'],
      };
    case 'modernizeBuilding':
      if (!integer(value['planetId']) || typeof value['buildingId'] !== 'string') return null;
      return {
        type: 'modernizeBuilding',
        planetId: value['planetId'],
        buildingId: value['buildingId'] as BuildingId,
        assist: value['assist'] === true,
        ...(value['wave'] === true ? { wave: true } : {}),
      };
    case 'buyModule': {
      const moduleId = value['moduleId'];
      if (typeof moduleId !== 'string' || !isMicroModuleId(moduleId)) return null;
      const planetId = value['planetId'];
      if (planetId !== undefined && !integer(planetId)) return null;
      return {
        type: 'buyModule',
        moduleId,
        ...(planetId === undefined ? {} : { planetId }),
      };
    }
    case 'cancelBuilding':
    case 'cancelUnit':
      if (!integer(value['planetId']) || !integer(value['orderId'])) return null;
      return {
        type: value['type'],
        planetId: value['planetId'],
        orderId: value['orderId'],
      };
    case 'cancelBuildingPreorder':
      if (!integer(value['planetId']) || !integer(value['preorderId'])) return null;
      return {
        type: 'cancelBuildingPreorder',
        planetId: value['planetId'],
        preorderId: value['preorderId'],
      };
    case 'queueBuildingPreorder':
      if (!integer(value['planetId']) || typeof value['buildingId'] !== 'string') return null;
      return {
        type: 'queueBuildingPreorder',
        planetId: value['planetId'],
        buildingId: value['buildingId'] as BuildingId,
      };
    case 'enqueueResearch':
      if (typeof value['researchId'] !== 'string') return null;
      return {
        type: 'enqueueResearch',
        researchId: value['researchId'] as ResearchId,
        assist: value['assist'] === true,
      };
    case 'cancelResearch':
      return { type: 'cancelResearch' };
    case 'queueResearch':
      if (typeof value['researchId'] !== 'string') return null;
      return { type: 'queueResearch', researchId: value['researchId'] as ResearchId };
    case 'cancelQueuedResearch':
      if (!integer(value['queueId'])) return null;
      return { type: 'cancelQueuedResearch', queueId: value['queueId'] };
    case 'moveQueuedResearch':
      if (!integer(value['queueId'])) return null;
      if (value['direction'] !== -1 && value['direction'] !== 1) return null;
      return {
        type: 'moveQueuedResearch',
        queueId: value['queueId'],
        direction: value['direction'],
      };
    case 'enqueueUnit':
      if (!integer(value['planetId']) || typeof value['unitId'] !== 'string' || !integer(value['count'])) {
        return null;
      }
      return {
        type: 'enqueueUnit',
        planetId: value['planetId'],
        unitId: value['unitId'] as UnitId,
        count: value['count'],
        assist: value['assist'] === true,
      };
    case 'launchFleet': {
      const target = value['target'];
      if (
        !integer(value['planetId']) ||
        (value['mission'] !== 'attack' &&
          value['mission'] !== 'transport' &&
          value['mission'] !== 'colonize' &&
          value['mission'] !== 'espionage' &&
          value['mission'] !== 'station' &&
          value['mission'] !== 'recycle' &&
          value['mission'] !== 'expedition') ||
        !isRecord(target) ||
        (target['planetId'] !== null && !integer(target['planetId'])) ||
        !isRecord(target['coord']) ||
        !integer(target['coord']['galaxy']) ||
        !integer(target['coord']['system']) ||
        !integer(target['coord']['position']) ||
        !isRecord(value['ships']) ||
        !isRecord(value['cargo']) ||
        !integer(value['cargo']['metal']) ||
        !integer(value['cargo']['crystal']) ||
        !integer(value['cargo']['deuterium']) ||
        !integer(value['speedPercent']) ||
        value['speedPercent'] < 10 ||
        value['speedPercent'] > 100
      ) {
        return null;
      }
      return {
        type: 'launchFleet',
        planetId: value['planetId'],
        mission: value['mission'],
        target: {
          planetId: target['planetId'],
          coord: {
            galaxy: target['coord']['galaxy'],
            system: target['coord']['system'],
            position: target['coord']['position'],
          },
        },
        ships: value['ships'] as unknown as Partial<Record<ShipId, number>>,
        cargo: value['cargo'] as unknown as ResourcesMilli,
        speedPercent: value['speedPercent'],
      };
    }
    case 'recallFleet':
      if (!integer(value['fleetId'])) return null;
      return { type: 'recallFleet', fleetId: value['fleetId'] };
    case 'phalanxScan':
      if (!integer(value['moonId']) || !integer(value['system'])) return null;
      return { type: 'phalanxScan', moonId: value['moonId'], system: value['system'] };
    case 'jumpGate': {
      if (
        !integer(value['fromMoonId']) ||
        !integer(value['toMoonId']) ||
        !isRecord(value['ships'])
      ) {
        return null;
      }
      return {
        type: 'jumpGate',
        fromMoonId: value['fromMoonId'],
        toMoonId: value['toMoonId'],
        ships: value['ships'] as unknown as Partial<Record<ShipId, number>>,
      };
    }
    case 'declareWar':
      if (!integer(value['targetEmpireId'])) return null;
      return { type: 'declareWar', targetEmpireId: value['targetEmpireId'] };
    case 'proposePeace':
      if (!integer(value['targetEmpireId'])) return null;
      return { type: 'proposePeace', targetEmpireId: value['targetEmpireId'] };
    case 'proposeAlliance':
      if (!integer(value['targetEmpireId'])) return null;
      return { type: 'proposeAlliance', targetEmpireId: value['targetEmpireId'] };
    case 'respondProposal':
      if (!integer(value['targetEmpireId']) || typeof value['accept'] !== 'boolean') return null;
      return {
        type: 'respondProposal',
        targetEmpireId: value['targetEmpireId'],
        accept: value['accept'],
      };
    case 'claimDailyGift':
      return { type: 'claimDailyGift' };
    case 'claimOrder':
      if (typeof value['orderId'] !== 'string' || value['orderId'].length > 120) return null;
      return { type: 'claimOrder', orderId: value['orderId'] };
    case 'replaceOrders':
      return { type: 'replaceOrders' };
    case 'chooseDecree':
      if (value['buff'] !== 'production' && value['buff'] !== 'research' && value['buff'] !== 'fuel') {
        return null;
      }
      return { type: 'chooseDecree', buff: value['buff'] };
    case 'claimReturnPack':
      return { type: 'claimReturnPack' };
    case 'claimEvent':
      return { type: 'claimEvent' };
    case 'raidPirateNest':
      if (!integer(value['planetId'])) return null;
      return { type: 'raidPirateNest', planetId: value['planetId'] };
    case 'claimAdminGift':
      // Seule commande ajoutée par le lot admin (D131) : un identifiant de cadeau.
      if (typeof value['giftId'] !== 'string' || value['giftId'].length === 0 || value['giftId'].length > 40) {
        return null;
      }
      return { type: 'claimAdminGift', giftId: value['giftId'] };
    case 'useItem': {
      const itemId = value['itemId'];
      if (typeof itemId !== 'string' || itemId.length > 64) return null;
      const planetId = value['planetId'];
      if (planetId !== undefined && !integer(planetId)) return null;
      return {
        type: 'useItem',
        itemId: itemId as never,
        ...(planetId === undefined ? {} : { planetId }),
      };
    }
    case 'resolveWorldEvent': {
      const eventId = value['eventId'];
      const optionId = value['optionId'];
      const ok = (text: unknown): text is string => typeof text === 'string' && text.length >= 1 && text.length <= 40;
      if (!ok(eventId) || !ok(optionId)) return null;
      return { type: 'resolveWorldEvent', eventId, optionId };
    }
    case 'forgeRelic': {
      const recipe = value['recipe'];
      if (recipe !== 'researchCatalyst' && recipe !== 'terraformSeed') {
        return null;
      }
      return { type: 'forgeRelic', recipe };
    }
    default:
      return null;
  }
}

export function validCommandId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-fA-F-]{8,80}$/.test(value);
}
