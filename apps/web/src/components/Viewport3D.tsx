import { useEffect, useRef, useState } from 'react';
import type { CombatReplayLog } from '@ogame/sim';
import type {
  CombatCameraMode,
  CombatPlaybackState,
  Galaxy3DSnapshot,
  GalaxyFilterMode,
  PickEvent,
  RenderQuality,
  SceneMode,
  System3DSnapshot,
} from '../render/contracts';
import { Engine3D } from '../render/Engine3D';

export interface Viewport3DProps {
  readonly mode: SceneMode;
  readonly galaxySnapshot?: Galaxy3DSnapshot;
  readonly systemSnapshot?: System3DSnapshot;
  readonly combatLog?: CombatReplayLog;
  /** Coloration Heatmap de la galaxie (puissance publique par système). */
  readonly heatmap?: boolean;
  readonly onPick?: (event: PickEvent) => void;
  readonly onFallback2D?: () => void;
}

const FILTER_LABELS: Record<GalaxyFilterMode, string> = {
  relations: 'Relations',
  military: 'Militaire',
  economy: 'Économie',
  activity: 'Activité',
};

const CAMERA_LABELS: Record<CombatCameraMode, string> = {
  cinematic: 'Cinématique',
  analysis: 'Analyse',
  tactical: 'Tactique',
};

