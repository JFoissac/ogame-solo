import type {
  BuildingId,
  DefenseId,
  ResearchId,
  ShipId,
  UnitId,
} from '@ogame/data';
import type { Coord } from './math.ts';
import type { RngState } from './rng.ts';
import type { GameTuning } from './tuning.ts';

export type { Coord };

/** Millisecondes de jeu depuis l'époque 0. Toujours entier. */
export type GameMs = number;

export type EmpireId = number;
export type PlanetId = number;
export type FleetId = number;

/**
 * Ressources en milli-unités (×1000). Un coût de 60 métal vaut 60 000 ici.
 * Entiers uniquement.
 */
export interface ResourcesMilli {
  metal: number;
  crystal: number;
  deuterium: number;
}

export type ResourceKey = 'metal' | 'crystal' | 'deuterium';

export const RESOURCE_KEYS: readonly ResourceKey[] = ['metal', 'crystal', 'deuterium'];

export type PlanetModuleId = 'calibratedDrills' | 'crystalLens';
export type EmpireModuleId = 'compressedCargo' | 'scanAlgorithm';
export type MicroModuleId = PlanetModuleId | EmpireModuleId;

export type BuildingLevels = Record<BuildingId, number>;
export type ResearchLevels = Record<ResearchId, number>;
export type ShipCounts = Record<ShipId, number>;
export type DefenseCounts = Record<DefenseId, number>;

export type PersonalityId =
  | 'miner'
  | 'raider'
  | 'explorer'
  | 'builder'
  | 'opportunist';

export interface Personality {
  readonly id: PersonalityId;
  readonly label: string;
  /** Poids économie / militaire / expansion, somme = 1. */
  readonly economy: number;
  readonly military: number;
  readonly expansion: number;
  /** Appétit de risque, 0 à 1. */
  readonly risk: number;
  /** Seuil de rentabilité d'un raid, en fraction du butin estimé. */
  readonly raidProfitThreshold: number;
  /** Part de la flotte maximale engagée sur un raid. */
  readonly raidCommitment: number;
}

export type RelationState = 'neutral' | 'hostile' | 'war' | 'peace' | 'alliance' | 'vassal';

export type ProposalKind = 'peace' | 'alliance';
export type ProposalStatus = 'pending' | 'accepted' | 'refused';

/**
 * Proposition diplomatique visible des deux côtés. Le joueur peut répondre à
 * une proposition `pending` émise par une IA ; ses propres propositions sont
 * évaluées immédiatement et conservent leur statut pour l'affichage.
 */
export interface DiplomaticProposal {
  kind: ProposalKind;
  fromId: EmpireId;
  at: GameMs;
  status: ProposalStatus;
  decidedAt: GameMs | null;
  /** Explication courte, déterministe, affichée dans l'écran Diplomatie. */
  reason: string;
}

export interface Relation {
  state: RelationState;
  /** −100 à +100. */
  score: number;
  /** Rancune cumulée, 0 à 100. */
  grudge: number;
  lastChangeAt: GameMs;
  warsDeclared: number;
  peaceOffers: number;
  /** Dernière trahison (paix rompue ou alliance rompue), durable. */
  lastBetrayalAt: GameMs | null;
  /** Dernière proposition diplomatique (v6). */
  proposal: DiplomaticProposal | null;
}

export type MemoryKind =
  | 'attacked'
  | 'attackedBy'
  | 'war'
  | 'peace'
  | 'betrayal'
  | 'raidWon'
  | 'raidLost';

export interface MemoryEntry {
  at: GameMs;
  kind: MemoryKind;
  otherId: EmpireId | null;
  planetId: PlanetId | null;
  magnitude: number;
}

export type PlanGoal = 'fields' | 'energy' | 'economy' | 'military' | 'expand';

export interface EmpirePlan {
  goal: PlanGoal;
  since: GameMs;
}

export interface PlanetIntel {
  planetId: PlanetId;
  observedAt: GameMs;
  /** planetPowerMilli au moment de l'observation. */
  militaryPower: number;
  /** totalResourceValue au moment de l'observation, en milli-unités. */
  resources: number;
}

