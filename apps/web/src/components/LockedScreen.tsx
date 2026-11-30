import type { JSX } from 'react';
import { useGame } from '../gameContext.ts';
import { routeLabel, routeLock, UNLOCK_GUIDE } from '../unlocks.ts';
import type { Route } from './Shell.tsx';
import { Illustration } from './Illustration.tsx';
import { screenIllustration } from '../illustration.ts';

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
  return (
    <div className="empty" role="status">
      <Illustration src={screenIllustration('emptyQueue')} alt="" size="thumb" />
      <h1>{routeLabel(route)} verrouillé</h1>
      <p>
        <b>{routeLabel(route)} :</b> {guide?.requirement ?? lock.requirement ?? 'action préalable non remplie'}.
      </p>
      {lock.requirement === undefined || lock.requirement === guide?.requirement ? null : (
        <p className="muted small">État actuel : {lock.requirement}</p>
      )}
      {guide === undefined ? null : (
        <p className="muted small">À remplir dans l’écran {routeLabel(guide.where)}.</p>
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
