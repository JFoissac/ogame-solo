import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GameService } from '../src/game.ts';

const REPO = fileURLToPath(new URL('../../..', import.meta.url)).replace(/\/$/, '');
const TIMEOUT = 120_000;
const REFUSAL = 'déploiement automatique refusé';
// PATH limité à ces commandes : ni docker, ni rsync (deploy.sh s'arrête donc là).
const TOOLS = [
  'basename', 'bash', 'cat', 'chmod', 'date', 'dirname', 'grep', 'head', 'mkdir', 'mv', 'sed', 'stat', 'tail', 'tee',
  'timeout',
];

let target: string;
let world: string;
let bob: string;

function createWorld(dbPath: string): void {
  new GameService({ dbPath, seed: 42, humanEmpireId: 0, timeScale: 1, now: () => 1_700_000_000_000 }).close();
}

function makeOutdated(dbPath: string): void {
  const db = new DatabaseSync(dbPath);
  try {
    expect(db.prepare('UPDATE world SET save_version = 18 WHERE id = 1').run().changes).toBe(1);
  } finally {
    db.close();
  }
}

function run(command: string, args: string[], env: Record<string, string> = {}): { status: number | null; out: string } {
  const result = spawnSync(join(target, 'bin/bash'), [command, ...args], {
    env: { PATH: join(target, 'bin'), TARGET: target, SOURCE: REPO, ...env },
    encoding: 'utf8',
    timeout: TIMEOUT,
  });
  return { status: result.status, out: result.stdout + result.stderr };
}

const deploy = (args: string[], env?: Record<string, string>): ReturnType<typeof run> =>
  run(join(REPO, 'scripts/ops/deploy.sh'), args, env);

function autoDeploy(): ReturnType<typeof run> {
  writeFileSync(join(target, 'docker-compose.yml'), '');
  return deploy([], { AUTO_DEPLOY: '1' });
}

beforeEach(() => {
  target = mkdtempSync(join(tmpdir(), 'ogame-ops-guard-'));
  mkdirSync(join(target, 'bin'));
  for (const tool of TOOLS) {
    const path = ['/usr/bin', '/bin'].map((dir) => join(dir, tool)).find((file) => existsSync(file));
    if (path === undefined) throw new Error(`commande absente : ${tool}`);
    symlinkSync(path, join(target, 'bin', tool));
  }
  symlinkSync(process.execPath, join(target, 'bin/node'));
  mkdirSync(join(target, 'data/worlds'), { recursive: true });
  world = join(target, 'data/world.sqlite');
  bob = join(target, 'data/worlds/bob.sqlite');
  createWorld(world);
  createWorld(bob);
});
afterEach(() => rmSync(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));

describe('garde-fou de version de deploy.sh', () => {
  it('docker est hors du PATH de test', () => {
    expect(run('-c', ['command -v docker']).status).not.toBe(0);
  });

  it('tout conforme : code 0 sans avertissement', () => {
    const { status, out } = deploy(['--check-versions']);
    expect(status, out).toBe(0);
    expect(out).not.toContain('migrera');
  }, TIMEOUT);

  it('monde secondaire divergent : code 0 et avertissement', () => {
    makeOutdated(bob);
    const { status, out } = deploy(['--check-versions']);
    expect(status, out).toBe(0);
    expect(out).toContain('avertissement : monde bob migrera à son ouverture');
  }, TIMEOUT);

  it('monde par défaut divergent : code 1', () => {
    makeOutdated(world);
    const { status, out } = deploy(['--check-versions']);
    expect(status, out).toBe(1);
    expect(out).toContain('version divergente : world.sqlite');
  }, TIMEOUT);

  it('monde secondaire illisible : code 1', () => {
    writeFileSync(bob, 'pas une base SQLite');
    const { status, out } = deploy(['--check-versions']);
    expect(status, out).toBe(1);
    expect(out).toContain('version divergente : worlds/bob.sqlite a saveVersion=ERR');
  }, TIMEOUT);

  it('AUTO_DEPLOY : un secondaire divergent ne bloque pas', () => {
    makeOutdated(bob);
    const { out } = autoDeploy();
    expect(out).not.toContain(REFUSAL);
    // Preuve que le garde-fou a été franchi, et pas qu'on a échoué avant lui.
    expect(out).toContain('monde bob migrera');
    expect(out).toContain('rsync absent');
  }, TIMEOUT);

  it('AUTO_DEPLOY : le monde par défaut divergent est refusé', () => {
    makeOutdated(world);
    const { status, out } = autoDeploy();
    expect(status, out).toBe(1);
    expect(out).toContain(REFUSAL);
    expect(out).not.toContain('rsync absent');
  }, TIMEOUT);
});

describe('sauvegarde multi-bases unique', () => {
  const read = (path: string): string => readFileSync(join(REPO, 'scripts/ops', path), 'utf8');

  it('aucun chemin ne revient à une sauvegarde mono-base', () => {
    const script = read('backup.sh');
    const service = read('systemd/ogame-backup.service');
    expect(script).toMatch(/^exec .*backup-sqlite\.sh"/m);
    expect(service.match(/^ExecStart=.*$/gm)).toEqual(['ExecStart=/opt/apps/ogame-solo/scripts/backup-sqlite.sh']);
    for (const text of [script, service]) {
      expect(text).not.toContain('--db');
      expect(text).not.toContain('world.sqlite');
    }
    const install = read('install-units.sh');
    expect(install).toContain('scripts/backup-sqlite.sh"');
    expect(install).not.toContain('ops/backup.sh');
  });
});
