import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { redact } from '../src/admin/audit.ts';
import type { AdminConfig, ServerConfig } from '../src/config.ts';
import { createGameServer, type GameServer } from '../src/server.ts';

const ADMIN_PASSWORD = 'admin-test-password';
const TOKEN = 'token-test-abcdef';

const dirs: string[] = [];
const servers: GameServer[] = [];

const GET_ROUTES = [
  '/api/admin/health',
  '/api/admin/worlds',
  '/api/admin/worlds/jeff',
  '/api/admin/worlds/jeff/commands',
  '/api/admin/worlds/jeff/llm',
  '/api/admin/worlds/jeff/ai/empires',
  '/api/admin/worlds/jeff/tuning',
  '/api/admin/worlds/jeff/events',
  '/api/admin/worlds/jeff/gifts',
  '/api/admin/worlds/jeff/backups',
  '/api/admin/sessions',
  '/api/admin/audit',
  '/api/admin/me',
];

function config(adminOverrides: Partial<AdminConfig> | null = {}): ServerConfig {
  const dir = mkdtempSync(join(tmpdir(), 'ogame-admin-test-'));
  dirs.push(dir);
  return {
    port: 0,
    host: '127.0.0.1',
    dataDir: dir,
    dbPath: join(dir, 'world.sqlite'),
    password: 'test-password',
    timeScale: 1,
    allowedOrigins: ['http://127.0.0.1:5173'],
    secureCookie: false,
    ...(adminOverrides === null
      ? {}
      : {
          admin: {
            enabled: true,
            password: ADMIN_PASSWORD,
            apiToken: TOKEN,
            production: false,
            allowTimeWarp: false,
            devGrant: false,
            sessionTtlMs: 24 * 3_600_000,
            ...adminOverrides,
          },
        }),
  };
}

