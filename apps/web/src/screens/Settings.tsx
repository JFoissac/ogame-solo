import { useEffect, useRef, useState, type JSX } from 'react';
import { hashWorld } from '@ogame/sim';
import { audio } from '../audio.ts';
import { useGame } from '../gameContext.ts';
import { useToast } from '../components/Toast.tsx';
import { Modal, Panel, ScreenHead, Stat } from '../components/ui.tsx';
import type { Route } from '../components/Shell.tsx';
import { formatBytes, formatGameDate, formatParisClock } from '../format.ts';
import { personalityLabel } from '../labels.ts';
import { validateEnvelope } from '../session/save.ts';
import type { SaveEnvelopeV1, TimeScale } from '../session/types.ts';

const SCALES: TimeScale[] = [1, 60, 600, 3600];

interface ImportSummary {
  empire: string;
  seed: number;
  day: number;
  catalogVersion: string;
  bytes: number;
}

function summarizeEnvelope(envelope: SaveEnvelopeV1, bytes: number): ImportSummary {
  const empire = envelope.world.empires[envelope.humanEmpireId];
  return {
    empire: empire?.name ?? '—',
    seed: envelope.world.seed,
    day: Math.floor(envelope.world.nowMs / 86_400_000),
    catalogVersion: envelope.world.catalogVersion,
    bytes,
  };
}

function saveStatusLabel(status: string): string {
  switch (status) {
    case 'saved':
      return 'sauvegardée';
    case 'dirty':
      return 'à sauvegarder';
    case 'saving':
      return 'sauvegarde…';
    case 'error':
      return 'erreur';
    default:
      return status;
  }
}

/** Heure de Paris hors jeu, rafraîchie toutes les 30 s. */
function ParisClock(): JSX.Element {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  return <p className="muted small">Heure de Paris&nbsp;: {formatParisClock(now)}</p>;
}

