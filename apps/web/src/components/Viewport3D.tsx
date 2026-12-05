import { useEffect, useRef, useState, type ReactNode } from 'react';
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
import { Engine3D, isWebGL2Available } from '../render/Engine3D';
import { unitName } from '../labels.ts';

export interface Viewport3DProps {
  readonly mode: SceneMode;
  readonly galaxySnapshot?: Galaxy3DSnapshot;
  readonly systemSnapshot?: System3DSnapshot;
  readonly combatLog?: CombatReplayLog;
  /** Coloration Heatmap de la galaxie (puissance publique par système). */
  readonly heatmap?: boolean;
  /** Système à centrer en caméra lorsqu'on clique dans la liste tactique. */
  readonly focusSystemIndex?: number | null;
  /** Position orbitale à centrer en caméra dans la vue Système. */
  readonly focusPosition?: number | null;
  /** Système actuellement sélectionné (réticule 3D). */
  readonly selectedSystemIndex?: number | null;
  /** Bandeau d'aide/ETA affiché en bas de la vue 3D (ex. au survol d'un système). */
  readonly hoverHint?: string | null;
  /** Barre d'action contextuelle affichée directement dans le viewport 3D. */
  readonly quickActionOverlay?: ReactNode;
  readonly onPick?: (event: PickEvent) => void;
  readonly onHover?: (event: PickEvent) => void;
  readonly onLabelSelectSystem?: (systemIndex: number) => void;
  readonly onEnterSystem?: (systemIndex: number) => void;
  readonly onBackToGalaxy?: () => void;
  readonly onLabelSelectPlanet?: (position: number) => void;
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
  focusPosition = null,
  selectedSystemIndex = null,
  hoverHint = null,
  quickActionOverlay,
  onPick,
  onHover,
  onLabelSelectSystem,
  onEnterSystem,
  onBackToGalaxy,
  onLabelSelectPlanet,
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
  const [analysisOpen, setAnalysisOpen] = useState(false);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [touch] = useState(coarsePointer);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let disposed = false;
    const reportWebglFailure = (message: string): void => {
      window.requestAnimationFrame(() => {
        if (disposed) return;
        setWebglError(message);
        onFallbackRef.current?.();
      });
    };
    if (!isWebGL2Available(canvas)) {
      reportWebglFailure('WebGL2 est indisponible sur cet appareil : basculez en vue 2D.');
      return () => {
        disposed = true;
      };
    }
    let engine: Engine3D;
    try {
      engine = new Engine3D({
        canvas,
        quality,
        onPick: (ev) => onPickRef.current?.(ev),
        onHover: (ev) => onHoverRef.current?.(ev),
        onLabelsUpdate: setLabels,
        onPlaybackUpdate: setPlayback,
        onFallback2D: (reason) => {
          setWebglError(reason || 'Contexte WebGL interrompu.');
          onFallbackRef.current?.();
        },
        reducedMotion: document.documentElement.dataset['motion'] === 'reduced',
      });
    } catch {
      reportWebglFailure('Impossible d’initialiser le rendu WebGL2 sur cet appareil.');
      return () => {
        disposed = true;
      };
    }
    engineRef.current = engine;
    // Point d'observation pour les tests E2E (aucune API de jeu exposée).
    (window as unknown as { __viewport3d?: unknown }).__viewport3d = {
      // Lecture live : le mode change sans remonter le composant.
      info: () => ({ mode: engine.getMode(), ...engine.getStats(), combat: engine.getCombatState() }),
      targets: () => engine.getPickTargets().map(({ id, x, y, r }) => ({ id, x, y, r })),
      selected: () => engine.getSelectedTargetId(),
    };
    return () => {
      disposed = true;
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
    } else if (mode === 'system' && systemSnapshot) {
      engine.showSystem(systemSnapshot);
    } else if (mode === 'combat' && combatLog) {
      engine.showCombat(combatLog);
    }
    // `filter` est géré par handleFilterChange sans reconstruire la galaxie.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, galaxySnapshot, systemSnapshot, combatLog]);

  useEffect(() => {
    if (mode === 'galaxy') {
      engineRef.current?.setGalaxyHeatmap(heatmap);
    }
  }, [mode, heatmap]);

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

