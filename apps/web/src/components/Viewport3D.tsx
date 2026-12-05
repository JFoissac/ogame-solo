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

const coarsePointer = (): boolean =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(pointer: coarse)').matches;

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
  const [toolsOpen, setToolsOpen] = useState(false);
  const [touch] = useState(coarsePointer);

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
      targets: () => engine.getPickTargets().map(({ id, x, y, r }) => ({ id, x, y, r })),
      selected: () => engine.getSelectedTargetId(),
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

  const galaxyHint = touch
    ? 'Glisser pour pivoter · Pincer pour zoomer · Toucher une étoile pour inspecter'
    : 'Glisser pour pivoter · Molette pour zoomer · Cliquer une étoile ou son étiquette pour inspecter';
  const systemHint = touch
    ? 'Toucher une planète ou un emplacement libre pour préparer une mission'
    : 'Cliquer une planète ou un emplacement libre pour préparer une mission';

  return (
    <div data-viewport-mode={mode} className={`vp3d${toolsOpen ? ' is-tools-open' : ''}`}>
      <canvas ref={canvasRef} data-viewport3d={mode} className="vp3d__canvas" />

      {/* Étiquettes projetées : priorité et anti-chevauchement faits par la scène. */}
      {showLabels && (mode === 'galaxy' || mode === 'system') && labels.length > 0 && (
        <div className="vp3d-labels">
          {labels.map((lbl) => {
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

      {(mode === 'galaxy' || mode === 'system') && (
        <div className="vp3d-footer-hint">{hoverHint ?? (mode === 'galaxy' ? galaxyHint : systemHint)}</div>
      )}

      <div className="vp3d-toolbar">
        <div className="vp3d-toolbar__group vp3d-toolbar__modes">
          {mode === 'galaxy' &&
            (Object.keys(FILTER_LABELS) as GalaxyFilterMode[]).map((f) => (
              <button
                key={f}
                type="button"
                className="vp3d-chip"
                aria-pressed={filter === f}
                // eslint-disable-next-line react-hooks/refs -- action utilisateur, pas un rendu
                onClick={() => handleFilterChange(f)}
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
                className="vp3d-chip"
                aria-pressed={playback.cameraMode === cm}
                // eslint-disable-next-line react-hooks/refs -- action utilisateur, pas un rendu
                onClick={() => engineRef.current?.setCombatCameraMode(cm)}
              >
                {CAMERA_LABELS[cm]}
              </button>
            ))}
        </div>

        <button
          type="button"
          className="vp3d-chip vp3d-toolbar__toggle"
          aria-expanded={toolsOpen}
          onClick={() => setToolsOpen((open) => !open)}
        >
          {toolsOpen ? 'Fermer' : 'Options'}
        </button>

        <div className="vp3d-toolbar__group vp3d-toolbar__view">
          {(mode === 'galaxy' || mode === 'system') && (
            <button
              type="button"
              className="vp3d-chip"
              aria-pressed={showLabels}
              onClick={() => setShowLabels((prev) => !prev)}
            >
              Étiquettes
            </button>
          )}
          <button type="button" className="vp3d-chip" onClick={() => engineRef.current?.resetCamera()}>
            Centrer
          </button>
          <button
            type="button"
            className="vp3d-chip"
            aria-label={quality === 'high' ? 'Qualité haute, passer en économie' : 'Qualité économie, passer en haute'}
            onClick={() => setQuality((q) => (q === 'high' ? 'low' : 'high'))}
          >
            {quality === 'high' ? 'HD' : 'Éco'}
          </button>
          {onFallback2D && mode === 'combat' && (
            <button type="button" className="vp3d-chip" onClick={onFallback2D}>
              Vue 2D
            </button>
          )}
        </div>
      </div>

      {/* HUD combat : une bande basse compacte (≤ 10 % de la hauteur). */}
      {mode === 'combat' && playback && combatLog && (
        <div className="vp3d-combat-hud">
          <div className="vp3d-combat-hud__score">
            <span className="vp3d-combat-hud__side is-attacker">
              {combatLog.attackerName} <b>{Math.round(playback.attackerPowerRatio * 100)} %</b>
            </span>
            <span className="vp3d-combat-hud__round">
              Round {playback.currentRound} / {playback.totalRounds}
            </span>
            <span className="vp3d-combat-hud__side is-defender">
              <b>{Math.round(playback.defenderPowerRatio * 100)} %</b> {combatLog.defenderName}
            </span>
          </div>
          <div className="vp3d-combat-hud__bar" aria-hidden="true">
            <span className="is-attacker" style={{ width: `${playback.attackerPowerRatio * 100}%` }} />
            <span className="is-defender" style={{ width: `${playback.defenderPowerRatio * 100}%` }} />
          </div>
          <div className="vp3d-combat-hud__controls">
            <button
              type="button"
              className="vp3d-chip"
              onClick={() => engineRef.current?.setCombatPlaying(!playback.playing)}
            >
              {playback.playing ? 'Pause' : 'Lecture'}
            </button>
            <button
              type="button"
              className="vp3d-chip"
              aria-label="Round précédent"
              onClick={() => engineRef.current?.seekCombatRound(playback.currentRound - 1)}
            >
              Round −
            </button>
            <button
              type="button"
              className="vp3d-chip"
              aria-label="Round suivant"
              onClick={() => engineRef.current?.seekCombatRound(playback.currentRound + 1)}
            >
              Round +
            </button>
            {([1, 2, 4] as const).map((sp) => (
              <button
                key={sp}
                type="button"
                className="vp3d-chip"
                aria-pressed={playback.speed === sp}
                onClick={() => engineRef.current?.setCombatSpeed(sp)}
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
