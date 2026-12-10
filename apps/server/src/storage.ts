import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { catalog } from '@ogame/data';
import { hashWorld, migrateWorld, type World } from '@ogame/sim';
import type {
  LlmJob,
  LlmJobKind,
  LlmJobStatus,
  LlmMessageRow,
  LlmProviderName,
  LlmUsageSummary,
} from './llm/types.ts';
import { log } from './log.ts';

const DAY_MS = 86_400_000;
/** Copies `.bak-*` gardées par monde (remplacements et sauvegardes admin). */
const BACKUPS_KEPT = 3;

/**
 * Rétention des tables LLM : sans purge, `llm_job`, `llm_usage`, `llm_cache`
 * et `llm_message` croîtraient indéfiniment sur un serveur 24/7. Les durées
 * sont largement supérieures à la fenêtre de décision (8 h) et au mois du
 * plafond budgétaire, donc aucune décision due n'est perdue.
 */
export const LLM_RETENTION = {
  /** Jobs terminés (done/failed/skipped) conservés pour audit. */
  jobDays: 30,
  /** Lignes d'usage : au moins trois mois pour le budget mensuel. */
  usageDays: 90,
  /** Réponses en cache non rappelées depuis ce délai. */
  cacheDays: 30,
  /** Nombre maximal de messages publics conservés (les plus récents). */
  maxMessages: 1_000,
} as const;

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
      CREATE INDEX IF NOT EXISTS command_applied_at ON command(applied_at);
      CREATE TABLE IF NOT EXISTS meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS session (
        token_hash TEXT PRIMARY KEY,
        expires_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS session_expires ON session(expires_at);
      CREATE TABLE IF NOT EXISTS llm_job (
        decision_key TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        empire_id INTEGER,
        at_game_ms INTEGER NOT NULL,
        status TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        result_json TEXT,
        attempts INTEGER NOT NULL DEFAULT 0,
        next_attempt_wall INTEGER NOT NULL,
        last_error TEXT,
        provider TEXT,
        tokens_in INTEGER NOT NULL DEFAULT 0,
        tokens_out INTEGER NOT NULL DEFAULT 0,
        cost_usd REAL NOT NULL DEFAULT 0,
        cache_hit INTEGER NOT NULL DEFAULT 0,
        applied INTEGER NOT NULL DEFAULT 0,
        created_wall INTEGER NOT NULL,
        updated_wall INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS llm_job_due ON llm_job(status, next_attempt_wall);
      CREATE TABLE IF NOT EXISTS llm_message (
        decision_key TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        empire_id INTEGER,
        other_id INTEGER,
        at_game_ms INTEGER NOT NULL,
        text TEXT NOT NULL,
        source TEXT NOT NULL,
        provider TEXT,
        created_wall INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS llm_message_at ON llm_message(at_game_ms);
      CREATE TABLE IF NOT EXISTS llm_cache (
        kind TEXT NOT NULL,
        prompt_hash TEXT NOT NULL,
        result_json TEXT NOT NULL,
        provider TEXT,
        created_wall INTEGER NOT NULL,
        PRIMARY KEY (kind, prompt_hash)
      );
      CREATE TABLE IF NOT EXISTS llm_usage (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        decision_key TEXT NOT NULL,
        kind TEXT NOT NULL,
        provider TEXT,
        tokens_in INTEGER NOT NULL DEFAULT 0,
        tokens_out INTEGER NOT NULL DEFAULT 0,
        cost_usd REAL NOT NULL DEFAULT 0,
        status TEXT NOT NULL,
        wall_now INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS llm_usage_wall ON llm_usage(wall_now);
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
    this.pruneBackups(target);
    return target;
  }

  /**
   * Garde `target` et les copies les plus récentes. Seuls les noms produits par
   * `backup` (horodatage à la milliseconde) sont visés : les copies froides de
   * `deploy.sh` (`.bak-AAAAMMJJ-HHMMSS`) et les fichiers posés à la main restent.
   */
  private pruneBackups(target: string): void {
    const dir = dirname(this.path);
    const prefix = `${basename(this.path)}.bak-`;
    try {
      const older = readdirSync(dir)
        .filter(
          (name) =>
            name !== basename(target) &&
            name.startsWith(prefix) &&
            /^\d{8}-\d{6}-\d{3}(-\d+)?$/.test(name.slice(prefix.length)),
        )
        .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
      for (const name of older.slice(BACKUPS_KEPT - 1)) rmSync(join(dir, name), { force: true });
    } catch (error) {
      // La copie demandée existe : une purge ratée ne doit pas annuler l'opération.
      log('warn', 'backup.prune_failed', {
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  /** Dernières commandes, plus récentes d'abord (lecture admin, jamais d'exception de parse). */
  commandList(limit = 50): {
    id: string;
    seq: number;
    appliedAtMs: number;
    gameMs: number;
    type: string | null;
    payload: unknown;
    result: unknown;
  }[] {
    const bounded = Math.min(100_000, Math.max(1, Math.floor(Number.isFinite(limit) ? limit : 50)));
    const rows = this.db
      .prepare(
        'SELECT id, seq, applied_at, game_ms, payload_json, result_json FROM command ORDER BY seq DESC LIMIT ?',
      )
      .all(bounded) as {
      id: string;
      seq: number;
      applied_at: number;
      game_ms: number;
      payload_json: string;
      result_json: string;
    }[];
    const parse = (raw: string): unknown => {
      try {
        return JSON.parse(raw) as unknown;
      } catch {
        return null;
      }
    };
    return rows.map((row) => {
      const payload = parse(row.payload_json);
      // `GameService.command` enregistre la commande seule (`payload.type`) ;
      // les lignes plus anciennes peuvent l'emballer sous `payload.command`.
      let type: string | null = null;
      if (typeof payload === 'object' && payload !== null) {
        const record = payload as { type?: unknown; command?: unknown };
        const direct = record.type;
        const nested =
          typeof record.command === 'object' && record.command !== null
            ? (record.command as { type?: unknown }).type
            : undefined;
        const value = typeof direct === 'string' ? direct : nested;
        if (typeof value === 'string') type = value;
      }
      return {
        id: row.id,
        seq: row.seq,
        appliedAtMs: row.applied_at,
        gameMs: row.game_ms,
        type,
        payload,
        result: parse(row.result_json),
      };
    });
  }

  countCommands(): number {
    const row = this.db.prepare('SELECT COUNT(*) AS count FROM command').get() as
      | { count: number }
      | undefined;
    return row?.count ?? 0;
  }

  /** Supprime les commandes appliquées avant ce temps mur ; retourne le nombre de lignes. */
  pruneCommands(beforeWallMs: number): number {
    return Number(
      this.db.prepare('DELETE FROM command WHERE applied_at < ?').run(beforeWallMs).changes,
    );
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

  /** Sessions d'authentification : elles survivent aux redéploiements Docker. */
  sessionPut(key: string, expiresAt: number): void {
    this.db
      .prepare(
        `INSERT INTO session (token_hash, expires_at) VALUES (?, ?)
         ON CONFLICT(token_hash) DO UPDATE SET expires_at = excluded.expires_at`,
      )
      .run(key, expiresAt);
  }

  sessionRemove(key: string): void {
    this.db.prepare('DELETE FROM session WHERE token_hash = ?').run(key);
  }

  sessionList(now: number): { key: string; expiresAt: number }[] {
    this.db.prepare('DELETE FROM session WHERE expires_at <= ?').run(now);
    const rows = this.db
      .prepare('SELECT token_hash, expires_at FROM session')
      .all() as { token_hash: string; expires_at: number }[];
    return rows.map((row) => ({ key: row.token_hash, expiresAt: row.expires_at }));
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

  // ── File LLM persistante ────────────────────────────────────────────────

  enqueueLlmJob(input: {
    decisionKey: string;
    kind: LlmJobKind;
    empireId: number | null;
    atGameMs: number;
    payloadJson: string;
    wallNow: number;
  }): boolean {
    const result = this.db
      .prepare(
        `INSERT OR IGNORE INTO llm_job
          (decision_key, kind, empire_id, at_game_ms, status, payload_json,
           attempts, next_attempt_wall, created_wall, updated_wall)
         VALUES (?, ?, ?, ?, 'pending', ?, 0, ?, ?, ?)`,
      )
      .run(
        input.decisionKey,
        input.kind,
        input.empireId,
        input.atGameMs,
        input.payloadJson,
        input.wallNow,
        input.wallNow,
        input.wallNow,
      );
    return result.changes > 0;
  }

  llmPendingJobs(wallNow: number, limit = 8): LlmJob[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM llm_job
         WHERE status = 'pending' AND next_attempt_wall <= ?
         ORDER BY created_wall ASC, decision_key ASC
         LIMIT ?`,
      )
      .all(wallNow, limit) as Record<string, unknown>[];
    return rows.map((row) => this.mapLlmJob(row));
  }

  llmGetJob(decisionKey: string): LlmJob | null {
    const row = this.db
      .prepare('SELECT * FROM llm_job WHERE decision_key = ?')
      .get(decisionKey) as Record<string, unknown> | undefined;
    return row === undefined ? null : this.mapLlmJob(row);
  }

  llmMarkInflight(decisionKey: string, wallNow: number): void {
    this.db
      .prepare(
        `UPDATE llm_job SET status = 'inflight', attempts = attempts + 1,
           updated_wall = ? WHERE decision_key = ? AND status = 'pending'`,
      )
      .run(wallNow, decisionKey);
  }

  llmRecoverInflight(wallNow: number): number {
    const result = this.db
      .prepare(
        `UPDATE llm_job SET status = 'pending', next_attempt_wall = ?,
           last_error = 'redémarrage pendant un appel', updated_wall = ?
         WHERE status = 'inflight'`,
      )
      .run(wallNow, wallNow);
    return Number(result.changes);
  }

  llmRecordFailure(input: {
    decisionKey: string;
    terminal: boolean;
    error: string;
    nextAttemptWall: number;
    wallNow: number;
  }): void {
    this.db
      .prepare(
        `UPDATE llm_job SET status = ?, last_error = ?, next_attempt_wall = ?,
           updated_wall = ? WHERE decision_key = ?`,
      )
      .run(
        input.terminal ? 'failed' : 'pending',
        input.error.slice(0, 500),
        input.nextAttemptWall,
        input.wallNow,
        input.decisionKey,
      );
  }

  llmRecordSuccess(input: {
    decisionKey: string;
    resultJson: string;
    provider: LlmProviderName | 'cache';
    tokensIn: number;
    tokensOut: number;
    costUsd: number;
    cacheHit: boolean;
    wallNow: number;
  }): void {
    this.db
      .prepare(
        `UPDATE llm_job SET status = 'done', result_json = ?, provider = ?,
           tokens_in = ?, tokens_out = ?, cost_usd = ?, cache_hit = ?,
           last_error = NULL, updated_wall = ? WHERE decision_key = ?`,
      )
      .run(
        input.resultJson,
        input.provider,
        input.tokensIn,
        input.tokensOut,
        input.costUsd,
        input.cacheHit ? 1 : 0,
        input.wallNow,
        input.decisionKey,
      );
  }

  llmRecordSkip(decisionKey: string, reason: string, wallNow: number): void {
    this.db
      .prepare(
        `UPDATE llm_job SET status = 'skipped', last_error = ?, updated_wall = ?
         WHERE decision_key = ?`,
      )
      .run(reason.slice(0, 500), wallNow, decisionKey);
  }

  llmUnappliedStrategyJobs(limit = 20): LlmJob[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM llm_job
         WHERE kind = 'strategy' AND status = 'done' AND applied = 0
         ORDER BY created_wall ASC LIMIT ?`,
      )
      .all(limit) as Record<string, unknown>[];
    return rows.map((row) => this.mapLlmJob(row));
  }

  llmMarkApplied(decisionKey: string, wallNow: number): void {
    this.db
      .prepare('UPDATE llm_job SET applied = 1, updated_wall = ? WHERE decision_key = ?')
      .run(wallNow, decisionKey);
  }

  llmInsertMessage(message: LlmMessageRow): boolean {
    const result = this.db
      .prepare(
        `INSERT OR IGNORE INTO llm_message
          (decision_key, kind, empire_id, other_id, at_game_ms, text, source, provider, created_wall)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        message.decisionKey,
        message.kind,
        message.empireId,
        message.otherId,
        message.atGameMs,
        message.text,
        message.source,
        message.provider,
        message.createdWallMs,
      );
    return result.changes > 0;
  }

  llmListMessages(limit = 40): LlmMessageRow[] {
    const rows = this.db
      .prepare(
        `SELECT decision_key, kind, empire_id, other_id, at_game_ms, text, source,
                provider, created_wall
         FROM llm_message ORDER BY at_game_ms DESC, created_wall DESC LIMIT ?`,
      )
      .all(limit) as Record<string, unknown>[];
    return rows.map((row) => ({
      decisionKey: String(row['decision_key']),
      kind: row['kind'] as LlmJobKind,
      empireId: row['empire_id'] === null ? null : Number(row['empire_id']),
      otherId: row['other_id'] === null ? null : Number(row['other_id']),
      atGameMs: Number(row['at_game_ms']),
      text: String(row['text']),
      source: row['source'] === 'fallback' ? 'fallback' : 'llm',
      provider: typeof row['provider'] === 'string' ? row['provider'] : null,
      createdWallMs: Number(row['created_wall']),
    }));
  }

  llmCacheGet(kind: LlmJobKind, promptHash: string): { resultJson: string; provider: string | null } | null {
    const row = this.db
      .prepare('SELECT result_json, provider FROM llm_cache WHERE kind = ? AND prompt_hash = ?')
      .get(kind, promptHash) as { result_json: string; provider: string | null } | undefined;
    return row === undefined
      ? null
      : {
          resultJson: typeof row.result_json === 'string' ? row.result_json : '',
          provider: typeof row.provider === 'string' ? row.provider : null,
        };
  }

  llmCacheSet(input: {
    kind: LlmJobKind;
    promptHash: string;
    resultJson: string;
    provider: string;
    wallNow: number;
  }): void {
    this.db
      .prepare(
        `INSERT INTO llm_cache (kind, prompt_hash, result_json, provider, created_wall)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(kind, prompt_hash) DO UPDATE SET
           result_json = excluded.result_json, provider = excluded.provider,
           created_wall = excluded.created_wall`,
      )
      .run(input.kind, input.promptHash, input.resultJson, input.provider, input.wallNow);
  }

  llmRecordUsage(input: {
    decisionKey: string;
    kind: LlmJobKind;
    provider: string | null;
    tokensIn: number;
    tokensOut: number;
    costUsd: number;
    status: 'ok' | 'invalid' | 'error' | 'skipped';
    wallNow: number;
  }): void {
    this.db
      .prepare(
        `INSERT INTO llm_usage
          (decision_key, kind, provider, tokens_in, tokens_out, cost_usd, status, wall_now)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.decisionKey,
        input.kind,
        input.provider,
        input.tokensIn,
        input.tokensOut,
        input.costUsd,
        input.status,
        input.wallNow,
      );
  }

  llmMonthlyCost(wallNow: number): number {
    const start = new Date(wallNow);
    start.setUTCDate(1);
    start.setUTCHours(0, 0, 0, 0);
    const row = this.db
      .prepare('SELECT COALESCE(SUM(cost_usd), 0) AS total FROM llm_usage WHERE wall_now >= ?')
      .get(start.getTime()) as { total: number } | undefined;
    return row?.total ?? 0;
  }

  llmCallsSince(wallNow: number): number {
    const row = this.db
      .prepare('SELECT COUNT(*) AS count FROM llm_usage WHERE wall_now >= ?')
      .get(wallNow) as { count: number } | undefined;
    return row?.count ?? 0;
  }

  llmUsageSummary(sinceWallMs: number): LlmUsageSummary {
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS calls,
                COALESCE(SUM(tokens_in), 0) AS tokens_in,
                COALESCE(SUM(tokens_out), 0) AS tokens_out,
                COALESCE(SUM(cost_usd), 0) AS cost_usd,
                COALESCE(SUM(CASE WHEN status = 'invalid' THEN 1 ELSE 0 END), 0) AS invalid
         FROM llm_usage WHERE wall_now >= ?`,
      )
      .get(sinceWallMs) as
      | { calls: number; tokens_in: number; tokens_out: number; cost_usd: number; invalid: number }
      | undefined;
    return {
      calls: row?.calls ?? 0,
      tokensIn: row?.tokens_in ?? 0,
      tokensOut: row?.tokens_out ?? 0,
      costUsd: row?.cost_usd ?? 0,
      invalid: row?.invalid ?? 0,
    };
  }

  /** Purge bornée des tables LLM ; retourne le nombre de lignes supprimées. */
  pruneLlm(wallNow: number): { jobs: number; usage: number; cache: number; messages: number } {
    const jobCutoff = wallNow - LLM_RETENTION.jobDays * DAY_MS;
    const usageCutoff = wallNow - LLM_RETENTION.usageDays * DAY_MS;
    const cacheCutoff = wallNow - LLM_RETENTION.cacheDays * DAY_MS;
    const jobs = this.db
      .prepare(
        `DELETE FROM llm_job
         WHERE status IN ('done', 'failed', 'skipped') AND updated_wall < ?`,
      )
      .run(jobCutoff).changes;
    const usage = this.db
      .prepare('DELETE FROM llm_usage WHERE wall_now < ?')
      .run(usageCutoff).changes;
    const cache = this.db
      .prepare('DELETE FROM llm_cache WHERE created_wall < ?')
      .run(cacheCutoff).changes;
    const messages = this.db
      .prepare(
        `DELETE FROM llm_message WHERE decision_key NOT IN (
           SELECT decision_key FROM llm_message
           ORDER BY at_game_ms DESC, created_wall DESC LIMIT ?
         )`,
      )
      .run(LLM_RETENTION.maxMessages).changes;
    return {
      jobs: Number(jobs),
      usage: Number(usage),
      cache: Number(cache),
      messages: Number(messages),
    };
  }

  private mapLlmJob(row: Record<string, unknown>): LlmJob {
    return {
      decisionKey: String(row['decision_key']),
      kind: row['kind'] as LlmJobKind,
      empireId: row['empire_id'] === null ? null : Number(row['empire_id']),
      atGameMs: Number(row['at_game_ms']),
      status: row['status'] as LlmJobStatus,
      payloadJson: String(row['payload_json']),
      resultJson: typeof row['result_json'] === 'string' ? row['result_json'] : null,
      attempts: Number(row['attempts']),
      nextAttemptWallMs: Number(row['next_attempt_wall']),
      lastError: typeof row['last_error'] === 'string' ? row['last_error'] : null,
      provider: typeof row['provider'] === 'string' ? row['provider'] : null,
      tokensIn: Number(row['tokens_in']),
      tokensOut: Number(row['tokens_out']),
      costUsd: Number(row['cost_usd']),
      cacheHit: Number(row['cache_hit']) === 1,
      createdWallMs: Number(row['created_wall']),
      updatedWallMs: Number(row['updated_wall']),
    };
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
