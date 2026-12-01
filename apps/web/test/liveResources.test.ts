import { describe, expect, it } from 'vitest';
import { formatLiveResource, liveResourceValue } from '../src/liveResources.ts';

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

describe('format des compteurs vivants', () => {
  const high = 60_000_000; // 60 000/h
  const low = 10_000_000; // 10 000/h

  it('entier exact sous 100 000', () => {
    expect(formatLiveResource(99_999_000, high)).toBe('99\u202f999');
    expect(formatLiveResource(9_042_000, high)).toBe('9\u202f042');
    expect(formatLiveResource(54_320_000, high)).toBe('54\u202f320');
  });

  it('bascule en k à 100 000, 2 décimales sous 36 000/h', () => {
    expect(formatLiveResource(100_000_000, low)).toBe('100,00\u202fk');
    expect(formatLiveResource(142_350_000, low)).toBe('142,35\u202fk');
  });

  it('1 décimale au-dessus de 36 000/h, sans franchir 1 000 k', () => {
    expect(formatLiveResource(100_000_000, high)).toBe('100,0\u202fk');
    expect(formatLiveResource(142_350_000, high)).toBe('142,3\u202fk');
    expect(formatLiveResource(999_999_000, high)).toBe('999,9\u202fk');
  });

  it('bascule en M à 1 000 000', () => {
    expect(formatLiveResource(1_000_000_000, high)).toBe('1,00\u202fM');
    expect(formatLiveResource(1_423_512_000, low)).toBe('1,42\u202fM');
  });
});
