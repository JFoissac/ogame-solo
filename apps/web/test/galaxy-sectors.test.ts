import { describe, expect, it } from 'vitest';
import { catalog } from '@ogame/data';
import { createWorld, DEFAULT_CONFIG, zeroResearch } from '@ogame/sim';
import {
  colonizeSlotProfile,
  computePlayerRangeSystems,
  DEFAULT_GALAXY_SYSTEMS,
  estimateQuickEtas,
  getGalaxySystemCount,
  getSectors,
  isSectorUnlocked,
  sectorForSystem,
  sectorUnlockHint,
} from '../src/galaxy/sectors.ts';

describe('galaxy sectors model', () => {
  it('defaults to 80 systems split into 4 contiguous sectors', () => {
    expect(DEFAULT_GALAXY_SYSTEMS).toBe(80);
    const sectors = getSectors(80);
    expect(sectors).toHaveLength(4);
    expect(sectors[0]?.minSystem).toBe(1);
    expect(sectors[0]?.maxSystem).toBe(20);
    expect(sectors[1]?.minSystem).toBe(21);
    expect(sectors[1]?.maxSystem).toBe(40);
    expect(sectors[2]?.minSystem).toBe(41);
    expect(sectors[2]?.maxSystem).toBe(60);
    expect(sectors[3]?.minSystem).toBe(61);
    expect(sectors[3]?.maxSystem).toBe(80);
  });

  it('extends sector IV automatically for legacy saves with systems > 80', () => {
    const sectors = getSectors(250);
    expect(sectors[3]?.maxSystem).toBe(250);
    expect(sectorForSystem(145, 250).id).toBe(4);
  });

  it('unlocks sectors progressively via computer or astrophysics research', () => {
    const sectors = getSectors(80);
    const base = zeroResearch();
    expect(isSectorUnlocked(sectors[0]!, base)).toBe(true);
    expect(isSectorUnlocked(sectors[1]!, base)).toBe(false);
    expect(isSectorUnlocked(sectors[2]!, base)).toBe(false);
    expect(isSectorUnlocked(sectors[3]!, base)).toBe(false);
    expect(sectorUnlockHint(sectors[1]!)).toContain('Ordinateur');

    const lvl1 = { ...base, computerTechnology: 1 };
    expect(isSectorUnlocked(sectors[1]!, lvl1)).toBe(true);
    expect(isSectorUnlocked(sectors[2]!, lvl1)).toBe(false);

    const lvl3 = { ...base, astrophysics: 3 };
    expect(isSectorUnlocked(sectors[2]!, lvl3)).toBe(true);
    expect(isSectorUnlocked(sectors[3]!, lvl3)).toBe(false);

    const lvl5 = { ...base, computerTechnology: 5 };
    expect(isSectorUnlocked(sectors[3]!, lvl5)).toBe(true);
  });

  it('grows tactical fleet range with computer and astrophysics levels', () => {
    const base = zeroResearch();
    const r0 = computePlayerRangeSystems(base, 80);
    const r1 = computePlayerRangeSystems({ ...base, computerTechnology: 2 }, 80);
    const rMax = computePlayerRangeSystems({ ...base, computerTechnology: 10, astrophysics: 10 }, 80);
    expect(r0).toBeGreaterThanOrEqual(20);
    expect(r1).toBeGreaterThan(r0);
    expect(rMax).toBe(80);
  });

  it('computes real probe, fighter, and cargo ETAs via sim previewFlight', () => {
    const etas = estimateQuickEtas(
      catalog,
      zeroResearch(),
      { galaxy: 1, system: 1, position: 9 },
      { galaxy: 1, system: 8, position: 9 },
    );
    expect(etas.distance).toBeGreaterThan(0);
    expect(etas.probeTravelMs).toBeGreaterThan(0);
    expect(etas.fighterTravelMs).toBeGreaterThan(etas.probeTravelMs);
    expect(etas.cargoTravelMs).toBeGreaterThan(0);
    expect(etas.probeFuelUnits).toBeGreaterThanOrEqual(1);
  });

  it('classifies colonizable orbital positions into hot, temperate, and cold profiles', () => {
    expect(colonizeSlotProfile(2).tone).toBe('hot');
    expect(colonizeSlotProfile(8).tone).toBe('temperate');
    expect(colonizeSlotProfile(14).tone).toBe('cold');
  });

  it('creates new worlds with 80 systems and all 10 empires inside sectors I-IV', () => {
    const world = createWorld(DEFAULT_CONFIG, catalog);
    expect(DEFAULT_CONFIG.galaxySystems).toBe(80);
    expect(getGalaxySystemCount(world)).toBe(80);
    expect(world.planets.every((p) => p.coord.system >= 1 && p.coord.system <= 80)).toBe(true);
  });
});
