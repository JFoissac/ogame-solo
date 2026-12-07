import type {
  BuildingId,
  ResearchId,
  ShipId,
  UnitId,
} from '@ogame/data';
import type {
  CombatReplayLog,
  CommandErrorCode,
  CommandResult,
  Coord,
  GameMs,
  MicroModuleId,
  PlayerCommand,
  ResourcesMilli,
  World,
} from '@ogame/sim';

export type { CommandErrorCode, CommandResult, PlayerCommand };

export type SaveStatus = 'saved' | 'dirty' | 'saving' | 'error';
export type ResourceKey = 'metal' | 'crystal' | 'deuterium';
export type TimeScale = 1 | 60 | 600 | 3600;

export interface CatchupState {
  active: boolean;
  doneMs: number;
  totalMs: number;
}

export interface LlmMessageView {
  key: string;
  kind: 'diplomacy_message' | 'world_news';
  empireId: number | null;
  otherId: number | null;
  atGameMs: number;
  text: string;
  source: 'llm' | 'fallback';
  provider: string | null;
}

export interface LlmPublicState {
  enabled: boolean;
  diplomacy: LlmMessageView[];
  news: LlmMessageView[];
  /** Texte rédigé des événements de monde ; absent sur un serveur plus ancien. */
  worldEvents?: {
    eventId: string;
    title: string;
    description: string;
    optionLabels: Record<string, string>;
    source: 'llm' | 'fallback';
  }[];
  counters: {
    dayCalls: number;
    monthCalls: number;
    tokensIn: number;
    tokensOut: number;
    costUsd: number;
    budgetUsd: number | null;
    invalid: number;
  };
}

export interface GameView {
  version: number;
  world: World;
  /** Présent uniquement en mode serveur quand le worker LLM est configuré. */
  llm?: LlmPublicState;
  playerEmpireId: number;
  selectedPlanetId: number;
  saveStatus: SaveStatus;
  saveError: string | null;
  timeScale: TimeScale;
  catchup: CatchupState | null;
  readOnly: boolean;
  notice: string | null;
}


export interface GameSession {
  getView(): GameView;
  subscribe(listener: () => void): () => void;
  command(command: PlayerCommand): Promise<CommandResult>;
  refresh(): Promise<void>;
  getPreviews(): Previews;
  previewUnit(planetId: number, unitId: UnitId, count: number): UnitPreview;
  previewFlight(input: FlightInput): FlightPreviewView | { error: string };
  /** Rejeu 3D exact d'un combat ; null si le journal n'est pas conservé. */
  combatReplay(id: number): Promise<CombatReplayLog | null>;
}

export interface ClientSession extends GameSession {
  readonly mode: 'local' | 'server';
  load(onProgress?: (state: CatchupState) => void): Promise<LoadResult>;
  login?(password: string): Promise<void>;
  logout?(): Promise<void>;
  needsLogin?(): boolean;
  /** true quand le serveur attend un pseudo (cookie ogame_player absent). */
  needsPlayer?(): boolean;
  /** Entre dans un monde solo ; crée le monde au premier passage. */
  enterPlayer?(pseudo: string): Promise<void>;
  /** Efface le cookie de pseudo sans supprimer la sauvegarde. */
  logoutPlayer?(): Promise<void>;
  getPlayerPseudo?(): string | null;
  /** Dernière version de changelog lue par ce compte (null si jamais). */
  readonly changelogSeen: string | null;
  /** true quand le monde existait déjà : pas de popup sur un nouveau compte. */
  readonly changelogEligible: boolean;
  markChangelogSeen(version: string): Promise<void>;
  /** Portée localStorage du tutoriel : null pour le joueur par défaut. */
  getTutorialScope?(): string | null;
  /** true quand le serveur répond mais qu'aucune partie n'a encore été fondée. */
  needsNewGame?(): boolean;
  clearNotice(): void;
  newGame(options: { seed: number; empireId: number }): Promise<void>;
  /** B7 : remplacement serveur avec sauvegarde préalable (retour à l'accueil). */
  replaceGame?(): Promise<{ backup: string }>;
  hasSave(): Promise<boolean>;
  startAutoSave(): void;
  stopAutoSave(): void;
  saveNow(): Promise<void>;
  advanceBy(gameMs: number): Promise<void>;
  markSeen(): void;
  setTimeScale(scale: TimeScale): void;
  setReadOnly(value: boolean): void;
  listEmpires(seed: number): { id: number; name: string; personality: string }[];
  exportSave(): Promise<string>;
  /** Export RGPD de toutes les données du compte (serveur uniquement). */
  exportAccount?(): Promise<string>;
  /** Suppression définitive du compte serveur et de son monde. */
  deleteAccount?(): Promise<void>;
  importSave(json: string): Promise<void>;
  reset(): Promise<void>;
  getLastSeenAtGameMs(): number;
  getSaveSizeBytes(): number;
  getCommandLog(): { at: number; command: PlayerCommand }[];
}

