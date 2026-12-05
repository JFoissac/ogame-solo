/**
 * Identifiants stables du catalogue. Jamais renommés : ils apparaissent dans
 * les sauvegardes, les journaux et les rapports.
 */

export const BUILDING_IDS = [
  'metalMine',
  'crystalMine',
  'deuteriumSynthesizer',
  'solarPlant',
  'fusionReactor',
  'metalStorage',
  'crystalStorage',
  'deuteriumTank',
  'roboticsFactory',
  'shipyard',
  'researchLab',
  'naniteFactory',
  'terraformer',
  'missileSilo',
  'lunarBase',
  'sensorPhalanx',
  'jumpGate',
  'llmCore',
  'diplomaticOutpost',
] as const;

export type BuildingId = (typeof BUILDING_IDS)[number];

export const RESEARCH_IDS = [
  'energyTechnology',
  'laserTechnology',
  'ionTechnology',
  'hyperspaceTechnology',
  'plasmaTechnology',
  'combustionDrive',
  'impulseDrive',
  'hyperspaceDrive',
  'espionageTechnology',
  'computerTechnology',
  'astrophysics',
  'intergalacticResearchNetwork',
  'gravitonTechnology',
  'weaponsTechnology',
  'shieldingTechnology',
  'armourTechnology',
  'aiInference',
  'orbitalBallistics',
  'hypervelocityKinetics',
  'artificialDiplomacy',
] as const;

export type ResearchId = (typeof RESEARCH_IDS)[number];

export const SHIP_IDS = [
  'smallCargo',
  'largeCargo',
  'colonyShip',
  'recycler',
  'espionageProbe',
  'solarSatellite',
  'crawler',
  'miningDrone',
  'pathfinder',
  'combatDrone',
  'lightFighter',
  'heavyFighter',
  'cruiser',
  'battleship',
  'battlecruiser',
  'bomber',
  'destroyer',
  'deathstar',
  'reaper',
] as const;

export type ShipId = (typeof SHIP_IDS)[number];

export const DEFENSE_IDS = [
  'rocketLauncher',
  'lightLaser',
  'heavyLaser',
  'ionCannon',
  'gaussCannon',
  'plasmaTurret',
  'smallShieldDome',
  'largeShieldDome',
  'orbitalSentinel',
  'radar',
] as const;

export type DefenseId = (typeof DEFENSE_IDS)[number];

export const ITEM_IDS = [
  'fuelCell',
  'repairKit',
  'stealthProbe',
  'terraformSeed',
  'researchCatalyst',
  'mercenaryContract',
  'expeditionRelic',
  'jumpCell',
  'colonialPack',
  'decryptionKey',
  'continuitySeal',
  'blueprintFragment',
  'returnBeacon',
  'boostCell',
] as const;

export type ItemId = (typeof ITEM_IDS)[number];

/** Tout ce qui peut être construit sur un chantier (vaisseau ou défense). */
export type UnitId = ShipId | DefenseId;

export const isShipId = (id: string): id is ShipId => (SHIP_IDS as readonly string[]).includes(id);
export const isDefenseId = (id: string): id is DefenseId =>
  (DEFENSE_IDS as readonly string[]).includes(id);
export const isBuildingId = (id: string): id is BuildingId =>
  (BUILDING_IDS as readonly string[]).includes(id);
export const isResearchId = (id: string): id is ResearchId =>
  (RESEARCH_IDS as readonly string[]).includes(id);
