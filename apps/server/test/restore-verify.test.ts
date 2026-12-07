// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { hashWorld, type World } from '@ogame/sim';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AdminStore } from '../src/admin/store.ts';
import { GameService } from '../src/game.ts';

const REPO = fileURLToPath(new URL('../../..', import.meta.url));
const TIMEOUT = 180_000;
const NOW = 1_700_000_000_000;
const HOUR = 3_600_000;
const STAMP = '20260101-000000';
const SECONDARIES = ['alice', 'bob', 'carol', 'dave'];

type Line = Record<string, unknown>;

let root: string;

/** Sur une copie de sauvegarde, jamais sur la source. */
function withDb(path: string, action: (db: DatabaseSync) => void): void {
  const db = new DatabaseSync(path);
  try {
    action(db);
  } finally {
    db.close();
  }
}

/** Réécrit l'état et le hash, comme l'aurait fait le serveur qui a produit la sauvegarde. */
function rewriteWorld(path: string, saveVersion: number, mutate: (world: World) => void): void {
  withDb(path, (db) => {
    const row = db.prepare('SELECT state_json FROM world WHERE id = 1').get() as { state_json: string };
    const world = JSON.parse(row.state_json) as World;
    mutate(world);
    db.prepare('UPDATE world SET state_json = ?, hash = ?, save_version = ? WHERE id = 1').run(
      JSON.stringify(world),
      hashWorld(world),
      saveVersion,
    );
  });
}

/** Copie neuve du lot de sauvegardes. */
function batch(name: string): { dir: string; file: (label: string) => string } {
  const dir = join(root, name);
  cpSync(join(root, 'backups'), dir, { recursive: true });
  return { dir, file: (label) => join(dir, `${label}-${STAMP}.sqlite`) };
}

function verify(args: string[]): { status: number | null; out: string; ok: Line[]; failed: Line[]; summary?: Line } {
  const result = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/ops/verify-restore.ts', ...args], {
    cwd: REPO,
    encoding: 'utf8',
    timeout: TIMEOUT,
  });
  const out = result.stdout + result.stderr;
  const lines = out
    .split('\n')
    .filter((line) => line.startsWith('{'))
    .map((line) => JSON.parse(line) as Line);
  return {
    status: result.status,
    out,
    ok: lines.filter((line) => line['event'] === 'restore.ok'),
    failed: lines.filter((line) => line['event'] === 'restore.failed'),
    summary: lines.find((line) => line['event'] === 'restore.summary'),
  };
}

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'ogame-restore-verify-'));
  const data = join(root, 'data');
  [join(data, 'world.sqlite'), ...SECONDARIES.map((slug) => join(data, 'worlds', `${slug}.sqlite`))].forEach(
    (dbPath, index) => {
      const service = new GameService({ dbPath, timeScale: 1, now: () => NOW });
      // Le dernier reste un monde d'attente (started = false).
      if (index < SECONDARIES.length) service.newGame({ seed: 100 + index, empireId: index % 2 });
      service.advanceGameMs((index + 1) * HOUR);
      service.saveNow();
      service.close();
    },
  );
  // Commande de plus de 7 jours : la purge au démarrage ne doit pas fausser le décompte.
  withDb(join(data, 'world.sqlite'), (db) => {
    const insert = db.prepare(
      "INSERT INTO command (id, seq, applied_at, game_ms, payload_json, result_json) VALUES (?, 1, ?, 0, '{}', '{}')",
    );
    insert.run('ancienne', NOW - 8 * 24 * HOUR);
    insert.run('recente', NOW);
  });
  new AdminStore(join(data, 'admin.sqlite')).close();
  const backup = spawnSync(
    process.execPath,
    ['scripts/ops/backup.mjs', '--all', '--data', data, '--dir', join(root, 'backups'), '--stamp', STAMP],
    { cwd: REPO, encoding: 'utf8', timeout: TIMEOUT },
  );
  expect(backup.status, backup.stdout + backup.stderr).toBe(0);
}, TIMEOUT);

afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));

