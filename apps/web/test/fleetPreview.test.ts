import { catalog } from '@ogame/data';
import { createWorld, DEFAULT_CONFIG } from '@ogame/sim';
import { describe, expect, it } from 'vitest';
import { fleetPreview } from '../src/session/previews.ts';

function setup(seed: number) {
  const world = createWorld(
    { ...DEFAULT_CONFIG, seed, empireCount: 2, humanEmpireId: 0 },
    catalog,
  );
  const origin = world.planets.find((planet) => planet.ownerId === 0);
  const target = world.planets.find((planet) => planet.ownerId !== 0);
  if (origin === undefined || target === undefined) throw new Error('planètes absentes');
  origin.resources.deuterium = 1_000_000_000;
  return { world, origin, target };
}

describe('aperçu de flotte', () => {
  it('refuse les vaisseaux immobilisés avec un message clair', () => {
    const { world, origin, target } = setup(911);
    origin.ships.solarSatellite = 1;

    const result = fleetPreview(world, 0, {
      originPlanetId: origin.id,
      target: { planetId: target.id, coord: target.coord },
      ships: { solarSatellite: 1 },
      mission: 'attack',
      cargo: { metal: 0, crystal: 0, deuterium: 0 },
      speedPercent: 100,
    });

    expect('error' in result && result.error).toContain('reste sur la planète');
  });

  it('calcule un vol normal avec un vaisseau mobile', () => {
    const { world, origin, target } = setup(912);
    origin.ships.lightFighter = 1;

    const result = fleetPreview(world, 0, {
      originPlanetId: origin.id,
      target: { planetId: target.id, coord: target.coord },
      ships: { lightFighter: 1 },
      mission: 'attack',
      cargo: { metal: 0, crystal: 0, deuterium: 0 },
      speedPercent: 100,
    });

    expect('error' in result).toBe(false);
    if ('error' in result) return;
    expect(result.slowestSpeed).toBeGreaterThan(0);
    expect(result.travelMs).toBeGreaterThan(0);
  });
});
