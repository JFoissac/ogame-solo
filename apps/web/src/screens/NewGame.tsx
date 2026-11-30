import { useMemo, useState, type JSX } from 'react';
import type { ClientSession } from '../session/types.ts';
import { validateEnvelope } from '../session/save.ts';
import { useToast } from '../components/Toast.tsx';
import { Illustration } from '../components/Illustration.tsx';
import { personalityLabel } from '../labels.ts';
import { resetTutorial } from '../tutorial.ts';
import { screenIllustration } from '../illustration.ts';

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
  const [customize, setCustomize] = useState(false);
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
      resetTutorial(seed, empireId, false);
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
    <div className="welcome">
      <main className="welcome__panel">
        <Illustration
          src={screenIllustration('welcome')}
          alt="Un empire spatial, ses planètes et une flotte en route"
          size="banner"
          className="welcome__banner"
        />
        <div className="welcome__copy">
          <p className="welcome__eyebrow">Héritage Stellaire</p>
          <h1>Dirigez votre empire parmi les étoiles</h1>
          <p className="welcome__lead">
            Construisez des mines et des vaisseaux, recherchez des technologies et explorez la
            galaxie. Chaque action se joue en quelques clics, et votre monde continue même quand
            vous fermez l’onglet.
          </p>
          <div className="welcome__steps" aria-label="Les trois premiers pas">
            <span>
              <Illustration src={screenIllustration('empire')} alt="" size="icon" />
              Bâtir
            </span>
            <span>
              <Illustration src={screenIllustration('fleet')} alt="" size="icon" />
              Explorer
            </span>
            <span>
              <Illustration src={screenIllustration('reports')} alt="" size="icon" />
              Comprendre
            </span>
          </div>
          {error === null ? null : (
            <p className="warn" role="alert">
              {error}
            </p>
          )}
          <button
            type="button"
            className="btn btn--primary btn--hero"
            onClick={() => void start()}
            disabled={busy}
          >
            {busy ? 'Création du monde…' : 'Fonder mon empire'}
          </button>
          <div className="welcome__secondary">
            <button type="button" className="linklike" onClick={() => setCustomize((value) => !value)}>
              {customize ? 'Masquer les options' : 'Choisir un autre monde ou un autre empire'}
            </button>
            {serverMode ? (
              <span className="muted small">Monde autoritaire sauvegardé côté serveur.</span>
            ) : (
              <>
                <span className="muted small">Sauvegarde locale dans ce navigateur.</span>
                <label className="linklike" htmlFor="welcome-import">
                  Importer une sauvegarde
                </label>
                <input
                  id="welcome-import"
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
          </div>
        </div>

        {customize ? (
          <section className="welcome__options" aria-label="Options de la nouvelle partie">
            <div className="form-row">
              <label htmlFor="seed">Graine du monde</label>
              <input
                id="seed"
                type="number"
                min={0}
                value={seed}
                onChange={(event) => setSeed(Math.max(0, Math.floor(Number(event.target.value) || 0)))}
              />
              <span className="muted small">
                Même graine et mêmes actions donnent exactement le même univers.
              </span>
            </div>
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
          </section>
        ) : null}
      </main>
    </div>
  );
}
