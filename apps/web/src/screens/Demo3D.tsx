import { useMemo, useState, type JSX } from 'react';
import { Viewport3D } from '../components/Viewport3D.tsx';
import {
  createDemoCombatLog,
  createDemoGalaxySnapshot,
  createDemoSystemSnapshot,
  type PickEvent,
  type SceneMode,
} from '../render/contracts.ts';

function describePick(event: PickEvent): string | null {
  switch (event.kind) {
    case 'system':
      return `Système 1:${event.systemIndex}${event.node.ownerName ? ` · ${event.node.ownerName}` : ''}`;
    case 'planet':
      return `Pos. ${event.position} · ${event.node.name}`;
    case 'slot':
      return event.isExpedition ? `Pos. ${event.position} · Expédition` : `Pos. ${event.position} · Libre`;
    case 'fleet':
      return `Flotte ${event.node.mission} · ${event.node.shipCount} vaisseaux`;
    default:
      return null;
  }
}

/**
 * Banc d'essai des scènes 3D (Phases 7/8), accessible par `#/demo3d`.
 * Aucun lien depuis l'interface : sert à valider la galaxie, un système et le
 * rejeu de combat avec les fixtures du package, sans toucher aux écrans réels.
 */
export function Demo3D(): JSX.Element {
  const [mode, setMode] = useState<SceneMode>('galaxy');
  const [fallback, setFallback] = useState(false);
  const [selection, setSelection] = useState<string | null>(null);
  const galaxy = useMemo(() => createDemoGalaxySnapshot(), []);
  const system = useMemo(() => createDemoSystemSnapshot(1), []);
  const combat = useMemo(() => createDemoCombatLog(), []);

  return (
    <div className="demo3d">
      <div className="demo3d__bar">
        <div className="demo3d__tabs" role="group" aria-label="Scène">
          {(['galaxy', 'system', 'combat'] as SceneMode[]).map((value) => (
            <button
              key={value}
              type="button"
              className={`btn ${mode === value ? 'btn--primary' : ''}`}
              aria-pressed={mode === value}
              onClick={() => {
                setMode(value);
                setSelection(null);
              }}
            >
              {value === 'galaxy' ? 'Galaxie' : value === 'system' ? 'Système' : 'Combat'}
            </button>
          ))}
        </div>
        <p className="demo3d__selection" aria-live="polite">
          {selection ? `Sélection : ${selection}` : ''}
        </p>
      </div>
      {fallback ? (
        <p className="banner" role="status">
          WebGL2 indisponible : repli 2D. Les scènes 3D restent inactives sur ce poste.
        </p>
      ) : (
        <div className="demo3d__stage">
          <Viewport3D
            key={mode}
            mode={mode}
            galaxySnapshot={galaxy}
            systemSnapshot={system}
            combatLog={combat}
            onPick={(event) => {
              const text = describePick(event);
              if (text !== null) setSelection(text);
            }}
            onFallback2D={() => setFallback(true)}
          />
        </div>
      )}
    </div>
  );
}
