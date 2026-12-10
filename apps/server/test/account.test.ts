import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { GameService } from '../src/game.ts';
import { createGameServer, type GameServer } from '../src/server.ts';

const WALL = 1_700_000_000_000;
const dirs: string[] = [];
const servers: GameServer[] = [];

function setup(): { dir: string; baseConfig: Parameters<typeof createGameServer>[0] } {
  const dir = mkdtempSync(join(tmpdir(), 'ogame-account-test-'));
  dirs.push(dir);
  return {
    dir,
    baseConfig: {
      port: 0,
      host: '127.0.0.1',
      dataDir: dir,
      dbPath: join(dir, 'world.sqlite'),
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

async function start(config: Parameters<typeof createGameServer>[0]): Promise<string> {
  const server = createGameServer(config);
  servers.push(server);
  return `http://127.0.0.1:${await server.listen()}`;
}

async function enter(base: string, pseudo: string): Promise<{ cookie: string; body: Record<string, unknown> }> {
  const response = await fetch(`${base}/api/player/enter`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pseudo }),
  });
  return {
    cookie: response.headers.get('set-cookie')?.split(';')[0] ?? '',
    body: (await response.json()) as Record<string, unknown>,
  };
}

async function command(base: string, cookie: string): Promise<void> {
  const response = await fetch(`${base}/api/command`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      commandId: crypto.randomUUID(),
      command: { type: 'enqueueBuilding', planetId: 1, buildingId: 'metalMine' },
    }),
  });
  expect(response.status).toBe(200);
}

async function exportAccount(
  base: string,
  cookie: string,
): Promise<{ commands: unknown[]; save: { world: { seed: number } } }> {
  const response = await fetch(`${base}/api/account/export`, {
    headers: { Cookie: cookie },
  });
  expect(response.status).toBe(200);
  expect(response.headers.get('content-disposition')).toContain('donnees.json');
  return (await response.json()) as {
    commands: unknown[];
    save: { world: { seed: number } };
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
  for (const server of servers.splice(0)) await server.close().catch(() => undefined);
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

describe('compte RGPD', () => {
  it('supprimer le compte pendant changelog/seen ne recrée aucun fichier', async () => {
    const { dir, baseConfig } = setup();
    const base = await start(baseConfig);
    const { cookie } = await enter(base, 'bob');
    const status = await postPaused(`${base}/api/changelog/seen`, cookie, { version: '2026-12-10' }, async () => {
      const deleted = await fetch(`${base}/api/account/delete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ confirm: 'SUPPRIMER' }),
      });
      expect(deleted.status).toBe(200);
    });
    expect(status).toBe(401);
    expect(readdirSync(join(dir, 'worlds')).filter((name) => name.startsWith('bob'))).toEqual([]);
  });

  it('exporte toutes les données du joueur et supprime son compte sans toucher aux autres', async () => {
    const { dir, baseConfig } = setup();
    const base = await start(baseConfig);
    const alice = await enter(base, 'alice');
    await command(base, alice.cookie);
    const aliceExport = await exportAccount(base, alice.cookie);
    expect(aliceExport.commands).toHaveLength(1);

    const bob = await enter(base, 'bob');
    await command(base, bob.cookie);
    const bobBefore = await exportAccount(base, bob.cookie);
    expect(bobBefore.commands).toHaveLength(1);

    const missingConfirm = await fetch(`${base}/api/account/delete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: alice.cookie },
      body: JSON.stringify({ confirm: 'NON' }),
    });
    expect(missingConfirm.status).toBe(400);
    expect(await missingConfirm.json()).toMatchObject({ code: 'CONFIRM_REQUIRED' });

    const deleted = await fetch(`${base}/api/account/delete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: alice.cookie },
      body: JSON.stringify({ confirm: 'SUPPRIMER' }),
    });
    expect(deleted.status).toBe(200);
    expect(deleted.headers.get('set-cookie')).toContain('ogame_player=;');
    expect(existsSync(join(dir, 'worlds', 'alice.sqlite'))).toBe(false);
    expect(existsSync(join(dir, 'worlds', 'bob.sqlite'))).toBe(true);

    await command(base, bob.cookie);
    const bobAfter = await exportAccount(base, bob.cookie);
    expect(bobAfter.commands).toHaveLength(2);
    expect(bobAfter.save.world.seed).toBe(bobBefore.save.world.seed);

    // Une nouvelle entrée sous le même pseudo repart d'un monde neuf, sans
    // les commandes de l'ancien compte.
    const fresh = await enter(base, 'alice');
    expect(fresh.body['existing']).toBe(false);
    const freshExport = await exportAccount(base, fresh.cookie);
    expect(freshExport.commands).toHaveLength(0);
  });

  it('refuse de supprimer le monde par défaut et garde world.sqlite', async () => {
    const { dir, baseConfig } = setup();
    // La base historique existe avant le démarrage, comme en production.
    new GameService({ dbPath: baseConfig.dbPath, now: () => WALL }).close();
    const base = await start(baseConfig);
    const jeff = await enter(base, 'jeff');
    await command(base, jeff.cookie);

    const refused = await fetch(`${base}/api/account/delete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: jeff.cookie },
      body: JSON.stringify({ confirm: 'SUPPRIMER' }),
    });
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ code: 'DEFAULT_WORLD' });
    expect(refused.headers.get('set-cookie')).toBeNull();
    expect(existsSync(join(dir, 'world.sqlite'))).toBe(true);
    expect((await exportAccount(base, jeff.cookie)).commands).toHaveLength(1);
  });

  it('refuse l’export et la suppression sans cookie joueur', async () => {
    const { baseConfig } = setup();
    const base = await start(baseConfig);
    const exportResponse = await fetch(`${base}/api/account/export`);
    expect(exportResponse.status).toBe(401);
    const deleteResponse = await fetch(`${base}/api/account/delete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirm: 'SUPPRIMER' }),
    });
    expect(deleteResponse.status).toBe(401);
  });
});
