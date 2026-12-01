import { useMemo, useState, type JSX } from 'react';
import { Viewport3D } from '../components/Viewport3D.tsx';
import {
  createDemoCombatLog,
  createDemoGalaxySnapshot,
  createDemoSystemSnapshot,
  type SceneMode,
} from '../render/contracts.ts';

/**
 * Banc d'essai des scènes 3D (Phases 7/8), accessible par `#/demo3d`.
 * Aucun lien depuis l'interface : sert à valider la galaxie, un système et le
 * rejeu de combat avec les fixtures du package, sans toucher aux écrans réels.
 */
export function Demo3D(): JSX.Element {
  const [mode, setMode] = useState<SceneMode>('galaxy');
  const [fallback, setFallback] = useState(false);
  const galaxy = useMemo(() => createDemoGalaxySnapshot(), []);
  const system = useMemo(() => createDemoSystemSnapshot(1), []);
  const combat = useMemo(() => createDemoCombatLog(), []);

  return (
    <div style={{ padding: 16 }}>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
        {(['galaxy', 'system', 'combat'] as SceneMode[]).map((value) => (
          <button
            key={value}
            type="button"
            className={`btn ${mode === value ? 'btn--primary' : ''}`}
            onClick={() => setMode(value)}
          >
            {value === 'galaxy' ? 'Galaxie' : value === 'system' ? 'Système' : 'Combat'}
          </button>
        ))}
      </div>
      {fallback ? (
        <p className="banner" role="status">
          WebGL indisponible : repli 2D. Les scènes 3D restent inactives sur ce poste.
        </p>
      ) : null}
      <div style={{ height: '70vh', minHeight: 360 }}>
        <Viewport3D
          key={mode}
          mode={mode}
          galaxySnapshot={galaxy}
          systemSnapshot={system}
          combatLog={combat}
          onFallback2D={() => setFallback(true)}
        />
      </div>
    </div>
  );
}
