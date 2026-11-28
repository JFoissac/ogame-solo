import type {
  BuildingId,
  ResearchId,
  ShipId,
  UnitId,
} from '@ogame/data';
import type {
  Coord,
  GameMs,
  ResourcesMilli,
  World,
} from '@ogame/sim';

export type SaveStatus = 'saved' | 'dirty' | 'saving' | 'error';
export type TimeScale = 1 | 60 | 600 | 3600;

export interface CatchupState {
  active: boolean;
  doneMs: number;
  totalMs: number;
}

export interface GameView {
  version: number;
  world: World;
  playerEmpireId: number;
  selectedPlanetId: number;
  saveStatus: SaveStatus;
  saveError: string | null;
  timeScale: TimeScale;
  catchup: CatchupState | null;
  readOnly: boolean;
  notice: string | null;
}

export type CommandErrorCode =
  | 'REQUIREMENTS'
  | 'RESOURCES'
  | 'FIELDS'
  | 'QUEUE'
  | 'FLEET_SLOTS'
  | 'FUEL'
  | 'CARGO'
  | 'TARGET'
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
      mission: 'attack' | 'transport' | 'colonize';
      target: { planetId: number | null; coord: Coord };
      ships: Partial<Record<ShipId, number>>;
      cargo: ResourcesMilli;
      speedPercent: number;
    };

export type CommandResult =
  | { ok: true; at: GameMs }
  | { ok: false; code: CommandErrorCode; message: string };

export interface GameSession {
  getView(): GameView;
  subscribe(listener: () => void): () => void;
  command(command: PlayerCommand): Promise<CommandResult>;
  refresh(): Promise<void>;
  getPreviews(): Previews;
  previewUnit(planetId: number, unitId: UnitId, count: number): UnitPreview;
  previewFlight(input: FlightInput): FlightPreviewView | { error: string };
}

export interface BuildOption {
  id: BuildingId;
  name: string;
  effect: string;
  level: number;
  cost: ResourcesMilli;
  durationMs: number;
  affordable: boolean;
  requirementsMet: boolean;
  fieldsOk: boolean;
  blockers: string[];
}

export interface TechOption {
  id: ResearchId;
  name: string;
  effect: string;
  level: number;
  cost: ResourcesMilli;
  durationMs: number;
  affordable: boolean;
  requirementsMet: boolean;
  labOk: boolean;
  laboratory: number;
  laboratoryLevel: number;
  blockers: string[];
}

export interface UnitPreview {
  unitId: UnitId;
  count: number;
  cost: ResourcesMilli;
  durationMs: number;
  affordable: boolean;
  unlocked: boolean;
  blockers: string[];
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
}

export interface FlightInput {
  originPlanetId: number;
  target: { planetId: number | null; coord: Coord };
  ships: Partial<Record<ShipId, number>>;
  mission: 'attack' | 'transport' | 'colonize';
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
