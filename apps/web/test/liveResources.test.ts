import { describe, expect, it } from 'vitest';
import { liveResourceValue } from '../src/liveResources.ts';

const anchor = { value: 1_000_000, ratePerHour: 360_000, capacity: 2_000_000, anchorMs: 0 };

describe('ressources vivantes', () => {
  it('interpole au prorata du taux horaire', () => {
    expect(liveResourceValue(anchor, 3_600_000)).toBe(1_360_000);
    expect(liveResourceValue(anchor, 1_800_000)).toBe(1_180_000);
  });

  it('plafonne au stockage', () => {
    expect(liveResourceValue(anchor, 999 * 3_600_000)).toBe(2_000_000);
  });

  it('ne descend jamais sous zéro', () => {
    const drain = { ...anchor, ratePerHour: -10_000_000 };
    expect(liveResourceValue(drain, 3_600_000)).toBe(0);
  });

  it('se resynchronise sur une nouvelle ancre', () => {
    const resync = { ...anchor, value: 500_000, anchorMs: 3_600_000 };
    expect(liveResourceValue(resync, 3_600_000)).toBe(500_000);
    expect(liveResourceValue(resync, 3_600_000 + 3_600_000)).toBe(860_000);
  });

  it('reste figé quand l’onglet est caché', () => {
    expect(liveResourceValue(anchor, 3_600_000, true)).toBe(1_000_000);
  });
});
