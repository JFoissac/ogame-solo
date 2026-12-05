import { chmodSync, existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

/**
 * Base admin SÉPARÉE des mondes (`admin.sqlite`) : sessions, audit, drapeaux.
 * Aucune donnée de session en clair : seul le sha256 du jeton est stocké.
 */
export class AdminStore {
  private readonly db: DatabaseSync;
  private readonly now: () => number;
  private readonly path: string;

  constructor(path: string, now?: () => number) {
    this.now = now ?? (() => Date.now());
    this.path = path;
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode = WAL');
    this.db.exec('PRAGMA busy_timeout = 5000');
    this.db.exec('PRAGMA synchronous = NORMAL');
    const check = this.db.prepare('PRAGMA integrity_check').get() as
      | { integrity_check: string }
      | undefined;
    if (check?.integrity_check !== 'ok') {
      this.db.close();
      throw new Error('admin.sqlite: integrity_check en échec');
    }
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS admin_session (
        token_hash TEXT PRIMARY KEY, created_at_ms INTEGER NOT NULL, expires_at_ms INTEGER NOT NULL,
        last_seen_at_ms INTEGER NOT NULL, user_agent TEXT, ip_hash TEXT
      );
      CREATE TABLE IF NOT EXISTS admin_audit (
        id INTEGER PRIMARY KEY AUTOINCREMENT, at_ms INTEGER NOT NULL, actor TEXT NOT NULL,
        action TEXT NOT NULL, world TEXT, payload_json TEXT NOT NULL, result TEXT NOT NULL, ip_hash TEXT
      );
      CREATE INDEX IF NOT EXISTS admin_audit_at ON admin_audit(at_ms);
      CREATE TABLE IF NOT EXISTS admin_flags (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at_ms INTEGER NOT NULL);
    `);
    this.secureFiles();
  }

  /** Mode 600 sur la base et ses annexes WAL/SHM (créées à la volée par SQLite). */
  private secureFiles(): void {
    for (const file of [this.path, `${this.path}-wal`, `${this.path}-shm`]) {
      try {
        if (existsSync(file)) chmodSync(file, 0o600);
      } catch {
        // Fichier disparu entre-temps (checkpoint) : rien à sécuriser.
      }
    }
  }

  sessionPut(
    key: string,
    expiresAtMs: number,
    meta?: { userAgent?: string | null; ipHash?: string | null },
  ): void {
    const now = this.now();
    this.db
      .prepare(
        `INSERT OR REPLACE INTO admin_session
           (token_hash, created_at_ms, expires_at_ms, last_seen_at_ms, user_agent, ip_hash)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(key, now, expiresAtMs, now, meta?.userAgent ?? null, meta?.ipHash ?? null);
    this.secureFiles();
  }

  sessionTouch(key: string, nowMs: number, ttlMs: number): void {
    this.db
      .prepare('UPDATE admin_session SET last_seen_at_ms = ?, expires_at_ms = ? WHERE token_hash = ?')
      .run(nowMs, nowMs + ttlMs, key);
  }

  sessionGet(key: string, nowMs: number): { expiresAtMs: number; lastSeenAtMs: number } | null {
    const row = this.db
      .prepare('SELECT expires_at_ms, last_seen_at_ms FROM admin_session WHERE token_hash = ?')
      .get(key) as { expires_at_ms: number; last_seen_at_ms: number } | undefined;
    if (row === undefined) return null;
    if (row.expires_at_ms <= nowMs) {
      this.sessionRemove(key);
      return null;
    }
    return { expiresAtMs: row.expires_at_ms, lastSeenAtMs: row.last_seen_at_ms };
  }

  sessionList(nowMs: number): {
    tokenHash: string;
    createdAtMs: number;
    expiresAtMs: number;
    lastSeenAtMs: number;
    userAgent: string | null;
    ipHash: string | null;
  }[] {
    const rows = this.db
      .prepare(
        `SELECT token_hash, created_at_ms, expires_at_ms, last_seen_at_ms, user_agent, ip_hash
         FROM admin_session WHERE expires_at_ms > ? ORDER BY last_seen_at_ms DESC`,
      )
      .all(nowMs) as {
      token_hash: string;
      created_at_ms: number;
      expires_at_ms: number;
      last_seen_at_ms: number;
      user_agent: string | null;
      ip_hash: string | null;
    }[];
    return rows.map((row) => ({
      tokenHash: row.token_hash,
      createdAtMs: row.created_at_ms,
      expiresAtMs: row.expires_at_ms,
      lastSeenAtMs: row.last_seen_at_ms,
      userAgent: row.user_agent,
      ipHash: row.ip_hash,
    }));
  }

  sessionRemove(key: string): boolean {
    return Number(this.db.prepare('DELETE FROM admin_session WHERE token_hash = ?').run(key).changes) > 0;
  }

  sessionsRevokeAll(): number {
    return Number(this.db.prepare('DELETE FROM admin_session').run().changes);
  }

  sessionPurgeExpired(nowMs: number): number {
    return Number(
      this.db.prepare('DELETE FROM admin_session WHERE expires_at_ms <= ?').run(nowMs).changes,
    );
  }

  auditInsert(entry: {
    atMs: number;
    actor: 'cookie' | 'token';
    action: string;
    world: string | null;
    payloadJson: string;
    result: 'ok' | 'refused' | 'error';
    ipHash: string | null;
  }): void {
    this.db
      .prepare(
        `INSERT INTO admin_audit (at_ms, actor, action, world, payload_json, result, ip_hash)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        entry.atMs,
        entry.actor,
        entry.action,
        entry.world,
        entry.payloadJson,
        entry.result,
        entry.ipHash,
      );
    this.secureFiles();
  }

  auditList(options?: { limit?: number; world?: string | null; action?: string | null }): {
    id: number;
    atMs: number;
    actor: string;
    action: string;
    world: string | null;
    payload: unknown;
    result: string;
    ipHash: string | null;
  }[] {
    const raw = options?.limit ?? 50;
    const limit = Math.min(200, Math.max(1, Math.floor(Number.isFinite(raw) ? raw : 50)));
    const where: string[] = [];
    const params: (string | number)[] = [];
    if (options?.world !== undefined && options.world !== null) {
      where.push('world = ?');
      params.push(options.world);
    }
    if (options?.action !== undefined && options.action !== null) {
      where.push('action = ?');
      params.push(options.action);
    }
    params.push(limit);
    const rows = this.db
      .prepare(
        `SELECT id, at_ms, actor, action, world, payload_json, result, ip_hash FROM admin_audit
         ${where.length === 0 ? '' : `WHERE ${where.join(' AND ')}`}
         ORDER BY id DESC LIMIT ?`,
      )
      .all(...params) as {
      id: number;
      at_ms: number;
      actor: string;
      action: string;
      world: string | null;
      payload_json: string;
      result: string;
      ip_hash: string | null;
    }[];
    return rows.map((row) => {
      let payload: unknown = null;
      try {
        payload = JSON.parse(row.payload_json) as unknown;
      } catch {
        payload = null;
      }
      return {
        id: row.id,
        atMs: row.at_ms,
        actor: row.actor,
        action: row.action,
        world: row.world,
        payload,
        result: row.result,
        ipHash: row.ip_hash,
      };
    });
  }

  flagGet(key: string): string | null {
    const row = this.db.prepare('SELECT value FROM admin_flags WHERE key = ?').get(key) as
      | { value: string }
      | undefined;
    return row?.value ?? null;
  }

  flagSet(key: string, value: string): void {
    this.db
      .prepare('INSERT OR REPLACE INTO admin_flags (key, value, updated_at_ms) VALUES (?, ?, ?)')
      .run(key, value, this.now());
    this.secureFiles();
  }

  flags(): Record<string, string> {
    const rows = this.db.prepare('SELECT key, value FROM admin_flags ORDER BY key').all() as {
      key: string;
      value: string;
    }[];
    return Object.fromEntries(rows.map((row) => [row.key, row.value]));
  }

  counts(): { sessions: number; audit: number } {
    const sessions = this.db.prepare('SELECT COUNT(*) AS n FROM admin_session').get() as { n: number };
    const audit = this.db.prepare('SELECT COUNT(*) AS n FROM admin_audit').get() as { n: number };
    return { sessions: Number(sessions.n), audit: Number(audit.n) };
  }

  close(): void {
    this.db.close();
  }
}