export type RequirementRoute = 'buildings' | 'research';

/** Prérequis affiché en badge compact sur une carte. */
export interface RequirementStatus {
  key: string;
  label: string;
  met: boolean;
  route: RequirementRoute;
}

/** Gain concret du prochain niveau, sans formule brute. */
export interface BuildGain {
  headline: string;
  /** Consommation d'énergie supplémentaire (négatif = production). */
  energyDelta?: number;
  /** Production nette mise en avant (badge avec icône) quand elle existe. */
  production?: {
    resource: 'metal' | 'crystal' | 'deuterium' | 'energy';
    perHour: number;
    blocked: boolean;
  };
  detail?: string;
  side?: { text: string; tone: 'good' | 'warn' | 'default' };
  tone: 'good' | 'warn' | 'default';
}

export interface PreorderOption {
  /** true si le devis est accepté maintenant. */
  available: boolean;
  /** Coût exact en Tokens entiers (1 Token = 1 min d'attente). */
  tokensCost: number;
  /** Raison du refus, affichée telle quelle sur le bouton. */
  reason: string | null;
  /** Démarrage estimé, en ms de jeu. */
  startInMs: number;
}

export interface BuildOption {
  id: BuildingId;
  name: string;
  effect: string;
  /** Niveau actuellement acquis (jamais optimiste). */
  level: number;
  /** Niveau visé par l'amélioration proposée. */
  targetLevel: number;
  cost: ResourcesMilli;
  durationMs: number;
  affordable: boolean;
  requirementsMet: boolean;
  fieldsOk: boolean;
  blockers: string[];
  requirements: RequirementStatus[];
  gain: BuildGain | null;
  /** Délai estimé avant de pouvoir payer, null si incalculable. */
  readyInMs: number | null;
  /** Ressource dont la production bloque l'attente, s'il y en a une. */
  waitingFor: ResourceKey | null;
  /** Nombre de paliers manquants avant déblocage (0 = débloqué). */
  lockDepth: number;
  /** Pré-commande en Tokens, null quand elle n'a pas de sens (prérequis). */
  preorder: PreorderOption | null;
  /** Bâtiment multi-exemplaires (D129) : parc et actions dédiées. */
  multi?: MultiBuildView;
}

export interface MultiBuildView {
  /** Exemplaires possédés (exemplaire 1 compris). */
  count: number;
  /** Plafond global. */
  max: number;
  /** Exemplaires en construction dans la file. */
  pending: number;
  /** Prochain numéro d'exemplaire (1-based). */
  nextNumber: number;
  copyCost: ResourcesMilli;
  /** Nombre d'exemplaires achetables maintenant (cap, champs, ressources). */
  copyMax: number;
  copyReason: string | null;
  modernize: {
    exemplar: number;
    level: number;
    targetLevel: number;
    cost: ResourcesMilli;
    durationMs: number;
    affordable: boolean;
    reason: string | null;
  } | null;
  /** Index 0-based de l'exemplaire arrêté par une modernisation en cours. */
  stopped: number | null;
  /** Niveau le plus bas et le plus haut du parc. */
  minLevel: number;
  maxLevel: number;
  /** Niveau de chaque exemplaire (0..count-1). */
  levels?: number[];
  /** Indices des exemplaires actuellement en file de modernisation. */
  queuedModernize?: number[];
  /** Vague de modernisation en cascade pour homogénéiser le palier le plus bas. */
  wave?: {
    count: number;
    targetLevel: number;
    cost: ResourcesMilli;
    durationMs: number;
    affordable: boolean;
    reason: string | null;
  } | null;
  /** Production totale du parc actif par heure (unités, énergie pour la centrale). */
  productionPerHour: number;
  /** Gain marginal d'un exemplaire niveau 1. */
  marginalPerHour: number;
}

