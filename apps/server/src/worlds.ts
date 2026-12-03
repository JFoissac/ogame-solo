import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { GameService } from './game.ts';
import { log } from './log.ts';
import type { LlmConfig } from './llm/config.ts';
import { normalizePseudo } from './players.ts';

export interface WorldManagerOptions {
  dataDir: string;
  /** Base historique unique, rattachée au pseudo par défaut. */
  legacyDbPath: string;
  defaultSlug: string;
  maxOpen?: number;
  timeScale?: number;
  now?: () => number;
  llm?: LlmConfig;
}

interface OpenWorld {
  slug: string;
  service: GameService;
  path: string;
  lastUsedAt: number;
  /** true si le fichier a été créé par ce gestionnaire, pas chargé du disque. */
  fresh: boolean;
}

export interface WorldManagerStats {
  open: number;
  maxOpen: number;
  defaultPseudo: string;
  openSlugs: string[];
}

/**
 * Gère les bases SQLite isolées par pseudo.
 *
 * La base historique (`legacyDbPath`) est ouverte telle quelle pour le pseudo
 * par défaut : aucune copie, aucun renommage, aucune migration destructive.
 * Les autres pseudos utilisent `<dataDir>/worlds/<slug>.sqlite`.
 *
 * Le cache LRU ferme proprement les mondes les moins récents quand la limite
 * est dépassée. Le pseudo par défaut et les mondes protégés (WebSocket actif)
 * ne sont jamais fermés.
 */
export class WorldManager {
  readonly defaultSlug: string;
  readonly dataDir: string;
  readonly legacyDbPath: string;
  readonly maxOpen: number;
  private readonly worldsDir: string;
  private readonly timeScale?: number;
  private readonly now: () => number;
  private readonly llm?: LlmConfig;
  private readonly onOpen?: (slug: string, service: GameService) => void;
  private readonly worlds = new Map<string, OpenWorld>();
  private worldCountCache: { at: number; count: number } | null = null;

  constructor(options: WorldManagerOptions, onOpen?: (slug: string, service: GameService) => void) {
    const defaultSlug = normalizePseudo(options.defaultSlug);
    if (defaultSlug === null) {
      throw new Error(`DEFAULT_PLAYER_PSEUDO invalide : ${options.defaultSlug}`);
    }
    this.defaultSlug = defaultSlug;
    this.dataDir = options.dataDir;
    this.legacyDbPath = options.legacyDbPath;
    this.maxOpen = Math.max(2, options.maxOpen ?? 12);
    this.worldsDir = join(options.dataDir, 'worlds');
    this.timeScale = options.timeScale;
    this.now = options.now ?? (() => Date.now());
    this.llm = options.llm;
    this.onOpen = onOpen;
  }

  pathFor(slug: string): string {
    const normalized = normalizePseudo(slug);
    if (normalized === null) throw new Error('Pseudo invalide.');
    if (normalized === this.defaultSlug && existsSync(this.legacyDbPath)) {
      return this.legacyDbPath;
    }
    return join(this.worldsDir, `${normalized}.sqlite`);
  }

  has(slug: string): boolean {
    return existsSync(this.pathFor(slug));
  }

  /**
   * Nombre de bases de joueurs sur disque sous `worlds/` (la base historique
   * n'y est pas). Cache 5 s : le plafond ne doit pas scanner à chaque entrée.
   */
  countStoredWorlds(): number {
    const now = this.now();
    if (this.worldCountCache !== null && now - this.worldCountCache.at < 5_000) {
      return this.worldCountCache.count;
    }
    let count = 0;
    try {
      for (const name of readdirSync(this.worldsDir)) {
        if (name.endsWith('.sqlite')) count += 1;
      }
    } catch {
      // Dossier absent : aucune base de joueur encore créée.
    }
    this.worldCountCache = { at: now, count };
    return count;
  }

  /** true si le monde n'existait pas avant son ouverture par ce processus. */
  isFresh(slug: string): boolean {
    const entry = this.worlds.get(normalizePseudo(slug) ?? '');
    return entry?.fresh ?? !this.has(slug);
  }

  get(slug: string): GameService {
    const normalized = normalizePseudo(slug);
    if (normalized === null) throw new Error('Pseudo invalide.');
    const existing = this.worlds.get(normalized);
    if (existing !== undefined) {
      existing.lastUsedAt = this.now();
      return existing.service;
    }
    const path = this.pathFor(normalized);
    const existed = existsSync(path);
    const service = new GameService({
      dbPath: path,
      ...(this.timeScale === undefined ? {} : { timeScale: this.timeScale }),
      ...(this.llm === undefined ? {} : { llm: this.llm }),
      now: this.now,
    });
    service.startLlm();
    const entry: OpenWorld = {
      slug: normalized,
      service,
      path,
      lastUsedAt: this.now(),
      fresh: !existed,
    };
    // Une création change le compte sur disque : le cache 5 s repart de zéro.
    if (!existed) this.worldCountCache = null;
    this.worlds.set(normalized, entry);
    this.onOpen?.(normalized, service);
    log('info', 'player.world_open', {
      pseudo: normalized,
      path,
      created: !existed,
      openWorlds: this.worlds.size,
    });
    return service;
  }

  getDefault(): GameService {
    return this.get(this.defaultSlug);
  }

  /** Ferme les mondes les moins récents au-delà de la limite, sauf protégés. */
  evictIdle(protectedSlugs: ReadonlySet<string>): void {
    while (this.worlds.size > this.maxOpen) {
      let candidate: OpenWorld | null = null;
      for (const entry of this.worlds.values()) {
        if (entry.slug === this.defaultSlug || protectedSlugs.has(entry.slug)) continue;
        if (candidate === null || entry.lastUsedAt < candidate.lastUsedAt) candidate = entry;
      }
      if (candidate === null) return;
      this.worlds.delete(candidate.slug);
      candidate.service.close();
      log('info', 'player.world_close', {
        pseudo: candidate.slug,
        openWorlds: this.worlds.size,
      });
    }
  }

  tickAll(wallNow?: number): void {
    for (const entry of this.worlds.values()) {
      try {
        entry.service.tick(wallNow ?? this.now());
      } catch (error) {
        entry.service.recordError('tick.failed', error);
      }
    }
  }

  openSlugs(): string[] {
    return [...this.worlds.keys()];
  }

  stats(): WorldManagerStats {
    return {
      open: this.worlds.size,
      maxOpen: this.maxOpen,
      defaultPseudo: this.defaultSlug,
      openSlugs: this.openSlugs(),
    };
  }

  closeAll(): void {
    for (const entry of this.worlds.values()) {
      try {
        entry.service.close();
      } catch (error) {
        log('error', 'player.world_close_failed', {
          pseudo: entry.slug,
          message: error instanceof Error ? error.message : String(error),
        });
      }
    }
    this.worlds.clear();
  }
}
