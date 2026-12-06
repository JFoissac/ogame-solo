import { catalog } from '@ogame/data';
import type { Planet, QueuedEvent, World } from '@ogame/sim';

export const PERSONALITY_LABELS: Record<string, string> = {
  miner: 'Mineur',
  raider: 'Raider',
  explorer: 'Explorateur',
  builder: 'Bâtisseur',
  opportunist: 'Opportuniste',
};

export function personalityLabel(id: string): string {
  return PERSONALITY_LABELS[id] ?? id;
}

const RELATION_LABELS: Record<string, string> = {
  neutral: 'Neutre',
  hostile: 'Hostile',
  war: 'Guerre',
  peace: 'Paix',
  alliance: 'Alliance',
  vassal: 'Capitulation',
};

const MEMORY_LABELS: Record<string, string> = {
  attacked: 'A attaqué',
  attackedBy: 'A été attaqué par',
  war: 'Guerre avec',
  peace: 'Paix avec',
  betrayal: 'Trahison de',
  raidWon: 'Raid réussi sur',
  raidLost: 'Raid perdu contre',
};

export function memoryLabel(kind: string): string {
  return MEMORY_LABELS[kind] ?? kind;
}

export function relationLabel(id: string | undefined): string {
  if (id === undefined) return '—';
  return RELATION_LABELS[id] ?? id;
}

export function winnerLabel(winner: string): string {
  switch (winner) {
    case 'attacker':
      return 'Attaquant';
    case 'defender':
      return 'Défenseur';
    case 'draw':
      return 'Match nul';
    default:
      return winner;
  }
}

function eventForPlayer(event: QueuedEvent, world: World, playerId: number): boolean {
  switch (event.kind) {
    case 'aiOps':
    case 'aiStrategy':
    case 'aiDiplomacy':
      return false;
    case 'director':
    case 'worldEvent':
      return false; // événement monde, pas un événement de planète du joueur
    case 'buildingDone':
    case 'shipyardDone': {
      const planet = world.planets.find((item) => item.id === event.planetId);
      return planet?.ownerId === playerId;
    }
    case 'researchDone':
      return event.empireId === playerId;
    case 'researchRetry':
      return false; // rappel interne de la file, jamais affiché
    case 'eliminationCheck':
      return false; // contrôle interne quotidien
    case 'buildingPreorderCheck':
      return false; // contrôle interne de pré-commande
    case 'fleetArrive':
    case 'fleetReturn': {
      const fleet = world.fleets.find((item) => item.id === event.fleetId);
      if (fleet === undefined) return false;
      if (fleet.ownerId === playerId) return true;
      if (fleet.targetPlanetId === null) return false;
      const target = world.planets.find((item) => item.id === fleet.targetPlanetId);
      return target?.ownerId === playerId;
    }
  }
}

export function playerEvents(world: World, playerId: number, limit: number): QueuedEvent[] {
  return [...world.queue]
    .filter((event) => eventForPlayer(event, world, playerId))
    .sort((a, b) => (a.at === b.at ? a.seq - b.seq : a.at - b.at))
    .slice(0, limit);
}

export function eventLabel(event: QueuedEvent, world: World): string {
  switch (event.kind) {
    case 'buildingDone': {
      const planet = world.planets.find((item) => item.id === event.planetId);
      const order = planet?.buildingQueue.find((item) => item.id === event.orderId);
      if (order === undefined) return `Construction terminée · ${planet?.name ?? 'planète'}`;
      return `${buildingName(order.buildingId)} niv. ${order.targetLevel} · ${planet?.name ?? 'planète'}`;
    }
    case 'researchDone': {
      const empire = world.empires[event.empireId];
      if (empire?.researchOrder?.id === event.orderId) {
        return `${researchName(empire.researchOrder.researchId)} niv. ${empire.researchOrder.targetLevel}`;
      }
      const queued = empire?.researchQueue.find((item) => item.id === event.orderId);
      return queued === undefined ? 'Recherche terminée' : `${researchName(queued.researchId)} (file)`;
    }
    case 'researchRetry':
      return 'File de recherche';
    case 'shipyardDone': {
      const planet = world.planets.find((item) => item.id === event.planetId);
      const order = planet?.shipyardQueue.find((item) => item.id === event.orderId);
      if (order === undefined) return `Chantier · ${planet?.name ?? 'planète'}`;
      return `${unitName(order.unitId)} ×${order.count} · ${planet?.name ?? 'planète'}`;
    }
    case 'fleetArrive':
      return 'Arrivée de flotte';
    case 'fleetReturn':
      return 'Retour de flotte';
    case 'eliminationCheck':
      return 'Contrôle d’élimination';
    default:
      return 'Événement';
  }
}

