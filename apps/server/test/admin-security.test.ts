import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { AdminConfig, ServerConfig } from '../src/config.ts';
import { createGameServer, type GameServer } from '../src/server.ts';

const ADMIN_PASSWORD = 'secu-admin-password-xyz';
const TOKEN = 'secu-token-0123456789abcdef';
const ORIGIN = 'http://127.0.0.1:5173';

const dirs: string[] = [];
const servers: GameServer[] = [];

function config(options: { admin?: Partial<AdminConfig> | null; secureCookie?: boolean; dataDir?: string } = {}): ServerConfig {
  const dir = options.dataDir ?? mkdtempSync(join(tmpdir(), 'ogame-admin-secu-'));
  if (options.dataDir === undefined) dirs.push(dir);
  return {
    port: 0,
    host: '127.0.0.1',
    dataDir: dir,
    dbPath: join(dir, 'world.sqlite'),
    password: 'test-password',
    timeScale: 1,
    allowedOrigins: [ORIGIN],
    secureCookie: options.secureCookie ?? false,
    ...(options.admin === null
      ? {}
      : {
          admin: {
            enabled: true,
            password: ADMIN_PASSWORD,
            apiToken: TOKEN,
            production: false,
            appEnv: 'development',
            allowWorldDelete: false,
            allowTimeWarp: false,
            devGrant: true,
            allowAdminCommands: false,
            sessionTtlMs: 24 * 3_600_000,
            ...options.admin,
          },
        }),
  };
}

