import { describe, expect, it } from 'vitest';
import { adminActionSchema, playerCommandSchema } from '../src/validation.ts';

const launch = (speedPercent: number) => ({
  type: 'launchFleet',
  planetId: 1,
  mission: 'transport',
  target: { planetId: 2, coord: { galaxy: 1, system: 2, position: 3 } },
  ships: { smallCargo: 1 },
  cargo: { metal: 0, crystal: 0, deuterium: 0 },
  speedPercent,
});

describe('validation des commandes', () => {
  it('refuse une commande inconnue', () => {
    expect(playerCommandSchema.safeParse({ type: 'hackTheGalaxy' }).success).toBe(false);
  });

  it('refuse un count négatif', () => {
    const base = { type: 'enqueueUnit', planetId: 1, unitId: 'smallCargo' };
    expect(playerCommandSchema.safeParse({ ...base, count: 3 }).success).toBe(true);
    expect(playerCommandSchema.safeParse({ ...base, count: -1 }).success).toBe(false);
  });

  it('refuse un speedPercent hors bornes', () => {
    expect(playerCommandSchema.safeParse(launch(50)).success).toBe(true);
    expect(playerCommandSchema.safeParse(launch(5)).success).toBe(false);
    expect(playerCommandSchema.safeParse(launch(101)).success).toBe(false);
  });

  it('valide une action admin et refuse un type inconnu', () => {
    expect(adminActionSchema.safeParse({ type: 'updateTuning', patch: { economyPct: 150 } }).success).toBe(true);
    expect(adminActionSchema.safeParse({ type: 'wipeWorld' }).success).toBe(false);
  });
});