describe('verify-restore : invariants', () => {
  it('cas nominal : 5 mondes et admin', () => {
    const { status, out, ok, failed, summary } = verify(['--all', batch('nominal').dir]);
    expect(status, out).toBe(0);
    expect(failed).toEqual([]);
    expect(summary).toMatchObject({ ok: 6, failed: 0, total: 6 });
    ['jeff', ...SECONDARIES].forEach((slug, index) => {
      const played = index < SECONDARIES.length;
      const line = ok.find((item) => item['slug'] === slug);
      expect(line, slug).toMatchObject({
        seq: played ? 1 : 0,
        gameMs: (index + 1) * HOUR,
        started: played,
        seed: played ? 100 + index : 42,
        humanEmpireId: played ? index % 2 : 0,
        commandRows: index === 0 ? 2 : 0,
        saveVersionBackup: 19,
        saveVersionServed: 19,
        migrated: false,
        hashReason: [],
      });
      expect(line?.['empires']).toBeGreaterThan(0);
      expect(line?.['planets']).toBeGreaterThan(0);
      expect(line?.['hashAfter']).toBe(line?.['hashBefore']);
    });
    const admin = ok.find((item) => basename(String(item['backup'])).startsWith('admin-'));
    expect(admin).toMatchObject({ integrity: 'ok', serverBoot: false });
  }, TIMEOUT);

  it('v18 → v19 : hash modifié par la migration', () => {
    const { file } = batch('v18');
    rewriteWorld(file('bob'), 18, (world) => {
      Object.assign(world, { saveVersion: 18 });
      // Introduit en v19 : absent d'une vraie sauvegarde v18.
      world.queue = world.queue.filter((event) => event.kind !== 'eliminationCheck');
    });
    const { status, out, ok } = verify([file('bob')]);
    expect(status, out).toBe(0);
    expect(ok).toHaveLength(1);
    expect(ok[0]).toMatchObject({
      slug: 'bob',
      saveVersionBackup: 18,
      saveVersionServed: 19,
      migrated: true,
      hashReason: ['migration'],
    });
    expect(ok[0]?.['hashAfter']).not.toBe(ok[0]?.['hashBefore']);
  }, TIMEOUT);

  it('ai.llm=true : hash modifié par l’extinction du LLM', () => {
    const { file } = batch('llm');
    rewriteWorld(file('carol'), 19, (world) => {
      world.ai.llm = true;
      const empire = world.empires[1];
      if (empire === undefined) throw new Error('empire absent');
      empire.llmDirective = {
        key: 'test:military',
        optionId: 'military',
        goal: 'military',
        at: world.nowMs,
        expiresAt: world.nowMs + HOUR,
        source: 'llm',
      };
    });
    const { status, out, ok } = verify([file('carol')]);
    expect(status, out).toBe(0);
    expect(ok).toHaveLength(1);
    expect(ok[0]).toMatchObject({
      slug: 'carol',
      migrated: false,
      hashReason: ['llm-flag'],
      llmBefore: true,
      llmAfter: false,
    });
    expect(ok[0]?.['hashAfter']).not.toBe(ok[0]?.['hashBefore']);
  }, TIMEOUT);

  it('gameMs ou hash altéré : ces mondes échouent, le lot sort en code 1', () => {
    const { dir, file } = batch('altere');
    // `seq` n'est stocké que dans cette colonne : seul gameMs est recoupable avec state_json.
    withDb(file('alice'), (db) => db.exec('UPDATE world SET game_ms = game_ms + 1 WHERE id = 1'));
    withDb(file('dave'), (db) => db.exec("UPDATE world SET hash = '0000000000000000' WHERE id = 1"));
    const { status, out, ok, failed, summary } = verify(['--all', dir]);
    expect(status, out).toBe(1);
    expect(ok.map((line) => line['slug']).sort()).toEqual(['bob', 'carol', 'jeff', undefined]);
    expect(failed.map((line) => line['backup'])).toEqual([file('alice'), file('dave')]);
    expect(failed[0]?.['message']).toContain('Monde restauré incohérent');
    expect(failed[1]?.['message']).toContain('hash modifié sans raison connue');
    expect(summary).toMatchObject({ ok: 4, failed: 2, total: 6 });
  }, TIMEOUT);
});
