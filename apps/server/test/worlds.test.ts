import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { GameService } from '../src/game.ts';
import { WorldManager } from '../src/worlds.ts';

const dirs: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'ogame-worlds-test-'));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

describe('gestionnaire de mondes', () => {
  it('ouvre la base historique pour le pseudo par défaut, sans la déplacer', () => {
    const dir = tempDir();
    const legacy = join(dir, 'world.sqlite');
    const service = new GameService({ dbPath: legacy, seed: 42, humanEmpireId: 0, now: () => 1_000 });
    service.newGame({ seed: 7, empireId: 0 }, 1_000);
    service.close();

    const manager = new WorldManager({
      dataDir: dir,
      legacyDbPath: legacy,
      defaultSlug: 'jeff',
      now: () => 1_000,
    });
    expect(manager.has('jeff')).toBe(true);
    expect(manager.pathFor('jeff')).toBe(legacy);
    expect(manager.get('jeff').getWorld().seed).toBe(7);
    expect(manager.pathFor('alice')).toBe(join(dir, 'worlds', 'alice.sqlite'));
    manager.closeAll();
  });

  it('isole deux pseudos dans deux fichiers et deux mondes', () => {
    const dir = tempDir();
    const manager = new WorldManager({
      dataDir: dir,
      legacyDbPath: join(dir, 'world.sqlite'),
      defaultSlug: 'jeff',
      now: () => 1_000,
    });
    const alice = manager.get('alice');
    const bob = manager.get('bob');
    alice.newGame({ seed: 7, empireId: 0 }, 1_000);
    bob.newGame({ seed: 8, empireId: 1 }, 1_000);
    expect(manager.pathFor('alice')).not.toBe(manager.pathFor('bob'));
    expect(alice.getWorld().seed).toBe(7);
    expect(bob.getWorld().seed).toBe(8);
    expect(manager.openSlugs()).toEqual(['alice', 'bob']);
    manager.closeAll();
  });

  it('ferme le monde le moins récent au-delà de la limite, sans toucher au défaut', () => {
    const dir = tempDir();
    const manager = new WorldManager({
      dataDir: dir,
      legacyDbPath: join(dir, 'world.sqlite'),
      defaultSlug: 'jeff',
      maxOpen: 2,
      now: () => 1_000,
    });
    manager.getDefault();
    manager.get('alice');
    manager.get('bob');
    expect(manager.stats().open).toBe(3);
    manager.evictIdle(new Set(['alice']));
    expect(manager.openSlugs()).toEqual(['jeff', 'alice']);
    manager.closeAll();
  });
});