export interface EmpireIntel {
  empireId: EmpireId;
  /** Score militaire public, rafraîchi à la stratégie. */
  power: number;
  /** Nombre de planètes public. */
  planets: number;
  updatedAt: GameMs;
  /** Maximum 12 entrées, éviction du plus ancien observedAt. */
  planetsIntel: Record<string, PlanetIntel>;
}

export interface DirectorState {
  lastRunAt: GameMs;
  lastIncidentAt: GameMs | null;
  incidents: number;
}

export interface WorldAi {
  perception: 'estimated' | 'full';
  director: boolean;
  /**
   * Active la consommation de directives LLM. Absent ou false par défaut :
   * le monde et son hash restent alors strictement identiques à la version
   * sans LLM (Sprint 9).
   */
  llm?: boolean;
}

/**
 * Directive stratégique validée, produite par le worker LLM hors tick. Elle ne
 * remplace jamais un objectif du plan : elle choisit parmi les options que la
 * simulation a déjà chiffrées et expire après la fenêtre de décision.
 */
export interface LlmDirective {
  /** Clé de décision idempotente (`strategy:<empire>:<slot>`). */
  key: string;
  optionId: PlanGoal;
  goal: PlanGoal;
  at: GameMs;
  expiresAt: GameMs;
  source: 'llm';
}

/** Option chiffrée proposée au LLM ; aucune action libre n'est acceptée. */
export interface LlmStrategyOption {
  id: PlanGoal;
  label: string;
  summary: string;
  /** Coût indicatif en milli-unités, tiré du catalogue et de l'état courant. */
  costMilli: number;
  benefit: string;
  risk: 'low' | 'medium' | 'high';
}

export interface EmpireStats {
  shipsBuilt: number;
  shipsLost: number;
  defensesBuilt: number;
  defensesLost: number;
  attacksLaunched: number;
  attacksWon: number;
  attacksLost: number;
  raidsSurvived: number;
  coloniesFounded: number;
  resourcesLooted: number;
  resourcesLost: number;
  peakPower: number;
  declaredWars: number;
}

export interface Empire {
  id: EmpireId;
  name: string;
  personality: PersonalityId;
  /** Posture courante, recalculée par la couche stratégie. */
  posture: 'expand' | 'consolidate' | 'raid' | 'defend';
  research: ResearchLevels;
  researchOrder: ResearchOrder | null;
  /** File de recherche séquentielle (max 5), vide par défaut. */
  researchQueue: QueuedResearch[];
  /** Clé = id d'empire, sérialisée en texte. */
  relations: Record<string, Relation>;
  stats: EmpireStats;
  /** Score de puissance mis à jour aux décisions ; sert à l'IA et aux rapports. */
  lastPower: number;
  /** Mémoire courte : dernière attaque subie, dernier attaquant. */
  lastAttackedAt: GameMs | null;
  lastAttackerId: EmpireId | null;
  /** Dernier raid lancé, pour limiter la frénésie. */
  lastRaidAt: GameMs | null;
  /** Dernière cible raidie, pour éviter le matraquage d'une seule planète. */
  lastRaidTargetId: PlanetId | null;
  lastRaidTargetAt: GameMs | null;
  /** Intel des rivaux, clé = id d'empire. Vide au départ. */
  intel: Record<string, EmpireIntel>;
  /** Mémoire bornée à 5 entrées. */
  memory: MemoryEntry[];
  /** Plan économique persistant. */
  plan: EmpirePlan | null;
  /** Directive LLM optionnelle ; absente tant que le LLM est éteint (Sprint 9). */
  llmDirective?: LlmDirective;
  /** Date de fondation de l'empire (protection de début). */
  foundedAt: GameMs;
  lastFleetAt: GameMs | null;
  lastCombatAt: GameMs | null;
  lastColonyAt: GameMs | null;
  lastTransportAt: GameMs | null;
  alive: boolean;
  /** Premier contrôle quotidien où l'empire n'avait aucun vaisseau (B9). */
  fleetlessSince?: GameMs | null;
  /** Instant d'élimination (B9), absent tant que l'empire vit. */
  eliminatedAtMs?: GameMs | null;
  /** Planètes possédées au moment de l'élimination (B9). */
  defeatPlanets?: number;
  /** Ressource Tokens, en milli-Tokens (1 Token = 1 000). */
  tokens: number;
  /** Reste d'accumulation des Tokens, dans [0, 3 600 000). */
  tokenRemainder: number;
  /** Ancre d'accumulation des Tokens. */
  tokenAccrualAtMs: GameMs;
  /** Micro-modules d'empire (1 clic instantané, rétrocompatible v18). */
  modules?: Partial<Record<EmpireModuleId, number>>;
}

