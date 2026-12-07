import { existsSync, readdirSync, rmSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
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

export interface StoredWorldInfo {
  slug: string;
  path: string;
  sizeBytes: number;
  mtimeMs: number;
  legacy: boolean;
}

export interface WorldFileMeta {
  saveVersion: number;
  hash: string;
  gameMs: number;
  seq: number;
  started: boolean;
}

/** Taille et date d'un fichier, null s'il est absent. */
function fileStat(path: string): { sizeBytes: number; mtimeMs: number } | null {
  try {
    const stat = statSync(path);
    return { sizeBytes: stat.size, mtimeMs: Math.round(stat.mtimeMs) };
  } catch {
    return null;
  }
}

export interface WorldManagerStats {
  open: number;
  maxOpen: number;
  defaultPseudo: string;
  openSlugs: string[];
  timeScale: number;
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
  private timeScale: number;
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
    this.timeScale = options.timeScale ?? 1;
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
      timeScale: this.timeScale,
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
      timeScale: this.timeScale,
    };
  }

  /** Applique l'échelle aux mondes ouverts et aux mondes ouverts ensuite. */
  setTimeScale(scale: number): void {
    if (!Number.isInteger(scale) || scale < 1 || scale > 1000) throw new Error('échelle de temps invalide');
    this.timeScale = scale;
    for (const entry of this.worlds.values()) entry.service.setTimeScale(scale);
  }

  /** Bases présentes sur disque, SANS les ouvrir : legacy + <dataDir>/worlds/*.sqlite. */
  listStoredWorlds(): StoredWorldInfo[] {
    const result: StoredWorldInfo[] = [];
    const add = (slug: string, path: string, legacy: boolean): void => {
      const main = fileStat(path);
      if (main === null) return;
      const wal = fileStat(`${path}-wal`);
      result.push({
        slug,
        path,
        sizeBytes: main.sizeBytes + (wal?.sizeBytes ?? 0),
        mtimeMs: Math.max(main.mtimeMs, wal?.mtimeMs ?? 0),
        legacy,
      });
    };
    add(this.defaultSlug, this.legacyDbPath, true);
    try {
      for (const name of readdirSync(this.worldsDir)) {
        if (name.endsWith('.sqlite')) add(name.slice(0, -'.sqlite'.length), join(this.worldsDir, name), false);
      }
    } catch {
      // Dossier absent : aucune base de joueur encore créée.
    }
    return result.sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  }

  /** Métadonnées lues en lecture seule (aucune création, aucune migration, aucun rattrapage). */
  readWorldMeta(path: string): WorldFileMeta | null {
    if (!existsSync(path)) return null;
    let db: DatabaseSync | null = null;
    try {
      db = new DatabaseSync(path, { readOnly: true });
      const row = db
        .prepare('SELECT save_version, hash, game_ms, seq FROM world WHERE id = 1')
        .get() as { save_version: number; hash: string; game_ms: number; seq: number } | undefined;
      if (row === undefined) return null;
      const started = db.prepare("SELECT value FROM meta WHERE key = 'started'").get() as
        | { value: string }
        | undefined;
      return {
        saveVersion: Number(row.save_version),
        hash: String(row.hash),
        gameMs: Number(row.game_ms),
        seq: Number(row.seq),
        started: started !== undefined && started.value !== '0' && started.value !== 'false',
      };
    } catch {
      return null;
    } finally {
      try {
        db?.close();
      } catch {
        // Fermeture best effort : la lecture est déjà terminée.
      }
    }
  }

  /** Ferme le monde s'il est ouvert (sans supprimer le fichier). */
  close(slug: string): boolean {
    const normalized = normalizePseudo(slug);
    if (normalized === null) return false;
    const entry = this.worlds.get(normalized);
    if (entry === undefined) return false;
    this.worlds.delete(normalized);
    entry.service.close();
    log('info', 'player.world_close', { pseudo: normalized, openWorlds: this.worlds.size });
    return true;
  }

  /** Supprime la base d'un joueur, y compris le pseudo par défaut (RGPD). */
  removeAccount(slug: string): { removed: boolean } {
    const normalized = normalizePseudo(slug);
    if (normalized === null) throw new Error('Pseudo invalide.');
    this.close(normalized);
    const path = this.pathFor(normalized);
    const removed = existsSync(path);
    for (const file of [path, `${path}-wal`, `${path}-shm`]) rmSync(file, { force: true });
    this.worldCountCache = null;
    log('info', 'player.account_removed', { pseudo: normalized, removed });
    return { removed };
  }

  /** Supprime la base d'un joueur : refuse le pseudo par défaut. */
  remove(slug: string): { removed: boolean } {
    const normalized = normalizePseudo(slug);
    if (normalized === null) throw new Error('Pseudo invalide.');
    if (normalized === this.defaultSlug) throw new Error('monde par défaut');
    this.close(normalized);
    const path = this.pathFor(normalized);
    const removed = existsSync(path);
    for (const file of [path, `${path}-wal`, `${path}-shm`]) rmSync(file, { force: true });
    this.worldCountCache = null;
    log('info', 'player.world_removed', { pseudo: normalized, removed });
    return { removed };
  }

  /** Sauvegardes présentes à côté de la base d'un monde. */
  backupFiles(slug: string): { name: string; path: string; sizeBytes: number; mtimeMs: number }[] {
    const path = this.pathFor(slug);
    const prefix = `${basename(path)}.bak-`;
    const dir = dirname(path);
    const result: { name: string; path: string; sizeBytes: number; mtimeMs: number }[] = [];
    try {
      for (const name of readdirSync(dir)) {
        if (!name.startsWith(prefix)) continue;
        const full = join(dir, name);
        const stat = fileStat(full);
        if (stat !== null) result.push({ name, path: full, ...stat });
      }
    } catch {
      // Dossier absent : aucune sauvegarde.
    }
    return result.sort((a, b) => b.mtimeMs - a.mtimeMs);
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
