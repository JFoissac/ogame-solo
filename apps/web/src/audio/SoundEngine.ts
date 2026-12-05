/**
 * Moteur audio procédural (Web Audio API) — 18 sons synthétisés, aucun fichier.
 *
 * Chaîne : source -> gain/filtre -> masterGain -> compresseur -> destination.
 * Aucun AudioContext n'est créé avant le premier geste utilisateur : l'autoplay
 * des navigateurs est respecté, les sons demandés avant sont ignorés.
 */

export type SoundCue =
  | 'uiClick' | 'uiHover' | 'uiError'
  | 'buildStart' | 'buildComplete' | 'researchStart' | 'researchComplete'
  | 'shipLaunch' | 'fleetDepart' | 'dailyReward' | 'decreeActivate'
  | 'milestoneUnlock' | 'incomingAttack'
  | 'combatLaser' | 'combatRapidFire' | 'combatShieldHit' | 'combatExplosion' | 'combatDeathstar';

export type LegacySoundKind = 'build' | 'research' | 'combat' | 'reward' | 'error';

export const CUE_COOLDOWN_MS: Record<SoundCue, number> = {
  uiClick: 30, uiHover: 45, uiError: 180,
  buildStart: 120, buildComplete: 250, researchStart: 120, researchComplete: 300,
  shipLaunch: 120, fleetDepart: 250, dailyReward: 300, decreeActivate: 250,
  milestoneUnlock: 500, incomingAttack: 1_200,
  combatLaser: 45, combatRapidFire: 35, combatShieldHit: 55,
  combatExplosion: 80, combatDeathstar: 400,
};

const PREFS_KEY = 'heritage-stellaire:audio-prefs:v1';
const LEGACY_MUTED_KEY = 'hs-sound-muted';
const LEGACY_VOLUME_KEY = 'hs-sound-volume';
const NOISE_SECONDS = 1.2;
const NOISE_SEED = 0x51a7f3c9;

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface SoundEngineOptions {
  createContext?: () => AudioContext;
  storage?: StorageLike | null;
  now?: () => number;
}

interface Prefs {
  enabled: boolean;
  volume: number;
}

function defaultStorage(): StorageLike | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** Courbe de volume perçu : quadratique, plafonnée à 0,85. */
export function perceivedGain(volume: number): number {
  const clamped = Math.min(1, Math.max(0, volume));
  return clamped * clamped * 0.85;
}

function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return 0.5;
  return Math.min(1, Math.max(0, value));
}

export class SoundEngine {
  private readonly storage: StorageLike | null;
  private readonly createContext: () => AudioContext;
  private readonly now: () => number;
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private noise: AudioBuffer | null = null;
  private readonly lastPlayed = new Map<SoundCue, number>();
  private readonly listeners = new Set<() => void>();
  private prefs: Prefs;
  private unlocked = false;
  private comboStep = 0;
  private lastComboAtMs = Number.NEGATIVE_INFINITY;

  constructor(options: SoundEngineOptions = {}) {
    this.storage = options.storage === undefined ? defaultStorage() : options.storage;
    this.createContext =
      options.createContext ??
      (() =>
        new (window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)());
    this.now = options.now ?? (() => Date.now());
    this.prefs = this.loadPrefs();
  }

  get enabled(): boolean {
    return this.prefs.enabled;
  }

  get volumePercent(): number {
    return Math.round(this.prefs.volume * 100);
  }

  get isUnlocked(): boolean {
    return this.unlocked;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }

  private loadPrefs(): Prefs {
    const defaults: Prefs = { enabled: true, volume: 0.5 };
    if (this.storage === null) return defaults;
    try {
      const raw = this.storage.getItem(PREFS_KEY);
      if (raw !== null) {
        const parsed = JSON.parse(raw) as Partial<Prefs>;
        return {
          enabled: parsed.enabled !== false,
          volume: clampVolume(typeof parsed.volume === 'number' ? parsed.volume : 0.5),
        };
      }
      const muted = this.storage.getItem(LEGACY_MUTED_KEY);
      const volume = this.storage.getItem(LEGACY_VOLUME_KEY);
      return {
        enabled: muted !== '1',
        volume: clampVolume(volume === null ? 0.5 : Number(volume)),
      };
    } catch {
      return defaults;
    }
  }