export function Settings({ navigate }: { navigate: (route: Route) => void }): JSX.Element {
  const { view, session } = useGame();
  const { notify } = useToast();
  const [resetOpen, setResetOpen] = useState(false);
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [replaceBusy, setReplaceBusy] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importJson, setImportJson] = useState('');
  const [importSummary, setImportSummary] = useState<ImportSummary | null>(null);
  const [reducedMotion, setReducedMotion] = useState(
    () => localStorage.getItem('hs-reduced-motion') === '1',
  );
  const [compact, setCompact] = useState(() => localStorage.getItem('hs-compact') === '1');
  const [soundMuted, setSoundMuted] = useState(() => audio.isMuted());
  const [soundVolume, setSoundVolume] = useState(() => audio.getVolume());
  const [accountDeleteOpen, setAccountDeleteOpen] = useState(false);
  const [accountConfirm, setAccountConfirm] = useState('');
  const [accountBusy, setAccountBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const player = view.world.empires[view.playerEmpireId];
  const playerPseudo = session.getPlayerPseudo?.() ?? null;

  const exportSave = async (): Promise<void> => {
    const json = await session.exportSave();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `heritage-stellaire-${view.world.seed}-j${Math.floor(view.world.nowMs / 86_400_000)}.json`;
    link.click();
    URL.revokeObjectURL(url);
    notify('Sauvegarde exportée.', 'success');
  };

  const downloadJson = (json: string, filename: string): void => {
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  };

  const exportAccount = async (): Promise<void> => {
    if (session.exportAccount === undefined) {
      notify('Export du compte indisponible en mode local.', 'error');
      return;
    }
    try {
      const json = await session.exportAccount();
      downloadJson(json, `heritage-stellaire-${playerPseudo ?? 'compte'}-donnees.json`);
      notify('Toutes vos données ont été exportées.', 'success');
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error), 'error');
    }
  };

  const deleteAccount = async (): Promise<void> => {
    if (accountConfirm !== 'SUPPRIMER' || session.deleteAccount === undefined) return;
    setAccountBusy(true);
    try {
      await session.deleteAccount();
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith('hs-')) localStorage.removeItem(key);
      }
      window.location.href = '/';
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error), 'error');
    } finally {
      setAccountBusy(false);
    }
  };

  const importFile = async (file: File): Promise<void> => {
    const text = await file.text();
    let parsed: unknown;
    try {
      parsed = JSON.parse(text) as unknown;
    } catch {
      notify('Fichier JSON illisible.', 'error');
      return;
    }
    const validation = validateEnvelope(parsed);
    if (!validation.ok || validation.envelope === undefined) {
      notify(validation.message ?? 'Sauvegarde invalide.', 'error');
      return;
    }
    setImportJson(text);
    setImportSummary(summarizeEnvelope(validation.envelope, new Blob([text]).size));
    setImportOpen(true);
  };

  const confirmImport = async (): Promise<void> => {
    try {
      await session.importSave(importJson);
      setImportOpen(false);
      setImportSummary(null);
      setImportJson('');
      notify('Sauvegarde importée.', 'success');
      navigate('today');
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error), 'error');
    }
  };

  const reset = async (): Promise<void> => {
    await session.reset();
    setResetOpen(false);
    window.location.reload();
  };

  const replace = async (): Promise<void> => {
    if (session.replaceGame === undefined) {
      notify('Remplacement serveur indisponible.', 'error');
      return;
    }
    setReplaceBusy(true);
    try {
      const { backup } = await session.replaceGame();
      notify(
        backup === ''
          ? 'Partie remplacée. Le serveur a sauvegardé la base avant remise à zéro.'
          : `Partie remplacée. Sauvegarde : ${backup}`,
        'success',
      );
      setReplaceOpen(false);
      window.location.reload();
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error), 'error');
    } finally {
      setReplaceBusy(false);
    }
  };

  return (
    <div>
      <ScreenHead
        hero="settings"
        title="Réglages"
        subtitle={session.mode === 'local' ? 'Sauvegarde locale uniquement. Vider les données du site la supprime.' : 'Monde autoritaire : le serveur détient et sauvegarde le monde.'}
      />

      <div className="settings-bento">
      {playerPseudo === null ? null : (
        <Panel
          title="Profil joueur"
          subtitle="Le pseudo identifie votre monde solo sur ce serveur."
          className="settings-bento__profile"
        >
          <div className="player-profile">
            <div>
              <span className="player-profile__label">Pseudo actif</span>
              <strong>{playerPseudo}</strong>
            </div>
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => {
                if (session.logoutPlayer === undefined) return;
                void session.logoutPlayer();
              }}
            >
              Changer de pseudo
            </button>
          </div>
          <p className="muted small">
            La sauvegarde reste intacte : vous pourrez revenir avec ce pseudo plus tard.
          </p>
        </Panel>
      )}

      <Panel title="Affichage" className="settings-bento__display">
        <div className="kv">
          <label htmlFor="setting-reduced-motion">Réduire les animations</label>
          <div>
            <input
              id="setting-reduced-motion"
              type="checkbox"
              checked={reducedMotion}
              onChange={(event) => {
                setReducedMotion(event.target.checked);
                localStorage.setItem('hs-reduced-motion', event.target.checked ? '1' : '0');
                document.documentElement.dataset.motion = event.target.checked ? 'reduced' : 'full';
              }}
            />
          </div>
        </div>
        <div className="kv">
          <label htmlFor="setting-compact">Densité compacte</label>
          <div>
            <input
              id="setting-compact"
              type="checkbox"
              checked={compact}
              onChange={(event) => {
                setCompact(event.target.checked);
                localStorage.setItem('hs-compact', event.target.checked ? '1' : '0');
                document.documentElement.dataset.density = event.target.checked ? 'compact' : 'normal';
              }}
            />
          </div>
        </div>
        <div className="kv">
          <label htmlFor="setting-sound">Sons</label>
          <div className="chips">
            <input
              id="setting-sound"
              type="checkbox"
              checked={!soundMuted}
              onChange={(event) => {
                const muted = !event.target.checked;
                setSoundMuted(muted);
                audio.setMuted(muted);
              }}
            />
            <span className="muted small">Fins de construction, recherche, combat, récompense.</span>
          </div>
        </div>
        <div className="kv">
          <label htmlFor="setting-volume">Volume</label>
          <div className="chips">
            <input
              id="setting-volume"
              type="range"
              min={0}
              max={100}
              step={5}
              value={Math.round(soundVolume * 100)}
              disabled={soundMuted}
              aria-valuetext={`${Math.round(soundVolume * 100)} %`}
              onChange={(event) => {
                const value = Number(event.target.value) / 100;
                setSoundVolume(value);
                audio.setVolume(value);
              }}
            />
            <span className="muted small">{Math.round(soundVolume * 100)} %</span>
            <button
              type="button"
              className="btn btn--ghost"
              disabled={soundMuted}
              onClick={() => audio.play('reward')}
            >
              Tester
            </button>
          </div>
        </div>
      </Panel>

      <Panel title="Partie" className="settings-bento__game">
        <div className="stats-row">
          <Stat label="Graine" value={view.world.seed} />
          <Stat label="Jour" value={Math.floor(view.world.nowMs / 86_400_000)} sub={formatGameDate(view.world.nowMs)} />
          <Stat label="Empire" value={player?.name ?? '—'} sub={personalityLabel(player?.personality ?? '')} />
          <Stat label="Sauvegarde" value={saveStatusLabel(view.saveStatus)} sub={view.saveError ?? undefined} tone={view.saveStatus === 'error' ? 'bad' : 'default'} />
        </div>
        <dl className="kv">
          <dt>Hash du monde</dt>
          <dd>{hashWorld(view.world)}</dd>
          <dt>Version catalogue</dt>
          <dd>{view.world.catalogVersion}</dd>
          <dt>Version de sauvegarde</dt>
          <dd>{view.world.saveVersion}</dd>
          <dt>Taille de sauvegarde</dt>
          <dd>{formatBytes(session.getSaveSizeBytes())}</dd>
          <dt>Commandes journalisées</dt>
          <dd>{session.getCommandLog().length}</dd>
        </dl>
        <ParisClock />
      </Panel>

      {session.mode === 'local' ? (
        <>
          <Panel title="Sauvegarde" className="settings-bento__server">
            <div className="chips">
              <button type="button" className="btn btn--primary" onClick={() => void session.saveNow()}>
                Sauvegarder maintenant
              </button>
              <button type="button" className="btn" onClick={() => void exportSave()}>
                Exporter la sauvegarde (JSON)
              </button>
              <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
                Importer un JSON
              </button>
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              aria-label="Importer une sauvegarde JSON"
              className="sr-only"
              id="settings-import"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file !== undefined) void importFile(file);
              }}
            />
            <p className="muted small" style={{ marginTop: 'var(--space-2)' }}>
              La sauvegarde locale vit dans IndexedDB. Aucune donnée n’est envoyée sur le réseau.
            </p>
          </Panel>

          <Panel
            title="Échelle de temps (debug)"
            subtitle="Hors ligne : toujours ×1. Le badge est visible quand ≠ ×1."
            className="settings-bento__debug"
          >
            <div className="chips">
              {SCALES.map((scale) => (
                <button
                  key={scale}
                  type="button"
                  className={`btn ${view.timeScale === scale ? 'btn--primary' : ''}`}
                  onClick={() => session.setTimeScale(scale)}
                >
                  ×{scale}
                </button>
              ))}
            </div>
            <p className="muted small" style={{ marginTop: 'var(--space-2)' }}>
              L’échelle accélère seulement l’onglet visible ; un onglet caché ou un rechargement
              rattrape le temps réel ×1.
            </p>
          </Panel>
        </>
      ) : (
        <Panel
          title="Serveur"
          subtitle="Le temps et la sauvegarde sont contrôlés par le serveur."
          className="settings-bento__server"
        >
          <p className="muted">
            L’échelle de temps locale est désactivée. Les sauvegardes sont gérées côté serveur.
          </p>
        </Panel>
      )}

      <Panel
        className="settings-bento__privacy settings-bento__danger"
        title="Données et confidentialité"
        subtitle="Ce qui appartient à votre compte, et comment le récupérer ou l’effacer."
      >
        <p className="muted">
          Le jeu stocke votre monde, vos commandes et, si le serveur active le LLM, ses messages.
          Aucun traceur publicitaire ou analytique n’est utilisé. La page « Données et
          confidentialité » de l’aide détaille les cookies et la conservation.
        </p>
        <div className="chips">
          <button
            type="button"
            className="btn"
            disabled={session.mode !== 'server' || session.exportAccount === undefined}
            onClick={() => void exportAccount()}
          >
            Exporter toutes mes données (JSON)
          </button>
          <button
            type="button"
            className="btn btn--danger"
            disabled={session.mode !== 'server' || session.deleteAccount === undefined}
            onClick={() => {
              setAccountConfirm('');
              setAccountDeleteOpen(true);
            }}
          >
            Supprimer mon compte
          </button>
        </div>
        <p className="muted small">
          L’export de compte est distinct de l’export de sauvegarde : il contient aussi vos
          commandes et les messages LLM liés. La suppression est définitive.
        </p>
      </Panel>

      <Panel
        className="settings-bento__danger"
        title="Zone dangereuse"
        subtitle={
          session.mode === 'local'
            ? 'Action irréversible, uniquement sur cette machine.'
            : 'Le serveur sauvegarde la base avant de remettre le monde à zéro.'
        }
      >
        <div className="chips">
          {session.mode === 'local' ? (
            <button type="button" className="btn btn--danger" onClick={() => setResetOpen(true)}>
              Réinitialiser la partie
            </button>
          ) : (
            <button type="button" className="btn btn--danger" onClick={() => setReplaceOpen(true)}>
              Remplacer la partie
            </button>
          )}
        </div>
      </Panel>
      </div>

      <Modal
        open={accountDeleteOpen}
        title="Supprimer définitivement mon compte ?"
        onClose={() => {
          setAccountDeleteOpen(false);
          setAccountConfirm('');
        }}
      >
        <p>
          Cette action est irréversible. Elle supprime votre monde, vos commandes, vos messages LLM
          et votre identification. Les autres joueurs et les sessions d’administration ne sont pas
          touchés.
        </p>
        <ul>
          <li>monde sauvegardé et état de la partie ;</li>
          <li>historique des commandes et échanges LLM liés ;</li>
          <li>cookie de joueur et stockage local du jeu.</li>
        </ul>
        <p className="muted small">
          Les sauvegardes d’exploitation du serveur ne sont pas supprimées par ce bouton.
        </p>
        <div className="chips">
          <button type="button" className="btn" onClick={() => void exportAccount()}>
            Exporter d’abord
          </button>
        </div>
        <div className="form-row">
          <label htmlFor="account-delete-confirm">Tapez SUPPRIMER pour confirmer</label>
          <input
            id="account-delete-confirm"
            type="text"
            autoComplete="off"
            value={accountConfirm}
            onChange={(event) => setAccountConfirm(event.target.value)}
          />
        </div>
        <div className="chips">
          <button
            type="button"
            className="btn btn--ghost"
            onClick={() => {
              setAccountDeleteOpen(false);
              setAccountConfirm('');
            }}
          >
            Annuler
          </button>
          <button
            type="button"
            className="btn btn--danger"
            disabled={accountConfirm !== 'SUPPRIMER' || accountBusy}
            onClick={() => void deleteAccount()}
          >
            {accountBusy ? 'Suppression…' : 'Supprimer définitivement'}
          </button>
        </div>
      </Modal>

      <Modal open={resetOpen} title="Réinitialiser la partie ?" onClose={() => setResetOpen(false)}>
        <p>
          La sauvegarde locale sera supprimée. Exportez d’abord si vous voulez la conserver. Cette
          action est irréversible.
        </p>
        <div className="chips">
          <button type="button" className="btn" onClick={() => void exportSave()}>
            Exporter d’abord
          </button>
          <button type="button" className="btn btn--danger" onClick={() => void reset()}>
            Réinitialiser
          </button>
        </div>
      </Modal>

      <Modal open={replaceOpen} title="Remplacer la partie ?" onClose={() => setReplaceOpen(false)}>
        <p>
          Le serveur sauvegarde d’abord le monde dans{' '}
          <code>world.sqlite.bak-&lt;horodatage&gt;</code>, puis remet la partie à zéro et vous
          ramène à l’accueil. Cette action est irréversible depuis le jeu.
        </p>
        <p className="muted small">
          Exportez d’abord le JSON si vous voulez pouvoir rejouer cette partie plus tard.
        </p>
        <div className="chips">
          <button type="button" className="btn" onClick={() => void exportSave()}>
            Exporter d’abord
          </button>
          <button type="button" className="btn" onClick={() => setReplaceOpen(false)}>
            Annuler
          </button>
          <button
            type="button"
            className="btn btn--danger"
            onClick={() => void replace()}
            disabled={replaceBusy}
          >
            {replaceBusy ? 'Remplacement…' : 'Remplacer la partie'}
          </button>
        </div>
      </Modal>

      <Modal open={importOpen} title="Importer cette sauvegarde ?" onClose={() => setImportOpen(false)}>
        <p>Le monde actuel sera remplacé. Le fichier a été validé avant remplacement.</p>
        {importSummary === null ? null : (
          <dl className="kv">
            <dt>Empire</dt>
            <dd>{importSummary.empire}</dd>
            <dt>Graine · jour</dt>
            <dd>{importSummary.seed} · J{importSummary.day}</dd>
            <dt>Catalogue</dt>
            <dd>{importSummary.catalogVersion}</dd>
            <dt>Taille</dt>
            <dd>{formatBytes(importSummary.bytes)}</dd>
          </dl>
        )}
        <div className="chips">
          <button type="button" className="btn" onClick={() => setImportOpen(false)}>
            Annuler
          </button>
          <button type="button" className="btn btn--primary" onClick={() => void confirmImport()}>
            Remplacer
          </button>
        </div>
      </Modal>
    </div>
  );
}
