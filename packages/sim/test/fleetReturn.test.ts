import { describe, expect, it } from 'vitest';
import { catalog } from '@ogame/data';
import {
  fleetInvariantViolations,
  launchFleet,
  planetCapacity,
  recallFleet,
  zeroResources,
} from '../src/index.ts';
import { clearBuildings, home, setResources, sim, testWorld } from './helpers.ts';

function lastReport(world: ReturnType<typeof testWorld>, fleetId: number) {
  return [...world.missionReports].reverse().find((report) => report.fleetId === fleetId);
}

describe('retour de flotte (lot A)', () => {
  it('attaque gagnée : butin crédité, rapport complété et flotte supprimée', () => {
    const world = testWorld(2);
    const origin = home(world, 0);
    const target = home(world, 1);
    clearBuildings(origin);
    setResources(origin, 1_000_000, 1_000_000, 1_000_000);
    origin.lastAccrualMs = 0;
    origin.ships.lightFighter = 10;
    setResources(target, 100_000_000, 100_000_000, 100_000_000);
    target.lastAccrualMs = 0;
    const metalBefore = origin.resources.metal;

    const fleet = launchFleet(
      world,
      catalog,
      0,
      origin.id,
      { planetId: target.id, coord: target.coord },
      'attack',
      { lightFighter: 10 },
    );
    sim(world).advanceTo(fleet.arriveAt);

    const attack = lastReport(world, fleet.id);
    expect(attack).toBeDefined();
    expect(attack?.outcome).toBe('success');
    expect(attack?.returnedAt).toBeNull();
    expect(attack?.shipsReturned).toBe(0);
    expect(fleet.status).toBe('returning');
    expect(fleetInvariantViolations(world)).toEqual([]);

    sim(world).advanceTo(fleet.returnAt ?? fleet.arriveAt);

    expect(world.fleets).toHaveLength(0);
    expect(origin.resources.metal).toBeGreaterThan(metalBefore);
    const updated = lastReport(world, fleet.id);
    expect(updated?.returnedAt).toBe(world.nowMs);
    expect(updated?.shipsReturned).toBeGreaterThan(0);
    expect(updated?.lootCredited.metal).toBeGreaterThan(0);
    expect(
      world.journal.some(
        (entry) => entry.kind === 'raid' && entry.text.includes('Retour de flotte'),
      ),
    ).toBe(true);
    expect(fleetInvariantViolations(world)).toEqual([]);
  });

  it('transport : aucun faux débordement, la livraison n’est pas la soute', () => {
    const world = testWorld(2);
    const origin = home(world, 0);
    const target = home(world, 1);
    clearBuildings(origin);
    setResources(origin, 1_000_000_000, 1_000_000_000, 1_000_000_000);
    origin.lastAccrualMs = 0;
    origin.ships.smallCargo = 5;
    const delivered = { metal: 3_000_000, crystal: 1_000_000, deuterium: 0 };
    const targetBefore = target.resources.metal;

    const fleet = launchFleet(
      world,
      catalog,
      0,
      origin.id,
      { planetId: target.id, coord: target.coord },
      'transport',
      { smallCargo: 5 },
      delivered,
    );
    sim(world).advanceTo(fleet.arriveAt);
    sim(world).advanceTo(fleet.returnAt ?? fleet.arriveAt);

    expect(target.resources.metal).toBeGreaterThan(targetBefore);
    const report = world.missionReports.find((entry) => entry.fleetId === fleet.id);
    expect(report?.resources).toEqual(delivered);
    expect(report?.lootCredited).toEqual(zeroResources());
    // Rien n'est resté au sol : le rapport ne doit pas parler de stockage plein.
    expect(report?.overflowLost).toEqual(zeroResources());
  });

  it('attaque avec stockage plein : le débordement est mesuré sur la soute', () => {
    const world = testWorld(2);
    const origin = home(world, 0);
    const target = home(world, 1);
    clearBuildings(origin);
    setResources(origin, 1_000_000_000, 1_000_000_000, 1_000_000_000);
    origin.lastAccrualMs = 0;
    origin.ships.smallCargo = 4;
    setResources(target, 100_000_000, 100_000_000, 100_000_000);
    target.lastAccrualMs = 0;
    const caps = planetCapacity(catalog, origin);
    // 100 unités de métal libres seulement : le butin ne rentrera pas.
    setResources(origin, caps.metal - 100_000, caps.crystal - 100_000, caps.deuterium - 100_000);

    const fleet = launchFleet(
      world,
      catalog,
      0,
      origin.id,
      { planetId: target.id, coord: target.coord },
      'attack',
      { smallCargo: 4 },
    );
    sim(world).advanceTo(fleet.arriveAt);
    sim(world).advanceTo(fleet.returnAt ?? fleet.arriveAt);

    const report = world.missionReports.find((entry) => entry.fleetId === fleet.id);
    if (report === undefined) throw new Error('rapport absent');
    const total = (resources: { metal: number; crystal: number; deuterium: number }): number =>
      resources.metal + resources.crystal + resources.deuterium;
    expect(total(report.overflowLost)).toBeGreaterThan(0);
    // La soute se partage exactement entre le crédité et le débordement.
    expect(total(report.lootCredited) + total(report.overflowLost)).toBe(total(report.resources));
  });

  it('attaque perdue : rapport « détruite », jamais de suppression muette', () => {
    const world = testWorld(2);
    const origin = home(world, 0);
    const target = home(world, 1);
    clearBuildings(origin);
    setResources(origin, 1_000_000, 1_000_000, 1_000_000);
    origin.lastAccrualMs = 0;
    origin.ships.lightFighter = 1;
    target.ships.battleship = 200;
    target.lastAccrualMs = 0;

    const fleet = launchFleet(
      world,
      catalog,
      0,
      origin.id,
      { planetId: target.id, coord: target.coord },
      'attack',
      { lightFighter: 1 },
    );
    sim(world).advanceTo(fleet.arriveAt);

    expect(world.fleets).toHaveLength(0);
    const destroyed = world.missionReports.find(
      (report) => report.fleetId === fleet.id && report.outcome === 'destroyed',
    );
    expect(destroyed).toBeDefined();
    expect(destroyed?.shipsReturned).toBe(0);
    expect(destroyed?.returnedAt).toBe(world.nowMs);
    expect(destroyed?.text).toContain('aucun vaisseau ne revient');
    expect(destroyed?.text).toContain('détruite');
  });

  it('rappel : la flotte rentre et le rapport porte la rentrée', () => {
    const world = testWorld(2);
    const origin = home(world, 0);
    const target = home(world, 1);
    clearBuildings(origin);
    setResources(origin, 1_000_000_000, 1_000_000_000, 1_000_000_000);
    origin.lastAccrualMs = 0;
    origin.ships.smallCargo = 5;

    const fleet = launchFleet(
      world,
      catalog,
      0,
      origin.id,
      { planetId: target.id, coord: target.coord },
      'transport',
      { smallCargo: 5 },
    );
    sim(world).advanceTo(fleet.departAt + Math.floor((fleet.arriveAt - fleet.departAt) / 2));
    const recalled = recallFleet(world, catalog, 0, fleet.id);
    expect(fleet.status).toBe('returning');
    expect(fleetInvariantViolations(world)).toEqual([]);

    sim(world).advanceTo(recalled.returnAt);
    expect(world.fleets).toHaveLength(0);
    expect(origin.ships.smallCargo).toBe(5);
    const report = world.missionReports.find((entry) => entry.fleetId === fleet.id);
    expect(report?.returnedAt).toBe(world.nowMs);
    expect(report?.shipsReturned).toBe(5);
    expect(report?.lootCredited).toEqual(zeroResources());
  });
});