export function planetLabel(planet: Planet): string {
  return `${planet.coord.galaxy}:${planet.coord.system}:${planet.coord.position}`;
}

export function buildingName(id: string): string {
  return catalog.buildings[id as keyof typeof catalog.buildings]?.name ?? id;
}

export function researchName(id: string): string {
  return catalog.research[id as keyof typeof catalog.research]?.name ?? id;
}

const SHORT_NAMES: Record<string, string> = {
  metalMine: 'Mine métal',
  crystalMine: 'Mine cristal',
  deuteriumSynthesizer: 'Deutérium',
  solarPlant: 'Solaire',
  fusionReactor: 'Fusion',
  metalStorage: 'Stockage métal',
  crystalStorage: 'Stockage cristal',
  deuteriumTank: 'Tank deutérium',
  roboticsFactory: 'Robotique',
  shipyard: 'Chantier',
  researchLab: 'Labo',
  naniteFactory: 'Nanite',
  terraformer: 'Terraformeur',
  missileSilo: 'Silo',
  lunarBase: 'Base lunaire',
  sensorPhalanx: 'Phalange',
  jumpGate: 'Porte spatiale',
  llmCore: 'LLM',
  energyTechnology: 'Énergie',
  laserTechnology: 'Laser',
  ionTechnology: 'Ion',
  hyperspaceTechnology: 'Hyperespace',
  plasmaTechnology: 'Plasma',
  combustionDrive: 'Combustion',
  impulseDrive: 'Impulsion',
  hyperspaceDrive: 'Hyperespace',
  espionageTechnology: 'Espionnage',
  computerTechnology: 'Ordinateur',
  astrophysics: 'Astrophysique',
  intergalacticResearchNetwork: 'Réseau labo',
  gravitonTechnology: 'Graviton',
  weaponsTechnology: 'Armes',
  shieldingTechnology: 'Bouclier',
  armourTechnology: 'Blindage',
  aiInference: 'Inférence IA',
  orbitalBallistics: 'Balistique orbitale',
  hypervelocityKinetics: 'Propulsion cinétique',
};

/** Nom compact pour les badges de prérequis (« Labo 3 », « Impulsion 3 »). */
export function shortName(id: string): string {
  return (
    SHORT_NAMES[id] ??
    catalog.research[id as keyof typeof catalog.research]?.name ??
    buildingName(id)
  );
}

export function unitName(id: string): string {
  const ship = catalog.ships[id as keyof typeof catalog.ships];
  if (ship !== undefined) return ship.name;
  const defense = catalog.defenses[id as keyof typeof catalog.defenses];
  if (defense !== undefined) return defense.name;
  return id;
}

export const MISSION_LABELS: Record<string, string> = {
  attack: 'Attaque',
  transport: 'Transport',
  colonize: 'Colonisation',
  espionage: 'Espionnage',
  station: 'Stationnement',
  recycle: 'Recyclage',
  expedition: 'Expédition',
  recall: 'Rappel',
};

export function missionLabel(id: string): string {
  return MISSION_LABELS[id] ?? id;
}

export function fleetStatusLabel(status: string): string {
  switch (status) {
    case 'outbound':
      return 'aller';
    case 'returning':
      return 'retour';
    case 'stationed':
      return 'stationnée';
    default:
      return status;
  }
}

export function outcomeLabel(outcome: string): string {
  switch (outcome) {
    case 'success':
      return 'Réussie';
    case 'partial':
      return 'Partielle';
    case 'failure':
      return 'Échouée';
    case 'nothing':
      return 'Rien à signaler';
    case 'destroyed':
      return 'Détruite';
    default:
      return outcome;
  }
}