export interface ModulePreview {
  id: MicroModuleId;
  scope: 'planet' | 'empire';
  screen: 'buildings' | 'research';
  name: string;
  bonusLabel: string;
  level: number;
  maxLevel: number;
  cost: ResourcesMilli;
  affordable: boolean;
  reason: string | null;
}

export interface TechOption {
  id: ResearchId;
  name: string;
  effect: string;
  /** Niveau actuellement acquis. */
  level: number;
  /** Niveau visé par la recherche proposée. */
  targetLevel: number;
  cost: ResourcesMilli;
  durationMs: number;
  affordable: boolean;
  requirementsMet: boolean;
  labOk: boolean;
  laboratory: number;
  laboratoryLevel: number;
  blockers: string[];
  requirements: RequirementStatus[];
  /** Délai estimé avant de pouvoir payer depuis la capitale. */
  readyInMs: number | null;
  /** Ressource dont la production bloque l'attente, s'il y en a une. */
  waitingFor: ResourceKey | null;
  /** Nombre de paliers manquants avant déblocage (0 = débloqué). */
  lockDepth: number;
}

export interface UnitPreview {
  unitId: UnitId;
  count: number;
  cost: ResourcesMilli;
  durationMs: number;
  affordable: boolean;
  unlocked: boolean;
  requirementsMet: boolean;
  blockers: string[];
  requirements: RequirementStatus[];
  readyInMs: number | null;
  waitingFor: ResourceKey | null;
  lockDepth: number;
  /** Quantité maximale finançable avec les ressources actuelles. */
  maxCount: number;
}

export interface UnitOption extends UnitPreview {
  name: string;
  kind: 'ship' | 'defense';
}

export interface Previews {
  version: number;
  planetId: number;
  buildings: BuildOption[];
  research: TechOption[];
  ships: UnitOption[];
  defenses: UnitOption[];
  energy: { produced: number; consumed: number; ratio: number };
  production: ResourcesMilli;
  storage: { metal: number; crystal: number; deuterium: number };
  fill: { metal: number; crystal: number; deuterium: number };
  usedFields: number;
  availableFields: number;
  laboratoryLevel: number;
  fleetSlots: number;
  activeFleets: number;
  /** Micro-modules 1 clic instantanés. */
  modules?: ModulePreview[];
}

export interface FlightInput {
  originPlanetId: number;
  target: { planetId: number | null; coord: Coord };
  ships: Partial<Record<ShipId, number>>;
  mission: 'attack' | 'transport' | 'colonize' | 'espionage' | 'station' | 'recycle' | 'expedition';
  cargo: ResourcesMilli;
  speedPercent: number;
}

export interface FlightPreviewView {
  distance: number;
  travelMs: number;
  returnMs: number;
  fuelMilli: number;
  cargoCapacityMilli: number;
  slowestSpeed: number;
}

export interface LoadResult {
  status: 'empty' | 'loaded' | 'error';
  message?: string;
  warnings?: string[];
}

export interface SaveEnvelopeV1 {
  schemaVersion: 1;
  savedAtWallMs: number;
  gameEpochWallMs: number;
  world: World;
  humanEmpireId: number;
  lastSeenAtGameMs: GameMs;
  selectedPlanetId: number;
  timeScale: TimeScale;
  commandLog: { at: GameMs; command: PlayerCommand }[];
}

export type { Coord, GameMs, ResourcesMilli, World, UnitId, BuildingId, ResearchId, ShipId };
