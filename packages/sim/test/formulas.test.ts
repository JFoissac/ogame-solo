import { describe, expect, it } from 'vitest';
import { catalog } from '@ogame/data';
import {
  ARTIFICIAL_DIPLOMACY_MS,
  DIPLOMATIC_OUTPOST_MS,
  aiGateTimeMs,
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
    expect(buildingTimeMs(catalog, 'metalMine', 1, 0, 0)).toBe(108_000);
    expect(buildingTimeMs(catalog, 'metalMine', 1, 5, 0)).toBe(18_000);
    expect(researchTimeMs(catalog, 'energyTechnology', 1, 5)).toBe(480_000);
    expect(unitTimeMs(catalog, 'lightFighter', 1, 0)).toBe(1_800_000);
    expect(researchTimeMs(catalog, 'gravitonTechnology', 1, 12)).toBe(GRAVITON_MIN_MS);
  });

  it('construction : temps proportionnel au coût, sans accélérateur', () => {
    expect(buildingTimeMs(catalog, 'metalMine', 2, 0, 0)).toBe(161_280);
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

describe('temps fixes de la Diplomatie (lot D)', () => {
  it('porte IA : 8 h au niveau 1, 100 h au niveau 10', () => {
    expect(aiGateTimeMs(1)).toBe(8 * 3_600_000);
    expect(aiGateTimeMs(10)).toBe(100 * 3_600_000);
    expect(aiGateTimeMs(0)).toBe(0);
    expect(aiGateTimeMs(-3)).toBe(0);
  });

  it('porte IA : niveau 5 suit exactement la formule géométrique', () => {
    const expected = Math.round(8 * Math.pow(100 / 8, (5 - 1) / 9) * 3_600_000);
    expect(aiGateTimeMs(5)).toBe(expected);
  });

  it('porte IA : stricte monotonie de 1 à 10', () => {
    for (let level = 2; level <= 10; level += 1) {
      expect(aiGateTimeMs(level)).toBeGreaterThan(aiGateTimeMs(level - 1));
    }
  });

  it('Diplomatie artificielle : 48 h quel que soit le laboratoire', () => {
    expect(researchTimeMs(catalog, 'artificialDiplomacy', 1, 0)).toBe(ARTIFICIAL_DIPLOMACY_MS);
    expect(researchTimeMs(catalog, 'artificialDiplomacy', 1, 12)).toBe(ARTIFICIAL_DIPLOMACY_MS);
    expect(ARTIFICIAL_DIPLOMACY_MS).toBe(48 * 3_600_000);
  });

  it('Comptoir diplomatique : 80 h quels que soient robotique et nanites', () => {
    expect(buildingTimeMs(catalog, 'diplomaticOutpost', 1, 0, 0)).toBe(DIPLOMATIC_OUTPOST_MS);
    expect(buildingTimeMs(catalog, 'diplomaticOutpost', 1, 20, 8)).toBe(DIPLOMATIC_OUTPOST_MS);
    expect(DIPLOMATIC_OUTPOST_MS).toBe(80 * 3_600_000);
  });

  it('Inférence IA et LLM utilisent la porte IA, sans diviseur', () => {
    expect(researchTimeMs(catalog, 'aiInference', 1, 12)).toBe(aiGateTimeMs(1));
    expect(researchTimeMs(catalog, 'aiInference', 5, 0)).toBe(aiGateTimeMs(5));
    expect(buildingTimeMs(catalog, 'llmCore', 1, 20, 8)).toBe(aiGateTimeMs(1));
    expect(buildingTimeMs(catalog, 'llmCore', 10, 0, 0)).toBe(aiGateTimeMs(10));
  });
});