  private savePrefs(): void {
    if (this.storage === null) return;
    try {
      this.storage.setItem(PREFS_KEY, JSON.stringify(this.prefs));
    } catch {
      /* navigation privée : préférences en mémoire seulement */
    }
  }

  setEnabled(next: boolean): void {
    this.prefs = { ...this.prefs, enabled: next };
    this.savePrefs();
    this.applyVolume();
    this.emit();
  }

  setVolumePercent(percent: number): void {
    this.prefs = { ...this.prefs, volume: clampVolume(percent / 100) };
    this.savePrefs();
    this.applyVolume();
    this.emit();
  }

  isMuted(): boolean { return !this.prefs.enabled; }
  setMuted(muted: boolean): void { this.setEnabled(!muted); }
  getVolume(): number { return this.prefs.volume; }
  setVolume(volume: number): void {
    this.prefs = { ...this.prefs, volume: clampVolume(volume) };
    this.savePrefs();
    this.applyVolume();
    this.emit();
  }

  private applyVolume(): void {
    if (this.context === null || this.master === null) return;
    const target = this.prefs.enabled ? perceivedGain(this.prefs.volume) : 0;
    this.master.gain.setTargetAtTime(target, this.context.currentTime, 0.015);
  }

  attachAutoUnlock(target: Window | Document = window): () => void {
    const unlock = (): void => { this.unlock(); };
    target.addEventListener('pointerdown', unlock, { passive: true });
    target.addEventListener('keydown', unlock);
    return () => {
      target.removeEventListener('pointerdown', unlock);
      target.removeEventListener('keydown', unlock);
    };
  }

  unlock(): void {
    const context = this.ensureContext();
    if (context === null) return;
    this.unlocked = true;
    if (context.state === 'suspended') void context.resume();
  }

  private ensureContext(): AudioContext | null {
    if (this.context !== null) return this.context;
    try {
      const context = this.createContext();
      const master = context.createGain();
      const compressor = context.createDynamicsCompressor();
      compressor.threshold.value = -14;
      compressor.knee.value = 18;
      compressor.ratio.value = 6;
      compressor.attack.value = 0.003;
      compressor.release.value = 0.15;
      master.connect(compressor);
      compressor.connect(context.destination);
      master.gain.value = this.prefs.enabled ? perceivedGain(this.prefs.volume) : 0;
      this.context = context;
      this.master = master;
      this.compressor = compressor;
      this.noise = this.buildNoise(context);
      return context;
    } catch {
      return null;
    }
  }

  private buildNoise(context: AudioContext): AudioBuffer {
    const length = Math.floor(context.sampleRate * NOISE_SECONDS);
    const buffer = context.createBuffer(1, length, context.sampleRate);
    const data = buffer.getChannelData(0);
    let state = NOISE_SEED >>> 0;
    for (let i = 0; i < length; i += 1) {
      state = (state * 1_664_525 + 1_013_904_223) >>> 0;
      data[i] = (state / 0xffffffff) * 2 - 1;
    }
    return buffer;
  }

  play(cue: SoundCue, options: { force?: boolean } = {}): void {
    if (!this.prefs.enabled && options.force !== true) return;
    if (options.force !== true) {
      const now = this.now();
      const last = this.lastPlayed.get(cue) ?? 0;
      if (now - last < CUE_COOLDOWN_MS[cue]) return;
      this.lastPlayed.set(cue, now);
    }
    const context = this.unlocked ? this.ensureContext() : null;
    if (context === null || this.master === null) return;
    if (context.state === 'suspended') void context.resume();
    if (typeof document !== 'undefined' && document.hidden) return;
    this.render(cue, context, this.master);
  }

  testSound(): void {
    if (!this.unlocked) this.unlock();
    this.play('dailyReward', { force: true });
  }

