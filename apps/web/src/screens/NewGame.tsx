import { useMemo, useState, type JSX } from 'react';
import type { ClientSession } from '../session/types.ts';
import { validateEnvelope } from '../session/save.ts';
import { useToast } from '../components/Toast.tsx';
import { personalityLabel } from '../labels.ts';

export function NewGame({
  session,
  onStart,
  existingSave = false,
}: {
  session: ClientSession;
  onStart: () => void;
  existingSave?: boolean;
}): JSX.Element {
  const { notify } = useToast();
  const [seed, setSeed] = useState(42);
  const [empireId, setEmpireId] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const serverMode = session.mode === 'server';

  const empires = useMemo(() => {
    try {
      return session.listEmpires(Number.isInteger(seed) && seed >= 0 ? seed : 42);
    } catch {
      return [];
    }
  }, [session, seed]);

  const start = async (): Promise<void> => {
    if (
      existingSave &&
      !window.confirm(
        'Une sauvegarde existe mais n’a pas pu être chargée. Une nouvelle partie la remplacera. Continuer ?',
      )
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await session.newGame({ seed, empireId });
      onStart();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  };

  const importFile = async (file: File): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const text = await file.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(text) as unknown;
      } catch {
        throw new Error('Fichier JSON illisible.');
      }
      const validation = validateEnvelope(parsed);
      if (!validation.ok || validation.envelope === undefined) {
        throw new Error(validation.message ?? 'Sauvegarde invalide.');
      }
      const envelope = validation.envelope;
      const empire = envelope.world.empires[envelope.humanEmpireId];
      const day = Math.floor(envelope.world.nowMs / 86_400_000);
      const ok = window.confirm(
        `Importer « ${empire?.name ?? '—'} », graine ${envelope.world.seed}, J${day}, ` +
          `catalogue ${envelope.world.catalogVersion}, ${Math.round(file.size / 1024)} Ko ? ` +
          'Le monde actuel sera remplacé.',
      );
      if (!ok) return;
      await session.importSave(text);
      notify('Sauvegarde importée.', 'success');
      onStart();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="newgame">
      <div className="newgame__panel">
        <h1>HÉRITAGE STELLAIRE</h1>
        <p className="muted">
          {serverMode
            ? 'Monde autoritaire : le serveur détient l’horloge et la sauvegarde. Choisissez une graine et un empire ; les neuf autres seront pilotés par l’IA.'
            : 'Simulation locale, sans serveur. Choisissez une graine et un empire : les neuf autres seront pilotés par l’IA. Le monde continue hors ligne, à l’échelle ×1.'}
        </p>
        {error === null ? null : <p className="warn" role="alert">{error}</p>}
        <h2>Graine</h2>
        <div className="form-row">
          <label htmlFor="seed">Graine entière (mêmes règles, même monde)</label>
          <input
            id="seed"
            type="number"
            min={0}
            value={seed}
            onChange={(event) => setSeed(Math.max(0, Math.floor(Number(event.target.value) || 0)))}
          />
        </div>
        <h2>Empire joueur</h2>
        <div className="empire-list" role="radiogroup" aria-label="Empire joueur">
          {empires.map((empire) => (
            <label
              key={empire.id}
              className="empire-option"
              htmlFor={`empire-${empire.id}`}
              aria-label={`Empire ${empire.name}`}
            >
              <input
                id={`empire-${empire.id}`}
                type="radio"
                name="empire"
                value={empire.id}
                checked={empireId === empire.id}
                onChange={() => setEmpireId(empire.id)}
              />
              <span>
                <b>{empire.name}</b>
                <br />
                <span className="muted">{personalityLabel(empire.personality)}</span>
              </span>
            </label>
          ))}
        </div>
        <div className="screen-head" style={{ marginTop: 'var(--space-4)' }}>
          <p className="muted small">
            {serverMode
              ? 'Le monde est écrit dans SQLite côté serveur ; le remplacement est immédiat et sans retour.'
              : 'Sauvegarde locale IndexedDB. Vider les données du site la supprime : exportez avant.'}
          </p>
          <div className="chips">
            {serverMode ? null : (
              <>
                <label className="btn btn--ghost" htmlFor="import-save">
                  Importer une sauvegarde
                </label>
                <input
                  id="import-save"
                  type="file"
                  accept="application/json,.json"
                  aria-label="Importer une sauvegarde JSON"
                  className="sr-only"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file !== undefined) void importFile(file);
                  }}
                />
              </>
            )}
            <button type="button" className="btn btn--primary" onClick={() => void start()} disabled={busy}>
              {busy ? 'Création…' : serverMode ? 'Fonder le monde' : 'Fonder l’empire'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
