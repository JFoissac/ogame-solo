import { useEffect, useRef, useState, type JSX } from 'react';
import { alertSummary, type HeaderAlert } from '../alerts.ts';
import type { Route } from './Shell.tsx';
import { Icon } from './icons.tsx';

/**
 * Badge d'alerte de l'entête : bouton + popover cliquable.
 *
 * Le motif de fermeture reprend celui de `EnergyCell` : clic extérieur
 * (`pointerdown`), Échap avec retour du focus au bouton, et fermeture après une
 * action.
 */
export function AlertBadge({
  alerts,
  navigate,
}: {
  alerts: HeaderAlert[];
  navigate?: (route: Route, query?: string) => void;
}): JSX.Element | null {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent): void => {
      if (wrapRef.current !== null && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (alerts.length === 0) return null;

  const summary = alertSummary(alerts);
  const goTo = (route: Route): void => {
    setOpen(false);
    if (navigate !== undefined) navigate(route);
  };

  return (
    <div className="alert-badge-wrap" ref={wrapRef}>
      <button
        type="button"
        ref={buttonRef}
        className="alert-badge"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={summary}
        title={summary}
        onClick={() => setOpen((value) => !value)}
      >
        <Icon name="alert" /> {alerts.length}
      </button>
      {open ? (
        <div className="alert-popover" role="dialog" aria-label="Alertes">
          {alerts.map((alert, index) => (
            <div
              key={`${alert.id}-${index}`}
              className={`alert-popover__row alert-popover__row--${alert.tone}`}
            >
              <p>{alert.text}</p>
              <button type="button" className="btn btn--ghost small" onClick={() => goTo(alert.route)}>
                {alert.action}
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
