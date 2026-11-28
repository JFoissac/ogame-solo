import { describe, expect, it } from 'vitest';
import { empirePlanets, simulate } from '../src/index.ts';

describe('IA et monde simulé', () => {
  it('90 jours : empires vivants, files actives, aucune erreur, ressources positives', () => {
    const run = simulate({ seed: 42, days: 90, empires: 10, snapshots: false });
    expect(run.world.stats.aiDecisionErrors).toBe(0);
    expect(run.world.stats.combats).toBeGreaterThan(0);
    expect(run.world.stats.warsDeclared).toBeGreaterThan(0);
    for (const empire of run.world.empires) {
      const planets = empirePlanets(run.world, empire.id);
      expect(planets.length).toBeGreaterThanOrEqual(1);
      for (const planet of planets) {
        expect(planet.resources.metal).toBeGreaterThanOrEqual(0);
        expect(planet.resources.crystal).toBeGreaterThanOrEqual(0);
        expect(planet.resources.deuterium).toBeGreaterThanOrEqual(0);
        expect(planet.lastAccrualMs).toBe(run.world.nowMs);
      }
    }
    const totalBuildings = run.world.planets.reduce(
      (total, planet) => total + Object.values(planet.buildings).reduce((sum, level) => sum + level, 0),
      0,
    );
    expect(totalBuildings).toBeGreaterThan(100);
  });

  it('les empires ne restent pas bloqués à zéro construction', () => {
    const run = simulate({ seed: 7, days: 120, empires: 6, snapshots: false });
    const builders = run.world.empires.filter((empire) =>
      empirePlanets(run.world, empire.id).some(
        (planet) => planet.buildings.metalMine >= 6 && planet.buildings.solarPlant >= 5,
      ),
    );
    expect(builders.length).toBeGreaterThanOrEqual(4);
    expect(run.world.stats.aiDecisionErrors).toBe(0);
  });
});
