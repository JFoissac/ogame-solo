import type { BuildingId, DefenseId, ShipId } from '@ogame/data';

const BASE = '/assets/illustrations';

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
  allianceDepot: 'building-alliance-depot',
  lunarBase: 'building-storage',
  sensorPhalanx: 'building-laboratory',
  jumpGate: 'building-shipyard',
};

const SHIP_FILES: Partial<Record<ShipId, string>> = {
  smallCargo: 'ship-small-cargo',
  largeCargo: 'ship-large-cargo',
  colonyShip: 'ship-colony',
  recycler: 'ship-recycler',
  espionageProbe: 'ship-probe',
  solarSatellite: 'ship-satellite',
  crawler: 'ship-crawler',
  pathfinder: 'ship-pathfinder',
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
  heavyLaser: 'defense-laser',
  ionCannon: 'defense-ion',
  gaussCannon: 'defense-gauss',
  plasmaTurret: 'defense-plasma',
  smallShieldDome: 'defense-dome',
  largeShieldDome: 'defense-dome',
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
  return `${BASE}/${BUILDING_FILES[id as BuildingId] ?? 'building-storage'}.svg`;
}

export function shipIllustration(id: string): string {
  return `${BASE}/${SHIP_FILES[id as ShipId] ?? 'ship-light-fighter'}.svg`;
}

export function unitIllustration(id: string): string {
  if (id in SHIP_FILES) return shipIllustration(id);
  if (id in DEFENSE_FILES) return `${BASE}/${DEFENSE_FILES[id as DefenseId] ?? 'defense-dome'}.svg`;
  return `${BASE}/ui-fleet.svg`;
}

export function missionIllustration(id: MissionVisual): string {
  return `${BASE}/${MISSION_FILES[id]}.svg`;
}

export function screenIllustration(id: ScreenVisual): string {
  return `${BASE}/${SCREEN_FILES[id]}.svg`;
}

export function resourceIllustration(id: 'metal' | 'crystal' | 'deuterium' | 'energy'): string {
  return `${BASE}/resource-${id}.svg`;
}
