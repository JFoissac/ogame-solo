export type SoundKind = 'build' | 'research' | 'combat' | 'reward' | 'error';

export const SOUND_MUTED_KEY = 'hs-sound-muted';
export const SOUND_VOLUME_KEY = 'hs-sound-volume';

/** Hypothèse D96 : volume par défaut 50 %, son actif mais silencieux avant geste. */
export const DEFAULT_SOUND_VOLUME = 0.5;

interface Tone {
  /** Fréquence en hertz. */
  frequency: number;
  /** Décalage de départ en secondes depuis le début du son. */
  delay: number;
  /** Durée en secondes. */
  duration: number;
  type: OscillatorType;
  gain: number;
}

/**
 * Sons synthétisés, courts et discrets. Aucun fichier, aucune requête réseau.
 * Chaque définition dure moins de 300 ms.
 */
export const SOUND_DEFINITIONS: Record<SoundKind, readonly Tone[]> = {
  build: [
    { frequency: 523.25, delay: 0, duration: 0.09, type: 'triangle', gain: 0.16 },
    { frequency: 783.99, delay: 0.08, duration: 0.12, type: 'triangle', gain: 0.14 },
  ],
  research: [
    { frequency: 659.25, delay: 0, duration: 0.1, type: 'sine', gain: 0.14 },
    { frequency: 987.77, delay: 0.09, duration: 0.14, type: 'sine', gain: 0.12 },
  ],
  combat: [
    { frequency: 146.83, delay: 0, duration: 0.12, type: 'sawtooth', gain: 0.1 },
    { frequency: 110, delay: 0.1, duration: 0.16, type: 'sawtooth', gain: 0.09 },
  ],
  reward: [
    { frequency: 523.25, delay: 0, duration: 0.08, type: 'sine', gain: 0.13 },
    { frequency: 659.25, delay: 0.07, duration: 0.08, type: 'sine', gain: 0.13 },
    { frequency: 783.99, delay: 0.14, duration: 0.14, type: 'sine', gain: 0.13 },
  ],
  error: [
    { frequency: 196, delay: 0, duration: 0.12, type: 'square', gain: 0.08 },
    { frequency: 155.56, delay: 0.1, duration: 0.16, type: 'square', gain: 0.07 },
  ],
};

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface AudioEngineOptions {
  createContext?: () => AudioContext;
  storage?: StorageLike | null;
}

function defaultStorage(): StorageLike | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_SOUND_VOLUME;
  return Math.min(1, Math.max(0, value));
}

function readVolume(storage: StorageLike | null): number {
  const raw = storage?.getItem(SOUND_VOLUME_KEY);
  if (raw === null || raw === undefined || raw === '') return DEFAULT_SOUND_VOLUME;
  return clampVolume(Number(raw));
}

function readMuted(storage: StorageLike | null): boolean {
  return storage?.getItem(SOUND_MUTED_KEY) === '1';
}

/**
 * Moteur audio WebAudio.
 *
 * Contrat : aucun `AudioContext` n'est créé avant `unlock()` (donc avant un
 * geste utilisateur) ; l'audio est suspendu quand l'onglet est caché ; le
 * volume et la coupure sont persistés dans le stockage local.
 */
export class AudioEngine {
  private readonly createContext: () => AudioContext;
  private readonly storage: StorageLike | null;
  private context: AudioContext | null = null;
  private volume = DEFAULT_SOUND_VOLUME;
  private muted = false;
  private unlocked = false;

  constructor(options: AudioEngineOptions = {}) {
    this.storage = options.storage === undefined ? defaultStorage() : options.storage;
    this.createContext =
      options.createContext ??
      (() => {
        const Ctor =
          typeof window === 'undefined'
            ? undefined
            : window.AudioContext ??
              (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (Ctor === undefined) throw new Error('WebAudio indisponible');
        return new Ctor();
      });
    this.volume = readVolume(this.storage);
    this.muted = readMuted(this.storage);
  }

  get hasContext(): boolean {
    return this.context !== null;
  }

  get isUnlocked(): boolean {
    return this.unlocked;
  }

  getVolume(): number {
    return this.volume;
  }

  isMuted(): boolean {
    return this.muted;
  }

  setVolume(value: number): void {
    this.volume = clampVolume(value);
    this.storage?.setItem(SOUND_VOLUME_KEY, String(this.volume));
  }

  setMuted(value: boolean): void {
    this.muted = value;
    this.storage?.setItem(SOUND_MUTED_KEY, value ? '1' : '0');
  }

  /** Crée (une seule fois) le contexte à partir d'un geste utilisateur. */
  unlock(): void {
    if (this.unlocked) return;
    try {
      if (this.context === null) this.context = this.createContext();
      this.unlocked = true;
      if (this.context.state === 'suspended') void this.context.resume();
    } catch {
      this.unlocked = false;
    }
  }

  /** Suspend ou reprend selon la visibilité de l'onglet. */
  handleVisibility(state: DocumentVisibilityState): void {
    if (this.context === null) return;
    if (state === 'hidden') {
      if (this.context.state === 'running') void this.context.suspend();
      return;
    }
    if (this.context.state === 'suspended') void this.context.resume();
  }

  play(kind: SoundKind): void {
    if (!this.unlocked || this.context === null || this.muted || this.volume <= 0) return;
    const context = this.context;
    if (context.state === 'suspended') void context.resume();
    const start = context.currentTime;
    for (const tone of SOUND_DEFINITIONS[kind]) {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = tone.type;
      oscillator.frequency.setValueAtTime(tone.frequency, start + tone.delay);
      const peak = Math.max(0.0001, tone.gain * this.volume);
      gain.gain.setValueAtTime(0.0001, start + tone.delay);
      gain.gain.exponentialRampToValueAtTime(peak, start + tone.delay + 0.01);
      gain.gain.exponentialRampToValueAtTime(
        0.0001,
        start + tone.delay + Math.max(0.02, tone.duration),
      );
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(start + tone.delay);
      oscillator.stop(start + tone.delay + Math.max(0.02, tone.duration) + 0.02);
    }
  }
}

export const audio = new AudioEngine();

/**
 * Déverrouille l'audio au premier geste réel, puis suit la visibilité.
 * Aucun contexte n'est créé tant que l'utilisateur n'a pas cliqué ou tapé.
 */
export function installAudioLifecycle(engine: AudioEngine = audio): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const unlock = (): void => engine.unlock();
  const onVisibility = (): void => engine.handleVisibility(document.visibilityState);
  window.addEventListener('pointerdown', unlock, { capture: true, once: true });
  window.addEventListener('keydown', unlock, { capture: true, once: true });
  document.addEventListener('visibilitychange', onVisibility);
  return () => {
    window.removeEventListener('pointerdown', unlock, { capture: true });
    window.removeEventListener('keydown', unlock, { capture: true });
    document.removeEventListener('visibilitychange', onVisibility);
  };
}
