import { describe, expect, it } from 'vitest';
import { catalog } from '@ogame/data';
import { DEFAULT_CONFIG, createWorld } from '../src/state.ts';
import { capitalPlanet } from '../src/rules.ts';
import { distance } from '../src/math.ts';

const SEEDS = [1, 7, 42, 123] as const;

function capitals(seed: number) {
  const world = createWorld({ ...DEFAULT_CONFIG, seed, empireCount: 10 }, catalog);
  return world.empires.map((empire) => capitalPlanet(world, empire.id));
}

/** Portée D37 : 6 000 + 300 × Ordinateur, plafond 12 000. */
function raidRange(computerTechnology: number): number {
  return Math.min(12_000, 6_000 + 300 * computerTechnology);
}

describe('disposition de la galaxie', () => {
  it('place les dix capitales dans les systèmes 1 à 100', () => {
    for (const seed of SEEDS) {
      const systems = capitals(seed).map((planet) => planet.coord.system);
      expect(new Set(systems).size, `graine ${seed} : systèmes distincts`).toBe(10);
      expect(Math.min(...systems), `graine ${seed} : système min`).toBeGreaterThanOrEqual(1);
      expect(Math.max(...systems), `graine ${seed} : système max`).toBeLessThanOrEqual(100);
    }
  });

  it('rend toutes les paires atteignables à Ordinateur 10', () => {
    for (const seed of SEEDS) {
      const planets = capitals(seed);
      for (const a of planets) {
        for (const b of planets) {
          if (a.id === b.id) continue;
          expect(distance(a.coord, b.coord), `graine ${seed} : ${a.name} -> ${b.name}`).toBeLessThanOrEqual(
            raidRange(10),
          );
        }
      }
    }
  });

  it('atteint au moins trois rivaux par empire à Ordinateur 0', () => {
    for (const seed of SEEDS) {
      const planets = capitals(seed);
      for (const origin of planets) {
        const reachable = planets.filter(
          (target) => target.id !== origin.id && distance(origin.coord, target.coord) <= raidRange(0),
        );
        expect(reachable.length, `graine ${seed} : ${origin.name}`).toBeGreaterThanOrEqual(3);
      }
    }
  });
});
