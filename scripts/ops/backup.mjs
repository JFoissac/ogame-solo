#!/usr/bin/env node
/**
 * Sauvegarde cohérente (à chaud ou à froid) des bases SQLite en WAL, et seule
 * implémentation du contrôle d'intégrité (check-db.mjs et verify-restore.ts
 * l'importent).
 *
 * `VACUUM INTO` produit un fichier unique et compact, sans arrêter le serveur,
 * contrairement à une copie brute qui ignorerait le WAL. Le fichier produit
 * est ensuite contrôlé avant d'être conservé. Utilisable dans le conteneur :
 *
 *   node /app/scripts/ops/backup.mjs --db /data/world.sqlite --dir /data/backups
 *   node /app/scripts/ops/backup.mjs --all [--data /data] [--dir /data/backups]
 *
 * Avec --all ou --data :
 *   --stamp S    noms <base>-S.sqlite (défaut : horodatage UTC) ;
 *   --suffix X   copie à côté de chaque base (<base>.sqlite<X>), sans rétention ;
 *   --inspect    n'écrit rien : une ligne « base saveVersion catalogue seq » par
 *                base (ou par copie --suffix), ERR si illisible, - si sans objet.
 *
 * Reste autonome (aucun import local) : deploy.sh et backup-sqlite.sh l'envoient
 * sur l'entrée standard du node du conteneur, quelle que soit l'image.
 */
