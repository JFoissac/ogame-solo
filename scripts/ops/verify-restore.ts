/**
 * Vérifie que des sauvegardes sont restaurables sur une copie isolée.
 *
 *   1. copie (ou décompresse) la sauvegarde dans un répertoire temporaire
 *      (jamais la prod, jamais `world.sqlite` du serveur en cours) ;
 *   2. contrôle intégrité et schéma (backup.mjs) et relève seq/hash/gameMs ;
 *   3. monde par défaut : démarre le vrai serveur sur cette copie (port
 *      éphémère, donc sans conflit), horloge figée à l'instant de sauvegarde,
 *      et compare `/api/world` et `/api/health` ;
 *   4. ferme le serveur et détruit la copie.
 *
 * Usage : pnpm verify:restore -- <chemin-vers-sauvegarde>
 *         pnpm verify:restore -- --all <dossier>
 *
 * --all prend toutes les sauvegardes du dossier et de son sous-dossier worlds/
 * (*-HORODATAGE.sqlite[.gz], *.sqlite.bak-*). Admin et mondes secondaires :
 * intégrité et schéma seulement.
 */
import { copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { createGameServer } from '../../apps/server/src/server.ts';
// @ts-expect-error module JS sans types, autonome pour tourner dans le conteneur
import { checkDatabase as checkDatabaseJs } from './backup.mjs';

interface DatabaseSummary {
  sizeBytes: number;
  seq: number;
  hash: string;
  gameMs: number;
  saveVersion: number;
  updatedAtWallMs: number;
  started: boolean;
}
const checkDatabase = checkDatabaseJs as (path: string, kind: 'world' | 'admin') => DatabaseSummary;

const BACKUP_NAME = /^(.+?)(?:-\d{8}-\d{6}(?:-\d{3})?(?:-\d+)?\.sqlite(?:\.gz)?|\.sqlite\.bak-\d{8}-\d{6})$/;

function listBackups(dir: string): string[] {
  return [dir, join(dir, 'worlds')]
    .filter((folder) => existsSync(folder))
    .flatMap((folder) =>
      readdirSync(folder)
        .filter((name) => BACKUP_NAME.test(name))
        .sort()
        .map((name) => join(folder, name)),
    );
}

async function checkServer(dbPath: string, dataDir: string, expected: DatabaseSummary): Promise<void> {
  const server = createGameServer({
    port: 0,
    host: '127.0.0.1',
    dataDir,
    dbPath,
    password: 'restore-check-only',
    openAccess: true,
    timeScale: 1,
    allowedOrigins: ['http://127.0.0.1'],
    secureCookie: false,
    now: () => expected.updatedAtWallMs,
  });
  try {
    const base = `http://127.0.0.1:${await server.listen()}`;
    const health = (await (await fetch(`${base}/api/health`)).json()) as Record<string, unknown>;
    // Depuis les multi-pseudos, /api/world répond 401 sans cookie de joueur.
    const { defaultPseudo } = health['worlds'] as { defaultPseudo: string };
    const entered = await fetch(`${base}/api/player/enter`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pseudo: defaultPseudo }),
    });
    const cookie = entered.headers.get('set-cookie')?.split(';')[0] ?? '';
    const world = (await (await fetch(`${base}/api/world`, { headers: { Cookie: cookie } })).json()) as Record<
      string,
      unknown
    >;
    const matches =
      health['ok'] === true &&
      [health, world].every(
        (view) =>
          view['seq'] === expected.seq &&
          view['hash'] === expected.hash &&
          view['gameMs'] === expected.gameMs,
      ) &&
      world['started'] === expected.started &&
      world['saveVersion'] === expected.saveVersion;
    if (!matches) {
      const { started, seq, hash, gameMs, saveVersion } = world;
      throw new Error(
        `Monde restauré incohérent : ${JSON.stringify({ started, seq, hash, gameMs, saveVersion, health, expected })}`,
      );
    }
  } finally {
    await server.close().catch(() => undefined);
  }
}

async function verifyBackup(backup: string, all: boolean): Promise<void> {
  const liveDb = resolve(process.env['PROD_DB'] ?? '/opt/apps/ogame-solo/data/world.sqlite');
  if (backup === liveDb || basename(backup) === 'world.sqlite') {
    throw new Error('Refus : fournir une sauvegarde, jamais la base de production en écriture.');
  }
  const label = basename(dirname(backup)) === 'worlds' ? '' : BACKUP_NAME.exec(basename(backup))?.[1];
  const kind = label === 'admin' ? 'admin' : 'world';
  // Un fichier seul reste traité comme un monde complet (usage historique).
  const bootServer = kind === 'world' && (!all || label === 'world');

  const workDir = mkdtempSync(join(tmpdir(), 'ogame-restore-'));
  try {
    const restored = join(workDir, 'world.sqlite');
    if (backup.endsWith('.gz')) {
      writeFileSync(restored, gunzipSync(readFileSync(backup)));
    } else {
      // Une sauvegarde brute en WAL peut avoir des sidecars non checkpointés :
      // les copier évite de valider un état tronqué.
      for (const suffix of ['', '-wal', '-shm']) {
        if (existsSync(backup + suffix)) copyFileSync(backup + suffix, restored + suffix);
      }
    }
    const summary = checkDatabase(restored, kind);
    if (bootServer) await checkServer(restored, workDir, summary);
    process.stdout.write(
      `${JSON.stringify({ level: 'info', event: 'restore.ok', backup, integrity: 'ok', serverBoot: bootServer, ...summary })}\n`,
    );
  } finally {
    rmSync(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
}

const all = process.argv.includes('--all');
const input = process.argv.slice(2).find((item) => !item.startsWith('--'));
if (input === undefined || !existsSync(input)) {
  process.stderr.write(
    (input === undefined ? '' : `Sauvegarde absente : ${resolve(input)}\n`) +
      'Usage : pnpm verify:restore -- <sauvegarde.sqlite[.gz]>\n' +
      '        pnpm verify:restore -- --all <dossier>\n',
  );
  process.exit(1);
}

const backups = all ? listBackups(resolve(input)) : [resolve(input)];
if (backups.length === 0) {
  process.stderr.write(`Aucune sauvegarde dans ${resolve(input)}\n`);
  process.exitCode = 1;
}
for (const backup of backups) {
  try {
    await verifyBackup(backup, all);
  } catch (error) {
    process.stderr.write(
      `${JSON.stringify({ level: 'error', event: 'restore.failed', backup, message: error instanceof Error ? error.message : String(error) })}\n`,
    );
    process.exitCode = 1;
  }
}