export interface BuildingOrder {
  id: number;
  buildingId: BuildingId;
  targetLevel: number;
  startedAt: GameMs;
  finishAt: GameMs;
  durationMs: number;
  costPaid: ResourcesMilli;
  /**
   * Sens de l'ordre (D129). Absent sur les anciennes sauvegardes et pour l'IA :
   * `upgrade` (exemplaire 1, comportement historique), `copy` (nouvel
   * exemplaire au niveau 1) ou `modernize` (exemplaire ciblé, arrêté pendant
   * l'ordre).
   */
  mode?: 'upgrade' | 'copy' | 'modernize';
  /** Index 0-based de l'exemplaire ciblé (0 = exemplaire 1). */
  exemplar?: number;
}

/**
 * Pré-commande de bâtiment : réservée avec des Tokens, elle démarre d'elle-même
 * dès que la planète peut payer son coût. Les ressources M/C/D ne sont débitées
 * qu'au démarrage réel (aucun coffre-fort). Distincte de `buildingQueue`, qui
 * contient les constructions déjà payées et en cours.
 */
export interface BuildingPreorder {
  id: number;
  buildingId: BuildingId;
  targetLevel: number;
  /** Tokens payés à la mise en file, en milli-Tokens. */
  tokensPaid: number;
  queuedAtMs: GameMs;
}

export interface ShipyardOrder {
  id: number;
  unitId: UnitId;
  count: number;
  startedAt: GameMs;
  finishAt: GameMs;
  perUnitMs: number;
  durationMs: number;
  costPaid: ResourcesMilli;
}

export interface ResearchOrder {
  id: number;
  researchId: ResearchId;
  targetLevel: number;
  startedAt: GameMs;
  finishAt: GameMs;
  durationMs: number;
  costPaid: ResourcesMilli;
}

/**
 * Entrée de la file de recherche : démarrée automatiquement à la fin de la
 * recherche précédente. Le coût et la durée sont calculés au démarrage, pas à
 * la mise en file (les niveaux et la production ont pu changer entre-temps).
 */
export interface QueuedResearch {
  id: number;
  researchId: ResearchId;
}

export interface Planet {
  id: PlanetId;
  ownerId: EmpireId;
  name: string;
  coord: Coord;
  isMoon: boolean;
  /** Diamètre de la lune en km ; null pour une planète (v5). */
  moonDiameter: number | null;
  fields: number;
  maxTemp: number;
  minTemp: number;
  buildings: BuildingLevels;
  /**
   * Exemplaires 2..N des bâtiments multi (D129) : niveaux, exemplaire 1 exclu.
   * Vide sur les sauvegardes antérieures à la v15.
   */
  buildingsExtra?: Partial<Record<BuildingId, number[]>>;
  /** Micro-modules planétaires (1 clic instantané, rétrocompatible v18). */
  modules?: Partial<Record<PlanetModuleId, number>>;
  defenses: DefenseCounts;
  ships: ShipCounts;
  resources: ResourcesMilli;
  /** Restes d'accumulation, dans [0, 3 600 000). */
  accrualRemainder: ResourcesMilli;
  /** Production perdue au-delà de la capacité de stockage. */
  overflowLost: ResourcesMilli;
  lastAccrualMs: GameMs;
  buildingQueue: BuildingOrder[];
  /** Pré-commandes payées en Tokens, exécutées après la file payée. */
  buildingPreorders: BuildingPreorder[];
  /** Instant du prochain contrôle de pré-commande, null si aucun n'est armé. */
  preorderCheckAtMs: GameMs | null;
  shipyardQueue: ShipyardOrder[];
  colonizedAt: GameMs;
  /** Instant de disponibilité de la porte spatiale (v5). 0 = prête. */
  jumpGateReadyAt: GameMs;
  /** Planète rasée et libérée (B9) : colonisable, aucun propriétaire actif. */
  ruined?: boolean;
}

