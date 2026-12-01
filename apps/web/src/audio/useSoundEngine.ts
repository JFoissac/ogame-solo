import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { soundEngine, type SoundCue } from './SoundEngine.ts';

export interface SoundEngineControls {
  readonly enabled: boolean;
  readonly volumePercent: number;
  readonly setEnabled: (next: boolean) => void;
  readonly setVolumePercent: (percent: number) => void;
  readonly play: (cue: SoundCue) => void;
  readonly testSound: () => void;
}

/** Contrôles audio pour l'écran Réglages et les composants UI. */
export function useSoundEngine(): SoundEngineControls {
  const engine = soundEngine();
  const enabled = useSyncExternalStore(
    (listener) => engine.subscribe(listener),
    () => engine.enabled,
    () => true,
  );
  const volumePercent = useSyncExternalStore(
    (listener) => engine.subscribe(listener),
    () => engine.volumePercent,
    () => 50,
  );

  useEffect(() => engine.attachAutoUnlock(), [engine]);

  const setEnabled = useCallback((next: boolean) => engine.setEnabled(next), [engine]);
  const setVolumePercent = useCallback(
    (percent: number) => engine.setVolumePercent(percent),
    [engine],
  );
  const play = useCallback((cue: SoundCue) => engine.play(cue), [engine]);
  const testSound = useCallback(() => engine.testSound(), [engine]);

  return { enabled, volumePercent, setEnabled, setVolumePercent, play, testSound };
}
