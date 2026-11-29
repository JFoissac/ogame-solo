import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createGameServer, type GameServer } from '../src/server.ts';

const dirs: string[] = [];
const servers: GameServer[] = [];

function config(): Parameters<typeof createGameServer>[0] {
  const dir = mkdtempSync(join(tmpdir(), 'ogame-http-test-'));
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

async function start(): Promise<{ server: GameServer; base: string; cookie: string }> {
  const server = createGameServer(config());
  servers.push(server);
  const port = await server.listen();
  const base = `http://127.0.0.1:${port}`;
  const login = await fetch(`${base}/api/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: 'test-password' }),
  });
  expect(login.status).toBe(200);
  const cookie = login.headers.get('set-cookie')?.split(';')[0] ?? '';
  return { server, base, cookie };
}

describe('protocole HTTP', () => {
  it('sert health sans auth et refuse le monde sans cookie', async () => {
    const { base } = await start();
    const health = await fetch(`${base}/api/health`);
    expect(health.status).toBe(200);
    const body = (await health.json()) as { ok: boolean; seq: number; hash: string };
    expect(body.ok).toBe(true);
    expect(body.seq).toBe(0);
    expect(body.hash.length).toBeGreaterThan(8);
    expect((await fetch(`${base}/api/world`)).status).toBe(401);
  });

  it('applique une commande, renvoie le doublon sans rejouer et refuse le JSON invalide', async () => {
    const { base, cookie } = await start();
    const commandId = '33333333-3333-4333-8333-333333333333';
    const payload = {
      commandId,
      command: { type: 'enqueueBuilding', planetId: 1, buildingId: 'metalMine' },
    };
    const first = await fetch(`${base}/api/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify(payload),
    });
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ ok: true, seq: 1 });
    const duplicate = await fetch(`${base}/api/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify(payload),
    });
    expect(await duplicate.json()).toEqual({ ok: true, seq: 1 });

    const malformed = await fetch(`${base}/api/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: '{',
    });
    expect(malformed.status).toBe(400);
    expect((await malformed.json()) as { code: string }).toMatchObject({ code: 'JSON_INVALID' });
  });

  it('refuse une commande trop grosse et une commande inconnue', async () => {
    const { base, cookie } = await start();
    const tooLarge = await fetch(`${base}/api/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ commandId: '44444444-4444-4444-8444-444444444444', command: { type: 'x'.repeat(40_000) } }),
    });
    expect(tooLarge.status).toBe(413);
    const unknown = await fetch(`${base}/api/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ commandId: '55555555-5555-4555-8555-555555555555', command: { type: 'nope' } }),
    });
    expect(unknown.status).toBe(400);
    expect((await unknown.json()) as { code: string }).toMatchObject({ code: 'BAD_COMMAND' });
  });

  it('refuse le mauvais mot de passe et invalide le cookie au logout', async () => {
    const { base, cookie } = await start();
    const bad = await fetch(`${base}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'wrong' }),
    });
    expect(bad.status).toBe(401);
    expect((await bad.json()) as { message: string }).toMatchObject({
      message: 'Identifiants invalides.',
    });
    const logout = await fetch(`${base}/api/logout`, { method: 'POST', headers: { Cookie: cookie } });
    expect(logout.status).toBe(200);
    expect((await fetch(`${base}/api/world`, { headers: { Cookie: cookie } })).status).toBe(401);
  });
});
