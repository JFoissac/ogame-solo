import type { JSX } from 'react';
import { useGame } from '../gameContext.ts';
import { routeLabel, routeLock, UNLOCK_GUIDE } from '../unlocks.ts';
import type { Route } from './Shell.tsx';
import { Illustration } from './Illustration.tsx';
import { screenIllustration, type ScreenVisual } from '../illustration.ts';

/** Une illustration propre à l'écran, plutôt que le visuel de chantier partout. */
const SCREEN_ART: Partial<Record<Route, ScreenVisual>> = {
  moon: 'galaxy',
  galaxy: 'galaxy',
  fleet: 'fleet',
  reports: 'reports',
  empire: 'empire',
  diplomacy: 'empire',
  research: 'empire',
  shipyard: 'fleet',
  settings: 'empire',
};

export function LockedScreen({
  route,
  navigate,
}: {
  route: Route;
  navigate: (route: Route) => void;
}): JSX.Element {
  const { view } = useGame();
  const lock = routeLock(view, route);
  const guide = UNLOCK_GUIDE.find((entry) => entry.route === route);
  const where = lock.path ?? guide?.where;
  return (
    <div className="empty empty--locked" role="status">
      <Illustration
        src={screenIllustration(SCREEN_ART[route] ?? 'emptyQueue')}
        alt=""
        size="thumb"
      />
      <h1>L’écran {routeLabel(route)} est verrouillé</h1>
      <p>
        <b>{routeLabel(route)} :</b> {guide?.requirement ?? lock.requirement ?? 'action préalable non remplie'}.
      </p>
      {lock.requirement === undefined || lock.requirement === guide?.requirement ? null : (
        <p className="muted small">État actuel : {lock.requirement}</p>
      )}
      {where === undefined ? null : (
        <p className="muted small">À remplir dans l’écran {routeLabel(where)}.</p>
      )}
      <p className="muted">
        Cet écran apparaîtra dans le menu de gauche dès que le prérequis sera rempli.
      </p>
      {lock.path === undefined ? null : (
        <button
          type="button"
          className="btn btn--primary"
          onClick={() => navigate(lock.path as Route)}
        >
          {lock.pathLabel ?? 'Aller à l’écran requis'}
        </button>
      )}
    </div>
  );
}