export type Mission =
  | 'attack'
  | 'transport'
  | 'colonize'
  | 'espionage'
  | 'station'
  | 'recycle'
  | 'expedition';

export type FleetStatus = 'outbound' | 'returning' | 'stationed';

export interface Fleet {
  id: FleetId;
  ownerId: EmpireId;
  originPlanetId: PlanetId;
  /** Planète cible si elle existe au départ ; null pour une colonisation. */
  targetPlanetId: PlanetId | null;
  targetCoord: Coord;
  mission: Mission;
  ships: ShipCounts;
  /** Butin ou cargaison transportée, en milli-unités. */
  cargo: ResourcesMilli;
  departAt: GameMs;
  arriveAt: GameMs;
  returnAt: GameMs | null;
  status: FleetStatus;
  fuelMilli: number;
  /** Pourcentage de vitesse figé au lancement (10 à 100). */
  speedPercent: number;
  /** Vitesse du vaisseau le plus lent au lancement (figée pour le retour). */
  slowestSpeed: number;
  /** Combat associé à l'arrivée, pour créditer le butin au retour. */
  combatId: number | null;
  /** Carburant déjà remboursé par un rappel : jamais deux fois. */
  fuelRefunded: boolean;
  /** Instant de stationnement, si la flotte est en orbite. */
  stationedAt: GameMs | null;
}

/** Champ de débris, en unités entières (pas en milli-unités). */
export interface DebrisField {
  galaxy: number;
  system: number;
  position: number;
  metal: number;
  crystal: number;
}

export type MissionOutcome = 'success' | 'partial' | 'failure' | 'nothing' | 'destroyed';

/**
 * Détail structuré d'un rapport d'espionnage (B3). Il ne contient que ce que la
 * sonde a observé au moment du scan : composition statique et ressources. Aucun
 * mouvement futur ni flotte en vol n'y figure.
 */
export interface EspionageDetail {
  planetId: PlanetId;
  ownerId: EmpireId;
  coord: Coord;
  /** Instant du scan (ms de jeu). */
  observedAt: GameMs;
  /** Origine de l'observation ; une sonde est la seule source joueur. */
  source: 'espionage';
  fleetId: FleetId;
  /** Types réellement présents, sans les zéros. */
  ships: Partial<Record<ShipId, number>>;
  defenses: Partial<Record<DefenseId, number>>;
  /** Ressources observées au moment du scan, en milli-unités. */
  resources: ResourcesMilli;
}

/**
 * Rapport structuré d'une mission. `text` est une phrase lisible ; les champs
 * numériques restent la source pour l'UI et les tests.
 */
export interface MissionReport {
  id: number;
  at: GameMs;
  empireId: EmpireId;
  fleetId: FleetId;
  mission: Mission | 'recall';
  originPlanetId: PlanetId;
  targetCoord: Coord;
  outcome: MissionOutcome;
  title: string;
  text: string;
  resources: ResourcesMilli;
  shipsLost: Partial<Record<string, number>>;
  shipsGained: Partial<Record<string, number>>;
  /** Instant d'atterrissage de la flotte (v13) ; null tant qu'elle n'est pas rentrée. */
  returnedAt: GameMs | null;
  /** Vaisseaux effectivement rentrés (v13) ; 0 pour une flotte détruite. */
  shipsReturned: number;
  /** Butin effectivement crédité au retour, plafonné au stockage (v13). */
  lootCredited: ResourcesMilli;
  /** Cargaison restée au sol à l'atterrissage, stockage plein (v13). */
  overflowLost: ResourcesMilli;
  /** Présent uniquement pour une mission d'espionnage (B3, v6). */
  espionage?: EspionageDetail;
  /** Objets récupérés (expéditions, F7). */
  items?: ItemId[];
  /** Reliques créditées quand la pile d'un objet était pleine. */
  relics?: number;
  /** Multiplicateur de délai appliqué au retour (>1 retard, <1 avance). */
  delayMultiplier?: number;
  /** Embuscade subie lors d'une expédition. */
  ambush?: 'pirate' | 'alien';
}

