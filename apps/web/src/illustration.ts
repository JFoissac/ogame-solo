import type { BuildingId, DefenseId, ShipId } from '@ogame/data';

const BASE = '/assets/illustrations';
// Version de cache des illustrations : change quand les SVG, rendus ou bannières changent.
const V = '?v=20261203c';

const BUILDING_FILES: Partial<Record<BuildingId, string>> = {
  metalMine: 'building-metal-mine',
  crystalMine: 'building-crystal-mine',
  deuteriumSynthesizer: 'building-deuterium-synth',
  solarPlant: 'building-solar-plant',
  fusionReactor: 'building-fusion-reactor',
  metalStorage: 'building-metal-storage',
  crystalStorage: 'building-crystal-storage',
  deuteriumTank: 'building-deuterium-tank',
  roboticsFactory: 'building-robotics',
  shipyard: 'building-shipyard',
  researchLab: 'building-laboratory',
  naniteFactory: 'building-nanite',
  terraformer: 'building-terraformer',
  missileSilo: 'building-missile-silo',
  lunarBase: 'building-lunar-base',
  sensorPhalanx: 'building-sensor-phalanx',
  jumpGate: 'building-jump-gate',
  llmCore: 'building-llmCore',
};

const RESEARCH_FILES: Record<string, string> = {
  energyTechnology: 'research-energyTechnology',
  laserTechnology: 'research-laserTechnology',
  ionTechnology: 'research-ionTechnology',
  hyperspaceTechnology: 'research-hyperspaceTechnology',
  plasmaTechnology: 'research-plasmaTechnology',
  combustionDrive: 'research-combustionDrive',
  impulseDrive: 'research-impulseDrive',
  hyperspaceDrive: 'research-hyperspaceDrive',
  espionageTechnology: 'research-espionageTechnology',
  computerTechnology: 'research-computerTechnology',
  astrophysics: 'research-astrophysics',
  intergalacticResearchNetwork: 'research-intergalacticResearchNetwork',
  gravitonTechnology: 'research-gravitonTechnology',
  weaponsTechnology: 'research-weaponsTechnology',
  shieldingTechnology: 'research-shieldingTechnology',
  armourTechnology: 'research-armourTechnology',
  aiInference: 'research-aiInference',
};

const SHIP_FILES: Partial<Record<ShipId, string>> = {
  smallCargo: 'ship-small-cargo',
  largeCargo: 'ship-large-cargo',
  colonyShip: 'ship-colony',
  recycler: 'ship-recycler',
  espionageProbe: 'ship-probe',
  solarSatellite: 'ship-satellite',
  crawler: 'ship-crawler',
  miningDrone: 'ship-crawler',
  pathfinder: 'ship-pathfinder',
  combatDrone: 'ship-light-fighter',
  lightFighter: 'ship-light-fighter',
  heavyFighter: 'ship-heavy-fighter',
  cruiser: 'ship-cruiser',
  battleship: 'ship-battleship',
  battlecruiser: 'ship-battlecruiser',
  bomber: 'ship-bomber',
  destroyer: 'ship-destroyer',
  deathstar: 'ship-deathstar',
  reaper: 'ship-reaper',
};

const DEFENSE_FILES: Partial<Record<DefenseId, string>> = {
  rocketLauncher: 'defense-rocket',
  lightLaser: 'defense-laser',
  heavyLaser: 'defense-heavy-laser',
  ionCannon: 'defense-ion',
  gaussCannon: 'defense-gauss',
  plasmaTurret: 'defense-plasma',
  smallShieldDome: 'defense-dome',
  largeShieldDome: 'defense-large-dome',
  orbitalSentinel: 'defense-orbital-sentinel',
};

const ITEM_FILES: Record<string, string> = {
  fuelCell: 'item-fuelCell',
  repairKit: 'item-repairKit',
  stealthProbe: 'item-stealthProbe',
  terraformSeed: 'item-terraformSeed',
  researchCatalyst: 'item-researchCatalyst',
  mercenaryContract: 'item-mercenaryContract',
  expeditionRelic: 'item-expeditionRelic',
  jumpCell: 'item-jumpCell',
  colonialPack: 'item-colonialPack',
  decryptionKey: 'item-decryptionKey',
  continuitySeal: 'item-continuitySeal',
  blueprintFragment: 'item-blueprintFragment',
  returnBeacon: 'item-returnBeacon',
};

export type MissionVisual =
  | 'attack'
  | 'transport'
  | 'colonize'
  | 'espionage'
  | 'station'
  | 'recycle'
  | 'expedition'
  | 'recall';

const MISSION_FILES: Record<MissionVisual, string> = {
  attack: 'mission-attack',
  transport: 'mission-transport',
  colonize: 'mission-colonize',
  espionage: 'mission-espionage',
  station: 'mission-station',
  recycle: 'mission-recycle',
  expedition: 'mission-expedition',
  recall: 'mission-recall',
};

export type ScreenVisual =
  | 'welcome'
  | 'galaxy'
  | 'reports'
  | 'emptyFleet'
  | 'emptyQueue'
  | 'empire'
  | 'fleet';

const SCREEN_FILES: Record<ScreenVisual, string> = {
  welcome: 'ui-welcome-banner',
  galaxy: 'ui-galaxy-banner',
  reports: 'ui-reports',
  emptyFleet: 'ui-empty-fleet',
  emptyQueue: 'ui-empty-queue',
  empire: 'ui-empire',
  fleet: 'ui-fleet',
};

export function buildingIllustration(id: string): string {
  return `${BASE}/${BUILDING_FILES[id as BuildingId] ?? 'building-storage'}.webp${V}`;
}

export function researchIllustration(id: string): string {
  return `${BASE}/${RESEARCH_FILES[id] ?? 'research-energyTechnology'}.webp${V}`;
}

export function shipIllustration(id: string): string {
  return `${BASE}/${SHIP_FILES[id as ShipId] ?? 'ship-light-fighter'}.webp${V}`;
}

export function unitIllustration(id: string): string {
  if (id in SHIP_FILES) return shipIllustration(id);
  if (id in DEFENSE_FILES) return `${BASE}/${DEFENSE_FILES[id as DefenseId] ?? 'defense-dome'}.webp${V}`;
  return `${BASE}/ui-fleet.webp${V}`;
}

export function itemIllustration(id: string): string {
  return `${BASE}/${ITEM_FILES[id] ?? 'item-expeditionRelic'}.webp${V}`;
}

export function missionIllustration(id: MissionVisual): string {
  return `${BASE}/${MISSION_FILES[id]}.webp${V}`;
}

export function screenIllustration(id: ScreenVisual): string {
  return `${BASE}/${SCREEN_FILES[id]}.webp${V}`;
}

export function resourceIllustration(id: 'metal' | 'crystal' | 'deuterium' | 'energy'): string {
  return `${BASE}/resource-${id}.webp${V}`;
}
