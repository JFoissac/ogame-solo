#!/usr/bin/env node
/**
 * Sauvegarde à chaud cohérente d'une base SQLite en WAL.
 *
 * `VACUUM INTO` produit un fichier unique et compact, sans arrêter le serveur,
 * contrairement à une copie brute qui ignorerait le WAL. Le fichier produit
 * est ensuite ouvert et contrôlé (`PRAGMA integrity_check`) avant d'être
 * conservé. Utilisable dans le conteneur :
 *
 *   node /app/scripts/ops/backup.mjs --db /data/world.sqlite --dir /data/backups
 */
import { existsSync, mkdirSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

function argument(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  if (index >= 0 && process.argv[index + 1] !== undefined) return process.argv[index + 1];
  const prefixed = process.argv.find((item) => item.startsWith(`--${name}=`));
  if (prefixed !== undefined) return prefixed.slice(name.length + 3);
  return fallback;
}

const dbPath = resolve(argument('db', process.env.DB_PATH ?? '/data/world.sqlite'));
const backupDir = resolve(argument('dir', process.env.BACKUP_DIR ?? join(dirname(dbPath), 'backups')));
const keep = Math.max(1, Number(argument('keep', process.env.BACKUP_KEEP ?? '14')) || 14);

function timestamp(wallNowMs) {
  return new Date(wallNowMs)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace('T', '-')
    .replace('.', '-')
    .replace('Z', '');
}

function fail(event, error) {
  process.stderr.write(
    `${JSON.stringify({
      ts: new Date().toISOString(),
      level: 'error',
      event,
      message: error instanceof Error ? error.message : String(error),
    })}\n`,
  );
  process.exit(1);
}

if (!existsSync(dbPath)) fail('backup.missing_db', `base absente : ${dbPath}`);
mkdirSync(backupDir, { recursive: true });

const stamp = timestamp(Date.now());
let target = join(backupDir, `world-${stamp}.sqlite`);
let suffix = 1;
while (existsSync(target)) {
  suffix += 1;
  target = join(backupDir, `world-${stamp}-${suffix}.sqlite`);
}

let source;
try {
  source = new DatabaseSync(dbPath);
  source.exec('PRAGMA busy_timeout = 5000');
  source.prepare('VACUUM INTO ?').run(target);
} catch (error) {
  try {
    unlinkSync(target);
  } catch {
    // fichier absent : rien à nettoyer
  }
  fail('backup.copy_failed', error);
} finally {
  try {
    source?.close();
  } catch {
    // la base source reste au serveur ; on ne propage pas une erreur de fermeture
  }
}

let summary;
let check;
const hadWal = existsSync(`${target}-wal`);
const hadShm = existsSync(`${target}-shm`);
try {
  check = new DatabaseSync(target, { readOnly: true });
  const integrity = check.prepare('PRAGMA integrity_check').get();
  const value = integrity?.integrity_check;
  if (value !== 'ok') throw new Error(`integrity_check : ${String(value)}`);
  const world = check
    .prepare('SELECT seq, hash, game_ms, updated_at, save_version FROM world WHERE id = 1')
    .get();
  if (world === undefined) throw new Error('table world vide : sauvegarde non exploitable');
  const commands = check.prepare('SELECT COUNT(*) AS count FROM command').get();
  summary = {
    db: dbPath,
    backup: target,
    sizeBytes: statSync(target).size,
    seq: world?.seq ?? null,
    hash: world?.hash ?? null,
    gameMs: world?.game_ms ?? null,
    saveVersion: world?.save_version ?? null,
    updatedAtWallMs: world?.updated_at ?? null,
    commandRows: commands?.count ?? 0,
  };
} catch (error) {
  // Ne jamais laisser un fichier corrompu ou vide dans la rétention.
  try {
    unlinkSync(target);
  } catch {
    // le fichier peut ne pas exister si VACUUM INTO a échoué avant création
  }
  fail('backup.integrity_failed', error);
} finally {
  try {
    check?.close();
  } catch {
    // rien à faire : le contrôle a déjà conclu
  }
  if (!hadWal) {
    try {
      unlinkSync(`${target}-wal`);
    } catch {
      // absent
    }
  }
  if (!hadShm) {
    try {
      unlinkSync(`${target}-shm`);
    } catch {
      // absent
    }
  }
}

const files = readdirSync(backupDir)
  .filter((name) => /^world-\d{8}-\d{6}-\d{3}(?:-\d+)?\.sqlite$/.test(name))
  .map((name) => ({ name, mtimeMs: statSync(join(backupDir, name)).mtimeMs }))
  .sort((a, b) => b.mtimeMs - a.mtimeMs);
for (const file of files.slice(keep)) {
  if (join(backupDir, file.name) === target) continue;
  unlinkSync(join(backupDir, file.name));
}

process.stdout.write(
  `${JSON.stringify({
    ts: new Date().toISOString(),
    level: 'info',
    event: 'backup.ok',
    ...summary,
    retention: keep,
    removed: Math.max(0, files.length - keep),
  })}\n`,
);
