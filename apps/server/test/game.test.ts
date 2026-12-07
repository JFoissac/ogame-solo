import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { catalog } from '@ogame/data';
import { hashWorld, schedule, Simulation } from '@ogame/sim';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GameService } from '../src/game.ts';

const dirs: string[] = [];

function tempDb(): string {
  const dir = mkdtempSync(join(tmpdir(), 'ogame-server-test-'));
  dirs.push(dir);
  return join(dir, 'world.sqlite');
}

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

describe('GameService', () => {
  it('persiste une commande, répond après commit et ne la rejoue pas', () => {
    const dbPath = tempDb();
    const now = 1_000_000;
    const service = new GameService({ dbPath, seed: 42, humanEmpireId: 0, now: () => now });
    const command = {
      type: 'enqueueBuilding' as const,
      planetId: 1,
      buildingId: 'metalMine' as const,
    };
    const first = service.command('11111111-1111-4111-8111-111111111111', command, now);
    expect(first.ok).toBe(true);
    expect(first.seq).toBe(1);
    const worldAfterFirst = JSON.stringify(service.getWorld());
    const duplicate = service.command('11111111-1111-4111-8111-111111111111', command, now);
    expect(duplicate.ok).toBe(true);
    expect(duplicate.seq).toBe(1);
    expect(service.store.countCommands()).toBe(1);
    expect(service.getSeq()).toBe(1);
    service.close();

    const reopened = new GameService({ dbPath, seed: 42, humanEmpireId: 0, now: () => now });
    expect(reopened.getSeq()).toBe(1);
    expect(reopened.store.countCommands()).toBe(1);
    expect(JSON.stringify(reopened.getWorld())).toBe(worldAfterFirst);
    reopened.close();
  });

  it('cadeau quotidien : une seule récompense par jour, rejeu et redémarrage compris', () => {
    const dbPath = tempDb();
    const now = 1_000_000;
    const service = new GameService({ dbPath, seed: 42, humanEmpireId: 0, now: () => now });
    const id = '33333333-3333-4333-8333-333333333333';
    const first = service.command(id, { type: 'claimDailyGift' }, now);
    expect(first.ok).toBe(true);
    const worldAfter = JSON.stringify(service.getWorld());
    const replay = service.command(id, { type: 'claimDailyGift' }, now);
    expect(replay.ok).toBe(true);
    expect(replay.seq).toBe(first.seq);
    expect(JSON.stringify(service.getWorld())).toBe(worldAfter);
    const secondTab = service.command(
      '44444444-4444-4444-8444-444444444444',
      { type: 'claimDailyGift' },
      now,
    );
    expect(secondTab.ok).toBe(false);
    expect(JSON.stringify(service.getWorld())).toBe(worldAfter);
    const retention = service.getWorld().retention['0'];
    expect(retention?.lastClaimedDay).not.toBeNull();
    service.close();

    const reopened = new GameService({ dbPath, seed: 42, humanEmpireId: 0, now: () => now });
    expect(reopened.getWorld().retention['0']?.lastClaimedDay).toBe(retention?.lastClaimedDay);
    reopened.close();
  });

  it('refuse selectPlanet côté serveur sans consommer de séquence', () => {
    const service = new GameService({
      dbPath: tempDb(),
      seed: 42,
      humanEmpireId: 0,
      now: () => 1_000,
    });
    const result = service.command(
      '22222222-2222-4222-8222-222222222222',
      { type: 'selectPlanet', planetId: 1 },
      1_000,
    );
    expect(result.ok).toBe(false);
    expect(result.code).toBe('TARGET');
    expect(service.getSeq()).toBe(0);
    service.close();
  });

  it('ne fonde aucune partie tout seul et accepte une nouvelle partie explicite', () => {
    const dbPath = tempDb();
    const now = 1_000_000;
    const service = new GameService({ dbPath, seed: 42, humanEmpireId: 0, now: () => now });
    expect(service.isStarted()).toBe(false);
    expect(service.snapshot().started).toBe(false);
    const first = service.command(
      '66666666-6666-4666-8666-666666666666',
      { type: 'enqueueBuilding', planetId: 1, buildingId: 'metalMine' },
      now,
    );
    expect(first.ok).toBe(true);
    expect(service.store.countCommands()).toBe(1);

    const created = service.newGame({ seed: 7, empireId: 3 }, now);
    expect(created.started).toBe(true);
    expect(created.seq).toBe(first.seq + 1);
    expect(created.world.seed).toBe(7);
    expect(created.world.humanEmpireId).toBe(3);
    expect(service.store.countCommands()).toBe(0);
    service.close();

    const reopened = new GameService({ dbPath, seed: 42, humanEmpireId: 0, now: () => now });
    expect(reopened.isStarted()).toBe(true);
    expect(reopened.getWorld().seed).toBe(7);
    expect(reopened.getWorld().humanEmpireId).toBe(3);
    expect(reopened.getSeq()).toBe(created.seq);
    reopened.close();
  });

  it('refuse de remplacer une partie fondée sans opt-in explicite', () => {
    const dbPath = tempDb();
    const now = 1_000_000;
    const service = new GameService({ dbPath, seed: 42, humanEmpireId: 0, now: () => now });
    const created = service.newGame({ seed: 7, empireId: 3 }, now);
    expect(created.started).toBe(true);
    const seq = service.getSeq();
    const worldBefore = JSON.stringify(service.getWorld());

    expect(() => service.newGame({ seed: 8, empireId: 4 }, now)).toThrow(/déjà fondée/i);
    expect(service.getWorld().seed).toBe(7);
    expect(service.getWorld().humanEmpireId).toBe(3);
    expect(service.getSeq()).toBe(seq);
    expect(JSON.stringify(service.getWorld())).toBe(worldBefore);
    service.close();
  });

  it('une commande refusée ne fait pas reculer le temps déjà avancé', () => {
    const dbPath = tempDb();
    let now = 1_000_000;
    const service = new GameService({ dbPath, seed: 42, humanEmpireId: 0, now: () => now });
    now += 5_000;
    const result = service.command(
      '77777777-7777-4777-8777-777777777777',
      { type: 'enqueueResearch', researchId: 'gravitonTechnology' },
      now,
    );
    expect(result.ok).toBe(false);
    expect(service.getWorld().nowMs).toBe(5_000);
    service.close();
  });

  it('refuse une graine ou un empire hors bornes sans toucher au monde', () => {
    const service = new GameService({
      dbPath: tempDb(),
      seed: 42,
      humanEmpireId: 0,
      now: () => 1_000,
    });
    expect(() => service.newGame({ seed: -1, empireId: 0 })).toThrow();
    expect(() => service.newGame({ seed: 42, empireId: 99 })).toThrow();
    expect(() => service.newGame({ seed: 1.5, empireId: 0 })).toThrow();
    expect(service.isStarted()).toBe(false);
    expect(service.getSeq()).toBe(0);
    service.close();
  });

  it('avance le monde au moment de la lecture (horloge autoritaire)', () => {
    let now = 1_000_000;
    const service = new GameService({
      dbPath: tempDb(),
      seed: 42,
      humanEmpireId: 0,
      now: () => now,
    });
    const world = service.getWorld();
    const planet = world.planets.find((item) => item.ownerId === world.humanEmpireId);
    if (planet === undefined) throw new Error('planète joueur absente');
    service.snapshot();
    const metalBefore = planet.resources.metal;
    const gameBefore = world.nowMs;
    now += 3_000;
    const after = service.snapshot();
    expect(after.gameMs).toBe(gameBefore + 3_000);
    expect(planet.resources.metal).toBeGreaterThan(metalBefore);
    service.close();
  });

  it('un tick sans événement ne notifie pas et n’écrit pas ; un événement fait les deux', () => {
    let now = 1_000_000;
    const service = new GameService({
      dbPath: tempDb(),
      seed: 42,
      humanEmpireId: 0,
      now: () => now,
    });
    const notified = vi.fn();
    service.subscribe(notified);
    const save = vi.spyOn(service.store, 'saveWorld');
    // Seul le prochain événement reste, à 1 h : la file du monde est contrôlée.
    const world = service.getWorld();
    world.queue = [];
    schedule(world, { kind: 'buildingPreorderCheck', planetId: -1 }, world.nowMs + 3_600_000);

    for (let i = 0; i < 60; i += 1) service.tick((now += 1_000));
    expect(world.nowMs).toBe(60_000);
    expect(notified).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();

    // Inactif : une seule écriture à 5 min, toujours aucune notification.
    for (let i = 0; i < 300; i += 1) service.tick((now += 1_000));
    expect(save).toHaveBeenCalledTimes(1);
    expect(notified).not.toHaveBeenCalled();

    service.tick((now += 3_600_000));
    expect(notified).toHaveBeenCalledExactlyOnceWith(false);
    expect(save).toHaveBeenCalledTimes(2);
    service.close();
  });

  it('une commande ou une action admin notifie immédiatement, une seule fois', () => {
    let now = 1_000_000;
    const service = new GameService({
      dbPath: tempDb(),
      seed: 42,
      humanEmpireId: 0,
      now: () => now,
    });
    service.getWorld().queue = [];
    const notified = vi.fn();
    service.subscribe(notified);
    const result = service.command(
      '99999999-9999-4999-8999-999999999999',
      { type: 'enqueueBuilding', planetId: 1, buildingId: 'metalMine' },
      now,
    );
    expect(result.ok).toBe(true);
    expect(notified).toHaveBeenCalledExactlyOnceWith(true);
    service.commitAdminChange(now);
    expect(notified).toHaveBeenCalledTimes(2);
    service.tick((now += 1));
    expect(notified).toHaveBeenCalledTimes(2);
    service.close();
  });

  it.each([false, true])(
    '10 min d’inactivité sans dérive des ressources (redémarrage : %s)',
    (restart) => {
      const start = 1_000_000;
      const end = start + 600_000;
      let now = start;
      const dbPath = tempDb();
      let service = new GameService({ dbPath, seed: 42, humanEmpireId: 0, now: () => now });
      const reference = structuredClone(service.getWorld());
      new Simulation(reference, catalog).advanceTo(600_000);

      while (now < start + 420_000) service.tick((now += 1_000));
      if (restart) {
        // Coupure brutale : la base est fermée sans la sauvegarde d'arrêt.
        service.store.close();
        now = end;
        service = new GameService({ dbPath, now: () => now });
      } else {
        while (now < end) service.tick((now += 1_000));
      }
      const snapshot = service.snapshot();
      expect(snapshot.gameMs).toBe(600_000);
      expect(snapshot.world.planets.map((planet) => planet.resources)).toEqual(
        reference.planets.map((planet) => planet.resources),
      );
      expect(snapshot.hash).toBe(hashWorld(reference));
      service.close();
    },
  );

  it('rattrape 30 jours sans tick par seconde (seuil de temps mesuré par pnpm bench)', () => {
    // Warm-up séparé (JIT, caches de formules) : même principe que `pnpm bench`.
    // La mesure porte sur le rattrapage lui-même, pas sur le premier appel JIT
    // d'un processus de test chargé.
    const warm = new GameService({
      dbPath: tempDb(),
      seed: 42,
      humanEmpireId: 0,
      now: () => 1_000_000,
    });
    warm.tick(1_000_000 + 5 * 86_400_000);
    warm.close();

    const dbPath = tempDb();
    let now = 1_000_000;
    const service = new GameService({ dbPath, seed: 42, humanEmpireId: 0, now: () => now });
    now += 30 * 86_400_000;
    service.tick(now);
    // Le seuil mural (2 s) vit dans scripts/bench.ts : sous charge parallèle il
    // mesurait la machine, pas le code (décision S1-C2).
    expect(service.getWorld().nowMs).toBe(30 * 86_400_000);
    service.close();
  });
});
