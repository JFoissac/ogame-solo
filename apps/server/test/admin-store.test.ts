// @vitest-environment node
import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { AdminStore } from '../src/admin/store.ts';
import { loadConfig } from '../src/config.ts';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const mode = (file: string): number => statSync(file).mode & 0o777;

describe('AdminStore — permissions', () => {
  it('force le mode 600 sur admin.sqlite et ses annexes', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ogame-admin-store-'));
    dirs.push(dir);
    const path = join(dir, 'admin.sqlite');
    const store = new AdminStore(path);
    expect(mode(path)).toBe(0o600);
    store.sessionPut('hash', Date.now() + 60_000);
    for (const file of [path, `${path}-wal`, `${path}-shm`].filter((item) => existsSync(item))) {
      expect(mode(file) & 0o077, file).toBe(0);
    }
    if (existsSync(`${path}-wal`)) expect(mode(`${path}-wal`)).toBe(0o600);
    store.close();
  });
});

describe('Configuration admin — APP_ENV', () => {
  const base = { GAME_PASSWORD: 'jeu', ADMIN_ENABLED: '1', ADMIN_PASSWORD: 'admin' };

  it('vaut development par défaut hors production', () => {
    expect(loadConfig(base).admin?.appEnv).toBe('development');
  });

  it('refuse une valeur inconnue', () => {
    expect(() => loadConfig({ ...base, APP_ENV: 'bidon' })).toThrow('APP_ENV doit valoir');
  });

  it('APP_ENV=staging avec NODE_ENV=production garde la garde production', () => {
    const cfg = loadConfig({ ...base, NODE_ENV: 'production', APP_ENV: ' Staging ' });
    expect(cfg.admin?.appEnv).toBe('staging');
    expect(cfg.admin?.production).toBe(true);
  });
});
