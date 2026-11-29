import { existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { catalog } from '@ogame/data';
import { hashWorld, migrateWorld, type World } from '@ogame/sim';

export interface StoredWorld {
  world: World;
  seq: number;
  hash: string;
  updatedAtWallMs: number;
  gameMs: number;
}

export interface StoredCommand {
  id: string;
  seq: number;
  resultJson: string;
  appliedAtWallMs: number;
  gameMs: number;
}

interface WorldRow {
  state_json: string;
  seq: number;
  hash: string;
  updated_at: number;
  game_ms: number;
}

interface CommandRow {
  id: string;
  seq: number;
  applied_at: number;
  game_ms: number;
  result_json: string;
}

/**
 * SQLite est le seul stockage autoritaire du serveur. Les écritures de monde
 * et de commande sont dans la même transaction : une réponse ok ne peut pas
 * précéder le commit (D51).
 */
export class WorldStore {
  readonly path: string;
  private readonly db: DatabaseSync;
  private closed = false;

  constructor(path: string) {
    mkdirSync(dirname(path), { recursive: true });
    this.path = path;
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode = WAL');
    this.db.exec('PRAGMA busy_timeout = 5000');
    this.db.exec('PRAGMA synchronous = NORMAL');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS world (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        seed INTEGER NOT NULL,
        save_version INTEGER NOT NULL,
        seq INTEGER NOT NULL,
        state_json TEXT NOT NULL,
        hash TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        game_ms INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS command (
        id TEXT PRIMARY KEY,
        seq INTEGER NOT NULL,
        applied_at INTEGER NOT NULL,
        game_ms INTEGER NOT NULL,
        payload_json TEXT NOT NULL,
        result_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS command_seq ON command(seq);
      CREATE TABLE IF NOT EXISTS meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);
  }

  loadWorld(): StoredWorld | null {
    const row = this.db.prepare('SELECT state_json, seq, hash, updated_at, game_ms FROM world WHERE id = 1').get() as
      | WorldRow
      | undefined;
    if (row === undefined) return null;
    const parsed: unknown = JSON.parse(row.state_json);
    const migration = migrateWorld(parsed);
    return {
      world: migration.world,
      seq: row.seq,
      hash: row.hash,
      updatedAtWallMs: row.updated_at,
      gameMs: row.game_ms,
    };
  }

  findCommand(id: string): StoredCommand | null {
    const row = this.db
      .prepare('SELECT id, seq, applied_at, game_ms, result_json FROM command WHERE id = ?')
      .get(id) as CommandRow | undefined;
    if (row === undefined) return null;
    return {
      id: row.id,
      seq: row.seq,
      resultJson: row.result_json,
      appliedAtWallMs: row.applied_at,
      gameMs: row.game_ms,
    };
  }

  saveWorld(world: World, seq: number, wallNow: number): void {
    const stateJson = JSON.stringify(world);
    const hash = hashWorld(world);
    this.db
      .prepare(
        `INSERT INTO world (id, seed, save_version, seq, state_json, hash, updated_at, game_ms)
         VALUES (1, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           seed = excluded.seed,
           save_version = excluded.save_version,
           seq = excluded.seq,
           state_json = excluded.state_json,
           hash = excluded.hash,
           updated_at = excluded.updated_at,
           game_ms = excluded.game_ms`,
      )
      .run(world.seed, world.saveVersion, seq, stateJson, hash, wallNow, world.nowMs);
  }

  commitCommand(input: {
    id: string;
    seq: number;
    world: World;
    resultJson: string;
    payloadJson: string;
    wallNow: number;
  }): void {
    const stateJson = JSON.stringify(input.world);
    const hash = hashWorld(input.world);
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare(
          `INSERT INTO command (id, seq, applied_at, game_ms, payload_json, result_json)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(input.id, input.seq, input.wallNow, input.world.nowMs, input.payloadJson, input.resultJson);
      this.db
        .prepare(
          `INSERT INTO world (id, seed, save_version, seq, state_json, hash, updated_at, game_ms)
           VALUES (1, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             seed = excluded.seed,
             save_version = excluded.save_version,
             seq = excluded.seq,
             state_json = excluded.state_json,
             hash = excluded.hash,
             updated_at = excluded.updated_at,
             game_ms = excluded.game_ms`,
        )
        .run(
          input.world.seed,
          input.world.saveVersion,
          input.seq,
          stateJson,
          hash,
          input.wallNow,
          input.world.nowMs,
        );
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  /**
   * Copie cohérente de la base ouverte (WAL inclus) avant une opération
   * destructive. `VACUUM INTO` produit un fichier unique restaurable, contrairement
   * à une copie brute de `world.sqlite` qui ignorerait le WAL en cours.
   */
  backup(timestamp: string): string {
    const base = `${this.path}.bak-${timestamp}`;
    let target = base;
    let suffix = 1;
    while (existsSync(target)) {
      suffix += 1;
      target = `${base}-${suffix}`;
    }
    this.db.prepare('VACUUM INTO ?').run(target);
    return target;
  }

  countCommands(): number {
    const row = this.db.prepare('SELECT COUNT(*) AS count FROM command').get() as
      | { count: number }
      | undefined;
    return row?.count ?? 0;
  }

  getMeta(key: string): string | null {
    const row = this.db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as
      | { value: string }
      | undefined;
    return row?.value ?? null;
  }

  setMeta(key: string, value: string): void {
    this.db
      .prepare(
        `INSERT INTO meta (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      )
      .run(key, value);
  }

  /**
   * Remplace le monde par une nouvelle partie explicite : l'ancien monde et son
   * journal de commandes disparaissent dans la même transaction, donc aucune
   * commande de l'ancienne partie ne peut être rejouée par idempotence (D57).
   */
  startNewGame(input: { world: World; seq: number; wallNow: number; started: boolean }): void {
    const stateJson = JSON.stringify(input.world);
    const hash = hashWorld(input.world);
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.exec('DELETE FROM command');
      this.db
        .prepare(
          `INSERT INTO world (id, seed, save_version, seq, state_json, hash, updated_at, game_ms)
           VALUES (1, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             seed = excluded.seed,
             save_version = excluded.save_version,
             seq = excluded.seq,
             state_json = excluded.state_json,
             hash = excluded.hash,
             updated_at = excluded.updated_at,
             game_ms = excluded.game_ms`,
        )
        .run(
          input.world.seed,
          input.world.saveVersion,
          input.seq,
          stateJson,
          hash,
          input.wallNow,
          input.world.nowMs,
        );
      this.setMeta('started', input.started ? '1' : '0');
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.db.close();
  }
}

/** Utilitaire de test/health : le catalogue reste la seule source des ids. */
export function catalogVersion(): string {
  return catalog.version;
}
