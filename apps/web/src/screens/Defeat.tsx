import { useState, type JSX } from 'react';
import type { Empire } from '@ogame/sim';
import { useGame } from '../gameContext.ts';
import { useToast } from '../components/Toast.tsx';
import { Modal, Panel } from '../components/ui.tsx';
import { formatGameDate, formatResource } from '../format.ts';

/** Écran de fin (B9) : l'empire du joueur est éliminé, le monde continue. */
export function DefeatScreen({ empire }: { empire: Empire }): JSX.Element {
  const { view, session } = useGame();
  const { notify } = useToast();
  const [confirmRestart, setConfirmRestart] = useState(false);
  const [busy, setBusy] = useState(false);
  const day = Math.floor((empire.eliminatedAtMs ?? view.world.nowMs) / 86_400_000);

  const exportSave = async (): Promise<void> => {
    const json = await session.exportSave();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `heritage-stellaire-${view.world.seed}-j${day}-elimine.json`;
    link.click();
    URL.revokeObjectURL(url);
    notify('Sauvegarde exportée.', 'success');
  };

  const restart = async (): Promise<void> => {
    setBusy(true);
    try {
      if (session.mode === 'server') {
        if (session.replaceGame === undefined) {
          notify('Remplacement serveur indisponible.', 'error');
          return;
        }
        await session.replaceGame();
      } else {
        await session.reset();
      }
      window.location.reload();
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error), 'error');
    } finally {
      setBusy(false);
      setConfirmRestart(false);
    }
  };

  return (
    <div className="defeat" role="main" aria-label="Défaite">
      <div className="defeat__emblem" aria-hidden="true">
        ✦
      </div>
      <p className="defeat__eyebrow">Empire éliminé</p>
      <h1>{empire.name} s’est éteint</h1>
      <p className="defeat__lead">
        Aucun vaisseau pendant sept jours de jeu. Les planètes ont été rasées et rendues à la
        galaxie ; le monde continue sans vous.
      </p>

      <div className="defeat__stats">
        <div>
          <span>Jour</span>
          <strong>{day}</strong>
        </div>
        <div>
          <span>Puissance finale</span>
          <strong>{formatResource(empire.lastPower)}</strong>
        </div>
        <div>
          <span>Planètes perdues</span>
          <strong>{empire.defeatPlanets ?? 0}</strong>
        </div>
        <div>
          <span>Date</span>
          <strong>{formatGameDate(empire.eliminatedAtMs ?? view.world.nowMs)}</strong>
        </div>
      </div>

      <Panel title="Et maintenant ?">
        <p className="muted">
          Votre historique reste dans les rapports. Vous pouvez conserver une copie de la
          sauvegarde ou fonder un nouvel empire.
        </p>
        <div className="chips">
          <button type="button" className="btn btn--ghost" onClick={() => void exportSave()}>
            Exporter la sauvegarde
          </button>
          <button
            type="button"
            className="btn btn--primary"
            disabled={busy}
            onClick={() => setConfirmRestart(true)}
          >
            Recommencer
          </button>
        </div>
      </Panel>

      <Modal
        open={confirmRestart}
        title="Fonder un nouvel empire ?"
        onClose={() => setConfirmRestart(false)}
      >
        <p>
          Le monde actuel sera remplacé et vous reviendrez à l’accueil. Exportez la sauvegarde si
          vous voulez conserver cette partie.
        </p>
        <div className="chips">
          <button type="button" className="btn btn--ghost" onClick={() => void exportSave()}>
            Exporter d’abord
          </button>
          <button type="button" className="btn btn--ghost" onClick={() => setConfirmRestart(false)}>
            Annuler
          </button>
          <button type="button" className="btn btn--primary" disabled={busy} onClick={() => void restart()}>
            {busy ? 'Remplacement…' : 'Confirmer'}
          </button>
        </div>
      </Modal>
    </div>
  );
}