export function Viewport3D({
  mode,
  galaxySnapshot,
  systemSnapshot,
  combatLog,
  heatmap = false,
  onPick,
  onFallback2D,
}: Viewport3DProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<Engine3D | null>(null);

  const [quality, setQuality] = useState<RenderQuality>('high');
  const [filter, setFilter] = useState<GalaxyFilterMode>('relations');
  const [playback, setPlayback] = useState<CombatPlaybackState | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const engine = new Engine3D({
      canvas,
      quality,
      onPick,
      onPlaybackUpdate: setPlayback,
      onFallback2D,
      reducedMotion: document.documentElement.dataset['motion'] === 'reduced',
    });
    engineRef.current = engine;
    // Point d'observation pour les tests E2E (aucune API de jeu exposée).
    (window as unknown as { __viewport3d?: unknown }).__viewport3d = {
      // Lecture live : le mode change sans remonter le composant.
      info: () => ({ mode: engine.getMode(), ...engine.getStats(), combat: engine.getCombatState() }),
    };
    return () => {
      delete (window as unknown as { __viewport3d?: unknown }).__viewport3d;
      engine.dispose();
      engineRef.current = null;
    };
    // Recréation uniquement au montage/démontage
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    engineRef.current?.setQuality(quality);
  }, [quality]);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (mode === 'galaxy' && galaxySnapshot) {
      engine.showGalaxy(galaxySnapshot, filter);
      engine.setGalaxyHeatmap(heatmap);
    } else if (mode === 'system' && systemSnapshot) {
      engine.showSystem(systemSnapshot);
    } else if (mode === 'combat' && combatLog) {
      engine.showCombat(combatLog);
    }
  }, [mode, galaxySnapshot, systemSnapshot, combatLog, filter, heatmap]);

  const handleFilterChange = (next: GalaxyFilterMode) => {
    setFilter(next);
    engineRef.current?.setGalaxyFilter(next);
  };

  return (
    <div
      data-viewport-mode={mode}
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        minHeight: 480,
        borderRadius: 12,
        overflow: 'hidden',
        border: '1px solid rgba(79, 216, 255, 0.22)',
        background: '#050a14',
      }}
    >
      <canvas
        ref={canvasRef}
        data-viewport3d={mode}
        style={{ width: '100%', height: '100%', display: 'block' }}
      />

      {/* Barre d'outils haute (Glassmorphism) */}
      <div
        style={{
          position: 'absolute',
          top: 12,
          left: 12,
          right: 12,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          pointerEvents: 'none',
        }}
      >
        <div style={{ display: 'flex', gap: 6, pointerEvents: 'auto' }}>
          {mode === 'galaxy' &&
            (Object.keys(FILTER_LABELS) as GalaxyFilterMode[]).map((f) => (
              <button
                key={f}
                type="button"
                // eslint-disable-next-line react-hooks/refs -- action utilisateur, pas un rendu
                onClick={() => handleFilterChange(f)}
                style={{
                  padding: '6px 12px',
                  borderRadius: 6,
                  border: `1px solid ${filter === f ? '#4fd8ff' : 'rgba(139,163,191,0.3)'}`,
                  background: filter === f ? 'rgba(79, 216, 255, 0.2)' : 'rgba(8, 17, 31, 0.78)',
                  color: '#e6f1ff',
                  cursor: 'pointer',
                  fontSize: 12,
                }}
              >
                {FILTER_LABELS[f]}
              </button>
            ))}

          {mode === 'combat' &&
            playback &&
            (Object.keys(CAMERA_LABELS) as CombatCameraMode[]).map((cm) => (
              <button
                key={cm}
                type="button"
                // eslint-disable-next-line react-hooks/refs -- action utilisateur, pas un rendu
                onClick={() => engineRef.current?.setCombatCameraMode(cm)}
                style={{
                  padding: '6px 12px',
                  borderRadius: 6,
                  border: `1px solid ${playback.cameraMode === cm ? '#4fd8ff' : 'rgba(139,163,191,0.3)'}`,
                  background: playback.cameraMode === cm ? 'rgba(79, 216, 255, 0.2)' : 'rgba(8, 17, 31, 0.78)',
                  color: '#e6f1ff',
                  cursor: 'pointer',
                  fontSize: 12,
                }}
              >
                {CAMERA_LABELS[cm]}
              </button>
            ))}
        </div>

        <div style={{ display: 'flex', gap: 6, pointerEvents: 'auto' }}>
          <button
            type="button"
            onClick={() => engineRef.current?.resetCamera()}
            style={overlayBtnStyle}
          >
            Centrer
          </button>
          <button
            type="button"
            onClick={() => setQuality((q) => (q === 'high' ? 'low' : 'high'))}
            style={overlayBtnStyle}
          >
            Qualité : {quality === 'high' ? 'Haute' : 'Basse'}
          </button>
          {onFallback2D && (
            <button type="button" onClick={onFallback2D} style={overlayBtnStyle}>
              Vue 2D
            </button>
          )}
        </div>
      </div>

      {/* HUD Combat : Barres de force + Timeline */}
      {mode === 'combat' && playback && combatLog && (
        <div
          style={{
            position: 'absolute',
            left: 16,
            right: 16,
            bottom: 14,
            padding: '10px 14px',
            borderRadius: 10,
            background: 'rgba(8, 17, 31, 0.86)',
            border: '1px solid rgba(79, 216, 255, 0.25)',
            backdropFilter: 'blur(8px)',
            color: '#e6f1ff',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
            <span style={{ color: '#4fd8ff', fontWeight: 600 }}>
              {combatLog.attackerName} ({Math.round(playback.attackerPowerRatio * 100)} %)
            </span>
            <span>
              Round {playback.currentRound} / {playback.totalRounds}
            </span>
            <span style={{ color: '#ffb547', fontWeight: 600 }}>
              {combatLog.defenderName} ({Math.round(playback.defenderPowerRatio * 100)} %)
            </span>
          </div>

          {/* Barre de rapport de force */}
          <div
            style={{
              height: 8,
              borderRadius: 4,
              overflow: 'hidden',
              display: 'flex',
              background: '#1e293b',
            }}
          >
            <div style={{ width: `${playback.attackerPowerRatio * 100}%`, background: '#4fd8ff', transition: 'width 200ms' }} />
            <div style={{ width: `${playback.defenderPowerRatio * 100}%`, background: '#ffb547', transition: 'width 200ms' }} />
          </div>

          {/* Contrôles de lecture */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              onClick={() => engineRef.current?.setCombatPlaying(!playback.playing)}
              style={overlayBtnStyle}
            >
              {playback.playing ? 'Pause' : 'Lecture'}
            </button>
            <button
              type="button"
              onClick={() => engineRef.current?.seekCombatRound(playback.currentRound - 1)}
              style={overlayBtnStyle}
            >
              Round −
            </button>
            <button
              type="button"
              onClick={() => engineRef.current?.seekCombatRound(playback.currentRound + 1)}
              style={overlayBtnStyle}
            >
              Round +
            </button>
            {([1, 2, 4] as const).map((sp) => (
              <button
                key={sp}
                type="button"
                onClick={() => engineRef.current?.setCombatSpeed(sp)}
                style={{
                  ...overlayBtnStyle,
                  borderColor: playback.speed === sp ? '#4fd8ff' : 'rgba(139,163,191,0.3)',
                }}
              >
                {sp}×
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

const overlayBtnStyle: React.CSSProperties = {
  padding: '6px 10px',
  borderRadius: 6,
  border: '1px solid rgba(139, 163, 191, 0.32)',
  background: 'rgba(8, 17, 31, 0.82)',
  color: '#e6f1ff',
  cursor: 'pointer',
  fontSize: 12,
};
