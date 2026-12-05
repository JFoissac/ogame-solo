import { describe, expect, it } from 'vitest';
import { DAY_MS } from '@ogame/sim';
import { MAX_CHECKPOINTS, SandboxWorld } from '../src/sandbox.ts';

const advanceDays = (sandbox: SandboxWorld, days: number) => {
  for (let day = 0; day < days; day++) sandbox.advanceMs(DAY_MS);
};

describe('SandboxWorld', () => {
  it('avance de 30 jours avec un hash stable entre deux exécutions', () => {
    const a = new SandboxWorld({ seed: 7, empireCount: 6 });
    const b = new SandboxWorld({ seed: 7, empireCount: 6 });
    advanceDays(a, 30);
    advanceDays(b, 30);
    expect(a.world.nowMs).toBe(30 * DAY_MS);
    expect(a.hash()).toBe(b.hash());
    expect(a.invariants()).toEqual([]);
  });

  it('restaure le hash du checkpoint', () => {
    const sandbox = new SandboxWorld({ seed: 3 });
    advanceDays(sandbox, 2);
    const before = sandbox.hash();
    const id = sandbox.checkpointSave('t');
    advanceDays(sandbox, 1);
    expect(sandbox.hash()).not.toBe(before);
    expect(sandbox.checkpointRestore(id).hash).toBe(before);
    expect(sandbox.checkpointDelete(id)).toBe(true);
    expect(() => sandbox.checkpointRestore(id)).toThrow('checkpoint inconnu');
  });

  it('borne les checkpoints à 10 en supprimant le plus ancien', () => {
    const sandbox = new SandboxWorld({ seed: 1, empireCount: 2 });
    for (let i = 0; i < 12; i++) sandbox.checkpointSave();
    expect(sandbox.checkpoints()).toHaveLength(MAX_CHECKPOINTS);
    expect(sandbox.checkpoints()[0]).toBe('cp-3');
  });

  it('refuse une durée négative ou supérieure à 168 h', () => {
    const sandbox = new SandboxWorld({ seed: 1, empireCount: 2 });
    expect(() => sandbox.advanceMs(-1)).toThrow('durée invalide');
    expect(() => sandbox.advanceMs(168 * 3_600_000 + 1)).toThrow('168 h');
  });
});