  /** Son d'achat escaladant : +1 demi-ton par achat sous 3 s (plafonné à +12). */
  playComboPurchase(heavy = false): void {
    if (!this.prefs.enabled || this.prefs.volume <= 0.001) return;
    const context = this.unlocked ? this.ensureContext() : null;
    if (context === null || this.master === null) return;
    if (context.state === 'suspended') void context.resume();
    if (typeof document !== 'undefined' && document.hidden) return;

    const now = this.now();
    if (now - this.lastComboAtMs < 3_000) {
      this.comboStep = Math.min(12, this.comboStep + 1);
    } else {
      this.comboStep = 0;
    }
    this.lastComboAtMs = now;

    const mult = Math.pow(2, this.comboStep / 12);
    this.oscillator(context, this.master, 'triangle', 440 * mult, 660 * mult, 0.09, 0.16);
    this.oscillator(context, this.master, 'sine', 880 * mult, 1100 * mult, 0.08, 0.09, 0.02);

    if (heavy) {
      this.oscillator(context, this.master, 'sine', 92, 38, 0.45, 0.28);
    }
  }

  /** Cascade métallique rapide lors d'une récompense ou d'un jackpot. */
  playCoinCascade(count = 5): void {
    if (!this.prefs.enabled || this.prefs.volume <= 0.001) return;
    const context = this.unlocked ? this.ensureContext() : null;
    if (context === null || this.master === null) return;
    if (context.state === 'suspended') void context.resume();
    if (typeof document !== 'undefined' && document.hidden) return;

    const n = Math.max(2, Math.min(8, Math.round(count)));
    for (let i = 0; i < n; i += 1) {
      const dt = i * 0.048;
      const freq = 1180 + i * 135;
      this.oscillator(context, this.master, 'sine', freq, freq * 1.12, 0.075, 0.11, dt);
    }
  }

