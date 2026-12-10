import { existsSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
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
            appEnv: adminOverrides.production === true ? 'production' : 'development',
            allowWorldDelete: false,
            allowTimeWarp: false,
            devGrant: false,
            allowAdminCommands: false,
            sessionTtlMs: 24 * 3_600_000,
            ...adminOverrides,
          },
        }),
  };
}

/** Retient le corps jusqu'à la fin de `during` : `100 Continue` prouve que la route l'attend. */
function postPaused(url: string, cookie: string, body: unknown, during: () => Promise<void>): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = request(
      url,
      { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie, Expect: '100-continue' } },
      (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      },
    );
    req.on('error', reject);
    req.on('continue', () => void during().then(() => req.end(JSON.stringify(body)), reject));
  });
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
    expect(health['allowWorldDelete']).toBe(false);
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

  it('applique time-scale hors production et l’expose dans health', async () => {
    const { base } = await start();
    await ensureDefaultWorld(base);
    const auth = { Cookie: await adminCookie(base) };
    const response = await call(base, '/api/admin/dev/time-scale', { method: 'POST', auth, body: { scale: 5 } });
    expect(response.status).toBe(200);
    expect(await json(response)).toEqual({ ok: true, scale: 5 });
    const health = await json(await call(base, '/api/admin/health', { auth }));
    expect(health['timeScale']).toBe(5);
    expect(health['allowAdminCommands']).toBe(false);
    const bad = await call(base, '/api/admin/dev/time-scale', { method: 'POST', auth, body: { scale: 1001 } });
    expect(bad.status).toBe(400);
    const gameMs = async (): Promise<number> =>
      ((await json(await call(base, '/api/admin/worlds/jeff', { auth })))['world'] as { gameMs: number }).gameMs;
    const before = await gameMs();
    const advance = await call(base, '/api/admin/dev/advance', { method: 'POST', auth, body: { minutes: 1 } });
    expect(advance.status).toBe(200);
    expect(await gameMs()).toBeGreaterThanOrEqual(before + 60_000);
    const entries = await audit(base, auth.Cookie);
    expect(entries.some((entry) => entry.action === 'timeScale' && entry.result === 'ok')).toBe(true);
  });

  it('refuse time-scale en production sans allowTimeWarp', async () => {
    const { base } = await start({ production: true });
    const auth = { Cookie: await adminCookie(base) };
    const response = await call(base, '/api/admin/dev/time-scale', { method: 'POST', auth, body: { scale: 5 } });
    expect(response.status).toBe(403);
    expect((await json(response))['code']).toBe('FORBIDDEN_IN_PRODUCTION');
    const entries = await audit(base, auth.Cookie);
    expect(entries.some((entry) => entry.action === 'timeScale' && entry.result === 'refused')).toBe(true);
  });

  /** Id de la première planète du joueur (le monde par défaut est démarré au besoin). */
  async function humanPlanetId(base: string, auth: Record<string, string>): Promise<number> {
    const summary = await json(await call(base, '/api/admin/worlds/jeff/summary', { auth }));
    const planets = summary['planets'] as { id: number }[];
    expect(planets.length).toBeGreaterThan(0);
    return planets[0]?.id ?? -1;
  }

  it('exécute une commande joueur depuis l’admin', async () => {
    const { base } = await start();
    await ensureDefaultWorld(base);
    const auth = { Cookie: await adminCookie(base) };
    const planetId = await humanPlanetId(base, auth);
    const seqBefore = ((await json(await call(base, '/api/admin/worlds/jeff', { auth })))['world'] as { seq: number })
      .seq;
    const response = await call(base, '/api/admin/worlds/jeff/command', {
      method: 'POST',
      auth,
      body: { command: { type: 'enqueueBuilding', planetId, buildingId: 'metalMine' } },
    });
    expect(response.status).toBe(200);
    const body = await json(response);
    expect(body['ok']).toBe(true);
    expect(body['seq']).toBeGreaterThan(seqBefore);
    const bad = await call(base, '/api/admin/worlds/jeff/command', {
      method: 'POST',
      auth,
      body: { command: { type: 'nimporte' } },
    });
    expect(bad.status).toBe(400);
    expect((await json(bad))['code']).toBe('BAD_COMMAND');
    const entries = await audit(base, auth.Cookie);
    expect(entries.some((entry) => entry.action === 'adminCommand' && entry.result === 'ok')).toBe(true);
  });

  it('refuse les commandes admin en production sans allowAdminCommands', async () => {
    const { base } = await start({ production: true });
    await ensureDefaultWorld(base);
    const auth = { Cookie: await adminCookie(base) };
    for (const path of ['command', 'command/batch']) {
      const response = await call(base, `/api/admin/worlds/jeff/${path}`, {
        method: 'POST',
        auth,
        body: { command: { type: 'nimporte' }, commands: [] },
      });
      expect(response.status, path).toBe(403);
      expect((await json(response))['code'], path).toBe('FORBIDDEN_IN_PRODUCTION');
    }
    const entries = await audit(base, auth.Cookie);
    expect(entries.some((entry) => entry.action === 'adminCommand' && entry.result === 'refused')).toBe(true);
  });

  it('applique un lot de commandes avec ou sans arrêt sur erreur', async () => {
    const { base } = await start();
    await ensureDefaultWorld(base);
    const auth = { Cookie: await adminCookie(base) };
    const planetId = await humanPlanetId(base, auth);
    const enqueue = { type: 'enqueueBuilding', planetId, buildingId: 'metalMine' };
    const batch = async (stopOnError: boolean): Promise<Record<string, unknown>> => {
      const response = await call(base, '/api/admin/worlds/jeff/command/batch', {
        method: 'POST',
        auth,
        body: { commands: [enqueue, { type: 'nimporte' }, enqueue], stopOnError },
      });
      expect(response.status).toBe(200);
      return json(response);
    };
    const stopped = await batch(true);
    expect((stopped['results'] as unknown[]).length).toBe(2);
    expect(stopped['stoppedAt']).toBe(1);
    const full = await batch(false);
    const results = full['results'] as { ok: boolean; code?: string }[];
    expect(results.length).toBe(3);
    expect(results[1]?.ok).toBe(false);
    expect(results[1]?.code).toBe('BAD_COMMAND');
    expect(full['stoppedAt']).toBeNull();
    const empty = await call(base, '/api/admin/worlds/jeff/command/batch', { method: 'POST', auth, body: { commands: [] } });
    expect(empty.status).toBe(400);
    const entries = await audit(base, auth.Cookie);
    expect(entries.some((entry) => entry.action === 'adminCommandBatch' && entry.result === 'ok')).toBe(true);
  });

  it('inspecte un monde selon `what`', async () => {
    const { base, dataDir } = await start();
    await ensureDefaultWorld(base);
    const auth = { Cookie: await adminCookie(base) };
    const planetId = await humanPlanetId(base, auth);
    const expected: Record<string, string[]> = {
      [`planet&planetId=${planetId}`]: ['planet'],
      galaxy: ['systems'],
      ai_empires: ['empires'],
      reports: ['reports'],
      llm_usage: ['usage24h', 'messages'],
      tuning: ['tuning', 'specs'],
    };
    for (const [what, keys] of Object.entries(expected)) {
      const response = await call(base, `/api/admin/worlds/jeff/inspect?what=${what}`, { auth });
      expect(response.status, what).toBe(200);
      const body = await json(response);
      for (const key of keys) expect(body, `${what}.${key}`).toHaveProperty(key);
    }
    const planet = (await json(await call(base, `/api/admin/worlds/jeff/inspect?what=planet&planetId=${planetId}`, { auth })))[
      'planet'
    ] as Record<string, unknown>;
    for (const key of ['resources', 'buildings', 'buildingsExtra', 'ships', 'defenses', 'buildingQueue', 'economy', 'freeFields']) {
      expect(planet, key).toHaveProperty(key);
    }
    expect((await call(base, '/api/admin/worlds/jeff/inspect?what=bidon', { auth })).status).toBe(400);
    expect((await call(base, '/api/admin/worlds/jeff/inspect?what=planet', { auth })).status).toBe(400);
    expect((await call(base, '/api/admin/worlds/jeff/inspect?what=planet&planetId=999999', { auth })).status).toBe(404);
    const unknown = await call(base, '/api/admin/worlds/inconnu/inspect?what=tuning', { auth });
    expect(unknown.status).toBe(404);
    expect((await json(unknown))['code']).toBe('WORLD_NOT_FOUND');
    expect(existsSync(join(dataDir, 'worlds', 'inconnu.sqlite'))).toBe(false);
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

describe('API admin HTTP — écritures (phase 5)', () => {
  async function setup(overrides: Partial<AdminConfig> = {}): Promise<{
    base: string;
    dataDir: string;
    auth: { Cookie: string };
  }> {
    const started = await start(overrides);
    await ensureDefaultWorld(started.base);
    return { ...started, auth: { Cookie: await adminCookie(started.base) } };
  }

  async function gameMs(base: string, auth: { Cookie: string }): Promise<number> {
    const body = await json(await call(base, '/api/admin/worlds/jeff', { auth }));
    return (body['world'] as { gameMs: number }).gameMs;
  }

  const GIFT = { title: 'Cadeau test', message: 'Merci', payload: { tokens: 5 } };

  it('renvoie appEnv dans /me et /health', async () => {
    const { base, auth } = await setup();
    expect((await json(await call(base, '/api/admin/me', { auth })))['appEnv']).toBe('development');
    expect((await json(await call(base, '/api/admin/health', { auth })))['appEnv']).toBe('development');
  });

  it('crée un événement visible dans GET events puis l’annule', async () => {
    const { base, auth } = await setup();
    const startsAtMs = (await gameMs(base, auth)) + 3_600_000;
    const event = {
      kind: 'globalModifier',
      title: 'Boost métal',
      description: '',
      startsAtMs,
      endsAtMs: startsAtMs + 3_600_000,
      modifierKind: 'metalBoost',
      modifierPct: 25,
      journal: false,
    };
    const created = await call(base, '/api/admin/worlds/jeff/events', { method: 'POST', auth, body: { event } });
    expect(created.status).toBe(200);
    const id = ((await json(created))['event'] as { id: string }).id;
    const list = async (): Promise<string[]> =>
      ((await json(await call(base, '/api/admin/worlds/jeff/events', { auth })))['events'] as { id: string }[]).map(
        (item) => item.id,
      );
    expect(await list()).toContain(id);
    const removed = await call(base, `/api/admin/worlds/jeff/events/${id}`, { method: 'DELETE', auth, body: {} });
    expect(await json(removed)).toEqual({ ok: true, eventId: id, wasActive: false });
    expect(await list()).not.toContain(id);
    const entries = await audit(base, auth.Cookie);
    expect(entries.find((entry) => entry.action === 'createEvent')?.result).toBe('ok');
    expect(entries.find((entry) => entry.action === 'cancelEvent')?.result).toBe('ok');
  });

  it('refuse les payloads invalides', async () => {
    const { base, auth } = await setup();
    const post = (path: string, body: unknown): Promise<Response> =>
      call(base, `/api/admin/worlds/jeff/${path}`, { method: 'POST', auth, body });
    expect((await post('events', {})).status).toBe(400);
    const badDates = await post('events', {
      event: { kind: 'globalModifier', title: 'x', description: '', startsAtMs: 10, endsAtMs: 10, journal: false },
    });
    expect(badDates.status).toBe(400);
    expect((await json(badDates))['message']).toBe('dates invalides');
    expect((await post('gifts', {})).status).toBe(400);
    expect((await post('gifts', { gift: { title: 'Vide', message: '', payload: {} } })).status).toBe(400);
    expect((await post('llm', { enabled: 'oui' })).status).toBe(400);
    const unknown = await call(base, '/api/admin/worlds/jeff/events/evt-999', { method: 'DELETE', auth, body: {} });
    expect(unknown.status).toBe(404);
    expect((await json(unknown))['code']).toBe('NOT_FOUND');
    expect((await post('ai/trigger', { empireId: 1, cycle: 'nimporte' })).status).toBe(400);
  });

  it('envoie des cadeaux distincts et plafonne à 20 non réclamés', async () => {
    const { base, auth } = await setup();
    const send = (): Promise<Response> =>
      call(base, '/api/admin/worlds/jeff/gifts', { method: 'POST', auth, body: { gift: GIFT } });
    const ids: string[] = [];
    for (let index = 0; index < 20; index += 1) {
      const response = await send();
      expect(response.status).toBe(200);
      ids.push(((await json(response))['gift'] as { id: string }).id);
    }
    expect(ids.slice(0, 2)).toEqual(['gift-1', 'gift-2']);
    expect(new Set(ids).size).toBe(20);
    const refused = await send();
    expect(refused.status).toBe(400);
    expect((await json(refused))['message']).toBe('20 cadeaux non réclamés maximum');
    const entries = await audit(base, auth.Cookie, 200);
    expect(entries[0]?.action === 'sendGift' && entries[0].result === 'refused').toBe(true);
    expect(entries.filter((entry) => entry.action === 'sendGift' && entry.result === 'ok')).toHaveLength(20);
  });

  it('audite setWorldLlm, llmDrain, aiTrigger, resetWorld et deleteWorld', async () => {
    const { base, auth } = await setup();
    const post = (path: string, body: unknown): Promise<Response> =>
      call(base, `/api/admin/worlds/jeff/${path}`, { method: 'POST', auth, body });
    expect(await json(await post('llm', { enabled: true }))).toEqual({ ok: true, enabled: true });
    const drain = await post('llm/drain', {});
    expect(drain.status).toBe(501);
    expect((await json(drain))['code']).toBe('NOT_IMPLEMENTED');
    const empires = (await json(await call(base, '/api/admin/worlds/jeff/ai/empires', { auth })))['empires'] as {
      id: number;
      alive: boolean;
    }[];
    const ai = empires.find((empire) => empire.alive && empire.id !== 0);
    expect(ai).toBeDefined();
    for (const cycle of ['strategy', 'ops', 'director']) {
      expect((await post('ai/trigger', { empireId: ai?.id, cycle })).status, cycle).toBe(200);
    }
    expect((await post('ai/trigger', { empireId: 9999, cycle: 'ops' })).status).toBe(404);
    expect((await post('reset', { confirm: 'mauvais' })).status).toBe(400);
    const reset = await post('reset', { confirm: 'jeff' });
    expect(reset.status).toBe(200);
    expect((await json(reset))['backup']).toMatch(/^jeff\.sqlite\.bak-/);
    const enter = await call(base, '/api/player/enter', { method: 'POST', body: { pseudo: 'autre-monde' } });
    expect(enter.status).toBe(200);
    const removed = await call(base, '/api/admin/worlds/autre-monde/delete', {
      method: 'DELETE',
      auth,
      body: { confirm: 'autre-monde' },
    });
    expect(removed.status).toBe(200);
    const entries = await audit(base, auth.Cookie, 200);
    const resultOf = (action: string): string | undefined =>
      entries.find((entry) => entry.action === action)?.result;
    expect(resultOf('setWorldLlm')).toBe('ok');
    expect(resultOf('llmDrain')).toBe('error');
    expect(entries.some((entry) => entry.action === 'aiTrigger' && entry.result === 'ok')).toBe(true);
    expect(resultOf('resetWorld')).toBe('ok');
    expect(resultOf('deleteWorld')).toBe('ok');
  });

  it('supprimer un monde pendant son reset ne recrée aucun fichier', async () => {
    const { base, dataDir } = await start();
    const cookie = await adminCookie(base);
    await call(base, '/api/player/enter', { method: 'POST', body: { pseudo: 'bob' } });
    const status = await postPaused(`${base}/api/admin/worlds/bob/reset`, cookie, { confirm: 'bob' }, async () => {
      const deleted = await call(base, '/api/admin/worlds/bob/delete', {
        method: 'DELETE',
        auth: { Cookie: cookie },
        body: { confirm: 'bob' },
      });
      expect(deleted.status).toBe(200);
    });
    expect(status).toBe(404);
    expect(readdirSync(join(dataDir, 'worlds')).filter((name) => name.startsWith('bob'))).toEqual([]);
  });

  it('bloque reset, delete et ai/trigger en production', async () => {
    const { base, auth } = await setup({
      production: true,
      allowWorldDelete: false,
      allowTimeWarp: false,
      devGrant: false,
    });
    const responses = [
      await call(base, '/api/admin/worlds/jeff/reset', { method: 'POST', auth, body: { confirm: 'jeff' } }),
      await call(base, '/api/admin/worlds/jeff/delete', { method: 'DELETE', auth, body: { confirm: 'jeff' } }),
      await call(base, '/api/admin/worlds/jeff/ai/trigger', {
        method: 'POST',
        auth,
        body: { empireId: 1, cycle: 'ops' },
      }),
    ];
    for (const response of responses) {
      expect(response.status).toBe(403);
      expect((await json(response))['code']).toBe('FORBIDDEN_IN_PRODUCTION');
    }
    const entries = await audit(base, auth.Cookie);
    for (const action of ['resetWorld', 'deleteWorld', 'aiTrigger']) {
      expect(entries.some((entry) => entry.action === action && entry.result === 'refused'), action).toBe(true);
    }
    expect((await json(await call(base, '/api/admin/me', { auth })))['appEnv']).toBe('production');
  });

  it('sert summary et invariants sur le monde par défaut', async () => {
    const { base, auth } = await setup();
    const summary = await call(base, '/api/admin/worlds/jeff/summary', { auth });
    expect(summary.status).toBe(200);
    const body = await json(summary);
    const keys = ['day', 'gameMs', 'started', 'seq', 'hash', 'saveVersion', 'planets', 'fleetsEnVol'];
    for (const key of [...keys, 'attaquesEntrantes', 'retention', 'tuning']) expect(body, key).toHaveProperty(key);
    const invariants = await call(base, '/api/admin/worlds/jeff/invariants', { auth });
    expect(invariants.status).toBe(200);
    expect((await json(invariants))['violations']).toEqual([]);
  });

  it('répond 404 NOT_FOUND sur une route admin inconnue', async () => {
    const { base, auth } = await setup();
    const response = await call(base, '/api/admin/nimportequoi', { auth });
    expect(response.status).toBe(404);
    expect((await json(response))['code']).toBe('NOT_FOUND');
  });

  it('crée admin.sqlite en mode 600', async () => {
    const { dataDir } = await setup();
    expect(statSync(join(dataDir, 'admin.sqlite')).mode & 0o777).toBe(0o600);
  });
});
