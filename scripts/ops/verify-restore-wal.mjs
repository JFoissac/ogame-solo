#!/usr/bin/env node
/**
 * Preuve de restauration à chaud SQLite WAL :
 * 1. base en mode WAL avec transactions validées, WAL non checkpointé ;
 * 2. sauvegarde par VACUUM INTO + integrity_check ;
 * 3. restauration sur un chemin neuf après suppression wal/shm ;
 * 4. relecture : aucune transaction perdue, intégrité ok.
 * Travaille uniquement dans un dossier temporaire.
 */
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync, statSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const dir = mkdtempSync(join(tmpdir(), 'hs-restore-'));
const dbPath = join(dir, 'world.sqlite');
const snapPath = join(dir, 'snapshot.sqlite');
const restorePath = join(dir, 'restored.sqlite');

const started = performance.now();
const db = new DatabaseSync(dbPath);
db.exec('PRAGMA journal_mode=WAL');
db.exec('PRAGMA synchronous=NORMAL');
db.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, value TEXT)');
const insert = db.prepare('INSERT INTO t (value) VALUES (?)');
db.exec('BEGIN');
for (let i = 0; i < 1000; i += 1) insert.run(`ligne-${i}`);
db.exec('COMMIT');
// WAL volontairement non checkpointé : la sauvegarde doit le contenir.
const checks = db.prepare('SELECT count(*) AS n FROM t').get();
db.exec(`VACUUM INTO '${snapPath}'`);
db.close();

const backupMs = performance.now() - started;

const snap = new DatabaseSync(snapPath, { readOnly: true });
const integrity = snap.prepare('PRAGMA integrity_check').get();
const snapCount = snap.prepare('SELECT count(*) AS n FROM t').get();
snap.close();

// Restauration : on supprime wal/shm puis on copie le snapshot.
for (const suffix of ['-wal', '-shm']) {
  if (existsSync(dbPath + suffix)) rmSync(dbPath + suffix);
}
execFileSync('cp', [snapPath, restorePath]);

const restored = new DatabaseSync(restorePath);
const restoredCount = restored.prepare('SELECT count(*) AS n FROM t').get();
const restoredIntegrity = restored.prepare('PRAGMA integrity_check').get();
restored.close();

const sizeKb = Math.round(statSync(snapPath).size / 1024);
const ok =
  integrity.integrity_check === 'ok' &&
  restoredIntegrity.integrity_check === 'ok' &&
  checks.n === 1000 &&
  snapCount.n === 1000 &&
  restoredCount.n === 1000;

console.log(JSON.stringify({
  ok,
  rows: { source: checks.n, snapshot: snapCount.n, restored: restoredCount.n },
  integrity: { snapshot: integrity.integrity_check, restored: restoredIntegrity.integrity_check },
  snapshotKb: sizeKb,
  backupMs: Math.round(backupMs),
  restoreMs: Math.round(performance.now() - started - backupMs),
}));
rmSync(dir, { recursive: true, force: true });
process.exit(ok ? 0 : 1);
