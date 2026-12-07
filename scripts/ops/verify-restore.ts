/**
 * Vérifie que des sauvegardes sont restaurables sur une copie isolée.
 *
 *   1. copie (ou décompresse) la sauvegarde dans un répertoire temporaire
 *      (jamais la prod, jamais `world.sqlite` du serveur en cours) ;
 *   2. contrôle intégrité et schéma (checkDatabase de backup.mjs), puis relève
 *      les invariants du monde (readWorld, ici : backup.mjs tourne en prod et
 *      n'a pas besoin de ces champs) ;
 *   3. monde (principal ou secondaire) : démarre le vrai serveur sur cette
 *      copie, comme monde par défaut (port éphémère), horloge figée, et compare
 *      /api/health et /api/world à la sauvegarde : seq, gameMs, started, seed,
 *      humanEmpireId, nombres d'empires, de planètes et de commandes égaux,
 *      saveVersion jamais inférieure. Le hash peut changer, mais seulement pour
 *      une raison connue : « migration » ou « llm-flag » (LLM éteint ici) ;
 *   4. admin : intégrité et tables attendues (admin_session, admin_audit,
 *      admin_flags) ;
 *   5. ferme le serveur et détruit la copie.
 *
 * Usage : pnpm verify:restore -- <chemin-vers-sauvegarde>
 *         pnpm verify:restore -- --all <dossier> [--latest]
 *
 * --all prend les sauvegardes du dossier et de son sous-dossier worlds/
 * (*-HORODATAGE.sqlite[.gz], *.sqlite.bak-*). --latest ne garde que la plus
 * récente de chaque base (utile pour un contrôle périodique).
 *
 * Tout ou rien : les sauvegardes sont traitées une à une, dans l'ordre ; une
 * seule incohérence fait sortir en erreur, après le bilan.
 */
import { copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { gunzipSync } from 'node:zlib';
import type { World } from '@ogame/sim';
import type { StateSnapshot } from '../../apps/server/src/game.ts';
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
  commandRows: number;
  started: boolean;
}
const checkDatabase = checkDatabaseJs as (path: string, kind: 'world' | 'admin') => DatabaseSummary;

/** Pseudo utilisé pour servir la base principale (data/world.sqlite) au démarrage. */
const MAIN_SLUG = 'jeff';
const ADMIN_TABLES = ['admin_session', 'admin_audit', 'admin_flags'];

const BACKUP_NAME = /^(.+?)(?:-\d{8}-\d{6}(?:-\d{3})?(?:-\d+)?\.sqlite(?:\.gz)?|\.sqlite\.bak-\d{8}-\d{6})$/;

function labelOf(backup: string): string {
  return BACKUP_NAME.exec(basename(backup))?.[1] ?? basename(backup).replace(/\.sqlite.*$/, '');
}

/** Type de base et pseudo servi, d'après le nom et le dossier de la sauvegarde. */
function classify(backup: string): { kind: 'world' | 'admin'; slug: string } {
  const folder = basename(dirname(backup));
  const label = labelOf(backup);
  if (label === 'admin' && folder !== 'worlds') return { kind: 'admin', slug: '' };
  // backup.mjs écrit « worlds.<pseudo> » quand le pseudo est « world » ou « admin ».
  if (label.startsWith('worlds.')) return { kind: 'world', slug: label.slice('worlds.'.length) };
  if (folder === 'worlds') return { kind: 'world', slug: label };
  return { kind: 'world', slug: label === 'world' ? MAIN_SLUG : label };
}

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

/** Pour chaque dossier et chaque base, la sauvegarde la plus récente (noms horodatés, triés). */
function latestPerLabel(paths: string[]): string[] {
  const newest = new Map<string, string>();
  for (const path of [...paths].sort()) newest.set(`${dirname(path)}|${labelOf(path)}`, path);
  return [...newest.values()].sort();
}

function report(level: 'info' | 'error', event: string, fields: Record<string, unknown>): void {
  const stream = level === 'error' ? process.stderr : process.stdout;
  stream.write(`${JSON.stringify({ level, event, ...fields })}\n`);
}

function invariants(world: World): Record<string, unknown> {
  return {
    seed: world.seed,
    humanEmpireId: world.humanEmpireId,
    empires: world.empires.length,
    planets: world.planets.length,
  };
}

function directiveCount(world: World): number {
  return world.empires.filter((empire) => empire.llmDirective !== undefined).length;
}

/** Monde sauvegardé et date de sa plus ancienne commande, avant tout démarrage du serveur. */
function readWorld(dbPath: string): { saved: World; oldestCommandMs: number | null } {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const row = db
      .prepare('SELECT state_json, (SELECT MIN(applied_at) FROM command) AS oldest FROM world WHERE id = 1')
      .get() as { state_json: string; oldest: number | null };
    return { saved: JSON.parse(row.state_json) as World, oldestCommandMs: row.oldest };
  } finally {
    db.close();
  }
}