export type SimEventKind =
  | 'buildingDone'
  | 'buildingPreorderCheck'
  | 'researchDone'
  | 'researchRetry'
  | 'shipyardDone'
  | 'fleetArrive'
  | 'fleetReturn'
  | 'aiOps'
  | 'aiStrategy'
  | 'aiDiplomacy'
  | 'director'
  | 'worldEvent'
  | 'eliminationCheck';

export type SimEvent =
  | { kind: 'buildingDone'; planetId: PlanetId; orderId: number; finishAt: GameMs }
  | { kind: 'buildingPreorderCheck'; planetId: PlanetId }
  | { kind: 'researchDone'; empireId: EmpireId; orderId: number; finishAt: GameMs }
  | { kind: 'researchRetry'; empireId: EmpireId }
  | { kind: 'shipyardDone'; planetId: PlanetId; orderId: number; finishAt: GameMs }
  | { kind: 'fleetArrive'; fleetId: FleetId }
  | { kind: 'fleetReturn'; fleetId: FleetId }
  | { kind: 'aiOps'; empireId: EmpireId }
  | { kind: 'aiStrategy'; empireId: EmpireId }
  | { kind: 'aiDiplomacy'; empireId: EmpireId }
  | { kind: 'director' }
  | { kind: 'worldEvent' }
  | { kind: 'eliminationCheck' };

export type QueuedEvent = SimEvent & { at: GameMs; seq: number };

export type JournalKind =
  | 'war'
  | 'peace'
  | 'combat'
  | 'raid'
  | 'colony'
  | 'construction'
  | 'research'
  | 'shortage'
  | 'elimination'
  | 'incident'
  | 'alliance'
  | 'milestone';

export interface JournalEntry {
  at: GameMs;
  kind: JournalKind;
  text: string;
  empireId?: EmpireId;
  otherId?: EmpireId;
  planetId?: PlanetId;
}

export interface GlobalMetrics {
  combats: number;
  shipsDestroyed: number;
  debrisMetal: number;
  debrisCrystal: number;
  resourcesLooted: number;
  coloniesFounded: number;
  warsDeclared: number;
  peacesSigned: number;
  storageFullEvents: number;
  energyCrises: number;
  aiDecisionErrors: number;
  /** Lunes apparues après un combat (v5). */
  moonsCreated: number;
  /** Lunes détruites par une attaque d'étoiles de la mort (v5). */
  moonsDestroyed: number;
}

/** Journal structuré d'un combat, rejouable avec sa graine et ses entrées. */
import type { CombatReplayLog } from './combat-log.ts';

export interface CombatRecord {
  id: number;
  at: GameMs;
  seed: number;
  attackerId: EmpireId;
  defenderId: EmpireId;
  planetId: PlanetId;
  winner: 'attacker' | 'defender' | 'draw';
  rounds: number;
  attackerShipsBefore: ShipCounts;
  defenderShipsBefore: ShipCounts;
  defenderDefensesBefore: DefenseCounts;
  attackerResearch: ResearchLevels;
  defenderResearch: ResearchLevels;
  attackerShipLosses: ShipCounts;
  defenderShipLosses: ShipCounts;
  defenderDefenseLosses: DefenseCounts;
  debris: { metal: number; crystal: number };
  loot: ResourcesMilli;
  lootCredited: ResourcesMilli;
  /** Rejeu 3D (Phases 7/8) présent pour les combats du joueur journalisés. */
  replayLog?: CombatReplayLog;
}

/**
 * Un tir du journal. Chaque événement décrit exactement ce que le moteur a
 * appliqué, sans dépendre d'un re-calcul : le journal se rejoue seul.
 * `attack`, `shieldAbsorbed` et `hullDamage` sont en milli-unités.
 */
export interface CombatEvent {
  round: number;
  /** Camp du tireur. */
  side: 'attacker' | 'defender';
  /** Type de l'unité qui tire. */
  shooter: UnitId;
  /** Type de l'unité ciblée. */
  target: UnitId;
  /** Puissance d'attaque effective (arme + technologie) au moment du tir. */
  attack: number;
  /** Dégâts absorbés par le bouclier restant. */
  shieldAbsorbed: number;
  /** Dégâts réellement appliqués à la coque. */
  hullDamage: number;
  /** L'unité cible est détruite par ce tir ou par le jet d'explosion. */
  killed: boolean;
  /** Jet d'explosion tenté et réussi. */
  exploded: boolean;
  /** Tir de suivi obtenu par tir rapide (pas le tir initial). */
  rapid: boolean;
}

