import { statSync } from 'node:fs';
import { catalog } from '@ogame/data';
import {
  applyCommand,
  createWorld,
  DEFAULT_CONFIG,
  hashWorld,
  isValidEmpireId,
  isValidSeed,
  migrateWorld,
  peekEvent,
  Simulation,
  type PlayerCommand,
  type World,
} from '@ogame/sim';
import type { CombatReplayLog } from '@ogame/sim';
import { log } from './log.ts';
import { WorldStore } from './storage.ts';
import type { LlmConfig } from './llm/config.ts';
import { LlmService, type LlmPublicState } from './llm/service.ts';
import type { DrainSummary, LlmWorkerClock } from './llm/worker.ts';
import type { LlmProvider } from './llm/providers.ts';

const DAY_MS = 86_400_000;
/** Sans changement sémantique, le rattrapage déterministe suffit : écriture rare. */
const IDLE_SAVE_INTERVAL_MS = 5 * 60_000;
const MAX_CATCHUP_MS = 3_650 * DAY_MS;

/** Horodatage lisible et unique pour `world.sqlite.bak-<horodatage>`. */
export function backupTimestamp(wallNowMs: number): string {
  return new Date(wallNowMs)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace('T', '-')
    .replace('.', '-')
    .replace('Z', '');
}

export interface GameConfig {
  dbPath: string;
  seed?: number;
  humanEmpireId?: number;
  timeScale?: number;
  now?: () => number;
  /** LLM optionnel ; absent ou enabled=false : aucun worker, aucun appel. */
  llm?: LlmConfig;
  llmFetch?: typeof fetch;
  llmProvider?: LlmProvider;
  llmClock?: LlmWorkerClock;
  llmLog?: (entry: Record<string, unknown>) => void;
}

export interface CommandResponse {
  ok: boolean;
  seq: number;
  code?: string;
  message?: string;
}

export interface StateSnapshot {
  saveVersion: number;
  seq: number;
  hash: string;
  gameMs: number;
  /** false tant qu'aucune partie n'a été fondée explicitement (D57). */
  started: boolean;
  world: World;
  /** Dernière version de changelog lue par ce compte (null si jamais). */
  changelogSeen: string | null;
  /** Messages générés et compteurs publics ; absent si le LLM est éteint. */
  llm?: LlmPublicState;
}

/** Métriques d'exploitation, sans donnée de joueur ni secret. */
export interface ServiceMetrics {
  startedAtWallMs: number;
  uptimeMs: number;
  tick: {
    count: number;
    lastMs: number;
    maxMs: number;
    averageMs: number;
  };
  commands: {
    accepted: number;
    refused: number;
    total: number;
  };
  errors: {
    count: number;
    lastAtWallMs: number | null;
  };
  db: {
    sizeBytes: number;
    commandRows: number;
  };
  world: {
    seq: number;
    gameMs: number;
    hash: string;
    started: boolean;
    saveVersion: number;
  };
}

/**
 * Service autoritaire : le monde ne bouge que par cette classe. Les ticks
 * avancent le temps, les commandes sont validées puis commitées avant la
 * réponse HTTP (D52).
 */
export class GameService {
  readonly store: WorldStore;
  private world: World;
  private sim: Simulation;
  private seq: number;
  private readonly now: () => number;
  private timeScale: number;
  private started: boolean;
  private lastWallMs: number;
  private lastSaveWallMs: number;
  private lastHash: string;
  /** Changements sémantiques (événement, commande, message LLM, admin), jamais l'horloge seule. */
  private semanticSeq = 0;
  /** Dernier `semanticSeq` déjà notifié aux abonnés. */
  private notifiedSemanticSeq = 0;
  private readonly listeners = new Set<(immediate: boolean) => void>();
  private readonly llm: LlmService | null;
  private readonly startedAtWallMs = Date.now();
  private tickCount = 0;
  private tickLastMs = 0;
  private tickMaxMs = 0;
  private tickTotalMs = 0;
  private commandAccepted = 0;
  private commandRefused = 0;
  private errorCount = 0;
  private lastErrorAtWallMs: number | null = null;

