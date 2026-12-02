import { useEffect, useRef, useState } from 'react';
import type { CombatReplayLog } from '@ogame/sim';
import type {
  CombatCameraMode,
  CombatPlaybackState,
  Galaxy3DSnapshot,
  GalaxyFilterMode,
  PickEvent,
  ProjectedLabel,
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
  /** Système à centrer en caméra lorsqu'on clique dans la liste tactique. */
  readonly focusSystemIndex?: number | null;
  /** Système actuellement sélectionné (réticule 3D). */
  readonly selectedSystemIndex?: number | null;
  /** Bandeau d'aide/ETA affiché en bas de la vue 3D (ex. au survol d'un système). */
  readonly hoverHint?: string | null;
  readonly onPick?: (event: PickEvent) => void;
  readonly onHover?: (event: PickEvent) => void;
  readonly onLabelSelectSystem?: (systemIndex: number) => void;
  readonly onLabelSelectSlot?: (position: number, isExpedition: boolean) => void;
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

/**
 * Évite tout chevauchement d'étiquettes 3D → 2D en triant par priorité
 * (sélectionné > survolé > joueur > secteur du jour > guerre > autres).
 */
function decollideLabels(raw: readonly ProjectedLabel[]): ProjectedLabel[] {
  const priority = (l: ProjectedLabel): number =>
    (l.selected ? 100 : 0) +
    (l.hovered ? 80 : 0) +
    (l.tone === 'player' ? 60 : 0) +
    (l.isDailySector ? 50 : 0) +
    (l.hasWar ? 40 : 0) +
    (l.kind === 'expedition' ? 35 : 0);

  const sorted = [...raw].sort((a, b) => priority(b) - priority(a));
  const placed: { x: number; y: number; halfW: number; h: number }[] = [];
  const out: ProjectedLabel[] = [];

  for (const lbl of sorted) {
    const estWidth = Math.min(220, Math.max(96, (lbl.title.length + (lbl.subtitle?.length ?? 0)) * 6.4 + 26));
    const halfW = estWidth / 2;
    const h = 24;
    let y = lbl.y;
    const collides = (cy: number): boolean =>
      placed.some(
        (box) => Math.abs(lbl.x - box.x) < halfW + box.halfW + 6 && Math.abs(cy - box.y) < h + 4,
      );

    if (collides(y)) {
      if (!collides(y - 28)) y -= 28;
      else if (!collides(y + 28)) y += 28;
      else if (!lbl.selected && !lbl.hovered) continue;
    }
    placed.push({ x: lbl.x, y, halfW, h });
    out.push(y === lbl.y ? lbl : { ...lbl, y });
  }
  return out;
}

export function Viewport3D({
  mode,
  galaxySnapshot,
  systemSnapshot,
  combatLog,
  heatmap = false,
  focusSystemIndex = null,
  selectedSystemIndex = null,
  hoverHint = null,
  onPick,
  onHover,
  onLabelSelectSystem,
  onLabelSelectSlot,
  onFallback2D,
}: Viewport3DProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<Engine3D | null>(null);
  const onPickRef = useRef(onPick);
  const onHoverRef = useRef(onHover);
  const onFallbackRef = useRef(onFallback2D);

  useEffect(() => {
    onPickRef.current = onPick;
    onHoverRef.current = onHover;
    onFallbackRef.current = onFallback2D;
  }, [onPick, onHover, onFallback2D]);

  const [quality, setQuality] = useState<RenderQuality>('high');
  const [filter, setFilter] = useState<GalaxyFilterMode>('relations');
  const [showLabels, setShowLabels] = useState(true);
  const [labels, setLabels] = useState<readonly ProjectedLabel[]>([]);
  const [playback, setPlayback] = useState<CombatPlaybackState | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const engine = new Engine3D({
      canvas,
      quality,
      onPick: (ev) => onPickRef.current?.(ev),
      onHover: (ev) => onHoverRef.current?.(ev),
      onLabelsUpdate: setLabels,
      onPlaybackUpdate: setPlayback,
      onFallback2D: () => onFallbackRef.current?.(),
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

  useEffect(() => {
    if (mode === 'galaxy') {
      engineRef.current?.setSelectedSystem(selectedSystemIndex);
    }
  }, [mode, selectedSystemIndex]);

  useEffect(() => {
    if (mode === 'galaxy' && focusSystemIndex !== null && focusSystemIndex > 0) {
      engineRef.current?.focusSystem(focusSystemIndex);
    }
  }, [mode, focusSystemIndex]);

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

      {/* Couche HUD d'étiquettes 3D → 2D projetées (anti-collision) */}
      {showLabels && (mode === 'galaxy' || mode === 'system') && labels.length > 0 && (
        <div className="vp3d-labels" aria-hidden={false}>
          {decollideLabels(labels).map((lbl) => {
            if (lbl.kind === 'sector') {
              return (
                <div
                  key={lbl.id}
                  className={`vp3d-sector-tag${lbl.locked ? ' is-locked' : ''}`}
                  style={{ left: `${lbl.x}px`, top: `${lbl.y}px` }}
                >
                  <span>{lbl.title}</span>
                  {lbl.subtitle && <small>{lbl.subtitle}</small>}
                </div>
              );
            }
            const isClickable =
              (lbl.kind === 'system' && lbl.systemIndex !== undefined && onLabelSelectSystem !== undefined) ||
              ((lbl.kind === 'planet' || lbl.kind === 'expedition') &&
                lbl.position !== undefined &&
                onLabelSelectSlot !== undefined);
            return (
              <button
                key={lbl.id}
                type="button"
                className={`vp3d-tag vp3d-tag--${lbl.tone}${lbl.selected ? ' is-selected' : ''}${lbl.hovered ? ' is-hovered' : ''}`}
                style={{ left: `${lbl.x}px`, top: `${lbl.y}px` }}
                disabled={!isClickable}
                onClick={() => {
                  if (lbl.kind === 'system' && lbl.systemIndex !== undefined) {
                    onLabelSelectSystem?.(lbl.systemIndex);
                    engineRef.current?.focusSystem(lbl.systemIndex);
                  } else if (lbl.position !== undefined) {
                    onLabelSelectSlot?.(lbl.position, lbl.kind === 'expedition');
                  }
                }}
              >
                <span className="vp3d-tag__dot" aria-hidden="true" />
                <span className="vp3d-tag__title">{lbl.title}</span>
                {lbl.subtitle && <span className="vp3d-tag__sub">{lbl.subtitle}</span>}
              </button>
            );
          })}
        </div>
      )}

      {/* Bandeau logistique en bas de la carte (survol / aide) */}
      {(mode === 'galaxy' || mode === 'system') && (
        <div className="vp3d-footer-hint">
          {hoverHint ??
            (mode === 'galaxy'
              ? 'Glisser pour pivoter · Molette pour zoomer · Cliquer une étoile ou son étiquette pour inspecter'
              : 'Cliquer une planète ou une balise orbitale (Pos. 2 / 7 / 14 / 16) pour préparer une mission')}
        </div>
      )}

      {/* Barre d'outils haute compacte sur 1 ligne */}
      <div
        style={{
          position: 'absolute',
          top: 8,
          left: 10,
          right: 10,
          display: 'flex',
          flexWrap: 'wrap',
          gap: 5,
          justifyContent: 'space-between',
          alignItems: 'center',
          pointerEvents: 'none',
          zIndex: 5,
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, pointerEvents: 'auto' }}>
          {mode === 'galaxy' &&
            (Object.keys(FILTER_LABELS) as GalaxyFilterMode[]).map((f) => (
              <button
                key={f}
                type="button"
                // eslint-disable-next-line react-hooks/refs -- action utilisateur, pas un rendu
                onClick={() => handleFilterChange(f)}
                style={{
                  padding: '4px 9px',
                  borderRadius: 6,
                  border: `1px solid ${filter === f ? '#4fd8ff' : 'rgba(139,163,191,0.28)'}`,
                  background: filter === f ? 'rgba(79, 216, 255, 0.22)' : 'rgba(8, 17, 31, 0.82)',
                  color: '#e6f1ff',
                  cursor: 'pointer',
                  fontSize: 11,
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
                  padding: '4px 9px',
                  borderRadius: 6,
                  border: `1px solid ${playback.cameraMode === cm ? '#4fd8ff' : 'rgba(139,163,191,0.28)'}`,
                  background: playback.cameraMode === cm ? 'rgba(79, 216, 255, 0.22)' : 'rgba(8, 17, 31, 0.82)',
                  color: '#e6f1ff',
                  cursor: 'pointer',
                  fontSize: 11,
                }}
              >
                {CAMERA_LABELS[cm]}
              </button>
            ))}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, pointerEvents: 'auto' }}>
          {(mode === 'galaxy' || mode === 'system') && (
            <button
              type="button"
              onClick={() => setShowLabels((prev) => !prev)}
              style={{
                padding: '4px 8px',
                borderRadius: 6,
                border: `1px solid ${showLabels ? '#4fd8ff' : 'rgba(139,163,191,0.3)'}`,
                background: showLabels ? 'rgba(79, 216, 255, 0.16)' : 'rgba(8, 17, 31, 0.82)',
                color: '#e6f1ff',
                fontSize: 11,
                cursor: 'pointer',
              }}
            >
              Étiquettes
            </button>
          )}
          <button
            type="button"
            onClick={() => engineRef.current?.resetCamera()}
            style={{ ...overlayBtnStyle, padding: '4px 8px', fontSize: 11 }}
          >
            Centrer
          </button>
          <button
            type="button"
            onClick={() => setQuality((q) => (q === 'high' ? 'low' : 'high'))}
            style={{ ...overlayBtnStyle, padding: '4px 8px', fontSize: 11 }}
          >
            {quality === 'high' ? 'HD' : 'Éco'}
          </button>
          {onFallback2D && mode === 'combat' && (
            <button type="button" onClick={onFallback2D} style={{ ...overlayBtnStyle, padding: '4px 8px', fontSize: 11 }}>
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
