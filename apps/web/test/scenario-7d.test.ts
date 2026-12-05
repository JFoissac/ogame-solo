import { describe, expect, it } from 'vitest';
import { DAY_MS, distance, hashWorld } from '@ogame/sim';
import { LocalGameSession } from '../src/session/localSession.ts';
import { MemorySaveStore } from '../src/session/save.ts';

/**
 * Fixture de scénario : les ressources sont créditées directement pour rendre
 * le parcours de 7 jours reproductible sans attendre une économie réelle.
 * Ce n'est pas une mécanique de jeu ; les actions sont bien des commandes du
 * port GameSession et le déterminisme est comparé au hash.
 */
const WALL = 1_700_000_000_000;

async function advanceToDay(session: LocalGameSession, day: number): Promise<void> {
  const target = day * DAY_MS;
  const remaining = target - session.getView().world.nowMs;
  if (remaining > 0) await session.advanceBy(remaining);
}

async function prepare(session: LocalGameSession): Promise<{ pid: number; step: (command: Parameters<LocalGameSession['command']>[0]) => Promise<void> }> {
  await session.newGame({ seed: 42, empireId: 0 });
  const pid = session.getView().selectedPlanetId;
  const world = session.getView().world;
  const planet = world.planets.find((item) => item.id === pid);
  if (planet === undefined) throw new Error('planète capitale absente');
  planet.resources = { metal: 500_000_000, crystal: 500_000_000, deuterium: 500_000_000 };
  planet.buildings.metalStorage = 10;
  planet.buildings.crystalStorage = 10;
  planet.buildings.deuteriumTank = 10;
  await session.command({ type: 'selectPlanet', planetId: pid });

  const step = async (command: Parameters<LocalGameSession['command']>[0]): Promise<void> => {
    const result = await session.command(command);
    expect(result).toMatchObject({ ok: true });
    await session.advanceBy(6 * 3_600_000);
  };

  for (const buildingId of [
    'roboticsFactory',
    'roboticsFactory',
    'researchLab',
    'shipyard',
    'shipyard',
  ] as const) {
    await step({ type: 'enqueueBuilding', planetId: pid, buildingId });
  }
  await step({ type: 'enqueueResearch', researchId: 'energyTechnology' });
  await step({ type: 'enqueueResearch', researchId: 'combustionDrive' });
  await step({ type: 'enqueueUnit', planetId: pid, unitId: 'lightFighter', count: 10 });
  await advanceToDay(session, 3);
  return { pid, step };
}

async function runScenario(reloadAtDay3: boolean): Promise<{ hash: string; session: LocalGameSession; pid: number }> {
  let session = new LocalGameSession({ store: new MemorySaveStore(), now: () => WALL });
  const { pid } = await prepare(session);
  const snapshot = await session.exportSave();

  if (reloadAtDay3) {
    const reloaded = new LocalGameSession({ store: new MemorySaveStore(), now: () => WALL });
    await reloaded.importSave(snapshot);
    session = reloaded;
  }

  const view = session.getView();
  const origin = view.world.planets.find((item) => item.id === pid);
  if (origin === undefined) throw new Error('planète capitale absente après reprise');
  const target = view.world.planets
    .filter((item) => item.ownerId !== 0)
    .sort((a, b) => distance(origin.coord, a.coord) - distance(origin.coord, b.coord))[0];
  if (target === undefined) throw new Error('aucune cible ennemie');

  const launched = await session.command({
    type: 'launchFleet',
    planetId: pid,
    mission: 'attack',
    target: { planetId: target.id, coord: target.coord },
    ships: { lightFighter: 10 },
    cargo: { metal: 0, crystal: 0, deuterium: 0 },
    speedPercent: 100,
  });
  expect(launched.ok).toBe(true);

  await advanceToDay(session, 7);
  expect(session.getView().world.nowMs).toBe(7 * DAY_MS);
  return { hash: hashWorld(session.getView().world), session, pid };
}

describe('scénario 7 jours', () => {
  it('construit, recherche, attaque, sauvegarde au jour 3 et reprend au même hash', async () => {
    const continuous = await runScenario(false);
    const reloaded = await runScenario(true);
    expect(reloaded.hash).toBe(continuous.hash);

    const world = continuous.session.getView().world;
    const planet = world.planets.find((item) => item.id === continuous.pid);
    expect(planet?.buildings.roboticsFactory).toBe(3);
    expect(planet?.buildings.researchLab).toBe(1);
    expect(planet?.buildings.shipyard).toBe(2);
    expect(world.empires[0]?.research.energyTechnology).toBe(1);
    expect(world.empires[0]?.research.combustionDrive).toBe(1);
    expect(world.empires[0]?.stats.shipsBuilt).toBe(10);
    expect(world.empires[0]?.stats.attacksLaunched).toBe(1);
    expect(planet?.ships.lightFighter).toBe(10);

    const playerCombats = world.combats.filter(
      (combat) => combat.attackerId === 0 || combat.defenderId === 0,
    );
    expect(playerCombats.length).toBeGreaterThan(0);
    expect(world.journal.some((entry) => entry.kind === 'construction')).toBe(true);
    expect(world.journal.some((entry) => entry.kind === 'research')).toBe(true);
    expect(world.journal.some((entry) => entry.kind === 'combat')).toBe(true);

    // Hash épinglé après passage de la galaxie à 80 systèmes / 4 secteurs.
    // Réépinglé : tuning branché (journée calme 12 %, embuscade 13 %).
    expect(continuous.hash).toBe('231bc90066a32d7c');
  });

  it('refuse la même attaque sans vaisseaux, sans mutation de file', async () => {
    const session = new LocalGameSession({ store: new MemorySaveStore(), now: () => WALL });
    await session.newGame({ seed: 42, empireId: 0 });
    const view = session.getView();
    const pid = view.selectedPlanetId;
    const target = view.world.planets.find((item) => item.ownerId !== 0);
    if (target === undefined) throw new Error('aucune cible');
    const before = JSON.stringify(view.world.planets.find((item) => item.id === pid)?.ships);
    const result = await session.command({
      type: 'launchFleet',
      planetId: pid,
      mission: 'attack',
      target: { planetId: target.id, coord: target.coord },
      ships: { lightFighter: 1 },
      cargo: { metal: 0, crystal: 0, deuterium: 0 },
      speedPercent: 100,
    });
    expect(result.ok).toBe(false);
    expect(session.getView().world.fleets).toHaveLength(0);
    expect(JSON.stringify(session.getView().world.planets.find((item) => item.id === pid)?.ships)).toBe(before);
  });
});