  constructor(config: GameConfig) {
    this.now = config.now ?? (() => Date.now());
    this.timeScale = config.timeScale ?? 1;
    this.store = new WorldStore(config.dbPath);
    this.llm =
      config.llm?.enabled === true
        ? new LlmService({
            store: this.store,
            config: config.llm,
            fetchImpl: config.llmFetch,
            provider: config.llmProvider,
            clock: config.llmClock,
            onActivity: () => this.publishChange(),
            log: config.llmLog,
          })
        : null;
    const loaded = this.store.loadWorld();
    if (loaded === null) {
      const seed = config.seed ?? 42;
      const humanEmpireId = config.humanEmpireId ?? 0;
      this.world = createWorld({ ...DEFAULT_CONFIG, seed, humanEmpireId }, catalog);
      this.world.plannedEndMs = 0;
      this.syncLlmFlag();
      this.seq = 0;
      this.lastWallMs = this.now();
      this.lastSaveWallMs = this.lastWallMs;
      this.lastHash = hashWorld(this.world);
      this.sim = new Simulation(this.world, catalog);
      this.store.saveWorld(this.world, this.seq, this.lastWallMs);
      // Monde d'attente : il existe pour que /api/world réponde, mais aucune
      // partie n'est fondée tant que l'écran de nouvelle partie n'a pas parlé.
      this.started = false;
      this.store.setMeta('started', '0');
    } else {
      this.world = migrateWorld(loaded.world).world;
      this.syncLlmFlag();
      if (this.world.catalogVersion !== catalog.version) {
        throw new Error(
          `Catalogue incompatible : sauvegarde ${this.world.catalogVersion}, serveur ${catalog.version}`,
        );
      }
      this.seq = loaded.seq;
      this.lastWallMs = this.now();
      this.lastSaveWallMs = this.lastWallMs;
      this.lastHash = loaded.hash;
      // Une base antérieure à D57 n'a pas la clé : elle était jouée, donc started.
      this.started = this.store.getMeta('started') !== '0';
      this.sim = new Simulation(this.world, catalog);
      const wallDelta = Math.max(0, this.lastWallMs - loaded.updatedAtWallMs);
      const catchup = Math.min(wallDelta * this.timeScale, MAX_CATCHUP_MS);
      if (catchup > 0) {
        this.sim.advanceTo(this.world.nowMs + catchup);
        this.lastHash = hashWorld(this.world);
        log('info', 'game.catchup', {
          catchupMs: catchup,
          hash: this.lastHash,
          day: Number((this.world.nowMs / DAY_MS).toFixed(2)),
        });
      } else {
        // Réconciliation immédiate : une sauvegarde interrompue peut avoir une
        // file de recherche non vide sans recherche active.
        this.sim.reconcile();
        this.lastHash = hashWorld(this.world);
      }
      this.store.saveWorld(this.world, this.seq, this.lastWallMs);
    }
  }

  getWorld(): World {
    return this.world;
  }

  getSeq(): number {
    return this.seq;
  }

  getHash(): string {
    return this.lastHash;
  }

  isStarted(): boolean {
    return this.started;
  }

  /** Export RGPD : monde, commandes et échanges LLM de ce joueur. */
  accountExport(): {
    world: World;
    commands: ReturnType<WorldStore['commandList']>;
    llmMessages: ReturnType<WorldStore['llmListMessages']>;
    llmUsage: ReturnType<WorldStore['llmUsageSummary']>;
  } {
    this.tick();
    return {
      world: this.world,
      commands: this.store.commandList(100_000).reverse(),
      llmMessages: this.store.llmListMessages(1_000_000),
      llmUsage: this.store.llmUsageSummary(0),
    };
  }

  snapshot(): StateSnapshot {
    // Horloge autoritaire : toute lecture rattrape d'abord le temps écoulé.
    // Un client qui interroge /api/world voit donc avancer ressources et files
    // même si le ticker périodique n'a pas encore tourné.
    this.tick();
    return {
      changelogSeen: this.store.getMeta('changelog_seen'),
      saveVersion: this.world.saveVersion,
      seq: this.seq,
      hash: this.lastHash,
      gameMs: this.world.nowMs,
      started: this.started,
      world: this.publicWorld(),
      ...(this.llm === null ? {} : { llm: this.llm.snapshot() }),
    };
  }

