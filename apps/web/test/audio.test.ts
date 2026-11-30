import { describe, expect, it, vi } from 'vitest';
import { AudioEngine, SOUND_DEFINITIONS } from '../src/audio.ts';

interface FakeOscillator {
  type: string;
  frequency: { setValueAtTime: ReturnType<typeof vi.fn> };
  connect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
}

interface FakeGain {
  gain: {
    setValueAtTime: ReturnType<typeof vi.fn>;
    exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
  };
  connect: ReturnType<typeof vi.fn>;
}

class FakeAudioContext {
  state: 'running' | 'suspended' = 'running';
  currentTime = 0;
  destination = {};
  oscillators: FakeOscillator[] = [];
  gains: FakeGain[] = [];
  resume = vi.fn(() => {
    this.state = 'running';
    return Promise.resolve();
  });
  suspend = vi.fn(() => {
    this.state = 'suspended';
    return Promise.resolve();
  });
  createOscillator(): FakeOscillator {
    const oscillator: FakeOscillator = {
      type: 'sine',
      frequency: { setValueAtTime: vi.fn() },
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    };
    this.oscillators.push(oscillator);
    return oscillator;
  }
  createGain(): FakeGain {
    const gain: FakeGain = {
      gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
      connect: vi.fn(),
    };
    this.gains.push(gain);
    return gain;
  }
}

function fakeStorage(initial: Record<string, string> = {}): {
  values: Map<string, string>;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
} {
  const values = new Map(Object.entries(initial));
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
  };
}

function makeEngine(): { engine: AudioEngine; context: FakeAudioContext; created: number[] } {
  const context = new FakeAudioContext();
  const created: number[] = [];
  const engine = new AudioEngine({
    storage: fakeStorage(),
    createContext: () => {
      created.push(created.length);
      return context as unknown as AudioContext;
    },
  });
  return { engine, context, created };
}

describe('audio synthétisé', () => {
  it('ne crée aucun contexte et ne joue rien avant un geste utilisateur', () => {
    const { engine, context, created } = makeEngine();
    engine.play('build');
    engine.play('error');
    expect(created).toHaveLength(0);
    expect(engine.hasContext).toBe(false);
    expect(context.oscillators).toHaveLength(0);
  });

  it('crée un seul contexte au déverrouillage puis synthétise des sons courts', () => {
    const { engine, context, created } = makeEngine();
    engine.unlock();
    engine.unlock();
    expect(created).toHaveLength(1);
    engine.play('build');
    expect(context.oscillators).toHaveLength(SOUND_DEFINITIONS.build.length);
    expect(context.oscillators.length).toBeGreaterThan(0);
    for (const oscillator of context.oscillators) {
      expect(oscillator.start).toHaveBeenCalledTimes(1);
      expect(oscillator.stop).toHaveBeenCalledTimes(1);
    }
    const start = context.oscillators[0]?.start.mock.calls[0]?.[0] as number;
    const stop = context.oscillators[0]?.stop.mock.calls[0]?.[0] as number;
    expect(stop - start).toBeLessThan(0.3);
  });

  it('respecte la coupure après rechargement (persistance)', () => {
    const storage = fakeStorage();
    const context = new FakeAudioContext();
    const first = new AudioEngine({
      storage,
      createContext: () => context as unknown as AudioContext,
    });
    first.setMuted(true);
    first.unlock();
    first.play('combat');
    expect(context.oscillators).toHaveLength(0);

    const second = new AudioEngine({
      storage,
      createContext: () => context as unknown as AudioContext,
    });
    expect(second.isMuted()).toBe(true);
    second.unlock();
    second.play('combat');
    expect(context.oscillators).toHaveLength(0);
  });

  it('persiste et borne le volume', () => {
    const storage = fakeStorage();
    const context = new FakeAudioContext();
    const engine = new AudioEngine({
      storage,
      createContext: () => context as unknown as AudioContext,
    });
    engine.setVolume(2);
    expect(engine.getVolume()).toBe(1);
    engine.setVolume(-1);
    expect(engine.getVolume()).toBe(0);
    expect(storage.getItem('hs-sound-volume')).toBe('0');
    const reloaded = new AudioEngine({
      storage,
      createContext: () => context as unknown as AudioContext,
    });
    expect(reloaded.getVolume()).toBe(0);
  });

  it('suspend le contexte quand l’onglet est caché et le reprend au retour', () => {
    const { engine, context } = makeEngine();
    engine.unlock();
    engine.handleVisibility('hidden');
    expect(context.suspend).toHaveBeenCalledTimes(1);
    expect(context.state).toBe('suspended');
    engine.handleVisibility('visible');
    expect(context.resume).toHaveBeenCalled();
    expect(context.state).toBe('running');
  });
});
