import { describe, expect, it, vi } from 'vitest';
import { CUE_COOLDOWN_MS, SoundEngine, perceivedGain } from '../src/audio/SoundEngine.ts';

class FakeNode {
  connect = vi.fn(() => this);
}
class FakeOscillator extends FakeNode {
  type = 'sine';
  frequency = { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() };
  detune = { setValueAtTime: vi.fn() };
  start = vi.fn();
  stop = vi.fn();
}
class FakeGain extends FakeNode {
  gain = {
    value: 1,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn(),
  };
}
class FakeContext {
  state: 'running' | 'suspended' = 'suspended';
  currentTime = 0;
  sampleRate = 48_000;
  destination = new FakeNode();
  oscillators: FakeOscillator[] = [];
  sources = 0;
  resume = vi.fn(() => {
    this.state = 'running';
    return Promise.resolve();
  });
  createGain(): FakeGain {
    return new FakeGain();
  }
  createOscillator(): FakeOscillator {
    const oscillator = new FakeOscillator();
    this.oscillators.push(oscillator);
    return oscillator;
  }
  createDynamicsCompressor(): {
    threshold: { value: number };
    knee: { value: number };
    ratio: { value: number };
    attack: { value: number };
    release: { value: number };
    connect: (node: unknown) => void;
  } {
    return {
      threshold: { value: 0 },
      knee: { value: 0 },
      ratio: { value: 1 },
      attack: { value: 0 },
      release: { value: 0 },
      connect: vi.fn(),
    };
  }
  createBuffer(_channels: number, length: number): { getChannelData: () => Float32Array } {
    return { getChannelData: () => new Float32Array(length) };
  }
  createBufferSource(): {
    buffer: unknown;
    connect: (node: unknown) => void;
    start: () => void;
    stop: () => void;
  } {
    this.sources += 1;
    return { buffer: null, connect: vi.fn(), start: vi.fn(), stop: vi.fn() };
  }
  createBiquadFilter(): {
    type: string;
    frequency: { setValueAtTime: () => void; exponentialRampToValueAtTime: () => void };
    connect: (node: unknown) => void;
  } {
    return { type: 'lowpass', frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() }, connect: vi.fn() };
  }
}

function fakeStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
}

function makeEngine(now = () => 0) {
  const context = new FakeContext();
  let created = 0;
  const engine = new SoundEngine({
    storage: fakeStorage(),
    now,
    createContext: () => {
      created += 1;
      return context as unknown as AudioContext;
    },
  });
  return { engine, context, created: () => created };
}

describe('moteur audio procédural', () => {
  it('ne crée aucun contexte avant le premier geste', () => {
    const { engine, created } = makeEngine();
    engine.play('uiClick');
    expect(created()).toBe(0);
    engine.unlock();
    expect(created()).toBe(1);
    expect(engine.isUnlocked).toBe(true);
  });

  it('courbe de volume perçue quadratique plafonnée', () => {
    expect(perceivedGain(0)).toBe(0);
    expect(perceivedGain(0.5)).toBeCloseTo(0.2125);
    expect(perceivedGain(1)).toBeCloseTo(0.85);
    expect(perceivedGain(2)).toBeCloseTo(0.85);
  });

  it('respecte les cooldowns par son, force les contourne', () => {
    let now = 1_000;
    const { engine, context } = makeEngine(() => now);
    engine.unlock();
    engine.play('uiClick');
    engine.play('uiClick');
    expect(context.oscillators).toHaveLength(2); // recette uiClick = 2 oscillateurs
    now += CUE_COOLDOWN_MS.uiClick;
    engine.play('uiClick');
    expect(context.oscillators).toHaveLength(4);
    engine.play('uiClick', { force: true });
    expect(context.oscillators).toHaveLength(6);
  });

  it('borne 50 tirs simultanés : un seul rendu par fenêtre de cooldown', () => {
    const { engine, context } = makeEngine(() => 5_000);
    engine.unlock();
    for (let i = 0; i < 50; i += 1) engine.play('combatLaser');
    expect(context.oscillators).toHaveLength(1);
    expect(context.sources).toBeLessThanOrEqual(1);
  });

  it('persiste les préférences et migre les anciennes clés', () => {
    const storage = fakeStorage({ 'hs-sound-muted': '1', 'hs-sound-volume': '0.25' });
    const engine = new SoundEngine({ storage, now: () => 0, createContext: () => new FakeContext() as unknown as AudioContext });
    expect(engine.enabled).toBe(false);
    expect(engine.volumePercent).toBe(25);
    engine.setEnabled(true);
    engine.setVolumePercent(80);
    const raw = storage.values.get('heritage-stellaire:audio-prefs:v1');
    expect(raw).toBe(JSON.stringify({ enabled: true, volume: 0.8 }));
  });

  it('ne joue rien quand l’onglet est caché', () => {
    const { engine, context } = makeEngine();
    engine.unlock();
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    engine.play('buildComplete');
    expect(context.oscillators).toHaveLength(0);
    hidden.mockRestore();
  });

  it('escalade le pitch des achats sous 3 s, plafonne à +12 et réinitialise après 3 s', () => {
    let now = 1_000;
    const { engine, context } = makeEngine(() => now);
    engine.unlock();

    engine.playComboPurchase();
    const firstOsc = context.oscillators[0];
    expect(firstOsc?.frequency.setValueAtTime).toHaveBeenCalledWith(440, 0);

    // 14 achats rapides (< 3 s) : le 13e+ reste plafonné à +12 demi-tons (×2 => 880 Hz)
    for (let i = 0; i < 14; i += 1) {
      now += 200;
      engine.playComboPurchase();
    }
    const cappedOsc = context.oscillators[context.oscillators.length - 2];
    expect(cappedOsc?.frequency.setValueAtTime).toHaveBeenCalledWith(880, 0);

    // Pause >= 3000 ms : retour au pas 0 (440 Hz) + sub-bass si heavy
    now += 3_000;
    const beforeHeavy = context.oscillators.length;
    engine.playComboPurchase(true);
    expect(context.oscillators.length - beforeHeavy).toBe(3);
    expect(context.oscillators[beforeHeavy]?.frequency.setValueAtTime).toHaveBeenCalledWith(440, 0);
    expect(context.oscillators[beforeHeavy + 2]?.frequency.setValueAtTime).toHaveBeenCalledWith(92, 0);
  });

  it('joue une cascade de jetons bornée entre 2 et 8 impulsions', () => {
    const { engine, context } = makeEngine(() => 2_000);
    engine.unlock();
    engine.playCoinCascade(1);
    expect(context.oscillators).toHaveLength(2);
    engine.playCoinCascade(12);
    expect(context.oscillators).toHaveLength(10); // 2 + 8
  });
});
