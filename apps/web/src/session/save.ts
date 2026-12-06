import { catalog } from '@ogame/data';
import { migrateWorld } from '@ogame/sim';
import type { SaveEnvelopeV1 } from './types.ts';

export const DB_NAME = 'heritage-stellaire';
export const STORE_NAME = 'saves';
export const AUTOSAVE_KEY = 'autosave';
export const MANUAL_KEY = 'manual';

export interface SaveStore {
  get(key: string): Promise<unknown>;
  set(key: string, value: SaveEnvelopeV1): Promise<void>;
  clear(): Promise<void>;
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB indisponible'));
  });
}

export class IndexedDbSaveStore implements SaveStore {
  async get(key: string): Promise<unknown> {
    const db = await openDatabase();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const request = tx.objectStore(STORE_NAME).get(key);
        request.onsuccess = () => resolve(request.result ?? null);
        request.onerror = () => reject(request.error ?? new Error('Lecture IndexedDB échouée'));
      });
    } finally {
      db.close();
    }
  }

  async set(key: string, value: SaveEnvelopeV1): Promise<void> {
    const db = await openDatabase();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(value, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Écriture IndexedDB échouée'));
      });
    } finally {
      db.close();
    }
  }

  async clear(): Promise<void> {
    const db = await openDatabase();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Effacement IndexedDB échoué'));
      });
    } finally {
      db.close();
    }
  }
}

export class MemorySaveStore implements SaveStore {
  private readonly values = new Map<string, unknown>();

  get(key: string): Promise<unknown> {
    return Promise.resolve(this.values.get(key) ?? null);
  }

  set(key: string, value: SaveEnvelopeV1): Promise<void> {
    const copy: unknown = JSON.parse(JSON.stringify(value));
    this.values.set(key, copy);
    return Promise.resolve();
  }

  clear(): Promise<void> {
    this.values.clear();
    return Promise.resolve();
  }
}

export interface ValidationResult {
  ok: boolean;
  message?: string;
  envelope?: SaveEnvelopeV1;
  warnings?: string[];
}

export function validateEnvelope(value: unknown): ValidationResult {
  if (value === null || typeof value !== 'object') {
    return { ok: false, message: 'Sauvegarde vide ou illisible.' };
  }
  const envelope = value as Partial<SaveEnvelopeV1>;
  if (envelope.schemaVersion !== 1) {
    return { ok: false, message: `Schéma de sauvegarde inconnu (${String(envelope.schemaVersion)}).` };
  }
  if (envelope.world === undefined || typeof envelope.world !== 'object') {
    return { ok: false, message: 'Monde absent de la sauvegarde.' };
  }
  const world = envelope.world;
  if (
    world.saveVersion !== 2 &&
    world.saveVersion !== 3 &&
    world.saveVersion !== 4 &&
    world.saveVersion !== 5 &&
    world.saveVersion !== 6 &&
    world.saveVersion !== 7 &&
    world.saveVersion !== 8 &&
    world.saveVersion !== 9 &&
    world.saveVersion !== 10 &&
    world.saveVersion !== 11 &&
    world.saveVersion !== 12 &&
    world.saveVersion !== 13 &&
    world.saveVersion !== 14 &&
    world.saveVersion !== 15 &&
    world.saveVersion !== 16 &&
    world.saveVersion !== 17 &&
    world.saveVersion !== 19
  ) {
    return { ok: false, message: `Version de monde incompatible (${String(world.saveVersion)}).` };
  }
  let migratedWorld = world;
  let warnings: string[] = [];
  try {
    const migration = migrateWorld(world);
    migratedWorld = migration.world;
    warnings = migration.warnings;
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : String(error),
    };
  }
  const normalized = { ...envelope, world: migratedWorld };
  if (migratedWorld.catalogVersion !== catalog.version) {
    return {
      ok: false,
      message: `Catalogue incompatible (${String(migratedWorld.catalogVersion)} ≠ ${catalog.version}).`,
    };
  }
  if (!Number.isInteger(migratedWorld.nowMs) || migratedWorld.nowMs < 0) {
    return { ok: false, message: 'Date de jeu invalide.' };
  }
  if (!Array.isArray(migratedWorld.planets) || !Array.isArray(migratedWorld.empires)) {
    return { ok: false, message: 'Monde incomplet (planètes ou empires absents).' };
  }
  if (
    typeof envelope.humanEmpireId !== 'number' ||
    !Number.isInteger(envelope.humanEmpireId) ||
    envelope.humanEmpireId < 0 ||
    envelope.humanEmpireId >= migratedWorld.empires.length
  ) {
    return { ok: false, message: 'Empire joueur hors bornes.' };
  }
  if (envelope.humanEmpireId !== migratedWorld.humanEmpireId) {
    return { ok: false, message: 'Empire joueur incohérent.' };
  }
  const selectedPlanet =
    Number.isInteger(envelope.selectedPlanetId)
      ? migratedWorld.planets.find((planet) => planet.id === envelope.selectedPlanetId)
      : undefined;
  if (selectedPlanet === undefined || selectedPlanet.ownerId !== envelope.humanEmpireId) {
    return { ok: false, message: 'Planète sélectionnée absente ou étrangère.' };
  }
  if (
    typeof envelope.lastSeenAtGameMs !== 'number' ||
    !Number.isInteger(envelope.lastSeenAtGameMs) ||
    envelope.lastSeenAtGameMs < 0
  ) {
    return { ok: false, message: 'Dernière visite invalide.' };
  }
  if (envelope.timeScale !== 1 && envelope.timeScale !== 60 && envelope.timeScale !== 600 && envelope.timeScale !== 3600) {
    return { ok: false, message: 'Échelle de temps invalide.' };
  }
  if (!Array.isArray(envelope.commandLog)) {
    return { ok: false, message: 'Journal de commandes invalide.' };
  }
  if (!Number.isFinite(envelope.savedAtWallMs)) {
    return { ok: false, message: 'Horodatage de sauvegarde invalide.' };
  }
  return {
    ok: true,
    envelope: normalized as SaveEnvelopeV1,
    warnings,
  };
}
