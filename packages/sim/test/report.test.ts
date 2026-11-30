import { describe, expect, it } from 'vitest';
import { catalog } from '@ogame/data';
import { buildReport, hashWorld, simulate } from '../src/index.ts';
import { testWorld } from './helpers.ts';

describe('hash et rapport', () => {
  it('hash doré : toute régression d’équilibrage change la valeur', () => {
    expect(simulate({ seed: 42, days: 30, empires: 10, snapshots: false }).hash).toBe(
      'ad63c410ad7912dc',
    );
    expect(simulate({ seed: 42, days: 90, empires: 10, snapshots: false }).hash).toBe(
      '483c15422b2d9a5e',
    );
  });

  it('le hash couvre l’empire joueur, qui change le futur de la simulation', () => {
    const world = testWorld(2);
    const before = hashWorld(world);
    world.humanEmpireId = 1;
    expect(hashWorld(world)).not.toBe(before);
    world.humanEmpireId = 0;
    expect(hashWorld(world)).not.toBe(before);
  });

  it('sensibilité du hash : ressource, événement, version', () => {
    const world = testWorld(1);
    const base = hashWorld(world);
    world.planets[0]!.resources.metal += 1;
    expect(hashWorld(world)).not.toBe(base);
    world.planets[0]!.resources.metal -= 1;
    expect(hashWorld(world)).toBe(base);
    world.catalogVersion = 'autre';
    expect(hashWorld(world)).not.toBe(base);
  });

  it('le hash trie la file : l’ordre interne du tas ne compte pas', () => {
    const world = testWorld(1);
    const before = hashWorld(world);
    world.queue.reverse();
    expect(hashWorld(world)).toBe(before);
  });

  it('les métriques du rapport sont cohérentes et entières', () => {
    const run = simulate({ seed: 3, days: 30, empires: 4 });
    const report = buildReport(run.world, catalog, run.series, {
      seed: 3,
      days: 30,
      hash: run.hash,
    });
    expect(Number.isInteger(report.totals.warsDeclared)).toBe(true);
    for (const empire of report.empires) {
      expect(Number.isInteger(empire.warsDeclared)).toBe(true);
    }
    const sumShips = report.empires.reduce((total, empire) => total + empire.ships, 0);
    expect(sumShips).toBe(report.totals.shipsAlive);
    expect(report.planetsChangedHands).toEqual([]);
    expect(report.notes.some((note) => note.includes('Aucune capture'))).toBe(true);
    expect(report.totals.overflowLost.metal).toBeGreaterThanOrEqual(0);
    expect(report.signals.expansions).toBe(report.totals.colonies);
  });

  it('le rapport ne juge pas un run de moins de 30 jours', () => {
    const run = simulate({ seed: 3, days: 10, empires: 4 });
    const report = buildReport(run.world, catalog, run.series, {
      seed: 3,
      days: 10,
      hash: run.hash,
    });
    expect(report.signals.healthy).toBe(false);
    expect(report.text).toContain('non jugé');
  });
});