  /**
   * Les journaux de rejeu 3D ne sont plus poussés dans chaque snapshot : ils
   * gonflaient le WebSocket pour un usage ponctuel. Ils restent servis à la
   * demande par `/api/combats/:id/replay`.
   */
  combatReplay(id: number): CombatReplayLog | null {
    return this.world.combats.find((combat) => combat.id === id)?.replayLog ?? null;
  }

  private publicWorld(): World {
    let changed = false;
    const combats = this.world.combats.map((combat) => {
      if (combat.replayLog === undefined) return combat;
      changed = true;
      const copy = { ...combat };
      delete copy.replayLog;
      return copy;
    });
    return changed ? { ...this.world, combats } : this.world;
  }

  health(): { ok: true; seq: number; hash: string; gameMs: number } {
    return { ok: true, seq: this.seq, hash: this.lastHash, gameMs: this.world.nowMs };
  }

  metrics(): ServiceMetrics {
    let sizeBytes = 0;
    try {
      sizeBytes = statSync(this.store.path).size;
      // La base est en WAL : le fichier principal seul sous-estime l'occupation.
      try {
        sizeBytes += statSync(`${this.store.path}-wal`).size;
      } catch {
        // WAL absent après un checkpoint : la taille principale suffit
      }
    } catch {
      sizeBytes = 0;
    }
    let commandRows = 0;
    try {
      commandRows = this.store.countCommands();
    } catch {
      commandRows = 0;
    }
    return {
      startedAtWallMs: this.startedAtWallMs,
      uptimeMs: Date.now() - this.startedAtWallMs,
      tick: {
        count: this.tickCount,
        lastMs: this.tickLastMs,
        maxMs: this.tickMaxMs,
        averageMs: this.tickCount === 0 ? 0 : this.tickTotalMs / this.tickCount,
      },
      commands: {
        accepted: this.commandAccepted,
        refused: this.commandRefused,
        total: this.commandAccepted + this.commandRefused,
      },
      errors: {
        count: this.errorCount,
        lastAtWallMs: this.lastErrorAtWallMs,
      },
      db: {
        sizeBytes,
        commandRows,
      },
      world: {
        seq: this.seq,
        gameMs: this.world.nowMs,
        hash: this.lastHash,
        started: this.started,
        saveVersion: this.world.saveVersion,
      },
    };
  }

  /** Comptabilise une erreur d'exploitation sans exposer son contenu au client. */
  recordError(event: string, error: unknown): void {
    this.errorCount += 1;
    this.lastErrorAtWallMs = Date.now();
    log('error', event, {
      message: error instanceof Error ? error.message : String(error),
    });
  }

