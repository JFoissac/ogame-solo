import { describe, expect, it } from 'vitest';
import {
  accrue,
  distance,
  flightTimeMs,
  fuelCostMilli,
  isqrt,
  powRatFloor,
  powRatFloorScaled,
  roundHalfUp,
  sqrtScaled,
} from '../src/index.ts';

describe('arithmétique exacte', () => {
  it('coût par niveau : 60 × 1,5^9 = 2306', () => {
    expect(powRatFloor(60, 3, 2, 9)).toBe(2306);
    expect(powRatFloor(60, 3, 2, 0)).toBe(60);
    expect(powRatFloorScaled(48, 8, 5, 4, 1, 1)).toBe(314);
  });

  it('mélange multiplicateur sans perte intermédiaire', () => {
    // 10×10×1,1^10 × (1440−200)/1000 = 321,6 → 321
    expect(powRatFloorScaled(100, 11, 10, 10, 1_240, 1_000)).toBe(321);
  });

  it('refuse les entrées invalides', () => {
    expect(() => powRatFloor(-1, 3, 2, 1)).toThrow();
    expect(() => powRatFloor(1, 3, 2, -1)).toThrow();
    expect(() => powRatFloor(1, 0, 2, 1)).toThrow();
  });

  it('racine entière exacte', () => {
    for (const n of [0n, 1n, 2n, 3n, 4n, 15n, 16n, 17n, 999_999_999_999n]) {
      const r = isqrt(n);
      expect(r * r).toBeLessThanOrEqual(n);
      expect((r + 1n) * (r + 1n)).toBeGreaterThan(n);
    }
    expect(sqrtScaled(10_000n, 1n)).toBe(100_000_000n);
  });

  it('arrondi demi-supérieur', () => {
    expect(roundHalfUp(1n, 2n)).toBe(1n);
    expect(roundHalfUp(3n, 2n)).toBe(2n);
    expect(roundHalfUp(0n, 7n)).toBe(0n);
  });

  it('accumulation additive, avec ou sans consommation', () => {
    const whole = accrue(123_456, 3_600_000, 0);
    expect(whole.gain).toBe(123_456);
    expect(whole.remainder).toBe(0);

    const a = accrue(123_456, 1_234_567, 0);
    const b = accrue(123_456, 2_365_433, a.remainder);
    expect(a.gain + b.gain).toBe(123_456 * 3_600_000 / 3_600_000);

    const neg = accrue(-50_000, 1_800_000, 0);
    const neg2 = accrue(-50_000, 1_800_000, neg.remainder);
    expect(neg.gain + neg2.gain).toBe(-50_000);
  });

  it('rejette les restes hors bornes', () => {
    expect(() => accrue(1, 1_000, 3_600_000)).toThrow();
    expect(() => accrue(1, -1, 0)).toThrow();
    expect(() => accrue(1.5, 1_000, 0)).toThrow();
  });

  it('distances OGame', () => {
    expect(distance({ galaxy: 1, system: 1, position: 1 }, { galaxy: 1, system: 2, position: 1 })).toBe(2795);
    expect(distance({ galaxy: 1, system: 1, position: 1 }, { galaxy: 1, system: 1, position: 2 })).toBe(1005);
    expect(distance({ galaxy: 1, system: 1, position: 1 }, { galaxy: 1, system: 1, position: 1 })).toBe(5);
    expect(distance({ galaxy: 1, system: 1, position: 1 }, { galaxy: 2, system: 1, position: 1 })).toBe(20_000);
  });

  it('temps de vol : exemple du dossier (petit transporteur 10 000, distance 1005 → 3519 s)', () => {
    expect(flightTimeMs(1005, 10_000, 100)).toBe(3_518_736);
    expect(flightTimeMs(1005, 10_000, 10)).toBe(35_097_360);
    expect(flightTimeMs(2795, 5_000, 100)).toBe(8_285_113);
    expect(flightTimeMs(2795, 5_000, 50)).toBe(16_560_226);
  });

  it('carburant : floor(...) + 1, en milli-unités', () => {
    expect(fuelCostMilli([{ count: 10, fuel: 20, speed: 12_500 }], 12_500, 1005, 100)).toBe(23_000);
    expect(fuelCostMilli([{ count: 1, fuel: 10, speed: 5_000 }], 5_000, 2795, 100)).toBe(4_000);
    expect(fuelCostMilli([{ count: 1, fuel: 10, speed: 5_000 }], 5_000, 1005, 10)).toBe(1_000);
    expect(() => fuelCostMilli([], 0, 1005, 100)).toThrow();
  });
});
