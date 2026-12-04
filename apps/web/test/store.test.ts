import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { catalog } from '@ogame/data';
import { createWorld, DEFAULT_CONFIG } from '@ogame/sim';
import {
  AUTOSAVE_KEY,
  IndexedDbSaveStore,
  MANUAL_KEY,
  MemorySaveStore,
  validateEnvelope,
  type SaveStore,
} from '../src/session/save.ts';
import type { SaveEnvelopeV1 } from '../src/session/types.ts';

function envelope(seed = 42): SaveEnvelopeV1 {
  const world = createWorld({ ...DEFAULT_CONFIG, seed, empireCount: 10, humanEmpireId: 0 }, catalog);
  return {
    schemaVersion: 1,
    savedAtWallMs: 1_700_000_000_000,
    gameEpochWallMs: 1_700_000_000_000,
    world,
    humanEmpireId: 0,
    lastSeenAtGameMs: 0,
    selectedPlanetId: world.planets[0]?.id ?? 1,
    timeScale: 1,
    commandLog: [],
  };
}

async function exercise(store: SaveStore): Promise<void> {
  expect(await store.get(AUTOSAVE_KEY)).toBeNull();
  const value = envelope();
  await store.set(AUTOSAVE_KEY, value);
  const read = await store.get(AUTOSAVE_KEY);
  expect(read).not.toBeNull();
  const second = envelope(7);
  await store.set(MANUAL_KEY, second);
  expect(await store.get(MANUAL_KEY)).not.toBeNull();
  await store.clear();
  expect(await store.get(AUTOSAVE_KEY)).toBeNull();
  expect(await store.get(MANUAL_KEY)).toBeNull();
}

describe('magasins de sauvegarde', () => {
  afterEach(async () => {
    const store = new IndexedDbSaveStore();
    await store.clear();
  });

  it('mémoire : set/get/clear, sans partage de référence', async () => {
    const store = new MemorySaveStore();
    await exercise(store);
    const value = envelope();
    await store.set(AUTOSAVE_KEY, value);
    const read = (await store.get(AUTOSAVE_KEY)) as SaveEnvelopeV1;
    expect(read).not.toBe(value);
    expect(read.world.seed).toBe(42);
  });

  it('IndexedDB : set/get/clear', async () => {
    await exercise(new IndexedDbSaveStore());
  });

  it('valide une enveloppe et refuse les versions incompatibles', () => {
    const value = envelope();
    expect(validateEnvelope(value).ok).toBe(true);
    expect(validateEnvelope({ ...value, schemaVersion: 2 }).ok).toBe(false);
    expect(validateEnvelope({ ...value, humanEmpireId: 99 }).ok).toBe(false);
    expect(validateEnvelope({ ...value, selectedPlanetId: 999_999 }).ok).toBe(false);
    expect(validateEnvelope({ ...value, timeScale: 5 }).ok).toBe(false);
    const badWorld = { ...value, world: { ...value.world, saveVersion: 1 } };
    expect(validateEnvelope(badWorld).ok).toBe(false);
  });

  it('accepte et migre une enveloppe v2', () => {
    const value = envelope();
    const raw = JSON.parse(JSON.stringify(value)) as SaveEnvelopeV1;
    raw.world.saveVersion = 2;
    const world = raw.world as Partial<SaveEnvelopeV1['world']>;
    delete world.ai;
    delete world.director;
    for (const empire of world.empires ?? []) {
      const partial = empire as Partial<typeof empire>;
      delete partial.intel;
      delete partial.memory;
      delete partial.plan;
      delete partial.foundedAt;
      delete partial.lastFleetAt;
      delete partial.lastCombatAt;
      delete partial.lastColonyAt;
      delete partial.lastTransportAt;
      for (const relation of Object.values(empire.relations)) {
        delete (relation as Partial<typeof relation>).lastBetrayalAt;
      }
    }
    const validated = validateEnvelope(raw);
    expect(validated.ok).toBe(true);
    expect(validated.envelope?.world.saveVersion).toBe(13);
    expect(validated.warnings?.length).toBeGreaterThan(0);
  });
});