/** Démarre le vrai serveur sur la copie, compare sa vue à la sauvegarde et rend les champs du rapport. */
async function checkServer(
  dbPath: string,
  dataDir: string,
  slug: string,
  expected: DatabaseSummary,
): Promise<Record<string, unknown>> {
  const { saved, oldestCommandMs } = readWorld(dbPath);
  // Le serveur purge au démarrage les commandes de plus de 7 jours : figer l'horloge à la
  // plus ancienne n'en retire aucune. Une horloge en retard ne fait pas avancer le jeu.
  const frozenMs = Math.min(expected.updatedAtWallMs, oldestCommandMs ?? expected.updatedAtWallMs);
  let fields: Record<string, unknown>;
  const server = createGameServer({
    port: 0,
    host: '127.0.0.1',
    dataDir,
    dbPath,
    defaultPlayerPseudo: slug,
    password: 'restore-check-only',
    openAccess: true,
    timeScale: 1,
    allowedOrigins: ['http://127.0.0.1'],
    secureCookie: false,
    now: () => frozenMs,
  });
  try {
    const base = `http://127.0.0.1:${await server.listen()}`;
    const health = (await (await fetch(`${base}/api/health`)).json()) as Record<string, unknown>;
    // Le monde par défaut est celui de la copie. /api/world exige un cookie de joueur.
    const entered = await fetch(`${base}/api/player/enter`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pseudo: slug }),
    });
    const cookie = entered.headers.get('set-cookie')?.split(';')[0] ?? '';
    const response = await fetch(`${base}/api/world`, { headers: { Cookie: cookie } });
    if (!response.ok) throw new Error(`/api/world : HTTP ${response.status}`);
    const view = (await response.json()) as StateSnapshot;
    const { started, seq, hash, gameMs, saveVersion } = view;
    const worlds = health['worlds'] as { defaultPseudo?: string } | undefined;
    const before = invariants(saved);
    const after = invariants(view.world);
    const matches =
      health['ok'] === true &&
      worlds?.defaultPseudo === slug &&
      [health['seq'], seq].every((value) => value === expected.seq) &&
      [health['gameMs'], gameMs].every((value) => value === expected.gameMs) &&
      health['hash'] === hash &&
      started === expected.started &&
      saveVersion >= expected.saveVersion &&
      Object.keys(before).every((key) => before[key] === after[key]);
    if (!matches) {
      throw new Error(
        `Monde restauré incohérent : ${JSON.stringify({ started, seq, hash, gameMs, saveVersion, ...after, health, expected: { ...expected, ...before } })}`,
      );
    }
    const migrated = saveVersion !== expected.saveVersion;
    const llmBefore = saved.ai?.llm;
    const llmAfter = view.world.ai.llm;
    const llmChanged =
      llmBefore !== undefined && (llmAfter !== llmBefore || directiveCount(view.world) < directiveCount(saved));
    const hashReason: string[] = [];
    if (hash !== expected.hash) {
      if (migrated) hashReason.push('migration');
      if (llmChanged) hashReason.push('llm-flag');
      if (hashReason.length === 0) {
        throw new Error(`hash modifié sans raison connue : ${expected.hash} → ${hash}`);
      }
    }
    fields = {
      seq,
      gameMs,
      started,
      ...after,
      commandRows: expected.commandRows,
      saveVersionBackup: expected.saveVersion,
      saveVersionServed: saveVersion,
      migrated,
      hashBefore: expected.hash,
      hashAfter: hash,
      hashReason,
      llmBefore: llmBefore ?? null,
      llmAfter: llmAfter ?? null,
    };
  } finally {
    await server.close().catch(() => undefined);
  }
  const { commandRows } = checkDatabase(dbPath, 'world');
  if (commandRows !== expected.commandRows) {
    throw new Error(`nombre de commandes modifié : ${expected.commandRows} → ${commandRows}`);
  }
  return fields;
}

async function verifyBackup(backup: string): Promise<void> {
  const liveDb = resolve(process.env['PROD_DB'] ?? '/opt/apps/ogame-solo/data/world.sqlite');
  if (backup === liveDb || basename(backup) === 'world.sqlite') {
    throw new Error('Refus : fournir une sauvegarde, jamais la base de production en écriture.');
  }
  const { kind, slug } = classify(backup);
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
    const fields =
      kind === 'world'
        ? await checkServer(restored, workDir, slug, summary)
        : { tables: ADMIN_TABLES };
    report('info', 'restore.ok', {
      backup,
      slug: kind === 'world' ? slug : undefined,
      integrity: 'ok',
      serverBoot: kind === 'world',
      sizeBytes: summary.sizeBytes,
      ...fields,
    });
  } finally {
    rmSync(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
}

const args = process.argv.slice(2);
const all = args.includes('--all');
const latest = args.includes('--latest');
const input = args.find((item) => !item.startsWith('--'));
if (input === undefined || !existsSync(input)) {
  process.stderr.write(
    (input === undefined ? '' : `Sauvegarde absente : ${resolve(input)}\n`) +
      'Usage : pnpm verify:restore -- <sauvegarde.sqlite[.gz]>\n' +
      '        pnpm verify:restore -- --all <dossier> [--latest]\n',
  );
  process.exit(1);
}

let backups = [resolve(input)];
if (all) {
  const listed = listBackups(resolve(input));
  backups = latest ? latestPerLabel(listed) : listed;
}
if (backups.length === 0) {
  process.stderr.write(`Aucune sauvegarde dans ${resolve(input)}\n`);
  process.exit(1);
}

let ok = 0;
let failed = 0;
for (const backup of backups) {
  try {
    await verifyBackup(backup);
    ok += 1;
  } catch (error) {
    failed += 1;
    report('error', 'restore.failed', { backup, message: error instanceof Error ? error.message : String(error) });
  }
}
report(failed === 0 ? 'info' : 'error', 'restore.summary', { ok, failed, total: backups.length });
if (failed > 0) process.exitCode = 1;