import { existsSync, mkdirSync, readdirSync, realpathSync, statSync, unlinkSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';

function removeIfPresent(path) {
  try {
    unlinkSync(path);
  } catch {
    // absent
  }
}

/** Intégrité + schéma d'un fichier, en lecture seule. Lève une erreur si non exploitable. */
export function checkDatabase(path, kind = 'world') {
  // SQLite peut créer des sidecars en ouvrant une base WAL en lecture seule.
  // On ne supprime que ceux qu'on a créés : ceux du serveur en cours restent.
  const created = [`${path}-wal`, `${path}-shm`].filter((sidecar) => !existsSync(sidecar));
  let db;
  try {
    db = new DatabaseSync(path, { readOnly: true });
    const value = db.prepare('PRAGMA integrity_check').get()?.integrity_check;
    if (value !== 'ok') throw new Error(`integrity_check : ${String(value)}`);
    const sizeBytes = statSync(path).size;
    if (kind === 'admin') {
      for (const table of ['admin_session', 'admin_audit', 'admin_flags']) {
        db.prepare(`SELECT COUNT(*) FROM ${table}`).get();
      }
      return { kind, sizeBytes };
    }
    const world = db
      .prepare('SELECT seq, hash, game_ms, updated_at, save_version, state_json FROM world WHERE id = 1')
      .get();
    if (world === undefined) throw new Error('table world vide : sauvegarde non exploitable');
    JSON.parse(world.state_json);
    const commands = db.prepare('SELECT COUNT(*) AS count FROM command').get();
    const started = db.prepare("SELECT value FROM meta WHERE key = 'started'").get();
    return {
      kind,
      sizeBytes,
      seq: world.seq,
      hash: world.hash,
      gameMs: world.game_ms,
      saveVersion: world.save_version,
      updatedAtWallMs: world.updated_at,
      commandRows: commands?.count ?? 0,
      started: started?.value === '1',
    };
  } finally {
    try {
      db?.close();
    } catch {
      // lecture seule : la fermeture ne peut pas corrompre l'état
    }
    created.forEach(removeIfPresent);
  }
}

/** world.sqlite, admin.sqlite et worlds/*.sqlite (ni -wal/-shm, ni .bak-*, ni backups/). */
export function listDatabases(dataDir) {
  const found = [];
  for (const label of ['world', 'admin']) {
    if (existsSync(join(dataDir, `${label}.sqlite`))) {
      found.push({ rel: `${label}.sqlite`, label, kind: label });
    }
  }
  const worldsDir = join(dataDir, 'worlds');
  const names = existsSync(worldsDir) ? readdirSync(worldsDir).sort() : [];
  for (const name of names) {
    if (!name.endsWith('.sqlite') || name.startsWith('.')) continue;
    const slug = basename(name, '.sqlite');
    // Un pseudo « world » ou « admin » ne doit pas écraser la base du même nom.
    const label = slug === 'world' || slug === 'admin' ? `worlds.${slug}` : slug;
    found.push({ rel: `worlds/${name}`, label, kind: 'world' });
  }
  return found;
}

function backupDatabase(dbPath, target, kind) {
  let source;
  try {
    source = new DatabaseSync(dbPath);
    source.exec('PRAGMA busy_timeout = 5000');
    source.prepare('VACUUM INTO ?').run(target);
    return { db: dbPath, backup: target, ...checkDatabase(target, kind) };
  } catch (error) {
    // Ne jamais laisser un fichier corrompu ou vide dans la rétention.
    removeIfPresent(target);
    throw error;
  } finally {
    try {
      source?.close();
    } catch {
      // la base source reste au serveur ; on ne propage pas une erreur de fermeture
    }
  }
}

/** Lecture d'une base peut-être en service : ne supprime jamais de sidecar. */
function inspectLine(path, rel, kind) {
  let db;
  try {
    db = new DatabaseSync(path, { readOnly: true });
    db.exec('PRAGMA busy_timeout = 5000');
    if (kind === 'admin') {
      db.prepare('SELECT COUNT(*) FROM admin_flags').get();
      return `${rel} - - -`;
    }
    const row = db
      .prepare(
        "SELECT save_version AS save, seq, json_extract(state_json, '$.catalogVersion') AS catalog FROM world WHERE id = 1",
      )
      .get();
    if (row === undefined) throw new Error('monde absent');
    return `${rel} ${row.save} ${row.catalog ?? '-'} ${row.seq}`;
  } catch (error) {
    report('error', 'inspect.failed', { path, message: messageOf(error) });
    return `${rel} ERR ERR ERR`;
  } finally {
    db?.close();
  }
}

function argument(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  if (index >= 0 && process.argv[index + 1] !== undefined) return process.argv[index + 1];
  const prefixed = process.argv.find((item) => item.startsWith(`--${name}=`));
  if (prefixed !== undefined) return prefixed.slice(name.length + 3);
  return fallback;
}

function timestamp(wallNowMs) {
  return new Date(wallNowMs)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace('T', '-')
    .replace('.', '-')
    .replace('Z', '');
}

function messageOf(error) {
  return error instanceof Error ? error.message : String(error);
}

function report(level, event, fields) {
  const stream = level === 'error' ? process.stderr : process.stdout;
  stream.write(`${JSON.stringify({ ts: new Date().toISOString(), level, event, ...fields })}\n`);
}

/** Garde les `keep` sauvegardes horodatées les plus récentes de cette base. */
function prune(backupDir, label, keep, target) {
  const tail = /^-\d{8}-\d{6}-\d{3}(?:-\d+)?\.sqlite$/;
  const files = readdirSync(backupDir)
    .filter((name) => name.startsWith(label) && tail.test(name.slice(label.length)))
    .map((name) => ({ path: join(backupDir, name), mtimeMs: statSync(join(backupDir, name)).mtimeMs }))
    .sort((a, b) => b.mtimeMs - a.mtimeMs);
  const removed = files.slice(keep).filter((file) => file.path !== target);
  for (const file of removed) unlinkSync(file.path);
  return removed.length;
}

function main() {
  const multi =
    process.argv.includes('--all') || argument('data') !== undefined;
  const dbPath = resolve(argument('db', process.env.DB_PATH ?? '/data/world.sqlite'));
  const dataDir = multi ? resolve(argument('data', process.env.DATA_DIR ?? '/data')) : dirname(dbPath);
  const databases = multi
    ? listDatabases(dataDir)
    : [{ rel: basename(dbPath), label: 'world', kind: 'world' }];
  if (databases.length === 0 || (!multi && !existsSync(dbPath))) {
    report('error', 'backup.missing_db', { message: `base absente : ${multi ? dataDir : dbPath}` });
    process.exitCode = 1;
    return;
  }

  const suffix = argument('suffix', '');
  if (process.argv.includes('--inspect')) {
    for (const { rel, kind } of databases) {
      process.stdout.write(`${inspectLine(join(dataDir, rel) + suffix, rel, kind)}\n`);
    }
    return;
  }

  const backupDir = resolve(argument('dir', process.env.BACKUP_DIR ?? join(dataDir, 'backups')));
  const keep = Math.max(1, Number(argument('keep', process.env.BACKUP_KEEP ?? '14')) || 14);
  const stamp = argument('stamp', timestamp(Date.now()));
  if (suffix === '') mkdirSync(backupDir, { recursive: true });

  for (const { rel, label, kind } of databases) {
    const path = join(dataDir, rel);
    let target = suffix === '' ? join(backupDir, `${label}-${stamp}.sqlite`) : path + suffix;
    for (let n = 2; suffix === '' && existsSync(target); n += 1) {
      target = join(backupDir, `${label}-${stamp}-${n}.sqlite`);
    }
    // Une copie froide existante n'est jamais écrasée, ni supprimée par l'échec.
    if (existsSync(target)) {
      report('error', 'backup.failed', { db: path, message: `fichier déjà présent : ${target}` });
      process.exitCode = 1;
      continue;
    }
    try {
      const summary = backupDatabase(path, target, kind);
      const removed = suffix === '' ? prune(backupDir, label, keep, target) : 0;
      report('info', 'backup.ok', { ...summary, retention: keep, removed });
    } catch (error) {
      report('error', 'backup.failed', { db: path, message: messageOf(error) });
      process.exitCode = 1;
    }
  }
}

const entry = process.argv[1];
if (
  entry === undefined ||
  entry === '-' ||
  (existsSync(entry) && pathToFileURL(realpathSync(entry)).href === import.meta.url)
) {
  main();
}
