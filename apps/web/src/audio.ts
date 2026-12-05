/**
 * Façade historique du moteur audio (API `audio.play('build')`).
 * L'implémentation vit dans `audio/SoundEngine.ts` (18 sons procéduraux).
 */
import { soundEngine } from './audio/SoundEngine.ts';
import type { LegacySoundKind, SoundCue } from './audio/SoundEngine.ts';

export { CUE_COOLDOWN_MS, SoundEngine, perceivedGain, soundEngine } from './audio/SoundEngine.ts';
export type { LegacySoundKind as SoundKind, SoundCue } from './audio/SoundEngine.ts';

export const SOUND_MUTED_KEY = 'hs-sound-muted';
export const SOUND_VOLUME_KEY = 'hs-sound-volume';
export const DEFAULT_SOUND_VOLUME = 0.5;

const LEGACY_MAP: Record<LegacySoundKind, SoundCue> = {
  build: 'buildStart',
  research: 'researchStart',
  combat: 'combatExplosion',
  reward: 'dailyReward',
  error: 'uiError',
};

const engine = soundEngine();

/** API compatible avec les appels existants (`play('build')`). */
export const audio = {
  play(kind: LegacySoundKind | SoundCue): void {
    const cue = (LEGACY_MAP as Record<string, SoundCue | undefined>)[kind] ?? (kind as SoundCue);
    engine.play(cue);
  },
  playComboPurchase(heavy = false): void {
    engine.playComboPurchase(heavy);
  },
  playCoinCascade(count = 5): void {
    engine.playCoinCascade(count);
  },
  isMuted(): boolean {
    return engine.isMuted();
  },
  setMuted(muted: boolean): void {
    engine.setMuted(muted);
  },
  getVolume(): number {
    return engine.getVolume();
  },
  setVolume(volume: number): void {
    engine.setVolume(volume);
  },
  unlock(): void {
    engine.unlock();
  },
};

declare global {
  interface Window {
    __audio?: {
      readonly hasContext: boolean;
      readonly isUnlocked: boolean;
      isMuted(): boolean;
      setMuted(muted: boolean): void;
    };
  }
}

/** Déverrouille le contexte au premier geste et expose l'état aux E2E. */
export function installAudioLifecycle(): void {
  if (typeof window === 'undefined') return;
  engine.attachAutoUnlock();
  window.__audio = {
    get hasContext() {
      return engine.debug().contexts > 0;
    },
    get isUnlocked() {
      return engine.isUnlocked;
    },
    isMuted: () => engine.isMuted(),
    setMuted: (muted: boolean) => engine.setMuted(muted),
  };
}
