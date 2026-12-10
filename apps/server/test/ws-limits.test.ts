import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createGameServer, type GameServer } from '../src/server.ts';

const ORIGIN = 'http://127.0.0.1:5173';
const dirs: string[] = [];
const servers: GameServer[] = [];
const sockets: WebSocket[] = [];

afterEach(async () => {
  for (const socket of sockets.splice(0)) socket.terminate();
  for (const server of servers.splice(0)) await server.close().catch(() => undefined);
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

async function start(): Promise<{ base: string; cookie: string; dir: string }> {
  const dir = mkdtempSync(join(tmpdir(), 'ogame-ws-test-'));
  dirs.push(dir);
  const server = createGameServer({
    port: 0,
    host: '127.0.0.1',
    dataDir: dir,
    dbPath: join(dir, 'world.sqlite'),
    password: 'test-password',
    timeScale: 1,
    allowedOrigins: [ORIGIN],
    secureCookie: false,
    defaultPlayerPseudo: 'jeff',
  });
  servers.push(server);
  const base = `http://127.0.0.1:${await server.listen()}`;
  const entered = await fetch(`${base}/api/player/enter`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pseudo: 'alice' }),
  });
  return { base, dir, cookie: entered.headers.get('set-cookie')?.split(';')[0] ?? '' };
}

/** Ouvre une socket vue comme venant de `ip` ; rend le code HTTP si l'upgrade est refusé. */
function open(
  base: string,
  cookie: string,
  ip: string,
  frames: string[] = [],
): Promise<WebSocket | number> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`${base.replace('http', 'ws')}/ws`, {
      headers: { Cookie: cookie, Origin: ORIGIN, 'X-Forwarded-For': ip },
    });
    sockets.push(socket);
    socket.on('message', (raw: Buffer) => frames.push((JSON.parse(raw.toString()) as { type: string }).type));
    socket.once('open', () => resolve(socket));
    socket.on('unexpected-response', (request, response) => {
      resolve(response.statusCode ?? 0);
      request.destroy();
    });
    socket.on('error', reject);
  });
}

const closeCode = (socket: WebSocket): Promise<number> =>
  new Promise((resolve) => socket.once('close', resolve));

describe('bornes WebSocket', () => {
  it('ferme la socket qui envoie 5 Ko, sans arrêter le serveur', async () => {
    const { base, cookie } = await start();
    const socket = (await open(base, cookie, '203.0.113.1')) as WebSocket;
    const closed = closeCode(socket);
    socket.send('x'.repeat(5 * 1024));
    expect(await closed).toBe(1009);
    expect((await fetch(`${base}/api/health`)).status).toBe(200);
  });

  it('refuse la 5e socket d’une IP, pas celle d’une autre, et libère la place à la fermeture', async () => {
    const { base, cookie } = await start();
    const first: WebSocket[] = [];
    for (let index = 0; index < 4; index += 1) {
      first.push((await open(base, cookie, '203.0.113.1')) as WebSocket);
    }
    expect(await open(base, cookie, '203.0.113.1')).toBe(429);
    expect(await open(base, cookie, '203.0.113.2')).toBeInstanceOf(WebSocket);
    const closed = closeCode(first[0]!);
    first[0]!.close();
    await closed;
    // La fermeture côté serveur suit celle du client de quelques millisecondes.
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(await open(base, cookie, '203.0.113.1')).toBeInstanceOf(WebSocket);
  });

  it('refuse la 201e socket toutes IP confondues', async () => {
    const { base, cookie } = await start();
    for (let index = 0; index < 200; index += 1) {
      expect(await open(base, cookie, `198.51.100.${Math.floor(index / 4)}`)).toBeInstanceOf(WebSocket);
    }
    expect(await open(base, cookie, '203.0.113.9')).toBe(429);
  }, 60_000);

  it('ferme en 1011 un monde qui lève à l’ouverture, sans arrêter le serveur', async () => {
    const { base, cookie, dir } = await start();
    mkdirSync(join(dir, 'worlds'), { recursive: true });
    writeFileSync(join(dir, 'worlds', 'casse.sqlite'), 'pas une base SQLite '.repeat(100));
    const socket = (await open(base, 'ogame_player=casse', '203.0.113.1')) as WebSocket;
    expect(await closeCode(socket)).toBe(1011);
    expect((await fetch(`${base}/api/health`)).status).toBe(200);
    expect(await open(base, cookie, '203.0.113.1')).toBeInstanceOf(WebSocket);
  });

  it('limite resync à un par seconde et par socket', async () => {
    const { base, cookie } = await start();
    const frames: string[] = [];
    const socket = (await open(base, cookie, '203.0.113.1', frames)) as WebSocket;
    for (let index = 0; index < 20; index += 1) socket.send(JSON.stringify({ type: 'resync' }));
    await new Promise((resolve) => setTimeout(resolve, 500));
    // L'état initial et un seul resync.
    expect(frames.filter((type) => type === 'state')).toHaveLength(2);
  });
});
