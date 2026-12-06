import { describe, expect, it } from 'vitest';
import { catalog } from '@ogame/data';
import {
  applyCommand,
  capitalPlanet,
  createWorld,
  DEFAULT_CONFIG,
  hashWorld,
  pendingWorldEvent,
  resolveWorldEventChoice,
  retentionOf,
  Simulation,
  spawnWorldEventOfKind,
  WORLD_EVENT_FIRST_MAX_MS,
  WORLD_EVENT_FIRST_MIN_MS,
  WORLD_EVENT_GAP_MAX_MS,
  WORLD_EVENT_GAP_MIN_MS,
  WORLD_EVENT_HISTORY_MAX,
} from '../src/index.ts';
import type { World, WorldEvent } from '../src/types.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

function human(seed = 42): { world: World; sim: Simulation } {
  const world = createWorld({ ...DEFAULT_CONFIG, seed, empireCount: 6, humanEmpireId: 0 }, catalog);
  return { world, sim: new Simulation(world, catalog) };
}

const shape = (events: WorldEvent[]): unknown =>
  events.map((event) => ({ id: event.id, kind: event.kind, at: event.createdAtMs, options: event.options }));

/** Avance jusqu'au premier événement en attente et le force en `kind` avec les options données. */
function forcePending(sim: Simulation, world: World, patch: Partial<WorldEvent>): WorldEvent {
  while (pendingWorldEvent(world) === undefined) sim.runFor(HOUR);
  const event = pendingWorldEvent(world);
  if (event === undefined) throw new Error('aucun événement');
  Object.assign(event, patch);
  return event;
}

