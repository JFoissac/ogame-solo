import { useState, type JSX } from 'react';
import { LATEST_CHANGELOG } from '../changelog.ts';
import { useGame } from '../gameContext.ts';
import { Modal } from './ui.tsx';

/**
 * Popup de nouveautés : une seule fois par compte, et jamais par-dessus le
 * tutoriel d'un nouveau monde (`changelogEligible` est faux à la création).
 */
export function ChangelogGate(): JSX.Element | null {
  const { session } = useGame();
  const [dismissed, setDismissed] = useState(false);
  const [busy, setBusy] = useState(false);
  const seen = session.changelogSeen;
  const eligible = session.changelogEligible;
  const open = eligible && seen !== LATEST_CHANGELOG.version && !dismissed;

  if (!open) return null;
  // Fermer (croix, Échap, fond) vaut lecture : la version est mémorisée sans
  // bloquer la fermeture. Pas de fermeture automatique.
  const dismiss = (): void => {
    setDismissed(true);
    void session.markChangelogSeen(LATEST_CHANGELOG.version).catch(() => undefined);
  };
  const acknowledge = async (): Promise<void> => {
    setBusy(true);
    try {
      await session.markChangelogSeen(LATEST_CHANGELOG.version);
      setDismissed(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      title={LATEST_CHANGELOG.title}
      onClose={dismiss}
      className="changelog-modal"
    >
      <div className="changelog">
        {LATEST_CHANGELOG.sections.map((section) => (
          <section key={section.title} className="changelog__section">
            <h3>{section.title}</h3>
            <ul>
              {section.items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <div className="chips changelog__actions">
        <button type="button" className="btn btn--primary" onClick={() => void acknowledge()} disabled={busy}>
          {busy ? 'Enregistrement…' : 'J’ai lu'}
        </button>
      </div>
    </Modal>
  );
}
