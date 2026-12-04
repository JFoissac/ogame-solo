import { describe, expect, it } from 'vitest';
import { catalog } from '@ogame/data';
import {
  accelerate,
  cancelQueuedResearch,
  cancelResearch,
  enqueueBuilding,
  enqueueResearch,
  ensureRetention,
  grantItem,
  initRetention,
  migrateWorld,
  moveQueuedResearch,
  planetCapacity,
  queueResearch,
  retentionOf,
  startNextResearch,
  BOOST_CELL_MS,
  RESEARCH_QUEUE_MAX,
  RESEARCH_RETRY_MS,
} from '../src/index.ts';
import { clearBuildings, home, setResources, sim, testWorld } from './helpers.ts';

function readyEmpire() {
  const world = testWorld(1);
  const empire = world.empires[0]!;
  const planet = home(world);
  clearBuildings(planet);
  planet.buildings.researchLab = 3;
  setResources(planet, 50_000_000, 50_000_000, 50_000_000);
  planet.lastAccrualMs = 0;
  world.humanEmpireId = 0;
  world.retention = initRetention(world);
  return { world, empire, planet };
}

describe('file de recherche', () => {
  it('file vide : rien à démarrer', () => {
    const { world, empire } = readyEmpire();
    expect(startNextResearch(world, catalog, empire)).toBeNull();
    expect(empire.researchQueue).toEqual([]);
  });

  it('file vide : queueResearch démarre immédiatement et ne débite qu’une fois', () => {
    const { world, empire, planet } = readyEmpire();
    const before = { ...planet.resources };
    const item = queueResearch(world, catalog, empire, 'energyTechnology');
    const order = empire.researchOrder;
    if (order === null) throw new Error('recherche non démarrée');
    expect(order.researchId).toBe(item.researchId);
    expect(order.researchId).toBe('energyTechnology');
    expect(empire.researchQueue).toEqual([]);
    const paid = {
      metal: before.metal - order.costPaid.metal,
      crystal: before.crystal - order.costPaid.crystal,
      deuterium: before.deuterium - order.costPaid.deuterium,
    };
    expect(planet.resources).toEqual(paid);
    // Une réconciliation au même instant ne redémarre ni ne redébite rien.
    sim(world).advanceTo(world.nowMs);
    expect(empire.researchOrder?.id).toBe(order.id);
    expect(planet.resources).toEqual(paid);
  });

  it('pendant une recherche active, la mise en file ne débite pas', () => {
    const { world, empire, planet } = readyEmpire();
    const active = enqueueResearch(world, catalog, empire, 'energyTechnology');
    const before = { ...planet.resources };
    const queued = queueResearch(world, catalog, empire, 'computerTechnology');
    expect(empire.researchOrder?.id).toBe(active.id);
    expect(empire.researchQueue.map((item) => item.id)).toEqual([queued.id]);
    expect(planet.resources).toEqual(before);
  });

  it('enchaîne la recherche suivante à la fin de la précédente', () => {
    const { world, empire } = readyEmpire();
    const first = enqueueResearch(world, catalog, empire, 'energyTechnology');
    const queued = queueResearch(world, catalog, empire, 'computerTechnology');
    expect(empire.researchQueue.map((item) => item.id)).toEqual([queued.id]);

    sim(world).advanceTo(first.finishAt);
    expect(empire.research.energyTechnology).toBe(1);
    expect(empire.researchOrder?.researchId).toBe('computerTechnology');
    expect(empire.researchOrder?.targetLevel).toBe(1);
    expect(empire.researchQueue).toEqual([]);
  });

  it('annuler l’active démarre la tête de file et rembourse correctement', () => {
    const { world, empire, planet } = readyEmpire();
    const active = enqueueResearch(world, catalog, empire, 'energyTechnology');
    const first = queueResearch(world, catalog, empire, 'computerTechnology');
    const second = queueResearch(world, catalog, empire, 'espionageTechnology');
    const beforeCancel = { ...planet.resources };

    cancelResearch(world, catalog, empire);

    const next = empire.researchOrder;
    if (next === null) throw new Error('recherche suivante non démarrée');
    expect(next.researchId).toBe('computerTechnology');
    expect(empire.researchQueue.map((item) => item.id)).toEqual([second.id]);
    expect(first.id).not.toBe(second.id);
    // Le remboursement est plafonné au stockage, puis le nouvel ordre est payé.
    const caps = planetCapacity(catalog, planet);
    for (const key of ['metal', 'crystal', 'deuterium'] as const) {
      const refunded = Math.min(caps[key], beforeCancel[key] + active.costPaid[key]);
      expect(planet.resources[key]).toBe(refunded - next.costPaid[key]);
    }
  });

  it('tête non finançable : reste en file, réessaie puis démarre après crédit', () => {
    const { world, empire, planet } = readyEmpire();
    setResources(planet, 0, 0, 0);
    planet.lastAccrualMs = world.nowMs;
    const item = queueResearch(world, catalog, empire, 'energyTechnology');
    expect(empire.researchOrder).toBeNull();
    expect(empire.researchQueue.map((entry) => entry.id)).toEqual([item.id]);
    expect(world.queue.filter((event) => event.kind === 'researchRetry')).toHaveLength(1);
    // Le garde-fou empêche d'empiler un second réessai.
    sim(world).advanceTo(world.nowMs);
    expect(world.queue.filter((event) => event.kind === 'researchRetry')).toHaveLength(1);

    setResources(planet, 50_000_000, 50_000_000, 50_000_000);
    sim(world).advanceTo(world.nowMs + RESEARCH_RETRY_MS);
    expect(empire.researchOrder?.researchId).toBe('energyTechnology');
    expect(empire.researchQueue).toEqual([]);
  });

  it('sauvegarde chargée avec file non vide et aucun ordre actif : redémarre', () => {
    const { world, empire } = readyEmpire();
    enqueueResearch(world, catalog, empire, 'energyTechnology');
    queueResearch(world, catalog, empire, 'computerTechnology');
    // Sauvegarde interrompue juste après la disparition de l'ordre actif.
    empire.researchOrder = null;
    const raw = JSON.parse(JSON.stringify(world)) as Record<string, unknown>;
    const loaded = migrateWorld(raw).world;
    const loadedEmpire = loaded.empires[0];
    if (loadedEmpire === undefined) throw new Error('empire absent');
    expect(loadedEmpire.researchOrder).toBeNull();
    expect(loadedEmpire.researchQueue).toHaveLength(1);

    sim(loaded).advanceTo(loaded.nowMs);
    expect(loadedEmpire.researchOrder?.researchId).toBe('computerTechnology');
    expect(loadedEmpire.researchOrder?.targetLevel).toBe(1);
    expect(loadedEmpire.researchQueue).toEqual([]);
  });

  it('accepte le même id plusieurs fois et refuse seulement la file pleine', () => {
    const { world, empire } = readyEmpire();
    enqueueResearch(world, catalog, empire, 'energyTechnology');
    queueResearch(world, catalog, empire, 'computerTechnology');
    const second = queueResearch(world, catalog, empire, 'computerTechnology');
    expect(second.researchId).toBe('computerTechnology');
    expect(empire.researchQueue.filter((i) => i.researchId === 'computerTechnology')).toHaveLength(2);

    const ids = catalog.research && Object.keys(catalog.research);
    expect(RESEARCH_QUEUE_MAX).toBeLessThanOrEqual(ids.length);
    for (const id of ids) {
      if (empire.researchQueue.length >= RESEARCH_QUEUE_MAX) break;
      if (id === 'energyTechnology') continue;
      try {
        queueResearch(world, catalog, empire, id as never);
      } catch {
        /* prérequis ou laboratoire : on remplit avec ce qui passe */
      }
    }
    expect(empire.researchQueue.length).toBeGreaterThan(2);
    // Une fois pleine, toute nouvelle entrée est refusée (doublon exclu).
    if (empire.researchQueue.length === RESEARCH_QUEUE_MAX) {
      const free = ids.find((id) => !empire.researchQueue.some((i) => i.researchId === id));
      if (free !== undefined) {
        expect(() => queueResearch(world, catalog, empire, free as never)).toThrow(/pleine/);
      }
    }
  });

  it('annule et réordonne sans toucher à la recherche active', () => {
    const { world, empire } = readyEmpire();
    const active = enqueueResearch(world, catalog, empire, 'energyTechnology');
    const a = queueResearch(world, catalog, empire, 'computerTechnology');
    const b = queueResearch(world, catalog, empire, 'espionageTechnology');

    moveQueuedResearch(empire, b.id, -1);
    expect(empire.researchQueue.map((item) => item.id)).toEqual([b.id, a.id]);
    moveQueuedResearch(empire, b.id, -1);
    expect(empire.researchQueue[0]?.id).toBe(b.id);

    cancelQueuedResearch(empire, b.id);
    expect(empire.researchQueue.map((item) => item.id)).toEqual([a.id]);
    expect(empire.researchOrder?.id).toBe(active.id);
  });

  it('migration v7 → v8 : file vide, recherche en cours conservée', () => {
    const { world } = readyEmpire();
    const raw = JSON.parse(JSON.stringify(world)) as Record<string, unknown>;
    raw['saveVersion'] = 7;
    for (const empire of raw['empires'] as Record<string, unknown>[]) {
      delete empire['researchQueue'];
    }
    const migrated = migrateWorld(raw);
    expect(migrated.world.saveVersion).toBe(13);
    for (const empire of migrated.world.empires) {
      expect(empire.researchQueue).toEqual([]);
    }
  });
});