describe('événements de monde', () => {
  it('épave : 50 % d’objet (kit de réparation), déterministe par événement', () => {
    const outcomes: boolean[] = [];
    for (let seq = 0; seq < 16; seq += 1) {
      const { world } = human();
      world.nextWorldEventSeq = seq;
      const event = spawnWorldEventOfKind(world, catalog, 'wreck');
      if (event === null) throw new Error('épave absente');
      const before = retentionOf(world)?.items.repairKit ?? 0;
      resolveWorldEventChoice(world, catalog, event.id, 'recover');
      outcomes.push((retentionOf(world)?.items.repairKit ?? 0) > before);
    }
    expect(outcomes.some(Boolean)).toBe(true);
    expect(outcomes.some((value) => !value)).toBe(true);

    const twice = [0, 1].map(() => {
      const { world } = human();
      world.nextWorldEventSeq = 3;
      const event = spawnWorldEventOfKind(world, catalog, 'wreck');
      if (event === null) throw new Error('épave absente');
      const before = retentionOf(world)?.items.repairKit ?? 0;
      resolveWorldEventChoice(world, catalog, event.id, 'recover');
      return (retentionOf(world)?.items.repairKit ?? 0) > before;
    });
    expect(twice[0]).toBe(twice[1]);
  });


  it('déterminisme : même graine, même suite ; graines différentes, suites différentes', () => {
    const a = human(42);
    const b = human(42);
    a.sim.runFor(30 * DAY);
    b.sim.runFor(30 * DAY);
    expect(a.world.worldEvents.length).toBeGreaterThan(0);
    expect(shape(a.world.worldEvents)).toEqual(shape(b.world.worldEvents));
    expect(hashWorld(a.world)).toBe(hashWorld(b.world));
    const kinds = (seed: number): string[] => {
      const run = human(seed);
      run.sim.runFor(30 * DAY);
      return run.world.worldEvents.map((event) => event.kind);
    };
    const reference = kinds(42);
    expect([7, 1234, 99].some((seed) => kinds(seed).join() !== reference.join())).toBe(true);
  });

  it('cadence : rien avant le jour 2, premier en [6 h, 12 h], écart en [2 j, 5 j], jamais deux en attente', () => {
    const { world, sim } = human();
    const created: number[] = [];
    for (let hour = 0; hour < 60 * 24; hour += 1) {
      sim.runFor(HOUR);
      expect(world.worldEvents.filter((event) => event.resolvedAtMs === null).length).toBeLessThanOrEqual(1);
      for (const event of world.worldEvents) if (!created.includes(event.createdAtMs)) created.push(event.createdAtMs);
    }
    created.sort((x, y) => x - y);
    const first = created[0] ?? 0;
    expect(first - 2 * DAY).toBeGreaterThanOrEqual(WORLD_EVENT_FIRST_MIN_MS);
    expect(first - 2 * DAY).toBeLessThanOrEqual(WORLD_EVENT_FIRST_MAX_MS);
    for (let index = 1; index < created.length; index += 1) {
      const gap = (created[index] ?? 0) - (created[index - 1] ?? 0);
      expect(gap).toBeGreaterThanOrEqual(WORLD_EVENT_GAP_MIN_MS);
      expect(gap).toBeLessThanOrEqual(WORLD_EVENT_GAP_MAX_MS);
    }
  });

  it('un saut de 30 jours = 30 sauts d’un jour', () => {
    const a = human();
    const b = human();
    a.sim.runFor(30 * DAY);
    for (let day = 0; day < 30; day += 1) b.sim.runFor(DAY);
    expect(shape(a.world.worldEvents)).toEqual(shape(b.world.worldEvents));
    expect(a.world.worldEvents).toEqual(b.world.worldEvents);
    expect(hashWorld(a.world)).toBe(hashWorld(b.world));
  });

  it('pas de double récompense : la seconde résolution lève et ne change rien', () => {
    const { world, sim } = human();
    const event = forcePending(sim, world, {
      kind: 'meteorShower',
      options: [{ id: 'harvest', gain: { metal: 10 } }, { id: 'wait', isDefault: true }],
    });
    resolveWorldEventChoice(world, catalog, event.id, 'harvest');
    const before = JSON.stringify(world);
    expect(() => resolveWorldEventChoice(world, catalog, event.id, 'harvest')).toThrow('événement déjà résolu');
    expect(JSON.stringify(world)).toBe(before);
    const result = applyCommand(world, catalog, 0, { type: 'resolveWorldEvent', eventId: event.id, optionId: 'harvest' });
    expect(result).toMatchObject({ ok: false, code: 'WORLD_EVENT' });
    expect(JSON.stringify(world)).toBe(before);
  });

  it('expiration : option par défaut appliquée une seule fois', () => {
    const { world, sim } = human();
    const event = forcePending(sim, world, {
      kind: 'convoy',
      options: [
        { id: 'escort', gain: { relics: 1 }, isDefault: true },
        { id: 'plunder', gain: { relics: 2 } },
      ],
    });
    const relics = world.retention['0']?.relics ?? 0;
    sim.advanceTo(event.expiresAtMs);
    expect(event.expired).toBe(true);
    expect(event.resolvedOptionId).toBe('escort');
    expect(event.resolvedAtMs).toBe(event.expiresAtMs);
    expect(world.retention['0']?.relics).toBe(relics + 1);
    const snapshot = JSON.stringify(event);
    sim.runFor(10 * DAY);
    expect(JSON.stringify(world.worldEvents.find((item) => item.id === event.id) ?? event)).toBe(snapshot);
  });

  it('aucun crédit de ressources à la capitale : un gain de ressources devient des débris au site', () => {
    const { world, sim } = human();
    const event = forcePending(sim, world, {
      kind: 'refugees',
      options: [
        { id: 'welcome', gain: { metal: 1_000, crystal: 5 } },
        { id: 'refuse', isDefault: true },
      ],
    });
    sim.runFor(0);
    const capital = capitalPlanet(world, 0);
    const before = { ...capital.resources };
    const result = resolveWorldEventChoice(world, catalog, event.id, 'welcome');
    expect(capital.resources).toEqual(before);
    expect(result.credited.metal).toBe(0);
    expect(world.debrisFields).toContainEqual(expect.objectContaining({ ...event.site, metal: expect.any(Number) }));
  });

  it('coût non couvert : échec WORLD_EVENT, rien de débité ni crédité', () => {
    const { world, sim } = human();
    const event = forcePending(sim, world, {
      kind: 'refugees',
      options: [
        { id: 'welcome', cost: { metal: 1_000_000_000 }, gain: { fragments: 2, relics: 1 } },
        { id: 'refuse', isDefault: true },
      ],
    });
    sim.runFor(0);
    const before = JSON.stringify(world);
    const result = applyCommand(world, catalog, 0, { type: 'resolveWorldEvent', eventId: event.id, optionId: 'welcome' });
    expect(result).toEqual({ ok: false, code: 'WORLD_EVENT', message: 'coût non couvert' });
    expect(JSON.stringify(world)).toBe(before);
  });

  it('historique : 20 entrées au plus après 100 jours, non résolus en tête', () => {
    const { world, sim } = human();
    sim.runFor(100 * DAY);
    expect(world.worldEvents.length).toBeLessThanOrEqual(WORLD_EVENT_HISTORY_MAX);
    expect(world.worldEvents.length).toBeGreaterThan(15);
    const firstResolved = world.worldEvents.findIndex((event) => event.resolvedAtMs !== null);
    expect(world.worldEvents.slice(firstResolved).every((event) => event.resolvedAtMs !== null)).toBe(true);
  });

  it('nid pirate : la création pose un AdminEvent sectorPirateNest jouable au site', () => {
    const { world, sim } = human();
    const capital = capitalPlanet(world, 0);
    capital.ships.battleship = 200;
    const event = spawnWorldEventOfKind(world, catalog, 'pirateNest');
    if (event === null) throw new Error('nid absent');
    const nest = world.adminEvents.find((item) => item.kind === 'sectorPirateNest');
    expect(nest).toBeDefined();
    expect(nest?.journal).toBe(false);
    expect(nest?.targetCoord).toEqual(event.site);
    expect(nest?.endsAtMs).toBe(event.createdAtMs + 12 * HOUR);
    const ok = applyCommand(world, catalog, 0, { type: 'resolveWorldEvent', eventId: event.id, optionId: 'raid' });
    expect(ok.ok).toBe(true);
    expect(world.adminEvents.filter((item) => item.kind === 'sectorPirateNest')).toHaveLength(1);
    sim.runFor(1000);
    expect(nest?.spawned).toBe(true);
    const raid = applyCommand(world, catalog, 0, { type: 'raidPirateNest', planetId: capital.id });
    // Le nid du jour (rétention) peut passer avant : on vérifie que le pillage est accepté.
    expect(raid.ok).toBe(true);
  });
});
