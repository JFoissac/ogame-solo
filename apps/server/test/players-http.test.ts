import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { GameService } from '../src/game.ts';
import { createGameServer, type GameServer } from '../src/server.ts';

const WALL = 1_700_000_000_000;
const dirs: string[] = [];
const servers: GameServer[] = [];

function setup(): { dir: string; dbPath: string; config: Parameters<typeof createGameServer>[0] } {
  const dir = mkdtempSync(join(tmpdir(), 'ogame-players-test-'));
  dirs.push(dir);
  const dbPath = join(dir, 'world.sqlite');
  return {
    dir,
    dbPath,
    config: {
      port: 0,
      host: '127.0.0.1',
      dataDir: dir,
      dbPath,
      password: 'test-password',
      timeScale: 1,
      allowedOrigins: ['http://127.0.0.1:5173'],
      secureCookie: false,
      defaultPlayerPseudo: 'jeff',
      maxOpenWorlds: 12,
      now: () => WALL,
    },
  };
}

afterEach(async () => {
  for (const server of servers.splice(0)) await server.close().catch(() => undefined);
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

async function start(config: Parameters<typeof createGameServer>[0]): Promise<{ server: GameServer; base: string }> {
  const server = createGameServer(config);
  servers.push(server);
  return { server, base: `http://127.0.0.1:${await server.listen()}` };
}

async function enter(
  base: string,
  pseudo: string,
): Promise<{ cookie: string; body: Record<string, unknown> }> {
  const response = await fetch(`${base}/api/player/enter`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pseudo }),
  });
  const body = (await response.json()) as Record<string, unknown>;
  return {
    cookie: response.headers.get('set-cookie')?.split(';')[0] ?? '',
    body,
  };
}

