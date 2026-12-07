import { useState, type JSX } from 'react';

const ACK_KEY = 'hs-privacy-ack';

/** Bandeau d'information RGPD, une fois par navigateur, sans cookie. */
export function PrivacyBanner(): JSX.Element | null {
  const [open, setOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem(ACK_KEY) !== '1';
    } catch {
      return true;
    }
  });

  if (!open) return null;

  const acknowledge = (): void => {
    try {
      localStorage.setItem(ACK_KEY, '1');
    } catch {
      /* stockage indisponible : le bandeau reste pour cette session */
    }
    setOpen(false);
  };

  return (
    <div className="privacy-banner" role="region" aria-label="Confidentialité">
      <p>
        Ce jeu utilise uniquement des cookies strictement nécessaires : votre session de jeu et
        l’identification de votre pseudo. Aucun traceur publicitaire ou analytique, aucune ressource
        tierce.
      </p>
      <div className="chips">
        <button type="button" className="btn btn--primary small" onClick={acknowledge}>
          J’ai compris
        </button>
        <button
          type="button"
          className="btn btn--ghost small"
          onClick={() => {
            window.location.hash = '#/help?tab=privacy';
          }}
        >
          En savoir plus
        </button>
      </div>
    </div>
  );
}
