import { describe, expect, it } from 'vitest';
import { catalog } from '@ogame/data';
import {
  buildingCost,
  buildingTimeMs,
  driveLevel,
  fleetSlowestSpeed,
  mineEnergyUsePerHour,
  mineRatePerHour,
  researchCost,
  researchTimeMs,
  shipEffectiveStats,
  solarEnergyPerHour,
  storageCapacity,
  unitTimeMs,
  zeroResearch,
  GRAVITON_MIN_MS,
} from '../src/index.ts';

describe('formules du catalogue', () => {
  it('coûts dorés', () => {
    expect(buildingCost(catalog, 'metalMine', 1)).toEqual({ metal: 60, crystal: 15, deuterium: 0 });
    expect(buildingCost(catalog, 'metalMine', 10)).toEqual({ metal: 2306, crystal: 576, deuterium: 0 });
    expect(buildingCost(catalog, 'crystalMine', 5)).toEqual({ metal: 277, crystal: 138, deuterium: 0 });
    expect(buildingCost(catalog, 'metalStorage', 1)).toEqual({ metal: 1000, crystal: 0, deuterium: 0 });
    expect(researchCost(catalog, 'energyTechnology', 1)).toEqual({ metal: 0, crystal: 800, deuterium: 200 });
    expect(researchCost(catalog, 'energyTechnology', 5)).toEqual({ metal: 0, crystal: 12_800, deuterium: 6400 });
  });

  it('astrophysique arrondie au multiple de 100', () => {
    const cost = researchCost(catalog, 'astrophysics', 2);
    expect(cost.metal % 100).toBe(0);
    expect(cost.crystal % 100).toBe(0);
    expect(cost.deuterium % 100).toBe(0);
    expect(cost).toEqual({ metal: 6000, crystal: 12_000, deuterium: 3000 });
  });

  it('coûts strictement croissants', () => {
    for (const id of ['metalMine', 'crystalMine', 'solarPlant', 'roboticsFactory'] as const) {
      let previous = 0;
      for (let level = 1; level <= 15; level += 1) {
        const cost = buildingCost(catalog, id, level);
        const total = cost.metal + cost.crystal + cost.deuterium;
        expect(total).toBeGreaterThan(previous);
        previous = total;
      }
    }
  });

  it('temps de référence de DATA-ITEMS', () => {
    expect(buildingTimeMs(catalog, 'metalMine', 1, 0, 0)).toBe(337_500);
    expect(buildingTimeMs(catalog, 'metalMine', 1, 5, 0)).toBe(56_250);
    expect(researchTimeMs(catalog, 'energyTechnology', 1, 5)).toBe(1_200_000);
    expect(unitTimeMs(catalog, 'lightFighter', 1, 0)).toBe(1_800_000);
    expect(researchTimeMs(catalog, 'gravitonTechnology', 1, 12)).toBe(GRAVITON_MIN_MS);
  });

  it('construction : temps proportionnel au coût, sans accélérateur', () => {
    expect(buildingTimeMs(catalog, 'metalMine', 2, 0, 0)).toBe(504_000);
    const time = (level: number): number =>
      buildingTimeMs(catalog, 'metalMine', level, 2, 0);
    for (let level = 9; level <= 15; level += 1) {
      expect(time(level)).toBeGreaterThan(time(level - 1));
      expect(time(level) / time(level - 1)).toBeLessThanOrEqual(1.51);
    }
  });

  it('production et énergie dorées', () => {
    expect(mineRatePerHour(catalog, 'metalMine', 10, 50)).toBe(1167);
    expect(mineRatePerHour(catalog, 'crystalMine', 10, 50)).toBe(778);
    expect(mineRatePerHour(catalog, 'deuteriumSynthesizer', 10, 50)).toBe(482);
    expect(solarEnergyPerHour(catalog, 10)).toBe(518);
    expect(mineEnergyUsePerHour(catalog, 'metalMine', 10)).toBe(259);
    expect(mineRatePerHour(catalog, 'metalMine', 0, 50)).toBe(0);
  });

  it('le froid augmente le deutérium', () => {
    const cold = mineRatePerHour(catalog, 'deuteriumSynthesizer', 10, -120);
    const hot = mineRatePerHour(catalog, 'deuteriumSynthesizer', 10, 200);
    expect(cold).toBeGreaterThan(hot);
    expect(hot).toBeGreaterThan(0);
  });

  it('capacité de stockage : formule, pas l’exemple faux du doc', () => {
    expect(storageCapacity(catalog, 0)).toBe(10_000);
    expect(storageCapacity(catalog, 1)).toBe(20_000);
    expect(storageCapacity(catalog, 10)).toBe(5_355_000);
    expect(storageCapacity(catalog, 15)).toBe(110_925_000);
    expect(() => storageCapacity(catalog, -1)).toThrow();
  });

  it('vitesses de vaisseaux et variantes de moteur', () => {
    const research = zeroResearch();
    expect(shipEffectiveStats(catalog, 'lightFighter', research).speed).toBe(12_500);
    expect(shipEffectiveStats(catalog, 'smallCargo', research).speed).toBe(5000);
    research.impulseDrive = 5;
    expect(shipEffectiveStats(catalog, 'smallCargo', research)).toEqual({ speed: 20_000, fuel: 20 });
    expect(driveLevel(research, 'impulse')).toBe(5);
  });

  it('la flotte avance au plus lent', () => {
    const research = zeroResearch();
    const slowest = fleetSlowestSpeed(catalog, { lightFighter: 3, smallCargo: 2 }, research);
    expect(slowest).toBe(5000);
    expect(fleetSlowestSpeed(catalog, {}, research)).toBe(0);
  });

  it('refuse les niveaux invalides', () => {
    expect(() => buildingCost(catalog, 'metalMine', 0)).toThrow();
    expect(() => buildingCost(catalog, 'metalMine', 1.5)).toThrow();
  });
});
