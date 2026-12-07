import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GameService } from '../src/game.ts';
import { createGameServer } from '../src/server.ts';

const DAY = 24 * 3600 * 1000;
const WALL = 1_700_000_000_000;
const OLD_ID = '11111111-1111-4111-8111-111111111111';
const RECENT_ID = '22222222-2222-4222-8222-222222222222';
const OLD = { type: 'enqueueBuilding', planetId: 1, buildingId: 'metalMine' } as const;
const RECENT = { type: 'claimDailyGift' } as const;

let dir: string;
let dbPath: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ogame-prune-test-'));
  dbPath = join(dir, 'world.sqlite');
});
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));

/** Deux vraies commandes, appliquées à `oldAt` puis `recentAt`. */
function play(oldAt: number, recentAt: number): GameService {
  let now = oldAt;
  const service = new GameService({ dbPath, seed: 42, humanEmpireId: 0, now: () => now });
  expect(service.command(OLD_ID, OLD).ok).toBe(true);
  now = recentAt;
  expect(service.command(RECENT_ID, RECENT).ok).toBe(true);
  return service;
}

describe('purge des commandes', () => {
  it('supprime les anciennes, garde la récente et son rejeu, sans casser liste ni export', () => {
    const service = play(WALL - 8 * DAY, WALL - 6 * DAY);
    const cutoff = WALL - 7 * DAY;
    expect(service.store.pruneCommands(cutoff)).toBe(1);
    expect(service.store.pruneCommands(cutoff)).toBe(0);
    expect(service.store.findCommand(OLD_ID)).toBeNull();

    const before = JSON.stringify(service.getWorld());
    expect(service.command(RECENT_ID, RECENT)).toEqual({ ok: true, seq: 2 });
    expect(JSON.stringify(service.getWorld())).toBe(before);

    expect(service.store.commandList().map((row) => row.id)).toEqual([RECENT_ID]);
    const exported = service.accountExport();
    expect(exported.commands).toMatchObject([{ id: RECENT_ID, seq: 2, type: 'claimDailyGift' }]);
    expect(exported.world.saveVersion).toBe(19);

    service.newGame({ seed: 7, empireId: 0 });
    expect(service.store.countCommands()).toBe(0);
    service.close();
  });

  it('garde une ligne exactement au seuil', () => {
    const service = play(WALL, WALL + 1);
    expect(service.store.pruneCommands(WALL)).toBe(0);
    expect(service.store.pruneCommands(WALL + 1)).toBe(1);
    service.close();
  });

  it('le serveur purge au démarrage puis toutes les 24 h', async () => {
    let now = WALL;
    play(WALL - 8 * DAY, WALL - 6.5 * DAY).close();
    const server = createGameServer({
      port: 0,
      host: '127.0.0.1',
      dataDir: dir,
      dbPath,
      password: 'test-password',
      timeScale: 1,
      allowedOrigins: [],
      secureCookie: false,
      defaultPlayerPseudo: 'alice',
      maxOpenWorlds: 12,
      now: () => now,
    });
    try {
      const ids = (): string[] => server.service.store.commandList().map((row) => row.id);
      expect(ids()).toEqual([RECENT_ID]);
      await server.listen();
      now += DAY;
      await vi.waitFor(() => expect(ids()).toEqual([]), { timeout: 10_000, interval: 100 });
    } finally {
      await server.close();
    }
  }, 20_000);
});