afterEach(async () => {
  for (const server of servers.splice(0)) await server.close().catch(() => undefined);
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

async function startWith(cfg: ServerConfig): Promise<string> {
  const server = createGameServer(cfg);
  servers.push(server);
  return `http://127.0.0.1:${await server.listen()}`;
}

const start = (options: Parameters<typeof config>[0] = {}): Promise<string> => startWith(config(options));

function login(base: string, password = ADMIN_PASSWORD): Promise<Response> {
  return fetch(`${base}/api/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
}

async function cookieOf(base: string): Promise<string> {
  const response = await login(base);
  expect(response.status).toBe(200);
  return (response.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
}

function call(
  base: string,
  path: string,
  options: { method?: string; headers?: Record<string, string>; body?: unknown } = {},
): Promise<Response> {
  return fetch(`${base}${path}`, {
    method: options.method ?? 'GET',
    headers: { ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }), ...options.headers },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
  });
}

describe('Durcissement admin', () => {
  it('pose un cookie HttpOnly, SameSite=Strict, Path=/ et Secure seulement si configuré', async () => {
    for (const secure of [false, true]) {
      const base = await start({ secureCookie: secure });
      const setCookie = (await login(base)).headers.get('set-cookie') ?? '';
      for (const flag of ['HttpOnly', 'SameSite=Strict', 'Path=/']) expect(setCookie, flag).toContain(flag);
      expect(setCookie.includes('Secure'), `secure=${secure}`).toBe(secure);
    }
  });

  it('envoie no-store et noindex sur chaque réponse admin, 401 et 404 comprises', async () => {
    const base = await start();
    const cookie = await cookieOf(base);
    const cases: [string, Record<string, string>, number][] = [
      ['/api/admin/health', { Cookie: cookie }, 200],
      ['/api/admin/worlds', { Cookie: cookie }, 200],
      ['/api/admin/me', { Cookie: cookie }, 200],
      ['/api/admin/audit', { Cookie: cookie }, 200],
      ['/api/admin/health', {}, 401],
      ['/api/admin/inexistant', { Cookie: cookie }, 404],
    ];
    for (const [path, headers, status] of cases) {
      const response = await call(base, path, { headers });
      expect(response.status, path).toBe(status);
      expect(response.headers.get('cache-control'), path).toBe('no-store');
      expect(response.headers.get('x-robots-tag'), path).toBe('noindex');
    }
  });

  it('ne laisse aucun secret dans l’audit ni dans les réponses', async () => {
    const base = await start();
    expect((await login(base, 'mauvais-mot-de-passe')).status).toBe(401);
    const loginResponse = await login(base);
    const setCookie = loginResponse.headers.get('set-cookie') ?? '';
    const cookie = setCookie.split(';')[0] ?? '';
    const sessionToken = cookie.split('=')[1] ?? '';
    expect(sessionToken.length).toBeGreaterThan(20);
    const auth = { Cookie: cookie };
    const tuning = await call(base, '/api/admin/worlds/jeff/tuning', {
      method: 'POST',
      headers: { 'X-Admin-Token': TOKEN },
      body: { patch: { economyPct: 120 } },
    });
    expect(tuning.status).toBe(200);
    const grant = await call(base, '/api/admin/worlds/jeff/grant', { method: 'POST', headers: auth, body: { tokens: 1 } });
    expect(grant.status).toBe(200);
    const auditBody = await (await call(base, '/api/admin/audit?limit=50', { headers: auth })).text();
    for (const action of ['adminLogin', 'updateTuning', 'grant']) expect(auditBody).toContain(action);
    const bodies = [auditBody];
    for (const path of ['/api/admin/me', '/api/admin/health', '/api/admin/sessions']) {
      const response = await call(base, path, { headers: auth });
      expect(response.status, path).toBe(200);
      bodies.push(JSON.stringify(await response.json()));
    }
    const sessionHash = createHash('sha256').update(sessionToken).digest('hex');
    for (const body of bodies) {
      expect(body).not.toContain(ADMIN_PASSWORD);
      expect(body).not.toContain('mauvais-mot-de-passe');
      expect(body).not.toContain(TOKEN);
      expect(body).not.toContain(sessionToken);
      expect(body).not.toContain(sessionHash);
    }
  });

  it('protège les écritures contre le CSRF et accepte le jeton sans cookie', async () => {
    const base = await start();
    const path = `${base}/api/admin/worlds/jeff/tuning`;
    const body = JSON.stringify({ patch: { economyPct: 110 } });
    const textPlain = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain', 'X-Admin-Token': TOKEN },
      body,
    });
    expect(textPlain.status).toBe(415);
    const foreign = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example', 'X-Admin-Token': TOKEN },
      body,
    });
    expect(foreign.status).toBe(403);
    const mcp = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Admin-Token': TOKEN },
      body,
    });
    expect(mcp.status).toBe(200);
  });

  it('refuse toute traversée de chemin sur les sauvegardes', async () => {
    const base = await start();
    const auth = { Cookie: await cookieOf(base) };
    // Sauvegarde d'un monde puis suppression de ce monde : le fichier reste sur disque mais n'est plus listé.
    expect((await call(base, '/api/player/enter', { method: 'POST', body: { pseudo: 'autre-monde' } })).status).toBe(200);
    const backup = await call(base, '/api/admin/worlds/autre-monde/backup', { method: 'POST', headers: auth, body: {} });
    const orphan = ((await backup.json()) as { file: string }).file;
    expect(
      (await call(base, '/api/admin/worlds/autre-monde/delete', { method: 'DELETE', headers: auth, body: { confirm: 'autre-monde' } }))
        .status,
    ).toBe(200);
    for (const file of ['..%2F..%2Fetc%2Fpasswd', '%2Fetc%2Fpasswd', 'jeff.sqlite.bak-..', encodeURIComponent(orphan)]) {
      const response = await call(base, `/api/admin/backups/${file}`, { headers: auth });
      expect(response.status, file).toBe(404);
      expect(await response.text(), file).not.toContain('root:x:');
    }
  });

  it('applique le rate limit avant la vérification du mot de passe', async () => {
    const base = await start();
    for (let i = 0; i < 5; i += 1) expect((await login(base, 'mauvais')).status).toBe(401);
    const limited = await login(base);
    expect(limited.status).toBe(429);
    expect(limited.headers.get('set-cookie')).toBeNull();
    expect(Number(limited.headers.get('retry-after'))).toBeGreaterThanOrEqual(1);
  });

  it('répond 404 sans ADMIN_ENABLED et ne crée pas admin.sqlite', async () => {
    const cfg = config({ admin: null });
    const base = await startWith(cfg);
    for (const [path, method] of [
      ['/api/admin/health', 'GET'],
      ['/api/admin/me', 'GET'],
      ['/api/admin/audit', 'GET'],
      ['/api/admin/login', 'POST'],
    ] as const) {
      const response = await call(base, path, { method, ...(method === 'POST' ? { body: { password: ADMIN_PASSWORD } } : {}) });
      expect(response.status, path).toBe(404);
    }
    expect(existsSync(join(cfg.dataDir, 'admin.sqlite'))).toBe(false);
  });

  it('conserve sessions et audit après redémarrage sur le même DATA_DIR', async () => {
    const cfg = config();
    const first = createGameServer(cfg);
    const base1 = `http://127.0.0.1:${await first.listen()}`;
    const cookie = await cookieOf(base1);
    const write = await call(base1, '/api/admin/worlds/jeff/tuning', {
      method: 'POST',
      headers: { Cookie: cookie },
      body: { patch: { economyPct: 130 } },
    });
    expect(write.status).toBe(200);
    await first.close();
    const base2 = await startWith(cfg);
    expect((await call(base2, '/api/admin/me', { headers: { Cookie: cookie } })).status).toBe(200);
    const entries = ((await (await call(base2, '/api/admin/audit', { headers: { Cookie: cookie } })).json()) as {
      entries: { action: string; result: string }[];
    }).entries;
    expect(entries.some((entry) => entry.action === 'updateTuning' && entry.result === 'ok')).toBe(true);
  });

  it('refuse la suppression du monde par défaut, qui reste joignable', async () => {
    const base = await start();
    const auth = { Cookie: await cookieOf(base) };
    const refused = await call(base, '/api/admin/worlds/jeff/delete', { method: 'DELETE', headers: auth, body: { confirm: 'jeff' } });
    expect(refused.status).toBe(403);
    expect((await call(base, '/api/admin/worlds/jeff', { headers: auth })).status).toBe(200);
    expect((await fetch(`${base}/api/health`)).status).toBe(200);
  });
});
