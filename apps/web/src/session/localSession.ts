import { catalog, type UnitId } from '@ogame/data';
import {
  cancelBuilding,
  cancelResearch,
  cancelUnit,
  capitalPlanet,
  createWorld,
  DEFAULT_CONFIG,
  empirePlanets,
  enqueueBuilding,
  enqueueResearch,
  enqueueUnit,
  launchFleet,
  Simulation,
  type GameMs,
  type World,
} from '@ogame/sim';
import { buildPreviews, fleetPreview, unitPreview } from './previews.ts';
import {
  AUTOSAVE_KEY,
  MemorySaveStore,
  validateEnvelope,
  type SaveStore,
} from './save.ts';
import type {
  CommandErrorCode,
  CommandResult,
  FlightInput,
  FlightPreviewView,
  GameSession,
  GameView,
  LoadResult,
  PlayerCommand,
  Previews,
  SaveEnvelopeV1,
  TimeScale,
  UnitPreview,
} from './types.ts';

const DAY_MS = 86_400_000;
const MAX_CATCHUP_MS = 3_650 * DAY_MS;
const CHUNK_MS = 7 * DAY_MS;
const AUTOSAVE_DELAY_MS = 2_000;
const AUTOSAVE_INTERVAL_MS = 60_000;

const delay = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

