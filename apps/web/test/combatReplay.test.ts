import { describe, expect, it } from 'vitest';
import type { CombatRecord } from '@ogame/sim';
import { canReplayIn3D } from '../src/combatReplay.ts';

describe('bouton Rejouer en 3D', () => {
  it('refuse un combat sans journal de rejeu', () => {
    expect(canReplayIn3D(null)).toBe(false);
    expect(canReplayIn3D(undefined)).toBe(false);
    expect(canReplayIn3D({} as CombatRecord)).toBe(false);
  });

  it('accepte un combat avec replayLog', () => {
    expect(canReplayIn3D({ replayLog: { schemaVersion: 1 } } as unknown as CombatRecord)).toBe(true);
  });
});
