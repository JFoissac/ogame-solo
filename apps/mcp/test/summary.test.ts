import { describe, expect, it } from 'vitest';
import { DAY_MS } from '@ogame/sim';
import { SandboxWorld } from '../src/sandbox.ts';
import { estimateSummaryTokens } from '../src/summary.ts';

describe('résumé de partie', () => {
  it('tient en 600 tokens après 30 jours sur 10 empires', () => {
    const sandbox = new SandboxWorld({ seed: 42, empireCount: 10 });
    for (let day = 0; day < 30; day++) sandbox.advanceMs(DAY_MS);
    const summary = sandbox.summary();
    expect(summary.day).toBe(30);
    expect(summary.planets.length).toBeGreaterThan(0);
    expect(estimateSummaryTokens(summary)).toBeLessThanOrEqual(600);
  });
});