function mapError(message: string): CommandErrorCode {
  if (/slot/i.test(message)) return 'FLEET_SLOTS';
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

export interface LocalSessionOptions {
  store?: SaveStore;
  now?: () => number;
  autosave?: boolean;
}

export class LocalGameSession implements GameSession {
  private readonly store: SaveStore;
  private readonly now: () => number;
  private readonly autosave: boolean;
  private world: World | null = null;
  private simulation: Simulation | null = null;
  private playerEmpireId = 0;
  private selectedPlanetId = 0;
  private version = 0;
  private viewCache: GameView | null = null;
  private previewsCache: { version: number; value: Previews } | null = null;
  private readonly listeners = new Set<() => void>();
  private lastRefreshWallMs = 0;
  private gameEpochWallMs = 0;
  private lastSeenAtGameMs: GameMs = 0;
  private timeScale: TimeScale = 1;
  private saveStatus: GameView['saveStatus'] = 'saved';
  private saveError: string | null = null;
  private catchup: GameView['catchup'] = null;
  private notice: string | null = null;
  private readOnly = false;
  private commandLog: { at: GameMs; command: PlayerCommand }[] = [];
  private savedSizeBytes = 0;
  private dirty = false;
  private saving = false;
  private saveQueued = false;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private interval: ReturnType<typeof setInterval> | null = null;

  constructor(options: LocalSessionOptions = {}) {
    this.store = options.store ?? new MemorySaveStore();
    this.now = options.now ?? (() => Date.now());
    this.autosave = options.autosave ?? false;
    this.getView = this.getView.bind(this);
    this.subscribe = this.subscribe.bind(this);
  }

  getView(): GameView {
    if (this.viewCache !== null && this.viewCache.version === this.version) {
      return this.viewCache;
    }
    if (this.world === null) {
      throw new Error('Aucune partie chargée');
    }
    this.viewCache = {
      version: this.version,
      world: this.world,
      playerEmpireId: this.playerEmpireId,
      selectedPlanetId: this.selectedPlanetId,
      saveStatus: this.saveStatus,
      saveError: this.saveError,
      timeScale: this.timeScale,
      catchup: this.catchup,
      readOnly: this.readOnly,
      notice: this.notice,
    };
    return this.viewCache;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    this.version += 1;
    this.viewCache = null;
    this.previewsCache = null;
    for (const listener of this.listeners) listener();
  }

  getPreviews(): Previews {
    if (this.world === null) throw new Error('Aucune partie chargée');
    if (this.previewsCache !== null && this.previewsCache.version === this.version) {
      return this.previewsCache.value;
    }
    const value = buildPreviews(this.world, this.playerEmpireId, this.selectedPlanetId);
    this.previewsCache = { version: this.version, value: { ...value, version: this.version } };
    return this.previewsCache.value;
  }

  previewUnit(planetId: number, unitId: UnitId, count: number): UnitPreview {
    if (this.world === null) throw new Error('Aucune partie chargée');
    return unitPreview(this.world, planetId, unitId, count);
  }

  previewFlight(input: FlightInput): FlightPreviewView | { error: string } {
    if (this.world === null) return { error: 'Aucune partie chargée' };
    return fleetPreview(this.world, this.playerEmpireId, input);
  }

  hasSave(): Promise<boolean> {
    return this.store.get(AUTOSAVE_KEY).then((value) => value !== null && value !== undefined);
  }

  async newGame(options: { seed: number; empireId: number }): Promise<void> {
    if (this.readOnly) throw new Error('Un autre onglet joue déjà cette partie.');
    const world = createWorld(
      {
        ...DEFAULT_CONFIG,
        seed: options.seed,
        empireCount: 10,
        humanEmpireId: options.empireId,
      },
      catalog,
    );
    world.plannedEndMs = 0;
    this.world = world;
    this.simulation = new Simulation(world, catalog);
    this.playerEmpireId = options.empireId;
    const capital = capitalPlanet(world, options.empireId);
    this.selectedPlanetId = capital.id;
    this.lastSeenAtGameMs = 0;
    this.gameEpochWallMs = this.now();
    this.lastRefreshWallMs = this.gameEpochWallMs;
    this.commandLog = [];
    this.dirty = true;
    this.saveStatus = 'dirty';
    this.saveError = null;
    this.catchup = null;
    this.notice = null;
    this.notify();
    await this.saveNow();
  }

  async load(onProgress?: (state: NonNullable<GameView['catchup']>) => void): Promise<LoadResult> {
    const raw = await this.store.get(AUTOSAVE_KEY);
    if (raw === null || raw === undefined) return { status: 'empty' };
    const validation = validateEnvelope(raw);
    if (!validation.ok || validation.envelope === undefined) {
      return { status: 'error', message: validation.message ?? 'Sauvegarde invalide.' };
    }
    const envelope = validation.envelope;
    if (typeof envelope.humanEmpireId !== 'number') {
      return { status: 'error', message: 'Empire joueur absent de la sauvegarde.' };
    }
    if (!envelope.world.planets.some((planet) => planet.id === envelope.selectedPlanetId)) {
      return { status: 'error', message: 'Planète sélectionnée introuvable.' };
    }
    this.world = envelope.world;
    this.simulation = new Simulation(envelope.world, catalog);
    this.playerEmpireId = envelope.humanEmpireId;
    this.selectedPlanetId = envelope.selectedPlanetId;
    this.gameEpochWallMs = envelope.gameEpochWallMs;
    this.lastSeenAtGameMs = envelope.lastSeenAtGameMs;
    this.timeScale = envelope.timeScale;
    this.commandLog = envelope.commandLog;
    this.lastRefreshWallMs = this.now();
    this.saveStatus = 'saved';
    this.saveError = null;
    this.savedSizeBytes = new TextEncoder().encode(JSON.stringify(envelope)).length;
    this.dirty = false;
    this.catchup = null;
    const warnings: string[] = [...(validation.warnings ?? [])];
    const wallDelta = this.lastRefreshWallMs - envelope.savedAtWallMs;
    if (wallDelta < 0) {
      warnings.push('Horloge système en arrière : aucun temps hors ligne appliqué.');
    } else if (wallDelta > 0) {
      let remaining = Math.min(wallDelta, MAX_CATCHUP_MS);
      if (wallDelta > MAX_CATCHUP_MS) {
        warnings.push('Rattrapage plafonné à 10 ans (limite locale).');
      }
      this.catchup = { active: true, doneMs: 0, totalMs: remaining };
      onProgress?.(this.catchup);
      this.notify();
      while (remaining > 0) {
        const step = Math.min(remaining, CHUNK_MS);
        this.simulation.advanceTo(this.world.nowMs + step);
        remaining -= step;
        this.catchup = {
          active: true,
          doneMs: Math.min(wallDelta, MAX_CATCHUP_MS) - remaining,
          totalMs: Math.min(wallDelta, MAX_CATCHUP_MS),
        };
        onProgress?.(this.catchup);
        this.notify();
        await delay(0);
      }
      this.catchup = null;
      onProgress?.({ active: false, doneMs: 0, totalMs: 0 });
    }
    this.notify();
    return { status: 'loaded', warnings };
  }

  async refresh(): Promise<void> {
    await Promise.resolve();
    if (this.world === null || this.simulation === null) return;
    const wallNow = this.now();
    const delta = wallNow - this.lastRefreshWallMs;
    this.lastRefreshWallMs = wallNow;
    if (delta < 0) {
      this.notice = 'Horloge système en arrière : temps ignoré.';
      this.notify();
      return;
    }
    const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
    const scale = hidden ? 1 : this.timeScale;
    let gameDelta = delta * scale;
    if (gameDelta > MAX_CATCHUP_MS) {
      gameDelta = MAX_CATCHUP_MS;
      this.notice = 'Rattrapage plafonné à 10 ans.';
    }
    if (gameDelta <= 0) return;
    this.simulation.advanceTo(this.world.nowMs + gameDelta);
    this.dirty = true;
    this.saveStatus = 'dirty';
    this.notify();
    // Pas de scheduleSave ici : le tick de refresh (1 s) reprogrammerait le
    // debounce en boucle et empêcherait l'autosave de partir. L'intervalle
    // de 60 s et les commandes s'en chargent.
  }

  async advanceBy(gameMs: number): Promise<void> {
    if (this.world === null || this.simulation === null) throw new Error('Aucune partie');
    if (!Number.isInteger(gameMs) || gameMs < 0) throw new Error('Durée invalide');
    this.simulation.advanceTo(this.world.nowMs + Math.min(gameMs, MAX_CATCHUP_MS));
    this.lastRefreshWallMs = this.now();
    this.dirty = true;
    this.saveStatus = 'dirty';
    this.notify();
    await this.saveNow();
  }

  markSeen(): void {
    if (this.world === null) return;
    this.lastSeenAtGameMs = this.world.nowMs;
    this.dirty = true;
    this.saveStatus = 'dirty';
    this.notify();
    this.scheduleSave();
  }

  setTimeScale(scale: TimeScale): void {
    if (this.readOnly) return;
    this.timeScale = scale;
    this.lastRefreshWallMs = this.now();
    this.dirty = true;
    this.saveStatus = 'dirty';
    this.notify();
    this.scheduleSave();
  }

  setReadOnly(value: boolean): void {
    this.readOnly = value;
    this.notify();
  }

  async command(command: PlayerCommand): Promise<CommandResult> {
    if (this.readOnly) {
      return { ok: false, code: 'UNKNOWN', message: 'Un autre onglet joue déjà cette partie.' };
    }
    if (this.world === null) {
      return { ok: false, code: 'UNKNOWN', message: 'Aucune partie chargée.' };
    }
    await this.refresh();
    const world = this.world;
    try {
      switch (command.type) {
        case 'selectPlanet': {
          const planet = world.planets.find((item) => item.id === command.planetId);
          if (planet === undefined) {
            return { ok: false, code: 'TARGET', message: 'Planète inconnue.' };
          }
          if (planet.ownerId !== this.playerEmpireId) {
            return { ok: false, code: 'TARGET', message: 'Planète étrangère.' };
          }
          this.selectedPlanetId = planet.id;
          break;
        }
        case 'enqueueBuilding': {
          const planet = this.requirePlanet(command.planetId);
          enqueueBuilding(world, catalog, planet, command.buildingId);
          break;
        }
        case 'cancelBuilding': {
          const planet = this.requirePlanet(command.planetId);
          cancelBuilding(world, catalog, planet, command.orderId);
          break;
        }
        case 'enqueueResearch': {
          const empire = this.requirePlayer();
          enqueueResearch(world, catalog, empire, command.researchId);
          break;
        }
        case 'cancelResearch': {
          const empire = this.requirePlayer();
          cancelResearch(world, catalog, empire);
          break;
        }
        case 'enqueueUnit': {
          const planet = this.requirePlanet(command.planetId);
          enqueueUnit(world, catalog, planet, command.unitId, command.count);
          break;
        }
        case 'cancelUnit': {
          const planet = this.requirePlanet(command.planetId);
          cancelUnit(world, catalog, planet, command.orderId);
          break;
        }
        case 'launchFleet': {
          const planet = this.requirePlanet(command.planetId);
          launchFleet(
            world,
            catalog,
            this.playerEmpireId,
            planet.id,
            { planetId: command.target.planetId, coord: command.target.coord },
            command.mission,
            command.ships,
            command.cargo,
            command.speedPercent,
          );
          break;
        }
      }
      this.commandLog.push({ at: world.nowMs, command });
      if (this.commandLog.length > 500) this.commandLog.splice(0, this.commandLog.length - 500);
      this.dirty = true;
      this.saveStatus = 'dirty';
      this.saveError = null;
      this.notify();
      this.scheduleSave();
      return { ok: true, at: world.nowMs };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { ok: false, code: mapError(message), message };
    }
  }

  private requirePlanet(planetId: number): World['planets'][number] {
    if (this.world === null) throw new Error('Aucune partie');
    const planet = this.world.planets.find((item) => item.id === planetId);
    if (planet === undefined) throw new Error('Planète inconnue');
    if (planet.ownerId !== this.playerEmpireId) throw new Error('Planète étrangère');
    return planet;
  }

  private requirePlayer(): World['empires'][number] {
    if (this.world === null) throw new Error('Aucune partie');
    const empire = this.world.empires[this.playerEmpireId];
    if (empire === undefined) throw new Error('Empire joueur absent');
    return empire;
  }

  private buildEnvelope(): SaveEnvelopeV1 {
    if (this.world === null) throw new Error('Aucune partie');
    return {
      schemaVersion: 1,
      savedAtWallMs: this.now(),
      gameEpochWallMs: this.gameEpochWallMs,
      world: this.world,
      humanEmpireId: this.playerEmpireId,
      lastSeenAtGameMs: this.lastSeenAtGameMs,
      selectedPlanetId: this.selectedPlanetId,
      timeScale: this.timeScale,
      commandLog: this.commandLog,
    };
  }

  async saveNow(): Promise<void> {
    if (this.world === null || this.readOnly) return;
    if (this.saving) {
      this.saveQueued = true;
      return;
    }
    this.saving = true;
    this.saveStatus = 'saving';
    this.saveError = null;
    this.notify();
    try {
      const envelope = this.buildEnvelope();
      const serialized = JSON.stringify(envelope);
      await this.store.set(AUTOSAVE_KEY, envelope);
      this.savedSizeBytes = new TextEncoder().encode(serialized).length;
      this.dirty = false;
      this.saveStatus = 'saved';
    } catch (error) {
      this.saveStatus = 'error';
      this.saveError = error instanceof Error ? error.message : String(error);
    } finally {
      this.saving = false;
      this.notify();
      if (this.saveQueued) {
        this.saveQueued = false;
        this.scheduleSave();
      }
    }
  }

  private scheduleSave(): void {
    if (!this.autosave) return;
    if (this.saveTimer !== null) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      void this.saveNow();
    }, AUTOSAVE_DELAY_MS);
  }

  startAutoSave(): void {
    if (!this.autosave || this.interval !== null) return;
    this.interval = setInterval(() => {
      if (this.dirty) void this.saveNow();
    }, AUTOSAVE_INTERVAL_MS);
  }

  stopAutoSave(): void {
    if (this.interval !== null) clearInterval(this.interval);
    this.interval = null;
    if (this.saveTimer !== null) clearTimeout(this.saveTimer);
    this.saveTimer = null;
  }

  async exportSave(): Promise<string> {
    await Promise.resolve();
    if (this.world === null) throw new Error('Aucune partie');
    return JSON.stringify(this.buildEnvelope());
  }

  async importSave(json: string): Promise<void> {
    if (this.readOnly) throw new Error('Un autre onglet joue déjà cette partie.');
    let parsed: unknown;
    try {
      parsed = JSON.parse(json) as unknown;
    } catch {
      throw new Error('Fichier JSON illisible.');
    }
    const validation = validateEnvelope(parsed);
    if (!validation.ok || validation.envelope === undefined) {
      throw new Error(validation.message ?? 'Sauvegarde invalide.');
    }
    if (typeof validation.envelope.humanEmpireId !== 'number') {
      throw new Error('Empire joueur absent.');
    }
    this.world = validation.envelope.world;
    this.simulation = new Simulation(this.world, catalog);
    this.playerEmpireId = validation.envelope.humanEmpireId;
    this.selectedPlanetId = validation.envelope.selectedPlanetId;
    this.gameEpochWallMs = validation.envelope.gameEpochWallMs;
    this.lastSeenAtGameMs = validation.envelope.lastSeenAtGameMs;
    this.timeScale = validation.envelope.timeScale;
    this.commandLog = validation.envelope.commandLog;
    this.lastRefreshWallMs = this.now();
    this.savedSizeBytes = new TextEncoder().encode(json).length;
    this.dirty = true;
    this.saveStatus = 'dirty';
    if (validation.warnings !== undefined && validation.warnings.length > 0) {
      this.notice = validation.warnings.join(' ');
    }
    this.notify();
    await this.saveNow();
  }

  async reset(): Promise<void> {
    if (this.readOnly) throw new Error('Un autre onglet joue déjà cette partie.');
    await this.store.clear();
    this.world = null;
    this.simulation = null;
    this.viewCache = null;
    this.previewsCache = null;
    this.catchup = null;
    this.notice = null;
    this.saveStatus = 'saved';
    this.saveError = null;
    this.dirty = false;
    this.commandLog = [];
    this.version += 1;
    for (const listener of this.listeners) listener();
  }

  getSaveSummary(): { seed: number; day: number; empire: string; catalogVersion: string } | null {
    if (this.world === null) return null;
    const empire = this.world.empires[this.playerEmpireId];
    return {
      seed: this.world.seed,
      day: Math.floor(this.world.nowMs / DAY_MS),
      empire: empire?.name ?? '—',
      catalogVersion: this.world.catalogVersion,
    };
  }

  getPlanets(): World['planets'] {
    if (this.world === null) return [];
    return empirePlanets(this.world, this.playerEmpireId);
  }

  getNotice(): string | null {
    return this.notice;
  }

  clearNotice(): void {
    this.notice = null;
    this.notify();
  }

  getSelectedPlanetId(): number {
    return this.selectedPlanetId;
  }

  getPlayerEmpireId(): number {
    return this.playerEmpireId;
  }

  getLastSeenAtGameMs(): number {
    return this.lastSeenAtGameMs;
  }

  getCatchup(): GameView['catchup'] {
    return this.catchup;
  }

  getSaveSizeBytes(): number {
    return this.savedSizeBytes;
  }

  getCommandLog(): { at: GameMs; command: PlayerCommand }[] {
    return this.commandLog;
  }

  listEmpires(seed: number): { id: number; name: string; personality: string }[] {
    const world = createWorld(
      { ...DEFAULT_CONFIG, seed, empireCount: 10, humanEmpireId: null },
      catalog,
    );
    return world.empires.map((empire) => ({
      id: empire.id,
      name: empire.name,
      personality: empire.personality,
    }));
  }
}