/**
 * Journal complet d'un combat. `events` est borné ; si la borne est atteinte,
 * `truncated` est vrai et le journal ne prétend plus rejouer le combat.
 */
export interface CombatJournal {
  version: 1;
  events: CombatEvent[];
  truncated: boolean;
  /** Nombre total de tirs résolus, même au-delà de la borne. */
  totalShots: number;
  rounds: number;
  winner: 'attacker' | 'defender' | 'draw';
  attackerShipsBefore: ShipCounts;
  defenderShipsBefore: ShipCounts;
  defenderDefensesBefore: DefenseCounts;
  defensesRebuilt: DefenseCounts;
}

/** Journal conservé pour un combat humain, borné dans le monde. */
export interface CombatJournalRecord {
  combatId: number;
  at: GameMs;
  journal: CombatJournal;
}

/** Flotte observée par une phalange. */
export interface PhalanxFleetEntry {
  fleetId: FleetId;
  ownerId: EmpireId;
  mission: Mission;
  status: FleetStatus;
  from: Coord;
  to: Coord;
  departAt: GameMs;
  arriveAt: GameMs;
}

/** Résultat d'un scan phalange, stocké et affiché par l'écran Lune. */
export interface PhalanxReport {
  id: number;
  at: GameMs;
  moonId: PlanetId;
  galaxy: number;
  system: number;
  range: number;
  fleets: PhalanxFleetEntry[];
}

/** Objets du catalogue DATA-ITEMS §6. */
export type ItemId =
  | 'fuelCell'
  | 'repairKit'
  | 'stealthProbe'
  | 'terraformSeed'
  | 'researchCatalyst'
  | 'mercenaryContract'
  | 'expeditionRelic'
  | 'jumpCell'
  | 'colonyPack'
  | 'decryptionKey'
  | 'continuitySeal'
  | 'blueprintFragment'
  /** Cellule d'accélération : −30 min sur l'élément actif du Centre de contrôle. */
  | 'boostCell'
  | 'returnBeacon';

export type ItemRarity = 'common' | 'rare' | 'epic' | 'legendary';

export type RetentionOrderKind =
  | 'buildBuilding'
  | 'launchResearch'
  | 'buildShip'
  | 'espionage'
  | 'launchFleet'
  | 'winCombat'
  | 'expedition'
  | 'recycle';

export interface RetentionReward {
  metal?: number;
  crystal?: number;
  deuterium?: number;
  fragments?: number;
  relics?: number;
  itemId?: ItemId;
  itemCount?: number;
}

export interface RetentionOrder {
  id: string;
  kind: RetentionOrderKind;
  target: number;
  reward: RetentionReward;
  claimed: boolean;
}

export type DecreeBuff = 'production' | 'research' | 'fuel';

export interface DecreeState {
  day: number;
  buff: DecreeBuff;
  chosenAt: GameMs;
  expiresAt: GameMs;
}

export interface SectorState {
  day: number;
  coord: Coord;
}

export type DailyEventKind =
  | 'quiet'
  | 'merchantConvoy'
  | 'refugees'
  | 'debrisStorm'
  | 'researchBreakthrough'
  | 'pirateNest';

export interface PirateNestState {
  coord: Coord;
  ships: Partial<Record<ShipId, number>>;
  loot: ResourcesMilli;
  defeated: boolean;
}

export interface DailyEventState {
  day: number;
  kind: DailyEventKind;
  title: string;
  text: string;
  rewardClaimed: boolean;
  nest: PirateNestState | null;
}

export interface ChronicleEntry {
  at: GameMs;
  kind: string;
  text: string;
}

/**
 * Progression de rétention d'un empire joueur. Champs additifs de la
 * sauvegarde v7 : aucune IA ne les lit et ils ne changent pas les combats.
 */