  useEffect(() => {
    if (mode === 'system' && focusPosition !== null && focusPosition > 0) {
      engineRef.current?.focusSystemPosition(focusPosition);
    }
  }, [mode, focusPosition]);

  const handleFilterChange = (next: GalaxyFilterMode) => {
    setFilter(next);
    engineRef.current?.setGalaxyFilter(next);
  };

  const handleCameraMode = (cm: CombatCameraMode): void => {
    engineRef.current?.setCombatCameraMode(cm);
    setAnalysisOpen(cm === 'analysis');
  };

  const galaxyHint = touch
    ? 'Glisser : pivoter · Pincer : zoomer · Toucher une étoile ou étiquette'
    : 'Glisser : pivoter · Molette : zoomer · Cliquer une étoile ou étiquette';
  const systemHint = touch
    ? 'Toucher une planète ou un emplacement libre pour agir en 1 clic'
    : 'Cliquer une planète ou un emplacement libre pour lancer une mission';

  const isLoadingData =
    (mode === 'galaxy' && !galaxySnapshot) ||
    (mode === 'system' && !systemSnapshot) ||
    (mode === 'combat' && !combatLog);
  const isEmptyData =
    (mode === 'galaxy' && galaxySnapshot !== undefined && galaxySnapshot.systems.length === 0) ||
    (mode === 'combat' && combatLog !== undefined && combatLog.groups.length === 0);

  const winnerSummary =
    combatLog && playback
      ? combatLog.winner === 'attacker'
        ? `Victoire ${combatLog.attackerName}`
        : combatLog.winner === 'defender'
          ? `Victoire ${combatLog.defenderName}`
          : 'Match nul'
      : '';

