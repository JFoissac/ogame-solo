#!/usr/bin/env node
/**
 * Contrôle d'intégrité et résumé d'une base ou d'une sauvegarde.
 *
 *   node scripts/ops/check-db.mjs data/world.sqlite.bak-20260101-120000
 *
 * Sort en erreur si SQLite ne répond pas `ok` à `PRAGMA integrity_check`.
 * N'écrit jamais dans la base : ouverture en lecture seule.
 */
import { existsSync, statSync, unlinkSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const path = resolve(process.argv[2] ?? process.env.DB_PATH ?? 'data/world.sqlite');

if (!existsSync(path)) {
  process.stderr.write(`${JSON.stringify({ level: 'error', event: 'check.missing', path })}\n`);
  process.exit(1);
}

// SQLite peut créer des sidecars en ouvrant une base WAL en lecture seule.
// On ne supprime que ceux qu'on a créés : ceux du serveur en cours restent.
const hadWal = existsSync(`${path}-wal`);
const hadShm = existsSync(`${path}-shm`);
const cleanupSidecars = () => {
  if (!hadWal) {
    try {
      unlinkSync(`${path}-wal`);
    } catch {
      // absent
    }
  }
  if (!hadShm) {
    try {
      unlinkSync(`${path}-shm`);
    } catch {
      // absent
    }
  }
};

let db;
try {
  db = new DatabaseSync(path, { readOnly: true });
  const integrity = db.prepare('PRAGMA integrity_check').get();
  const value = integrity?.integrity_check;
  if (value !== 'ok') throw new Error(`integrity_check : ${String(value)}`);
  const world = db
    .prepare('SELECT seq, hash, game_ms, updated_at, save_version FROM world WHERE id = 1')
    .get();
  if (world === undefined) throw new Error('table world vide : sauvegarde non exploitable');
  const commands = db.prepare('SELECT COUNT(*) AS count FROM command').get();
  const started = db.prepare("SELECT value FROM meta WHERE key = 'started'").get();
  const sizeBytes = statSync(path).size;
  process.stdout.write(
    `${JSON.stringify({
      level: 'info',
      event: 'check.ok',
      path,
      sizeBytes,
      seq: world?.seq ?? null,
      hash: world?.hash ?? null,
      gameMs: world?.game_ms ?? null,
      saveVersion: world?.save_version ?? null,
      updatedAtWallMs: world?.updated_at ?? null,
      commandRows: commands?.count ?? 0,
      started: started?.value === '1',
    })}\n`,
  );
} catch (error) {
  process.stderr.write(
    `${JSON.stringify({
      level: 'error',
      event: 'check.failed',
      path,
      message: error instanceof Error ? error.message : String(error),
    })}\n`,
  );
  process.exitCode = 1;
} finally {
  try {
    db?.close();
  } catch {
    // base en lecture seule : la fermeture ne peut pas corrompre l'état
  }
  cleanupSidecars();
}
