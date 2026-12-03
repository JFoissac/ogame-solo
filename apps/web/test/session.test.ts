import { describe, expect, it } from 'vitest';
import { hashWorld, DAY_MS } from '@ogame/sim';
import { LocalGameSession } from '../src/session/localSession.ts';
import { MemorySaveStore } from '../src/session/save.ts';
import { LATEST_CHANGELOG } from '../src/changelog.ts';

function sessionAt(store: MemorySaveStore, wall: { value: number }): LocalGameSession {
  return new LocalGameSession({ store, now: () => wall.value });
}

describe('session locale', () => {
  it('nouvelle partie, commande, file', async () => {
    const wall = { value: 1_700_000_000_000 };
    const session = sessionAt(new MemorySaveStore(), wall);
    await session.newGame({ seed: 42, empireId: 0 });
    const view = session.getView();
    expect(view.playerEmpireId).toBe(0);
    expect(view.selectedPlanetId).toBeGreaterThan(0);
    const result = await session.command({
      type: 'enqueueBuilding',
      planetId: view.selectedPlanetId,
      buildingId: 'metalMine',
    });
    expect(result.ok).toBe(true);
    const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
    expect(planet?.buildingQueue).toHaveLength(1);
  });

  it('le niveau ne change qu’à la fin du minuteur, et l’empilement est accepté', async () => {
    const wall = { value: 1_700_000_000_000 };
    const session = sessionAt(new MemorySaveStore(), wall);
    await session.newGame({ seed: 42, empireId: 0 });
    const view = session.getView();
    const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
    if (planet === undefined) throw new Error('planète absente');
    const initialLevel = planet.buildings.metalMine;
    const result = await session.command({
      type: 'enqueueBuilding',
      planetId: planet.id,
      buildingId: 'metalMine',
    });
    expect(result.ok).toBe(true);
    const order = planet.buildingQueue[0];
    if (order === undefined) throw new Error('file vide');
    expect(order.durationMs).toBeGreaterThanOrEqual(30_000);
    expect(planet.buildings.metalMine).toBe(initialLevel);
    const preview = session.getPreviews().buildings.find((option) => option.id === 'metalMine');
    expect(preview?.level).toBe(initialLevel);
    // Le niveau visé tient déjà compte de l'ordre en file.
    expect(preview?.targetLevel).toBe(initialLevel + 2);
    expect(preview?.blockers).not.toContain('Déjà en file de construction');

    const second = await session.command({
      type: 'enqueueBuilding',
      planetId: planet.id,
      buildingId: 'metalMine',
    });
    expect(second.ok).toBe(true);
    expect(planet.buildingQueue).toHaveLength(2);

    await session.advanceBy(order.durationMs - 1);
    expect(planet.buildings.metalMine).toBe(initialLevel);
    await session.advanceBy(1);
    expect(planet.buildings.metalMine).toBe(initialLevel + 1);
  });

  it('commandement refusé : aucune mutation de file', async () => {    const wall = { value: 1_700_000_000_000 };
    const session = sessionAt(new MemorySaveStore(), wall);
    await session.newGame({ seed: 42, empireId: 0 });
    const view = session.getView();
    const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
    if (planet === undefined) throw new Error('planète absente');
    planet.resources = { metal: 0, crystal: 0, deuterium: 0 };
    const result = await session.command({
      type: 'enqueueBuilding',
      planetId: planet.id,
      buildingId: 'metalMine',
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('RESOURCES');
    expect(planet.buildingQueue).toHaveLength(0);
    expect(planet.resources).toEqual({ metal: 0, crystal: 0, deuterium: 0 });
  });

  it('sauvegarde puis rechargement : hash identique', async () => {
    const wall = { value: 1_700_000_000_000 };
    const store = new MemorySaveStore();
    const first = sessionAt(store, wall);
    await first.newGame({ seed: 42, empireId: 0 });
    await first.advanceBy(3_600_000);
    const firstHash = hashWorld(first.getView().world);
    const second = sessionAt(store, wall);
    const loaded = await second.load();
    expect(loaded.status).toBe('loaded');
    expect(hashWorld(second.getView().world)).toBe(firstHash);
  });

  it('rattrapage hors ligne : identique à une avance directe (30/90/365 j)', async () => {
    for (const days of [30, 90, 365]) {
      const wall = { value: 1_700_000_000_000 };
      const store = new MemorySaveStore();
      const first = sessionAt(store, wall);
      await first.newGame({ seed: 42, empireId: 0 });
      const t0 = JSON.parse(await first.exportSave()) as unknown;
      await first.advanceBy(days * DAY_MS);
      const direct = hashWorld(first.getView().world);

      const freshStore = new MemorySaveStore();
      await freshStore.set('autosave', t0 as never);
      const wall2 = { value: 1_700_000_000_000 + days * DAY_MS };
      const second = sessionAt(freshStore, wall2);
      const loaded = await second.load();
      expect(loaded.status).toBe('loaded');
      expect(hashWorld(second.getView().world)).toBe(direct);
    }
  });

  it('horloge en arrière : aucun temps appliqué, avertissement', async () => {
    const store = new MemorySaveStore();
    const wall = { value: 1_700_000_000_000 };
    const first = sessionAt(store, wall);
    await first.newGame({ seed: 42, empireId: 0 });
    wall.value -= 60_000;
    const second = sessionAt(store, wall);
    const loaded = await second.load();
    expect(loaded.status).toBe('loaded');
    expect(loaded.warnings?.some((warning) => warning.includes('arrière'))).toBe(true);
  });

  it('aperçus : unité et vol sans mutation', async () => {
    const wall = { value: 1_700_000_000_000 };
    const session = sessionAt(new MemorySaveStore(), wall);
    await session.newGame({ seed: 42, empireId: 0 });
    const view = session.getView();
    const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
    if (planet === undefined) throw new Error('planète absente');
    const preview = session.previewUnit(planet.id, 'lightFighter', 5);
    expect(preview.cost.metal).toBe(15_000_000);
    expect(preview.durationMs).toBeGreaterThan(0);
    const before = hashWorld(view.world);
    expect(session.previewUnit(planet.id, 'lightFighter', 5).cost).toEqual(preview.cost);
    expect(hashWorld(view.world)).toBe(before);
  });

  it('export/import aller-retour : hash identique', async () => {
    const wall = { value: 1_700_000_000_000 };
    const session = sessionAt(new MemorySaveStore(), wall);
    await session.newGame({ seed: 7, empireId: 3 });
    await session.advanceBy(DAY_MS);
    const snapshot = await session.exportSave();
    const other = sessionAt(new MemorySaveStore(), wall);
    await other.importSave(snapshot);
    expect(hashWorld(other.getView().world)).toBe(hashWorld(session.getView().world));
  });

  it('sauvegarde corrompue : erreur explicite, monde non remplacé', async () => {
    const store = new MemorySaveStore();
    await store.set(
      'autosave',
      { schemaVersion: 1, world: { saveVersion: 99 } } as unknown as Parameters<typeof store.set>[1],
    );
    const session = sessionAt(store, { value: 1_700_000_000_000 });
    const loaded = await session.load();
    expect(loaded.status).toBe('error');
    expect(loaded.message).toContain('Version de monde incompatible');
  });

  it('import invalide : aucune mutation du monde courant', async () => {
    const wall = { value: 1_700_000_000_000 };
    const session = sessionAt(new MemorySaveStore(), wall);
    await session.newGame({ seed: 42, empireId: 0 });
    const before = hashWorld(session.getView().world);
    await expect(session.importSave('{"schemaVersion":1}')).rejects.toThrow();
    expect(hashWorld(session.getView().world)).toBe(before);
  });

  it('lecture seule : commandes et remplacements refusés', async () => {
    const wall = { value: 1_700_000_000_000 };
    const session = sessionAt(new MemorySaveStore(), wall);
    await session.newGame({ seed: 42, empireId: 0 });
    const pid = session.getView().selectedPlanetId;
    session.setReadOnly(true);
    const result = await session.command({ type: 'enqueueBuilding', planetId: pid, buildingId: 'metalMine' });
    expect(result.ok).toBe(false);
    await expect(session.newGame({ seed: 1, empireId: 0 })).rejects.toThrow();
    await expect(session.reset()).rejects.toThrow();
    expect(session.getView().readOnly).toBe(true);
  });

  it('échelle de debug : ×N seulement quand l’onglet est visible', async () => {
    const wall = { value: 1_700_000_000_000 };
    const session = sessionAt(new MemorySaveStore(), wall);
    await session.newGame({ seed: 42, empireId: 0 });
    session.setTimeScale(3600);
    const before = session.getView().world.nowMs;
    wall.value += 1000;
    await session.refresh();
    expect(session.getView().world.nowMs).toBe(before + 3_600_000);

    const visible = session.getView().world.nowMs;
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    wall.value += 1000;
    await session.refresh();
    expect(session.getView().world.nowMs).toBe(visible + 1000);
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
  });
});

describe('changelog local', () => {
  it('nouveau monde : version courante lue ; ancien monde sans clé reste éligible', async () => {
    const wall = { value: 1_700_000_000_000 };
    const store = new MemorySaveStore();
    localStorage.removeItem('hs-changelog-seen');
    const first = sessionAt(store, wall);
    await first.newGame({ seed: 42, empireId: 0 });
    expect(first.changelogSeen).toBe(LATEST_CHANGELOG.version);
    expect(first.changelogEligible).toBe(false);

    localStorage.removeItem('hs-changelog-seen');
    const second = sessionAt(store, wall);
    const loaded = await second.load();
    expect(loaded.status).toBe('loaded');
    expect(second.changelogEligible).toBe(true);
    expect(second.changelogSeen).toBeNull();
  });
});
