import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createGameServer, type GameServer } from '../src/server.ts';

const dirs: string[] = [];
const servers: GameServer[] = [];

function serverConfig(dir: string): Parameters<typeof createGameServer>[0] {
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

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'ogame-replay-test-'));
  dirs.push(dir);
  return dir;
}

async function start(dir: string): Promise<{ server: GameServer; base: string; cookie: string }> {
  const server = createGameServer(serverConfig(dir));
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

afterEach(async () => {
  for (const server of servers.splice(0)) {
    await server.close().catch(() => undefined);
  }
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

describe('replay à la demande et sessions persistantes', () => {
  it('sort les journaux de rejeu du snapshot et les sert par combat', async () => {
    const { server, base, cookie } = await start(tempDir());
    const world = server.service.getWorld();
    const planetId = world.planets[0]?.id ?? 0;
    world.combats.push({
      id: 9_001,
      at: world.nowMs,
      seed: 1,
      attackerId: 0,
      defenderId: 1,
      planetId,
      winner: 'attacker',
      rounds: 1,
      replayLog: { schemaVersion: 1, events: [] },
    } as never);

    const snapshot = await fetch(`${base}/api/world`, { headers: { Cookie: cookie } });
    expect(snapshot.status).toBe(200);
    const body = (await snapshot.json()) as {
      world: { combats: { id: number; replayLog?: unknown }[] };
    };
    const shipped = body.world.combats.find((combat) => combat.id === 9_001);
    expect(shipped).toBeDefined();
    expect(shipped?.replayLog).toBeUndefined();

    const replay = await fetch(`${base}/api/combats/9001/replay`, { headers: { Cookie: cookie } });
    expect(replay.status).toBe(200);
    const payload = (await replay.json()) as { id: number; replayLog: { schemaVersion: number } };
    expect(payload.id).toBe(9_001);
    expect(payload.replayLog.schemaVersion).toBe(1);

    const missing = await fetch(`${base}/api/combats/999999/replay`, {
      headers: { Cookie: cookie },
    });
    expect(missing.status).toBe(404);
  });

  it('garde la session après un redémarrage du serveur', async () => {
    const dir = tempDir();
    const first = await start(dir);
    await first.server.close();
    servers.splice(servers.indexOf(first.server), 1);

    const second = createGameServer(serverConfig(dir));
    servers.push(second);
    const port = await second.listen();
    const response = await fetch(`http://127.0.0.1:${port}/api/world`, {
      headers: { Cookie: first.cookie },
    });
    expect(response.status).toBe(200);
  });
});