afterEach(async () => {
  for (const server of servers.splice(0)) {
    await server.close().catch(() => undefined);
  }
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

interface Started {
  base: string;
  dataDir: string;
}

async function start(adminOverrides: Partial<AdminConfig> | null = {}): Promise<Started> {
  const cfg = config(adminOverrides);
  const server = createGameServer(cfg);
  servers.push(server);
  const port = await server.listen();
  return { base: `http://127.0.0.1:${port}`, dataDir: cfg.dataDir };
}

async function login(base: string, password = ADMIN_PASSWORD): Promise<Response> {
  return fetch(`${base}/api/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
}

async function adminCookie(base: string): Promise<string> {
  const response = await login(base);
  expect(response.status).toBe(200);
  const setCookie = response.headers.get('set-cookie') ?? '';
  expect(setCookie).toContain('ogame_admin');
  return setCookie.split(';')[0] ?? '';
}

async function call(
  base: string,
  path: string,
  options: { method?: string; auth?: Record<string, string>; body?: unknown } = {},
): Promise<Response> {
  return fetch(`${base}${path}`, {
    method: options.method ?? 'GET',
    headers: {
      ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...options.auth,
    },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
  });
}

async function json(response: Response): Promise<Record<string, unknown>> {
  return (await response.json()) as Record<string, unknown>;
}

interface AuditEntry {
  actor: string;
  action: string;
  world: string | null;
  result: string;
  ipHash: string | null;
  payload: unknown;
}

async function audit(base: string, cookie: string, limit = 50): Promise<AuditEntry[]> {
  const response = await call(base, `/api/admin/audit?limit=${limit}`, { auth: { Cookie: cookie } });
  expect(response.status).toBe(200);
  return (await json(response))['entries'] as AuditEntry[];
}

/** Ouvre le monde par défaut sur disque (créé au premier accès). */
async function ensureDefaultWorld(base: string): Promise<void> {
  expect((await fetch(`${base}/api/health`)).status).toBe(200);
}

describe('API admin HTTP', () => {
  it('répond 401 ADMIN_REQUIRED partout sans session', async () => {
    const { base } = await start();
    for (const path of [...GET_ROUTES, '/api/admin']) {
      const response = await call(base, path);
      expect(response.status, path).toBe(401);
      expect((await json(response))['code'], path).toBe('ADMIN_REQUIRED');
    }
  });

  it('répond 200 sur toutes les routes avec le cookie admin', async () => {
    const { base } = await start();
    await ensureDefaultWorld(base);
    const cookie = await adminCookie(base);
    for (const path of GET_ROUTES) {
      const response = await call(base, path, { auth: { Cookie: cookie } });
      expect(response.status, path).toBe(200);
    }
    const health = await json(await call(base, '/api/admin/health', { auth: { Cookie: cookie } }));
    expect(health['production']).toBe(false);
    expect(health['allowTimeWarp']).toBe(false);
    expect(health).not.toHaveProperty('timeWarpAutorisé');
    const worlds = (await json(await call(base, '/api/admin/worlds', { auth: { Cookie: cookie } })))[
      'worlds'
    ] as { mtimeMs: number }[];
    for (const world of worlds) expect(Number.isInteger(world.mtimeMs)).toBe(true);
  });

  it('refuse un mauvais mot de passe et l’audite', async () => {
    const { base } = await start();
    const response = await login(base, 'mauvais');
    expect(response.status).toBe(401);
    expect((await json(response))['code']).toBe('ADMIN_REQUIRED');
    const entries = await audit(base, await adminCookie(base));
    expect(entries.some((entry) => entry.action === 'adminLogin' && entry.result === 'refused')).toBe(true);
  });

  it('limite les tentatives de connexion', async () => {
    const { base } = await start();
    for (let i = 0; i < 5; i += 1) expect((await login(base, 'mauvais')).status).toBe(401);
    const limited = await login(base, 'mauvais');
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBeTruthy();
    expect((await json(limited))['code']).toBe('RATE_LIMIT');
  });

  it('répond 404 quand l’admin est désactivé', async () => {
    const { base } = await start(null);
    for (const [path, method] of [
      ['/api/admin/health', 'GET'],
      ['/api/admin/login', 'POST'],
      ['/api/admin/worlds', 'GET'],
    ] as const) {
      const response = await call(base, path, { method, ...(method === 'POST' ? { body: {} } : {}) });
      expect(response.status, path).toBe(404);
      expect((await json(response))['code']).toBe('NOT_FOUND');
    }
    expect((await fetch(`${base}/api/health`)).status).toBe(200);
  });

  it('ne crée aucun fichier pour un monde inconnu', async () => {
    const { base, dataDir } = await start();
    const cookie = await adminCookie(base);
    const response = await call(base, '/api/admin/worlds/pseudo-inconnu', { auth: { Cookie: cookie } });
    expect(response.status).toBe(404);
    expect((await json(response))['code']).toBe('WORLD_NOT_FOUND');
    expect(existsSync(join(dataDir, 'worlds', 'pseudo-inconnu.sqlite'))).toBe(false);
  });

  it('accepte le jeton d’API et l’audite comme acteur token', async () => {
    const { base } = await start();
    await ensureDefaultWorld(base);
    const token = { 'X-Admin-Token': TOKEN };
    expect((await call(base, '/api/admin/health', { auth: token })).status).toBe(200);
    expect((await call(base, '/api/admin/health', { auth: { 'X-Admin-Token': 'faux' } })).status).toBe(401);
    const write = await call(base, '/api/admin/worlds/jeff/tuning', {
      method: 'POST',
      auth: token,
      body: { patch: { economyPct: 150 } },
    });
    expect(write.status).toBe(200);
    const entries = await audit(base, await adminCookie(base));
    expect(entries.find((entry) => entry.action === 'updateTuning')?.actor).toBe('token');
  });

  it('audite une écriture sans fuite de secret', async () => {
    const { base } = await start();
    await ensureDefaultWorld(base);
    const cookie = await adminCookie(base);
    const response = await call(base, '/api/admin/worlds/jeff/tuning', {
      method: 'POST',
      auth: { Cookie: cookie },
      body: { patch: { economyPct: 250 } },
    });
    expect(response.status).toBe(200);
    expect((await json(response))['after']).toMatchObject({ economyPct: 250 });
    const entries = await audit(base, cookie, 5);
    const entry = entries.find((item) => item.action === 'updateTuning');
    expect(entry).toMatchObject({ world: 'jeff', result: 'ok' });
    expect(entry?.ipHash).toBeTruthy();
    for (const item of entries) {
      const payload = JSON.stringify(item.payload);
      expect(payload).not.toContain(ADMIN_PASSWORD);
      expect(payload).not.toContain(TOKEN);
    }
    expect(
      redact({ password: 'a', apiToken: 'b', authorization: 'c', secret: 'd', nested: { password: 'e' }, ok: 1 }),
    ).toEqual({ password: '***', apiToken: '***', authorization: '***', secret: '***', nested: { password: '***' }, ok: 1 });
  });

  it('pose noindex et no-store sur les réponses admin', async () => {
    const { base } = await start();
    const response = await call(base, '/api/admin/health');
    expect(response.headers.get('x-robots-tag')).toBe('noindex');
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('crée, liste et sert les sauvegardes sans traversée de chemin', async () => {
    const { base } = await start();
    await ensureDefaultWorld(base);
    const auth = { Cookie: await adminCookie(base) };
    const backup = await call(base, '/api/admin/worlds/jeff/backup', { method: 'POST', auth, body: {} });
    expect(backup.status).toBe(200);
    const file = (await json(backup))['file'] as string;
    const list = (await json(await call(base, '/api/admin/worlds/jeff/backups', { auth })))['backups'] as {
      name: string;
      mtimeMs: number;
    }[];
    expect(list.map((item) => item.name)).toContain(file);
    for (const item of list) expect(Number.isInteger(item.mtimeMs)).toBe(true);
    const download = await call(base, `/api/admin/backups/${encodeURIComponent(file)}`, { auth });
    expect(download.status).toBe(200);
    expect(download.headers.get('content-disposition')).toContain(file);
    expect(Number(download.headers.get('content-length'))).toBeGreaterThan(0);
    await download.arrayBuffer();
    for (const path of ['..%2Fworld.sqlite', '%2Fetc%2Fpasswd', 'inexistant.bak-1']) {
      expect((await call(base, `/api/admin/backups/${path}`, { auth })).status, path).toBe(404);
    }
  });

  it('supprime un monde confirmé mais jamais le monde par défaut', async () => {
    const { base, dataDir } = await start();
    await ensureDefaultWorld(base);
    const enter = await call(base, '/api/player/enter', { method: 'POST', body: { pseudo: 'autre-monde' } });
    expect(enter.status).toBe(200);
    const file = join(dataDir, 'worlds', 'autre-monde.sqlite');
    expect(existsSync(file)).toBe(true);
    const auth = { Cookie: await adminCookie(base) };
    const remove = (slug: string, confirm: string): Promise<Response> =>
      call(base, `/api/admin/worlds/${slug}/delete`, { method: 'DELETE', auth, body: { confirm } });
    expect((await remove('autre-monde', 'autre-monde')).status).toBe(200);
    expect(existsSync(file)).toBe(false);
    const forbidden = await remove('jeff', 'jeff');
    expect(forbidden.status).toBe(403);
    expect((await json(forbidden))['code']).toBe('FORBIDDEN');
    expect((await remove('jeff', 'mauvais')).status).toBe(400);
  });

  it('bloque le time warp et le grant en production', async () => {
    const { base } = await start({ production: true, allowTimeWarp: false, devGrant: false });
    await ensureDefaultWorld(base);
    const auth = { Cookie: await adminCookie(base) };
    const advance = await call(base, '/api/admin/dev/advance', { method: 'POST', auth, body: { minutes: 60 } });
    expect(advance.status).toBe(403);
    expect((await json(advance))['code']).toBe('FORBIDDEN_IN_PRODUCTION');
    const grant = await call(base, '/api/admin/worlds/jeff/grant', { method: 'POST', auth, body: { tokens: 1 } });
    expect(grant.status).toBe(403);
    expect((await json(grant))['code']).toBe('FORBIDDEN_IN_PRODUCTION');
    const entries = await audit(base, auth.Cookie);
    for (const action of ['devAdvance', 'grant']) {
      expect(entries.some((entry) => entry.action === action && entry.result === 'refused'), action).toBe(true);
    }
  });

  it('autorise le time warp quand allowTimeWarp est actif', async () => {
    const { base } = await start({ production: true, allowTimeWarp: true });
    await ensureDefaultWorld(base);
    const auth = { Cookie: await adminCookie(base) };
    const gameMs = async (): Promise<number> =>
      ((await json(await call(base, '/api/admin/worlds/jeff', { auth })))['world'] as { gameMs: number }).gameMs;
    const before = await gameMs();
    const advance = await call(base, '/api/admin/dev/advance', {
      method: 'POST',
      auth,
      body: { minutes: 60, slug: 'jeff' },
    });
    expect(advance.status).toBe(200);
    expect(await gameMs()).toBeGreaterThanOrEqual(before + 60 * 60_000);
  });

  it('répond 501 sur time-scale hors production', async () => {
    const { base } = await start();
    const auth = { Cookie: await adminCookie(base) };
    const response = await call(base, '/api/admin/dev/time-scale', { method: 'POST', auth, body: { scale: 10 } });
    expect(response.status).toBe(501);
    expect((await json(response))['code']).toBe('NOT_IMPLEMENTED');
  });

  it('vérifie l’admin avant le joueur et n’ouvre aucun monde', async () => {
    const { base, dataDir } = await start();
    const response = await call(base, '/api/admin/worlds/jeff/tuning');
    expect(response.status).toBe(401);
    const body = await json(response);
    expect(body['code']).toBe('ADMIN_REQUIRED');
    expect(body['code']).not.toBe('PLAYER_REQUIRED');
    // jeff est ouvert au démarrage ; on vérifie qu'un pseudo neuf ne crée rien sans session.
    const fresh = await call(base, '/api/admin/worlds/neuf/tuning');
    expect((await json(fresh))['code']).toBe('ADMIN_REQUIRED');
    expect(existsSync(join(dataDir, 'worlds', 'neuf.sqlite'))).toBe(false);
  });

  it('GET /api/admin/me renouvelle le cookie admin avec le même jeton', async () => {
    const { base } = await start();
    const cookie = await adminCookie(base);
    const response = await fetch(`${base}/api/admin/me`, { headers: { Cookie: cookie } });
    expect(response.status).toBe(200);
    const renewed = response.headers.get('set-cookie') ?? '';
    expect(renewed.split(';')[0]).toBe(cookie.split(';')[0]);
    expect(renewed).toContain('Max-Age=86400');
    const viaToken = await fetch(`${base}/api/admin/me`, { headers: { 'X-Admin-Token': TOKEN } });
    expect(viaToken.headers.get('set-cookie')).toBeNull();
  });
});

describe('Console admin statique', () => {
  async function withStatic(run: (base: string) => Promise<void>): Promise<void> {
    const staticDir = mkdtempSync(join(tmpdir(), 'ogame-admin-static-'));
    dirs.push(staticDir);
    writeFileSync(join(staticDir, 'index.html'), '<!doctype html><title>Héritage Stellaire</title><div id="root"></div>');
    writeFileSync(
      join(staticDir, 'admin.html'),
      '<!doctype html><title>Administration — Héritage Stellaire</title><div id="root"></div>',
    );
    const previous = process.env['STATIC_DIR'];
    process.env['STATIC_DIR'] = staticDir;
    try {
      const { base } = await start();
      await run(base);
    } finally {
      if (previous === undefined) delete process.env['STATIC_DIR'];
      else process.env['STATIC_DIR'] = previous;
    }
  }

  it('GET /admin et /admin/ servent admin.html en no-store et noindex', async () => {
    await withStatic(async (base) => {
      for (const path of ['/admin', '/admin/']) {
        const response = await fetch(`${base}${path}`);
        expect(response.status).toBe(200);
        expect(response.headers.get('content-type')).toContain('text/html');
        expect(response.headers.get('x-robots-tag')).toBe('noindex');
        expect(response.headers.get('cache-control')).toBe('no-store');
        expect(await response.text()).toContain('id="root"');
      }
      const head = await fetch(`${base}/admin`, { method: 'HEAD' });
      expect(head.status).toBe(200);
      expect(await head.text()).toBe('');
    });
  });

  it('GET /admin/xyz sert le HTML admin, une ressource manquante sous /admin reste 404', async () => {
    await withStatic(async (base) => {
      const page = await fetch(`${base}/admin/xyz`);
      expect(page.status).toBe(200);
      expect(await page.text()).toContain('Administration — Héritage Stellaire');
      const missing = await fetch(`${base}/admin/x.js`);
      expect(missing.status).toBe(404);
    });
  });

  it('GET / ne sert pas le HTML admin', async () => {
    await withStatic(async (base) => {
      const response = await fetch(`${base}/`);
      expect(response.status).toBe(200);
      const body = await response.text();
      expect(body).not.toContain('Administration — Héritage Stellaire');
      expect(response.headers.get('x-robots-tag')).toBeNull();
    });
  });
});
