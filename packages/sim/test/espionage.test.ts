import { describe, expect, it } from 'vitest';
import { catalog } from '@ogame/data';
import {
  hashWorld,
  launchFleet,
  playerObservationForCoord,
  playerObservationForPlanet,
  totalShips,
} from '../src/index.ts';
import type { World } from '../src/types.ts';
import { clearBuildings, home, setResources, sim, testWorld } from './helpers.ts';

function prepare(): { world: World; origin: ReturnType<typeof home>; target: ReturnType<typeof home> } {
  const world = testWorld(2);
  world.humanEmpireId = 0;
  const origin = home(world, 0);
  const target = home(world, 1);
  clearBuildings(origin);
  clearBuildings(target);
  setResources(origin, 10_000_000, 10_000_000, 10_000_000);
  setResources(target, 9_000_000, 6_789_000, 1_234_000);
  origin.lastAccrualMs = 0;
  target.lastAccrualMs = 0;
  origin.ships.espionageProbe = 4;
  target.ships.lightFighter = 3;
  target.ships.cruiser = 1;
  target.defenses.rocketLauncher = 2;
  target.defenses.lightLaser = 1;
  return { world, origin, target };
}

function scan(world: World, origin: ReturnType<typeof home>, target: ReturnType<typeof home>): void {
  launchFleet(
    world,
    catalog,
    0,
    origin.id,
    { planetId: target.id, coord: target.coord },
    'espionage',
    { espionageProbe: 1 },
    { metal: 0, crystal: 0, deuterium: 0 },
    100,
  );
  const fleet = world.fleets[world.fleets.length - 1];
  if (fleet === undefined) throw new Error('flotte absente');
  sim(world).advanceTo(fleet.arriveAt);
}

describe('brouillard joueur et espionnage détaillé (B15/B3)', () => {
  it('une planète jamais observée n’expose ni flotte ni défenses ni ressources', () => {
    const { world, target } = prepare();
    expect(playerObservationForPlanet(world, 0, target.id)).toBeNull();
    expect(playerObservationForCoord(world, 0, target.coord)).toBeNull();
  });

  it('ne réutilise pas l’intel des IA comme brouillard joueur', () => {
    const { world, target } = prepare();
    const player = world.empires[0];
    if (player === undefined) throw new Error('joueur absent');
    // Une IA (ou le joueur en tant qu'estimation IA) peut avoir de l'intel :
    // elle ne doit jamais alimenter le brouillard joueur.
    player.intel['1'] = {
      empireId: 1,
      power: 999_000,
      planets: 1,
      updatedAt: world.nowMs,
      planetsIntel: {
        [String(target.id)]: {
          planetId: target.id,
          observedAt: world.nowMs,
          militaryPower: 999_000,
          resources: 999_000_000,
        },
      },
    };
    expect(playerObservationForPlanet(world, 0, target.id)).toBeNull();
  });

  it('la projection de brouillard ne change pas le hash de simulation', () => {
    const { world, target } = prepare();
    const before = hashWorld(world);
    playerObservationForPlanet(world, 0, target.id);
    playerObservationForCoord(world, 0, target.coord);
    expect(hashWorld(world)).toBe(before);
  });

  it('une sonde crée un rapport daté, structuré, sans mouvement futur, rejoué à l’identique', () => {
    const run = (): { report: unknown; hash: string } => {
      const { world, origin, target } = prepare();
      scan(world, origin, target);
      const report = world.missionReports.find((entry) => entry.mission === 'espionage');
      return { report, hash: hashWorld(world) };
    };
    const first = run();
    const second = run();
    expect(first.hash).toBe(second.hash);
    expect(JSON.stringify(first.report)).toBe(JSON.stringify(second.report));

    const { world, origin, target } = prepare();
    scan(world, origin, target);
    const observation = playerObservationForPlanet(world, 0, target.id);
    expect(observation).not.toBeNull();
    if (observation === null) return;
    const { detail } = observation;
    expect(observation.ageMs).toBe(0);
    expect(detail.observedAt).toBe(world.nowMs);
    expect(detail.source).toBe('espionage');
    expect(detail.ships).toEqual({ lightFighter: 3, cruiser: 1 });
    expect(detail.defenses).toEqual({ rocketLauncher: 2, lightLaser: 1 });
    // Les ressources sont celles du scan, en milli-unités, jamais arrondies.
    expect(detail.resources.metal).toBeGreaterThanOrEqual(9_000_000);
    expect(detail.resources.crystal).toBeGreaterThan(6_700_000);
    // Aucun mouvement futur ni flotte en vol dans le rapport.
    expect(detail).not.toHaveProperty('fleets');
    expect(detail).not.toHaveProperty('incoming');
    expect(totalShips(detail.ships)).toBe(4);
  });

  it('une nouvelle sonde met à jour l’observation et son âge vieillit', () => {
    const { world, origin, target } = prepare();
    scan(world, origin, target);
    const first = playerObservationForPlanet(world, 0, target.id);
    expect(first?.detail.ships.cruiser).toBe(1);

    target.ships.cruiser = 4;
    sim(world).advanceTo(world.nowMs + 2 * 3_600_000);
    scan(world, origin, target);
    const second = playerObservationForPlanet(world, 0, target.id);
    expect(second?.detail.ships.cruiser).toBe(4);
    expect(second?.ageMs).toBe(0);

    sim(world).advanceTo(world.nowMs + 3 * 3_600_000);
    const aged = playerObservationForPlanet(world, 0, target.id);
    expect(aged?.ageMs).toBe(3 * 3_600_000);
    expect(world.missionReports.filter((entry) => entry.mission === 'espionage')).toHaveLength(2);
  });
});