describe('HTTP multi-pseudos', () => {
  it('ne crée aucun monde pour un cookie inconnu, en HTTP comme en WebSocket', async () => {
    const { dir, config } = setup();
    const { base } = await start(config);
    const Cookie = 'ogame_player=fantome';

    for (const path of ['/api/world', '/api/export', '/api/account/export']) {
      const response = await fetch(`${base}${path}`, { headers: { Cookie } });
      expect(response.status).toBe(401);
      expect(await response.json()).toMatchObject({ code: 'PLAYER_REQUIRED' });
    }
    const seen = await fetch(`${base}/api/changelog/seen`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie },
      body: JSON.stringify({ version: '2026-01-01' }),
    });
    expect(seen.status).toBe(401);
    const status = await new Promise<number | undefined>((resolve, reject) => {
      const socket = new WebSocket(`${base.replace('http', 'ws')}/ws`, {
        headers: { Cookie, Origin: 'http://127.0.0.1:5173' },
      });
      socket.on('unexpected-response', (request, response) => {
        resolve(response.statusCode);
        request.destroy();
      });
      socket.on('open', () => reject(new Error('socket acceptée')));
      socket.on('error', () => undefined);
    });
    expect(status).toBe(401);
    expect(existsSync(join(dir, 'worlds', 'fantome.sqlite'))).toBe(false);
  });

  it('ne recrée pas un monde supprimé sous une socket ouverte', async () => {
    const { dir, config } = setup();
    const { server, base } = await start(config);
    const alice = await enter(base, 'alice');
    const socket = new WebSocket(`${base.replace('http', 'ws')}/ws`, {
      headers: { Cookie: alice.cookie, Origin: 'http://127.0.0.1:5173' },
    });
    await new Promise((resolve) => socket.once('message', resolve));
    const closed = new Promise((resolve) => socket.once('close', resolve));
    server.manager.remove('alice');
    await closed;
    expect(existsSync(join(dir, 'worlds', 'alice.sqlite'))).toBe(false);
  });

  it('ne publie aucun pseudo sur /api/health', async () => {
    const { config } = setup();
    const { base } = await start(config);
    await enter(base, 'alice');
    const response = await fetch(`${base}/api/health`);
    expect(response.status).toBe(200);
    const text = await response.text();
    expect(text).not.toContain('alice');
    expect(text).not.toContain('jeff');
    const body = JSON.parse(text) as { ok: boolean; worlds: Record<string, unknown> };
    expect(body.ok).toBe(true);
    expect(Object.keys(body.worlds).sort()).toEqual(['maxOpen', 'open', 'timeScale']);
  });

  it('isole la progression de deux pseudos et exige un pseudo', async () => {
    const { config } = setup();
    const { base } = await start(config);

    const anonymous = await fetch(`${base}/api/world`);
    expect(anonymous.status).toBe(401);
    expect(await anonymous.json()).toMatchObject({ code: 'PLAYER_REQUIRED' });

    const alice = await enter(base, 'Alice');
    expect(alice.body).toMatchObject({ ok: true, pseudo: 'alice', existing: false });
    expect(alice.cookie).toContain('ogame_player=alice');
    const aliceWorld = alice.body['world'] as { seed: number; humanEmpireId: number };
    expect(alice.body['started']).toBe(true);
    expect(aliceWorld.seed).toBe(42);

    const command = await fetch(`${base}/api/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: alice.cookie },
      body: JSON.stringify({
        commandId: crypto.randomUUID(),
        command: { type: 'enqueueBuilding', planetId: 1, buildingId: 'metalMine' },
      }),
    });
    expect(command.status).toBe(200);

    const bob = await enter(base, 'bob');
    expect(bob.body).toMatchObject({ ok: true, pseudo: 'bob', existing: false });
    const bobWorld = (await (
      await fetch(`${base}/api/world`, { headers: { Cookie: bob.cookie } })
    ).json()) as {
      world: { humanEmpireId: number; planets: { ownerId: number; buildingQueue: unknown[] }[] };
    };
    expect(
      bobWorld.world.planets.find((planet) => planet.ownerId === bobWorld.world.humanEmpireId)
        ?.buildingQueue,
    ).toHaveLength(0);

    const aliceAgain = (await (
      await fetch(`${base}/api/world`, { headers: { Cookie: alice.cookie } })
    ).json()) as {
      world: { humanEmpireId: number; planets: { ownerId: number; buildingQueue: unknown[] }[] };
    };
    expect(
      aliceAgain.world.planets.find((planet) => planet.ownerId === aliceAgain.world.humanEmpireId)
        ?.buildingQueue,
    ).toHaveLength(1);

    const me = (await (
      await fetch(`${base}/api/player/me`, { headers: { Cookie: alice.cookie } })
    ).json()) as { pseudo: string; isDefault: boolean };
    expect(me).toMatchObject({ pseudo: 'alice', isDefault: false });

    const invalid = await fetch(`${base}/api/player/enter`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pseudo: '../admin' }),
    });
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({ code: 'PSEUDO_INVALID' });

    const logout = await fetch(`${base}/api/player/logout`, {
      method: 'POST',
      headers: { Cookie: alice.cookie },
    });
    expect(logout.status).toBe(200);
    expect(logout.headers.get('set-cookie')).toContain('Max-Age=0');
  });

  it('ouvre world.sqlite pour le pseudo par défaut sans créer de copie', async () => {
    const { dir, dbPath, config } = setup();
    const legacy = new GameService({ dbPath, seed: 42, humanEmpireId: 0, now: () => WALL });
    legacy.newGame({ seed: 7, empireId: 1 }, WALL);
    legacy.close();

    const { base, server } = await start(config);
    const jeff = await enter(base, 'jeff');
    expect(jeff.body).toMatchObject({ ok: true, pseudo: 'jeff', existing: true, isDefault: true });
    const world = jeff.body['world'] as { seed: number; humanEmpireId: number };
    expect(world.seed).toBe(7);
    expect(world.humanEmpireId).toBe(1);
    expect(server.manager.pathFor('jeff')).toBe(dbPath);
    expect(server.manager.has('jeff')).toBe(true);
    expect(server.manager.has('alice')).toBe(false);
    expect(existsSync(join(dir, 'worlds', 'jeff.sqlite'))).toBe(false);
  });

  it('ignore un cookie malformé sans 500 et ne renvoie plus defaultPseudo', async () => {
    const { config } = setup();
    const { base } = await start(config);
    const response = await fetch(`${base}/api/player/me`, {
      headers: { Cookie: 'ogame_player=%' },
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body).toMatchObject({ pseudo: null, isDefault: false });
    expect('defaultPseudo' in body).toBe(false);

    const entered = await enter(base, 'Alice');
    expect('defaultPseudo' in entered.body).toBe(false);
    expect(entered.body['pseudo']).toBe('alice');
  });

  it('répond 400 à un chemin statique mal encodé', async () => {
    const { config } = setup();
    const { base } = await start(config);
    const response = await fetch(`${base}/%`);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: 'BAD_PATH' });
  });

  it('limite les entrées de pseudo à 6 par minute et par IP', async () => {
    const { config } = setup();
    const { base } = await start(config);
    for (let index = 0; index < 6; index += 1) {
      const response = await fetch(`${base}/api/player/enter`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pseudo: `joueur-${index}` }),
      });
      expect(response.status).toBe(200);
    }
    const limited = await fetch(`${base}/api/player/enter`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pseudo: 'joueur-7' }),
    });
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).not.toBeNull();
    expect(await limited.json()).toMatchObject({ code: 'RATE_LIMIT' });
  });

  it('refuse une nouvelle base au-delà de MAX_WORLDS sans bloquer les existants', async () => {
    const { config } = setup();
    const { base } = await start({ ...config, maxWorlds: 2 });
    const existing = await enter(base, 'jeff');
    expect(existing.body).toMatchObject({ ok: true, pseudo: 'jeff' });
    // jeff occupe déjà une base : monde-a est la 2e, monde-b la 3e → refusée.
    const first = await enter(base, 'monde-a');
    expect(first.body['ok']).toBe(true);
    const refused = await fetch(`${base}/api/player/enter`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pseudo: 'monde-b' }),
    });
    expect(refused.status).toBe(503);
    expect(await refused.json()).toMatchObject({ code: 'WORLDS_FULL' });
    const again = await enter(base, 'monde-a');
    expect(again.body).toMatchObject({ ok: true, pseudo: 'monde-a' });
  });

  it('mémorise la version de changelog lue par le compte', async () => {
    const { config } = setup();
    const { base } = await start(config);
    const entered = await enter(base, 'lecteur');
    expect(entered.body['changelogSeen']).toBeNull();
    const cookie = entered.cookie;

    const noCookie = await fetch(`${base}/api/changelog/seen`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ version: '2026-12-03' }),
    });
    expect(noCookie.status).toBe(401);
    expect(await noCookie.json()).toMatchObject({ code: 'PLAYER_REQUIRED' });

    const invalid = await fetch(`${base}/api/changelog/seen`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ version: 'pas-une-version' }),
    });
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({ code: 'VERSION_INVALID' });

    const saved = await fetch(`${base}/api/changelog/seen`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ version: '2026-12-03' }),
    });
    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({ ok: true });

    const again = await enter(base, 'lecteur');
    expect(again.body['changelogSeen']).toBe('2026-12-03');
  });
});