  /** `immediate` : commande, message LLM ou admin ; false : événement de file (coalesçable). */
  subscribe(listener: (immediate: boolean) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Avance le temps de jeu de `ms`, sans passer par l'horloge murale (route dev admin). */
  advanceGameMs(ms: number, wallNow = this.now()): { gameMs: number; hash: string; seq: number } {
    const delta = Math.min(Math.max(0, Number.isFinite(ms) ? ms : 0), 30 * DAY_MS, MAX_CATCHUP_MS);
    this.llm?.beforeTick(this.world);
    this.sim.advanceTo(this.world.nowMs + delta);
    this.llm?.afterTick(this.world);
    this.lastHash = hashWorld(this.world);
    this.store.saveWorld(this.world, this.seq, wallNow);
    this.lastSaveWallMs = wallNow;
    this.lastWallMs = wallNow;
    this.publishChange();
    return { gameMs: this.world.nowMs, hash: this.lastHash, seq: this.seq };
  }

  /** Dernières commandes enregistrées (lecture admin). */
  commands(limit?: number): ReturnType<WorldStore['commandList']> {
    return this.store.commandList(limit);
  }

  /** Avance le temps jusqu'à l'horloge murale fournie. */
  setTimeScale(scale: number): void {
    if (!Number.isInteger(scale) || scale < 1 || scale > 1000) throw new Error('échelle de temps invalide');
    this.timeScale = scale;
  }

  tick(wallNow = this.now()): void {
    const startedHr = performance.now();
    try {
      const delta = Math.max(0, wallNow - this.lastWallMs);
      this.lastWallMs = wallNow;
      if (delta === 0) return;
      const gameDelta = Math.min(delta * this.timeScale, MAX_CATCHUP_MS);
      // Les décisions déjà terminées entrent dans le monde avant le tick ; le
      // worker réseau, lui, vit dans son propre timer et n'est jamais attendu.
      this.llm?.beforeTick(this.world);
      const target = this.world.nowMs + gameDelta;
      const nextEvent = peekEvent(this.world);
      if (nextEvent !== undefined && nextEvent.at <= target) this.semanticSeq += 1;
      this.sim.advanceTo(target);
      this.llm?.afterTick(this.world);
      this.lastHash = hashWorld(this.world);
      const changed = this.semanticSeq !== this.notifiedSemanticSeq;
      if (changed || wallNow - this.lastSaveWallMs >= IDLE_SAVE_INTERVAL_MS) this.saveNow(wallNow);
      if (changed) this.notify(false);
    } finally {
      const elapsed = performance.now() - startedHr;
      this.tickCount += 1;
      this.tickLastMs = elapsed;
      this.tickTotalMs += elapsed;
      if (elapsed > this.tickMaxMs) this.tickMaxMs = elapsed;
    }
  }

  command(
    commandId: string,
    command: PlayerCommand,
    wallNow = this.now(),
    baseSeq?: number,
  ): CommandResponse {
    this.tick(wallNow);
    const existing = this.store.findCommand(commandId);
    if (existing !== null) {
      const parsed = JSON.parse(existing.resultJson) as {
        ok?: boolean;
        code?: string;
        message?: string;
      };
      if (parsed.ok === true) this.commandAccepted += 1;
      else this.commandRefused += 1;
      return {
        ok: parsed.ok === true,
        seq: existing.seq,
        ...(parsed.code === undefined ? {} : { code: parsed.code }),
        ...(parsed.message === undefined ? {} : { message: parsed.message }),
      };
    }
    if (command.type === 'selectPlanet') {
      this.commandRefused += 1;
      return {
        ok: false,
        seq: this.seq,
        code: 'TARGET',
        message: 'selectPlanet reste local au client.',
      };
    }
    if (baseSeq !== undefined && baseSeq !== this.seq) {
      this.commandRefused += 1;
      return {
        ok: false,
        seq: this.seq,
        code: 'STALE_SEQ',
        message: 'La séquence du client est périmée ; resynchronisez.',
      };
    }
    // Le tick a pu avancer le monde sans être persisté. Sans cette sauvegarde,
    // un refus de commande rechargerait un état antérieur et ferait reculer
    // l'horloge de jeu. On persiste donc le tick avant toute mutation de commande.
    this.saveNow(wallNow);
    const result = applyCommand(this.world, catalog, this.world.humanEmpireId ?? 0, command);
    if (!result.ok) {
      // Une commande refusée ne doit pas laisser de mutation partielle en
      // mémoire : l'état autoritaire reste celui du dernier commit, tick inclus.
      const reloaded = this.store.loadWorld();
      if (reloaded !== null) {
        this.world = reloaded.world;
        this.lastHash = reloaded.hash;
      }
      this.sim = new Simulation(this.world, catalog);
      this.commandRefused += 1;
      return { ok: false, seq: this.seq, code: result.code, message: result.message };
    }
    const nextSeq = this.seq + 1;
    try {
      this.store.commitCommand({
        id: commandId,
        seq: nextSeq,
        world: this.world,
        payloadJson: JSON.stringify(command),
        resultJson: JSON.stringify(result),
        wallNow,
      });
    } catch (error) {
      const reloaded = this.store.loadWorld();
      if (reloaded !== null) this.world = reloaded.world;
      this.sim = new Simulation(this.world, catalog);
      this.recordError('command.persist_failed', error);
      throw new Error('Écriture de commande échouée ; état rechargé depuis SQLite.');
    }
    this.seq = nextSeq;
    this.lastWallMs = wallNow;
    this.lastSaveWallMs = wallNow;
    this.lastHash = hashWorld(this.world);
    this.commandAccepted += 1;
    this.publishChange();
    return { ok: true, seq: this.seq };
  }

  saveNow(wallNow = this.now()): void {
    this.store.saveWorld(this.world, this.seq, wallNow);
    this.lastSaveWallMs = wallNow;
  }

  /** Persiste et publie une mutation faite directement sur le monde par une route admin. */
  commitAdminChange(wallNow = this.now()): void {
    this.lastHash = hashWorld(this.world);
    this.saveNow(wallNow);
    this.publishChange();
  }

  /**
   * Fonde une nouvelle partie explicite (D57). La séquence reste strictement
   * croissante pour que les clients ignorent les snapshots de l'ancien monde,
   * et le journal de commandes est purgé dans la même transaction.
   */
  newGame(
    options: { seed: number; empireId: number; replace?: boolean },
    wallNow = this.now(),
  ): StateSnapshot {
    if (!isValidSeed(options.seed)) throw new Error('Graine invalide.');
    if (!isValidEmpireId(options.empireId)) throw new Error('Empire invalide.');
    if (this.started && options.replace !== true) {
      throw new Error(
        'Une partie est déjà fondée : le remplacement exige un opt-in explicite (replace: true).',
      );
    }
    const world = createWorld(
      { ...DEFAULT_CONFIG, seed: options.seed, humanEmpireId: options.empireId },
      catalog,
    );
    world.plannedEndMs = 0;
    this.applyLlmFlag(world);
    const nextSeq = this.seq + 1;
    this.store.startNewGame({ world, seq: nextSeq, wallNow, started: true });
    this.world = world;
    this.sim = new Simulation(world, catalog);
    this.seq = nextSeq;
    this.started = true;
    this.lastWallMs = wallNow;
    this.lastSaveWallMs = wallNow;
    this.lastHash = hashWorld(world);
    this.publishChange();
    return this.snapshot();
  }

  /**
   * Remplacement explicite (B7) : sauvegarde cohérente de la base puis retour
   * à un monde d'attente, comme au premier lancement. La séquence continue de
   * croître pour que les clients ignorent les snapshots de l'ancienne partie.
   */
  resetToWaiting(wallNow = this.now()): { snapshot: StateSnapshot; backup: string } {
    const stamp = backupTimestamp(wallNow);
    const backup = this.store.backup(stamp);
    const world = createWorld(
      { ...DEFAULT_CONFIG, seed: DEFAULT_CONFIG.seed, humanEmpireId: 0 },
      catalog,
    );
    world.plannedEndMs = 0;
    this.applyLlmFlag(world);
    const nextSeq = this.seq + 1;
    this.store.startNewGame({ world, seq: nextSeq, wallNow, started: false });
    this.world = world;
    this.sim = new Simulation(world, catalog);
    this.seq = nextSeq;
    this.started = false;
    this.lastWallMs = wallNow;
    this.lastSaveWallMs = wallNow;
    this.lastHash = hashWorld(world);
    this.publishChange();
    return { snapshot: this.snapshot(), backup };
  }

  startLlm(): void {
    this.llm?.start();
  }

  /** Utilisé par les tests pour vider la file sans attendre le timer. */
  drainLlmOnce(): Promise<DrainSummary | null> {
    return this.llm === null ? Promise.resolve(null) : this.llm.drainOnce();
  }

  close(): void {
    this.saveNow();
    this.llm?.close();
    this.store.close();
    this.listeners.clear();
  }

  private applyLlmFlag(world: World): void {
    if (this.llm !== null) {
      world.ai.llm = true;
      return;
    }
    if (world.ai.llm !== undefined) {
      world.ai.llm = false;
      for (const empire of world.empires) delete empire.llmDirective;
    }
  }

  private syncLlmFlag(): void {
    this.applyLlmFlag(this.world);
  }

  private publishChange(): void {
    this.semanticSeq += 1;
    this.notify(true);
  }

  private notify(immediate: boolean): void {
    this.notifiedSemanticSeq = this.semanticSeq;
    for (const listener of this.listeners) listener(immediate);
  }
}