  return (
    <div data-viewport-mode={mode} className={`vp3d${toolsOpen ? ' is-tools-open' : ''}`}>
      <canvas ref={canvasRef} data-viewport3d={mode} className="vp3d__canvas" />

      {webglError !== null && (
        <div className="vp3d-state" role="alert">
          <p>{webglError}</p>
          {onFallback2D && (
            <button type="button" className="vp3d-chip" onClick={onFallback2D}>
              Passer en vue 2D
            </button>
          )}
        </div>
      )}

      {webglError === null && isLoadingData && (
        <div className="vp3d-state" role="status">
          <p>Chargement de la scène 3D…</p>
        </div>
      )}

      {webglError === null && isEmptyData && (
        <div className="vp3d-state" role="status">
          <p>Aucune entité à afficher dans cette scène.</p>
          {onFallback2D && (
            <button type="button" className="vp3d-chip" onClick={onFallback2D}>
              Revenir en 2D
            </button>
          )}
        </div>
      )}

      {/* Étiquettes projetées : priorité et anti-chevauchement faits par la scène. */}
      {showLabels && (mode === 'galaxy' || mode === 'system') && labels.length > 0 && (
        <div className="vp3d-labels">
          {labels.map((lbl) => {
            const isClickable =
              (lbl.kind === 'system' && lbl.systemIndex !== undefined && onLabelSelectSystem !== undefined) ||
              (lbl.kind === 'planet' &&
                lbl.position !== undefined &&
                (onLabelSelectPlanet !== undefined || onPick !== undefined)) ||
              ((lbl.kind === 'slot' || lbl.kind === 'expedition') &&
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
                    if (lbl.selected && onEnterSystem) {
                      onEnterSystem(lbl.systemIndex);
                    } else {
                      onLabelSelectSystem?.(lbl.systemIndex);
                      engineRef.current?.focusSystem(lbl.systemIndex);
                    }
                  } else if (lbl.kind === 'planet' && lbl.position !== undefined) {
                    onLabelSelectPlanet?.(lbl.position);
                    engineRef.current?.focusSystemPosition(lbl.position);
                  } else if (lbl.position !== undefined) {
                    onLabelSelectSlot?.(lbl.position, lbl.kind === 'expedition');
                    engineRef.current?.focusSystemPosition(lbl.position);
                  }
                }}
              >
                <span className="vp3d-tag__dot" aria-hidden="true" />
                <span className="vp3d-tag__title">{lbl.title}</span>
                {lbl.hasWar && (
                  <span className="vp3d-tag__flag is-war" title="Guerre active" aria-label="Guerre active">
                    ⚔
                  </span>
                )}
                {lbl.hasDebris && (
                  <span className="vp3d-tag__flag is-debris" title="Champ de débris" aria-label="Champ de débris">
                    ◆
                  </span>
                )}
                {lbl.subtitle && <span className="vp3d-tag__sub">{lbl.subtitle}</span>}
              </button>
            );
          })}
        </div>
      )}

      {quickActionOverlay}

      {(mode === 'galaxy' || mode === 'system') && !quickActionOverlay && (
        <div className="vp3d-footer-hint">{hoverHint ?? (mode === 'galaxy' ? galaxyHint : systemHint)}</div>
      )}

      <div className="vp3d-toolbar">
        {mode === 'system' && onBackToGalaxy && (
          <button type="button" className="vp3d-chip vp3d-chip--primary vp3d-toolbar__back" onClick={onBackToGalaxy}>
            ← Galaxie
          </button>
        )}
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
                onClick={() => handleCameraMode(cm)}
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

      {/* Mode Analyse / Tactique : tiroir escadrons repliable sans masquer les vaisseaux */}
      {mode === 'combat' && playback && combatLog && playback.cameraMode === 'analysis' && (
        <div className={`vp3d-combat-analysis${analysisOpen ? ' is-open' : ''}`}>
          <button
            type="button"
            className="vp3d-chip vp3d-combat-analysis__toggle"
            aria-expanded={analysisOpen}
            onClick={() => setAnalysisOpen((open) => !open)}
          >
            {analysisOpen ? 'Masquer analyse' : 'Inspecter escadrons'}
          </button>
          {analysisOpen && (
            <div className="vp3d-combat-analysis__body">
              {playback.selectedGroupSummary ? (
                <div className="vp3d-combat-analysis__detail">
                  <strong>
                    {unitName(playback.selectedGroupSummary.unitId)} ({playback.selectedGroupSummary.side === 'attacker' ? 'Attaquant' : 'Défenseur'})
                  </strong>
                  <span>
                    {playback.selectedGroupSummary.aliveCount} / {playback.selectedGroupSummary.initialCount} actifs (−{playback.selectedGroupSummary.lostCount})
                  </span>
                </div>
              ) : (
                <p className="vp3d-combat-analysis__hint">Touchez un escadron ou choisissez ci-dessous :</p>
              )}
              <div className="vp3d-combat-analysis__list">
                {combatLog.groups.map((g) => (
                  <button
                    key={g.groupId}
                    type="button"
                    className={`vp3d-chip vp3d-combat-analysis__unit is-${g.side}`}
                    aria-pressed={playback.selectedGroupId === g.groupId}
                    onClick={() => engineRef.current?.selectCombatGroup(g.groupId)}
                  >
                    {unitName(g.unitId)} ×{g.initialCount}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {mode === 'combat' && playback && playback.cameraMode === 'tactical' && (
        <div className="vp3d-combat-tactical-badge" role="status">
          <span className="is-attacker">● Attaquant</span>
          <span>Ligne de front</span>
          <span className="is-defender">● Défenseur</span>
        </div>
      )}

      {/* HUD combat : issue, camps, pertes et round lisibles en 3 s, bande compacte */}
      {mode === 'combat' && playback && combatLog && (
        <div className="vp3d-combat-hud">
          <div className="vp3d-combat-hud__score">
            <span className="vp3d-combat-hud__side is-attacker">
              {combatLog.attackerName} <b>{Math.round(playback.attackerPowerRatio * 100)} %</b>{' '}
              <small>(−{playback.attackerLostUnits})</small>
            </span>
            <span className="vp3d-combat-hud__round">
              <strong>R{playback.currentRound}/{playback.totalRounds}</strong> · {winnerSummary}
            </span>
            <span className="vp3d-combat-hud__side is-defender">
              <small>(−{playback.defenderLostUnits})</small>{' '}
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
              R−
            </button>
            <button
              type="button"
              className="vp3d-chip"
              aria-label="Round suivant"
              onClick={() => engineRef.current?.seekCombatRound(playback.currentRound + 1)}
            >
              R+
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
