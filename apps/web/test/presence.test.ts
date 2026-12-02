import { catalog } from '@ogame/data';
import { createWorld, DEFAULT_CONFIG, enqueueBuilding, Simulation } from '@ogame/sim';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildReturnRecap,
  capturePresence,
  loadPresence,
  presenceKey,
  savePresence,
  RETURN_RECAP_OPEN_MIN_AWAY_MS,
  RETURN_RECAP_REOPEN_MIN_AWAY_MS,
} from '../src/session/presence.ts';

const WALL = 1_700_000_000_000;
const MINUTE = 60_000;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const OPEN = RETURN_RECAP_OPEN_MIN_AWAY_MS;
const REOPEN = RETURN_RECAP_REOPEN_MIN_AWAY_MS;

function newWorld(seed: number) {
  const world = createWorld({ ...DEFAULT_CONFIG, seed, empireCount: 2, humanEmpireId: 0 }, catalog);
  return { world, sim: new Simulation(world, catalog) };
}

afterEach(() => {
  localStorage.clear();
});

describe('récapitulatif de retour', () => {
  it('compte la production écoulée et les constructions terminées', () => {
    const { world, sim } = newWorld(901);
    const planet = world.planets.find((item) => item.ownerId === 0);
    if (planet === undefined) throw new Error('capitale absente');
    enqueueBuilding(world, catalog, planet, 'metalMine');
    const before = capturePresence(world, 0, WALL);
    const levelBefore = planet.buildings.metalMine;

    sim.advanceTo(5 * HOUR);
    const recap = buildReturnRecap(before, world, 0, WALL + 5 * HOUR, OPEN);

    expect(recap).not.toBeNull();
    if (recap === null) return;
    expect(recap.resources.metal).toBeGreaterThan(0);
    expect(planet.buildings.metalMine).toBe(levelBefore + 1);
    expect(recap.buildings).toContainEqual({
      planetName: planet.name,
      buildingId: 'metalMine',
      level: levelBefore + 1,
    });
  });

  it('liste les unités dont la commande de chantier s’est terminée pendant l’absence', () => {
    const { world, sim } = newWorld(902);
    const planet = world.planets.find((item) => item.ownerId === 0);
    if (planet === undefined) throw new Error('capitale absente');
    const before = capturePresence(world, 0, WALL);
    before.shipyardOrders.push({
      planetName: planet.name,
      unitId: 'lightFighter',
      count: 4,
      finishAt: HOUR,
    });

    sim.advanceTo(5 * HOUR);
    const recap = buildReturnRecap(before, world, 0, WALL + 5 * HOUR, OPEN);

    expect(recap?.units).toContainEqual({
      planetName: planet.name,
      unitId: 'lightFighter',
      count: 4,
    });
  });

  it('signale les recherches montées pendant l’absence', () => {
    const { world, sim } = newWorld(903);
    const before = capturePresence(world, 0, WALL);
    const empire = world.empires[0];
    if (empire === undefined) throw new Error('empire absent');
    sim.advanceTo(5 * HOUR);
    empire.research.energyTechnology = 2;

    const recap = buildReturnRecap(before, world, 0, WALL + 5 * HOUR, OPEN);
    expect(recap?.research).toContainEqual({ researchId: 'energyTechnology', level: 2 });
  });

  it('se déclenche après 4 h pour un onglet resté ouvert', () => {
    const { world, sim } = newWorld(907);
    const before = capturePresence(world, 0, WALL);
    sim.advanceTo(4 * HOUR + MINUTE);
    expect(buildReturnRecap(before, world, 0, WALL + 4 * HOUR + MINUTE, OPEN)).not.toBeNull();
  });

  it('reste silencieux avant 4 h ou avant 4 jours après réouverture', () => {
    const short = newWorld(908);
    const shortBefore = capturePresence(short.world, 0, WALL);
    short.sim.advanceTo(4 * HOUR - MINUTE);
    expect(
      buildReturnRecap(shortBefore, short.world, 0, WALL + 4 * HOUR - MINUTE, OPEN),
    ).toBeNull();

    const closed = newWorld(909);
    const closedBefore = capturePresence(closed.world, 0, WALL);
    closed.sim.advanceTo(4 * DAY - HOUR);
    expect(
      buildReturnRecap(closedBefore, closed.world, 0, WALL + 4 * DAY - HOUR, REOPEN),
    ).toBeNull();
  });

  it('se déclenche après 4 jours pour un onglet fermé puis rouvert', () => {
    const { world, sim } = newWorld(910);
    const before = capturePresence(world, 0, WALL);
    sim.advanceTo(4 * DAY + HOUR);
    expect(buildReturnRecap(before, world, 0, WALL + 4 * DAY + HOUR, REOPEN)).not.toBeNull();
  });

  it('reste silencieux si la partie a changé ou si l’état n’a pas avancé', () => {
    const { world } = newWorld(904);
    const before = capturePresence(world, 0, WALL);
    expect(buildReturnRecap(before, world, 0, WALL + 5 * HOUR, OPEN)).toBeNull();
    expect(buildReturnRecap({ ...before, seed: 999 }, world, 0, WALL + 5 * HOUR, OPEN)).toBeNull();
  });

  it('persiste et relit l’instantané, et ignore un contenu corrompu', () => {
    const { world } = newWorld(905);
    const snapshot = capturePresence(world, 0, WALL);
    savePresence(snapshot);
    expect(loadPresence(world.seed, 0)).toEqual(snapshot);

    localStorage.setItem(presenceKey(world.seed, 0), '{"version":1}');
    expect(loadPresence(world.seed, 0)).toBeNull();

    localStorage.setItem(presenceKey(world.seed, 0), 'pas du json');
    expect(loadPresence(world.seed, 0)).toBeNull();
  });
});
