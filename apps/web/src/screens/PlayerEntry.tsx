import { useState, type JSX } from 'react';
import type { ClientSession } from '../session/types.ts';
import { screenIllustration } from '../illustration.ts';
import { Illustration } from '../components/Illustration.tsx';

/**
 * Entrée sans mot de passe : un pseudo suffit. Le serveur crée un monde isolé
 * au premier passage et rouvre la partie existante ensuite.
 */
export function PlayerEntry({
  session,
  onEntered,
}: {
  session: ClientSession;
  onEntered: () => void;
}): JSX.Element {
  const [pseudo, setPseudo] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (): Promise<void> => {
    if (busy || session.enterPlayer === undefined) return;
    setBusy(true);
    setError(null);
    try {
      await session.enterPlayer(pseudo);
      onEntered();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="welcome player-entry">
      <main className="welcome__panel player-entry__panel">
        <div className="player-entry__visual" aria-hidden="true">
          <Illustration src={screenIllustration('welcome')} alt="" size="banner" />
          <span className="player-entry__scan" />
        </div>
        <div className="welcome__copy">
          <p className="welcome__eyebrow">Héritage Stellaire · Accès solo</p>
          <h1>Quel est votre pseudo ?</h1>
          <p className="welcome__lead">
            Un pseudo suffit, sans mot de passe. S’il existe déjà, votre partie reprend là où vous
            l’avez laissée ; sinon, un monde solo isolé démarre avec le tutoriel.
          </p>
          <form
            className="player-entry__form"
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <label htmlFor="player-pseudo">Votre pseudo</label>
            <div className="player-entry__row">
              <input
                id="player-pseudo"
                name="pseudo"
                type="text"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={24}
                minLength={2}
                required
                value={pseudo}
                onChange={(event) => setPseudo(event.target.value)}
                aria-describedby="player-pseudo-help"
                placeholder="jeff, capitaine-42…"
              />
              <button
                type="submit"
                className="btn btn--primary btn--hero"
                disabled={busy || pseudo.trim().length < 2}
              >
                {busy ? 'Entrée…' : 'Jouer'}
              </button>
            </div>
            <p className="player-entry__hint" id="player-pseudo-help">
              2 à 24 caractères : lettres, chiffres, tiret ou souligné. Chaque pseudo a sa propre
              sauvegarde, invisible aux autres.
            </p>
          </form>
          {error === null ? null : (
            <p className="warn" role="alert">
              {error}
            </p>
          )}
          <p className="muted small">
            Pas de compte, pas de mot de passe : gardez simplement votre pseudo pour retrouver
            votre progression.
          </p>
        </div>
      </main>
    </div>
  );
}