describe('cellule d’accélération', () => {
  it('retire 30 min et consomme une cellule', () => {
    const { world, empire } = readyEmpire();
    const order = enqueueResearch(world, catalog, empire, 'energyTechnology');
    const state = retentionOf(world) ?? ensureRetention(world)!;
    grantItem(state, 'boostCell', 1);
    order.finishAt = world.nowMs + 45 * 60 * 1000;
    const before = order.finishAt;
    const remaining = accelerate(world, empire, 'research');
    expect(order.finishAt).toBe(before - BOOST_CELL_MS);
    expect(remaining).toBe(order.finishAt - world.nowMs);
    expect(state.items.boostCell).toBe(0);
    expect(() => accelerate(world, empire, 'research')).toThrow(/cellule/);
  });

  it('borne à zéro : la recherche se termine immédiatement, pas de double consommation', () => {
    const { world, empire } = readyEmpire();
    const order = enqueueResearch(world, catalog, empire, 'energyTechnology');
    const state = retentionOf(world) ?? ensureRetention(world)!;
    grantItem(state, 'boostCell', 3);
    order.finishAt = world.nowMs + 10 * 60 * 1000;
    accelerate(world, empire, 'research');
    expect(order.finishAt).toBe(world.nowMs);
    expect(() => accelerate(world, empire, 'research')).toThrow(/terminé/);
    expect(state.items.boostCell).toBe(2);

    sim(world).advanceTo(world.nowMs);
    expect(empire.research.energyTechnology).toBe(1);
    expect(empire.researchOrder).toBeNull();
  });

  it('accélère la tête de file de construction', () => {
    const { world, empire, planet } = readyEmpire();
    const order = enqueueResearch(world, catalog, empire, 'energyTechnology');
    void order;
    // une construction en cours sur la planète
    const building = enqueueBuilding(world, catalog, planet, 'metalMine');
    const state = retentionOf(world) ?? ensureRetention(world)!;
    grantItem(state, 'boostCell', 1);
    accelerate(world, empire, 'building', planet.id);
    expect(building.finishAt).toBeLessThanOrEqual(world.nowMs);
    expect(state.items.boostCell).toBe(0);
  });
});
