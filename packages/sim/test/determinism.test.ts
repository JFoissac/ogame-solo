import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { catalog } from '@ogame/data';
import {
  buildReport,
  createSimulation,
  DAY_MS,
  hashWorld,
  simulate,
} from '../src/index.ts';

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) out.push(...sourceFiles(path));
    else if (entry.endsWith('.ts')) out.push(path);
  }
  return out;
}

describe('déterminisme et rattrapage', () => {
  it('même graine + mêmes entrées = même hash', () => {
    const a = simulate({ seed: 7, days: 20, empires: 5, snapshots: false });
    const b = simulate({ seed: 7, days: 20, empires: 5, snapshots: false });
    expect(a.hash).toBe(b.hash);
    expect(JSON.stringify(a.world)).toBe(JSON.stringify(b.world));
  });

  it('graines différentes = histoires différentes', () => {
    const a = simulate({ seed: 7, days: 30, empires: 5, snapshots: false });
    const b = simulate({ seed: 8, days: 30, empires: 5, snapshots: false });
    expect(a.hash).not.toBe(b.hash);
  });

  it('rattrapage jour par jour = un seul saut (30 et 90 jours)', () => {
    for (const days of [30, 90]) {
      const daily = createSimulation({ seed: 42, days, empires: 6 });
      for (let day = 1; day <= days; day += 1) daily.sim.advanceTo(day * DAY_MS);
      const jump = createSimulation({ seed: 42, days, empires: 6 });
      jump.sim.advanceTo(days * DAY_MS);
      expect(daily.sim.hash()).toBe(jump.sim.hash());
    }
  });

  it('rattrapage par morceaux irréguliers = un seul saut', () => {
    const days = 60;
    const chunks = createSimulation({ seed: 11, days, empires: 6 });
    let t = 0;
    let step = 5;
    while (t < days * DAY_MS) {
      t = Math.min(days * DAY_MS, t + step * DAY_MS);
      chunks.sim.advanceTo(t);
      step = (step * 3) % 11;
      if (step === 0) step = 2;
    }
    const jump = createSimulation({ seed: 11, days, empires: 6 });
    jump.sim.advanceTo(days * DAY_MS);
    expect(chunks.sim.hash()).toBe(jump.sim.hash());
  });

  it('aucune horloge système ni aléa non seedé dans le moteur', () => {
    const forbidden = ['Math.random(', 'Date.now(', 'new Date(', 'performance.now('];
    for (const file of sourceFiles('packages/sim/src')) {
      const content = readFileSync(file, 'utf8');
      for (const token of forbidden) {
        expect(content.includes(token), `${file} contient ${token}`).toBe(false);
      }
    }
  });

  it('le hash est stable sur un état inchangé', () => {
    const run = simulate({ seed: 3, days: 5, empires: 3, snapshots: false });
    expect(hashWorld(run.world)).toBe(hashWorld(run.world));
  });

  it('365 jours, 10 empires : monde vivant, sans erreur IA', () => {
    const started = performance.now();
    const run = simulate({ seed: 42, days: 365, empires: 10 });
    const elapsed = performance.now() - started;
    const report = buildReport(run.world, catalog, run.series, {
      seed: 42,
      days: 365,
      hash: run.hash,
    });
    console.log(
      `365j/10 empires : ${elapsed.toFixed(0)} ms, ${report.totals.combats} combats, ` +
        `${report.totals.shipsDestroyed} vaisseaux détruits, ${report.totals.colonies} colonies, ` +
        `${report.totals.warsDeclared} guerres, hash ${run.hash}`,
    );
    expect(report.signals.expansions).toBeGreaterThan(0);
    expect(report.signals.wars).toBeGreaterThan(0);
    expect(report.signals.battles).toBeGreaterThan(0);
    expect(report.signals.shipsDestroyed).toBeGreaterThan(0);
    expect(report.signals.shortages).toBeGreaterThan(0);
    expect(report.signals.healthy).toBe(true);
    expect(report.totals.aiDecisionErrors).toBe(0);
    expect(run.world.planets.length).toBeGreaterThan(10);
    expect(run.hash).toBe('7ccf0b8ae7060a56');
    // Pas de seuil temporel ici : `pnpm bench` est la porte de performance.
  });
});