  private oscillator(
    context: AudioContext, master: AudioNode, type: OscillatorType,
    from: number, to: number, duration: number, gain: number, delay = 0, detune = 0,
  ): void {
    const start = context.currentTime + delay;
    const osc = context.createOscillator();
    const amp = context.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, start);
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, to), start + duration);
    if (detune !== 0) osc.detune.setValueAtTime(detune, start);
    amp.gain.setValueAtTime(0, start);
    amp.gain.linearRampToValueAtTime(gain, start + Math.min(0.012, duration / 3));
    amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(amp);
    amp.connect(master);
    osc.start(start);
    osc.stop(start + duration + 0.02);
  }

  private noiseBurst(
    context: AudioContext, master: AudioNode, filter: BiquadFilterType,
    from: number, to: number, duration: number, gain: number, delay = 0,
  ): void {
    if (this.noise === null) return;
    const start = context.currentTime + delay;
    const source = context.createBufferSource();
    source.buffer = this.noise;
    const biquad = context.createBiquadFilter();
    biquad.type = filter;
    biquad.frequency.setValueAtTime(from, start);
    biquad.frequency.exponentialRampToValueAtTime(Math.max(20, to), start + duration);
    const amp = context.createGain();
    amp.gain.setValueAtTime(gain, start);
    amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    source.connect(biquad);
    biquad.connect(amp);
    amp.connect(master);
    source.start(start);
    source.stop(start + duration + 0.02);
  }

  private detuneFor(cue: SoundCue): number {
    if (!cue.startsWith('combat')) return 0;
    return Math.round((((this.lastPlayed.get(cue) ?? 0) % 21) - 10) * 2);
  }

  private render(cue: SoundCue, context: AudioContext, master: AudioNode): void {
    const d = this.detuneFor(cue);
    switch (cue) {
      case 'uiClick':
        this.oscillator(context, master, 'triangle', 1350, 720, 0.032, 0.12);
        this.oscillator(context, master, 'sine', 260, 140, 0.028, 0.08);
        break;
      case 'uiHover':
        this.oscillator(context, master, 'sine', 640, 740, 0.018, 0.035);
        break;
      case 'uiError':
        this.oscillator(context, master, 'sawtooth', 190, 145, 0.1, 0.12);
        this.oscillator(context, master, 'sawtooth', 155, 115, 0.12, 0.1, 0.1);
        break;
      case 'buildStart':
        this.noiseBurst(context, master, 'bandpass', 1100, 420, 0.26, 0.12);
        this.oscillator(context, master, 'sawtooth', 95, 220, 0.24, 0.1);
        this.oscillator(context, master, 'triangle', 440, 660, 0.2, 0.08, 0.05);
        break;
      case 'buildComplete':
        this.oscillator(context, master, 'triangle', 523.25, 523.25, 0.12, 0.14);
        this.oscillator(context, master, 'sine', 783.99, 783.99, 0.2, 0.12, 0.09);
        this.oscillator(context, master, 'sine', 1567.98, 1567.98, 0.18, 0.05, 0.09);
        break;
      case 'researchStart':
        this.oscillator(context, master, 'sine', 480, 960, 0.26, 0.12);
        this.oscillator(context, master, 'triangle', 720, 1440, 0.22, 0.07, 0.02);
        break;
      case 'researchComplete':
        [587.33, 739.99, 880, 1174.66].forEach((f, i) => {
          this.oscillator(context, master, 'triangle', f, f, 0.16, 0.11, i * 0.075);
        });
        break;
      case 'shipLaunch':
        this.oscillator(context, master, 'sine', 150, 58, 0.32, 0.14);
        this.noiseBurst(context, master, 'bandpass', 600, 1800, 0.3, 0.08);
        break;
      case 'fleetDepart':
        this.oscillator(context, master, 'sine', 210, 48, 0.55, 0.15);
        this.noiseBurst(context, master, 'lowpass', 2400, 260, 0.55, 0.1);
        break;
      case 'dailyReward':
        [392, 493.88, 587.33, 783.99].forEach((f, i) => {
          this.oscillator(context, master, 'sine', f, f, 0.18, 0.12, i * 0.055);
        });
        break;
      case 'decreeActivate':
        this.oscillator(context, master, 'sine', 130.81, 130.81, 0.4, 0.14);
        this.oscillator(context, master, 'triangle', 261.63, 261.63, 0.35, 0.08);
        this.oscillator(context, master, 'sine', 392, 392, 0.3, 0.06, 0.03);
        break;
      case 'milestoneUnlock':
        [440, 554.37, 659.25, 880].forEach((f, i) => {
          this.oscillator(context, master, 'triangle', f, f, 0.65, 0.1, i * 0.16);
        });
        break;
      case 'incomingAttack':
        this.oscillator(context, master, 'sine', 980, 960, 0.18, 0.12);
        this.oscillator(context, master, 'sawtooth', 490, 440, 0.24, 0.09, 0.22);
        this.oscillator(context, master, 'sine', 980, 960, 0.18, 0.12, 0.5);
        break;
      case 'combatLaser':
        this.oscillator(context, master, 'triangle', 1350, 280, 0.11, 0.06, 0, d);
        break;
      case 'combatRapidFire':
        this.oscillator(context, master, 'sawtooth', 1850, 460, 0.11, 0.05, 0, d);
        break;
      case 'combatShieldHit':
        this.oscillator(context, master, 'sine', 1650, 2200, 0.09, 0.05);
        this.noiseBurst(context, master, 'highpass', 2800, 1400, 0.09, 0.03);
        break;
      case 'combatExplosion':
        this.oscillator(context, master, 'sine', 120, 30, 0.42, 0.16);
        this.noiseBurst(context, master, 'lowpass', 1200, 140, 0.42, 0.12);
        break;
      case 'combatDeathstar':
        this.oscillator(context, master, 'sine', 90, 22, 0.95, 0.2);
        this.noiseBurst(context, master, 'lowpass', 900, 80, 0.95, 0.16);
        break;
    }
  }

  debug(): { contexts: number; cues: number; compressor: boolean } {
    return {
      contexts: this.context === null ? 0 : 1,
      cues: this.lastPlayed.size,
      compressor: this.compressor !== null,
    };
  }
}

let singleton: SoundEngine | null = null;

export function soundEngine(): SoundEngine {
  if (singleton === null) {
    singleton = new SoundEngine();
    if (typeof window !== 'undefined') singleton.attachAutoUnlock();
  }
  return singleton;
}