export interface RetentionState {
  /** Jour métier courant (frontière à 04:00, heure de jeu). */
  day: number;
  lastClaimedDay: number | null;
  lastActiveDay: number;
  lastActiveAt: GameMs;
  /** Ancre du prochain pack de retour : avancée seulement sans absence. */
  packAnchorDay: number;
  streak: number;
  bestStreak: number;
  seals: number;
  lastSealDay: number | null;
  calendarEpochDay: number;
  /** 28 cases, indexées par (jour − calendarEpochDay) modulo 28. */
  calendar: boolean[];
  ordersDay: number | null;
  ordersReplacedDay: number | null;
  orders: RetentionOrder[];
  orderBaseline: Record<string, number>;
  /** Jour du bonus 3/3 déjà crédité (idempotence), null si jamais. */
  ordersBonusDay: number | null;
  decree: DecreeState | null;
  sector: SectorState | null;
  items: Partial<Record<ItemId, number>>;
  relics: number;
  blueprints: string[];
  titles: string[];
  achievements: string[];
  chronicle: ChronicleEntry[];
  chronicleAt: GameMs;
  packKeys: string[];
  protectionUntil: GameMs;
  returnBeaconUntil: GameMs;
  event: DailyEventState | null;
  totalClaims: number;
  totalResourcesClaimed: number;
  adminGifts: AdminGift[];
}

export type AdminEventKind = 'globalModifier' | 'sectorDebris' | 'sectorPirateNest' | 'sectorConvoy';
export type GlobalModifierKind =
  | 'metalBoost'
  | 'crystalBoost'
  | 'deuteriumBoost'
  | 'energyBoost'
  | 'expeditionLootBoost'
  | 'buildSpeedBoost';

export interface AdminEvent {
  /** `evt-<n>`, alloué par le moteur. */
  id: string;
  kind: AdminEventKind;
  title: string;
  description: string;
  startsAtMs: GameMs;
  endsAtMs: GameMs;
  modifierKind?: GlobalModifierKind;
  /** 25 = +25 %. Entier 1..500. */
  modifierPct?: number;
  targetCoord?: Coord;
  journal: boolean;
  /** Spawn matérialisé une seule fois (booléen : ne doit pas dépendre du découpage des ticks). */
  spawned?: boolean;
  /** Contenu du spawn, calibré à la création (déterministe). */
  debris?: { metal: number; crystal: number };
  nest?: PirateNestState;
}

export interface AdminGift {
  /** `gift-<n>`. */
  id: string;
  title: string;
  message: string;
  createdAtMs: GameMs;
  claimedAtMs: GameMs | null;
  payload: {
    resources?: { metal?: number; crystal?: number; deuterium?: number };
    hoursOfProduction?: number;
    tokens?: number;
    items?: { itemId: ItemId; count: number }[];
    relics?: number;
    fragments?: number;
  };
}

export interface World {
  seed: number;
  /** Version du catalogue utilisée ; refusée au chargement si elle diffère. */
  catalogVersion: string;
  /** Version du format de sauvegarde. */
  saveVersion: number;
  /** Réglages admin à chaud (D127) ; défaut = identité. */
  tuning: GameTuning;
  /** Événements admin LiveOps (phase 2), `[]` sur un monde neuf. */
  adminEvents: AdminEvent[];
  /** Empire piloté par le joueur ; null = simulation 100 % IA. */
  humanEmpireId: number | null;
  nowMs: GameMs;
  /** Durée simulée totale demandée ; sert au rapport, pas aux calculs. */
  plannedEndMs: GameMs;
  nextEntityId: number;
  nextOrderId: number;
  nextPreorderId: number;
  nextEventSeq: number;
  nextCombatId: number;
  nextReportId: number;
  empires: Empire[];
  planets: Planet[];
  fleets: Fleet[];
  queue: QueuedEvent[];
  /** Flux du monde (init, événements mineurs). */
  rng: RngState;
  stats: GlobalMetrics;
  journal: JournalEntry[];
  /** Dernier millier de combats, pour le rapport et le futur replay 3D. */
  combats: CombatRecord[];
  /** Journaux de combat détaillés (combats du joueur), bornés (v5). */
  combatJournals: CombatJournalRecord[];
  /** Champs de débris cumulés par coordonnée. */
  debrisFields: DebrisField[];
  /** Scans phalange du joueur, bornés (v5). */
  phalanxReports: PhalanxReport[];
  /** Rapports de mission, bornés, visibles dans l'écran Rapports. */
  missionReports: MissionReport[];
  /** Jalons atteints, pour le rapport. */
  milestones: string[];
  /** Dernière erreur d'une décision IA, pour le diagnostic. */
  aiLastError: string | null;
  /** Configuration et état méta de l'IA. */
  ai: WorldAi;
  director: DirectorState;
  /** Rétention de l'empire joueur, clé = id d'empire (v7). */
  retention: Record<string, RetentionState>;
  /** Événements de monde à choix (v18) : non résolus d'abord, 20 au plus. */
  worldEvents: WorldEvent[];
  nextWorldEventAtMs: GameMs | null;
  nextWorldEventSeq: number;
}

