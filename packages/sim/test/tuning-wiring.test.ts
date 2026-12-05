import { describe, expect, it } from 'vitest';
import { catalog } from '@ogame/data';
import {
  DEFAULT_CONFIG,
  claimDailyGift,
  createWorld,
  productionForMinutes,
  retentionOf,
  type World,
} from '../src/index.ts';
import { capitalPlanetOf } from '../src/retention/core.ts';
import { generateEvent } from '../src/retention/events.ts';
import { expeditionBands, expeditionKind, rarityForRoll } from '../src/expeditions.ts';

function world(seed = 42): World {
  const value = createWorld({ ...DEFAULT_CONFIG, seed, empireCount: 10, humanEmpireId: 0 }, catalog);
  value.queue = [];
  return value;
}

function kinds(value: World, days: number): string[] {
  const state = retentionOf(value);
  if (state === null) throw new Error('rétention absente');
  return Array.from({ length: days }, (_, day) => generateEvent(value, catalog, state, day).kind);
}

const quietCount = (list: string[]) => list.filter((kind) => kind === 'quiet').length;

describe('calmDayProbPct', () => {
  it('même graine ⇒ même suite', () => {
    expect(kinds(world(), 200)).toEqual(kinds(world(), 200));
  });
  it('pct = 0 ⇒ jamais calme', () => {
    const value = world();
    value.tuning.calmDayProbPct = 0;
    expect(quietCount(kinds(value, 500))).toBe(0);
  });
  it('pct = 60 ⇒ ~60 % de journées calmes', () => {
    const value = world();
    value.tuning.calmDayProbPct = 60;
    const ratio = quietCount(kinds(value, 4_000)) / 4_000;
    expect(ratio).toBeGreaterThan(0.56);
    expect(ratio).toBeLessThan(0.64);
  });
  it('pct 12 et 30 donnent des comptes différents', () => {
    const a = world();
    const b = world();
    b.tuning.calmDayProbPct = 30;
    expect(quietCount(kinds(a, 1_000))).not.toBe(quietCount(kinds(b, 1_000)));
  });
  it('forceKind court-circuite le tirage', () => {
    const value = world();
    value.tuning.calmDayProbPct = 60;
    const state = retentionOf(value);
    if (state === null) throw new Error('rétention absente');
    for (let day = 0; day < 50; day += 1) {
      expect(generateEvent(value, catalog, state, day, 'pirateNest').kind).toBe('pirateNest');
    }
  });
});

describe('expeditionAmbushPct', () => {
  it.each([0, 13, 40])('pct %i : somme 100, ambush = pct rolls', (pct) => {
    const bands = expeditionBands(pct);
    expect(Object.values(bands).reduce((a, b) => a + b, 0)).toBe(100);
    let ambush = 0;
    for (let roll = 0; roll < 100; roll += 1) if (expeditionKind(roll, 100_000, pct) === 'ambush') ambush += 1;
    expect(ambush).toBe(pct);
  });
  it('bandes au défaut 13', () => {
    expect(expeditionBands(13)).toEqual({ resources: 33, ships: 22, item: 14, ambush: 13, delay: 10, empty: 7, blackhole: 1 });
  });
  it('deux pct ⇒ deux distributions, bornage 0..40', () => {
    expect(expeditionBands(5)).not.toEqual(expeditionBands(30));
    expect(expeditionBands(99)).toEqual(expeditionBands(40));
    expect(expeditionBands(-3)).toEqual(expeditionBands(0));
  });
  it('protection trou noir inchangée', () => {
    expect(expeditionKind(99, 49_999, 40)).toBe('empty');
    expect(expeditionKind(99, 50_000, 40)).toBe('blackhole');
  });
});

function rarityCounts(pct: number): Record<string, number> {
  const out: Record<string, number> = { common: 0, rare: 0, epic: 0, legendary: 0 };
  for (let roll = 0; roll < 100; roll += 1) out[rarityForRoll(roll, pct)] = (out[rarityForRoll(roll, pct)] ?? 0) + 1;
  return out;
}

describe('rareDropChancePct', () => {
  it('pct = 10 : 60/30/9/1, mêmes rolls qu’avant', () => {
    expect(rarityCounts(10)).toEqual({ common: 60, rare: 30, epic: 9, legendary: 1 });
    for (let roll = 0; roll < 100; roll += 1) {
      const old = roll < 60 ? 'common' : roll < 90 ? 'rare' : roll < 99 ? 'epic' : 'legendary';
      expect(rarityForRoll(roll, 10)).toBe(old);
    }
  });
  it('pct = 50 : 50/0/45/5', () => {
    expect(rarityCounts(50)).toEqual({ common: 50, rare: 0, epic: 45, legendary: 5 });
  });
  it('pct = 5 : epic + legendary = 5, somme 100', () => {
    for (const pct of [5, 10, 23, 40, 50]) {
      const c = rarityCounts(pct);
      expect((c.common ?? 0) + (c.rare ?? 0) + (c.epic ?? 0) + (c.legendary ?? 0)).toBe(100);
      expect((c.epic ?? 0) + (c.legendary ?? 0)).toBe(pct);
    }
  });
});

describe('dailyRewardMultPct', () => {
  function claim(pct: number) {
    const value = world();
    value.tuning.dailyRewardMultPct = pct;
    const result = claimDailyGift(value, catalog, 0, value.nowMs);
    const planet = capitalPlanetOf(value, 0);
    const empire = value.empires.find((e) => e.id === 0);
    if (empire === undefined) throw new Error('empire absent');
    const gift = productionForMinutes(catalog, planet, empire.research, 30, value.tuning, value.adminEvents);
    return { result, base: { metal: Math.max(gift.metal, 1_500_000), crystal: Math.max(gift.crystal, 1_000_000), deuterium: Math.max(gift.deuterium, 500_000) } };
  }
  it('100 identique, 200 double, 50 moitié (plancher) ; reste inchangé', () => {
    const ref = claim(100);
    expect(ref.result.reward.metal).toBe(ref.base.metal);
    expect(ref.result.reward.crystal).toBe(ref.base.crystal);
    expect(ref.result.reward.deuterium).toBe(ref.base.deuterium);
    for (const pct of [200, 50]) {
      const { result } = claim(pct);
      for (const key of ['metal', 'crystal', 'deuterium'] as const) {
        expect(result.reward[key]).toBe(Math.floor((ref.base[key] * pct) / 100));
      }
      expect(result.reward.fragments).toBe(ref.result.reward.fragments);
      expect(result.reward.itemId).toBe(ref.result.reward.itemId);
      expect(result.items).toEqual(ref.result.items);
      expect(result.milestone).toEqual(ref.result.milestone);
      expect(result.streak).toBe(ref.result.streak);
    }
  });
});
