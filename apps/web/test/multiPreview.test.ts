import { describe, expect, it } from 'vitest';
import { catalog } from '@ogame/data';
import { DEFAULT_CONFIG, buildingCost, createWorld } from '@ogame/sim';
import { buildOptions } from '../src/session/previews.ts';

function optionFor(extra: number[]) {
  const world = createWorld({ ...DEFAULT_CONFIG, seed: 42, humanEmpireId: 0 }, catalog);
  const planet = world.planets.find((p) => p.ownerId === 0)!;
  planet.buildings.metalMine = 3;
  planet.buildingsExtra = { metalMine: extra };
  planet.resources = { metal: 1_000_000_000, crystal: 1_000_000_000, deuterium: 1_000_000_000 };
  world.nowMs = 1_000_000;
  planet.lastAccrualMs = world.nowMs;
  return buildOptions(world, planet).find((o) => o.id === 'metalMine')!;
}

describe('prévisualisation des bâtiments multi-exemplaires', () => {
  it('« Moderniser » cible le plus bas et annonce un gain positif', () => {
    const option = optionFor([1]);
    expect(option.multi?.count).toBe(2);
    expect(option.multi?.modernize?.targetLevel).toBe(2);
    const cost = buildingCost(catalog, 'metalMine', 2);
    expect(option.cost).toEqual({
      metal: cost.metal * 1000,
      crystal: cost.crystal * 1000,
      deuterium: cost.deuterium * 1000,
    });
    expect(option.gain?.production?.perHour ?? 0).toBeGreaterThan(0);
  });

  it('l’exemplaire 1 plus bas reste la cible', () => {
    const option = optionFor([7]);
    expect(option.multi?.modernize?.exemplar).toBe(0);
    expect(option.multi?.modernize?.targetLevel).toBe(4);
    expect(option.gain?.production?.perHour ?? 0).toBeGreaterThan(0);
  });
});