export type WorldEventKind =
  | 'wreck'
  | 'pirateNest'
  | 'refugees'
  | 'convoy'
  | 'meteorShower'
  | 'distressCall'
  | 'solarStorm'
  | 'warpRift'
  | 'confederationRaid'
  | 'warSalvage';

export interface WorldEventDamage {
  /** Planète touchée (destructions au sol). */
  planetId?: number;
  /** Vaisseaux réellement détruits, par type. */
  ships?: Partial<Record<ShipId, number>>;
  /** Bâtiment réellement endommagé (niveau retiré) ; exemplaire 1 = `buildings[id]`. */
  building?: { id: BuildingId; exemplar: number; fromLevel: number; toLevel: number };
  /** Flotte réellement détruite ou endommagée (ou flotte d'attaque lancée). */
  fleetId?: number;
  /** Combat réel associé (rapport dans `world.combats`). */
  combatId?: number;
}

export interface WorldEventOption {
  /** 'recover' | 'leave' | 'raid' | 'ignore' | 'welcome' | 'refuse' | 'escort' | 'plunder' | 'harvest' | 'wait' | 'help' */
  id: string;
  /** Coût en unités de jeu (déjà chiffré à la création). */
  cost?: { metal?: number; crystal?: number; deuterium?: number };
  /** Gain en unités de jeu (déjà chiffré à la création) ; plafonné par le stockage au crédit. */
  gain?: { metal?: number; crystal?: number; deuterium?: number; relics?: number; fragments?: number };
  /** Empire tiers concerné (convoi) et variation de score de relation, −20..+20. */
  relation?: { empireId: number; delta: number };
  /** Option appliquée automatiquement à l'expiration (une seule par événement). */
  isDefault?: boolean;
}

export interface WorldEvent {
  /** `we-<n>` alloué par le moteur. */
  id: string;
  kind: WorldEventKind;
  createdAtMs: GameMs;
  /** createdAtMs + 24 h. */
  expiresAtMs: GameMs;
  options: WorldEventOption[];
  /** Gabarits de texte, remplacés à l'affichage si le LLM fournit mieux. */
  template: {
    title: string;
    description: string;
    optionLabels: Record<string, string>;
  };
  resolvedAtMs: GameMs | null;
  resolvedOptionId: string | null;
  /** true si l'option par défaut a été appliquée par expiration, pas par le joueur. */
  expired: boolean;
  /** Site physique de l'événement : c'est là que le joueur doit aller. */
  site: Coord;
  /** Débris déposés ou pointés sur le site à la création, en unités. */
  debris?: { metal: number; crystal: number };
  /** Dommages réellement appliqués au monde à la création. */
  damage?: WorldEventDamage;
}

/** Valeurs de départ d'une planète, TODO(source) — voir DECISIONS D15. */
export interface StartConditions {
  metal: number;
  crystal: number;
  deuterium: number;
  buildings: Partial<BuildingLevels>;
}

export interface SimConfig {
  seed: number;
  empireCount: number;
  galaxySystems: number;
  positions: number;
  start: StartConditions;
  /** Empire joueur, exclu de l'IA. */
  humanEmpireId?: number | null;
  /** Perception IA : estimée (défaut) ou complète (debug A/B). */
  aiPerception?: 'estimated' | 'full';
  /** Directeur anti-stagnation (défaut true). */
  aiDirector?: boolean;
  /** Graine du monde pour les positions ; dérivée de `seed`. */
  journalLimit: number;
}
