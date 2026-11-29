import { availableFields } from '@ogame/sim';
import { useEffect, useMemo, useState, type JSX, type ReactNode } from 'react';
import { formatDuration, formatGameDate } from '../format.ts';
import { useGame } from '../gameContext.ts';
import { eventLabel, buildingName, playerEvents, researchName } from '../labels.ts';
import { PlanetSelector, ResourceBar } from './ResourceBar.tsx';
import { Icon, type IconName } from './icons.tsx';
import { Modal, ProgressBar } from './ui.tsx';
import { GlossaryList } from './Glossary.tsx';
import { NextStep } from './NextStep.tsx';
import { Tutorial } from './Tutorial.tsx';

export type Route =
  | 'today'
  | 'empire'
  | 'resources'
  | 'buildings'
  | 'research'
  | 'shipyard'
  | 'fleet'
  | 'galaxy'
  | 'reports'
  | 'diplomacy'
  | 'settings';

const NAV: { id: Route; label: string; icon: IconName; key: string; tour: string }[] = [
  { id: 'today', label: 'Tableau de bord', icon: 'today', key: '1', tour: 'nav-today' },
  { id: 'empire', label: 'Empire', icon: 'empire', key: '2', tour: 'nav-empire' },
  { id: 'resources', label: 'Ressources', icon: 'resources', key: '3', tour: 'nav-resources' },
  { id: 'buildings', label: 'Bâtiments', icon: 'buildings', key: '4', tour: 'nav-buildings' },
  { id: 'research', label: 'Recherche', icon: 'research', key: '5', tour: 'nav-research' },
  { id: 'shipyard', label: 'Chantier', icon: 'shipyard', key: '6', tour: 'nav-shipyard' },
  { id: 'fleet', label: 'Flotte', icon: 'fleet', key: '7', tour: 'nav-fleet' },
  { id: 'galaxy', label: 'Galaxie', icon: 'galaxy', key: '8', tour: 'nav-galaxy' },
  { id: 'reports', label: 'Rapports', icon: 'reports', key: '9', tour: 'nav-reports' },
  { id: 'diplomacy', label: 'Diplomatie', icon: 'diplomacy', key: '0', tour: 'nav-diplomacy' },
  { id: 'settings', label: 'Réglages', icon: 'settings', key: 's', tour: 'nav-settings' },
];

export function Shell({
  route,
  navigate,
  children,
}: {
  route: Route;
  navigate: (route: Route) => void;
  children: ReactNode;
}): JSX.Element {
  const { view, session } = useGame();
  const [helpOpen, setHelpOpen] = useState(false);
  const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
  const research = view.world.empires[view.playerEmpireId]?.researchOrder;

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.target instanceof HTMLElement) {
        const tag = event.target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      }
      if (event.key === '?') {
        event.preventDefault();
        setHelpOpen(true);
        return;
      }
      if (event.key === 'Escape') {
        setHelpOpen(false);
        return;
      }
      const match = NAV.find((item) => item.key === event.key.toLowerCase());
      if (match !== undefined) {
        event.preventDefault();
        navigate(match.id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navigate]);

  const nextEvents = useMemo(() => {
    return playerEvents(view.world, view.playerEmpireId, 3);
  }, [view]);

  return (
    <div className="app">
      <a className="skip-link" href="#main">
        Aller au contenu
      </a>
      <ResourceBar onOpenSettings={() => navigate('settings')} />
      <div className="layout">
        <nav className="nav" aria-label="Navigation principale">
          <div className="nav__brand">
            <span>HÉRITAGE</span>
            <small>STELLAIRE</small>
          </div>
          <div className="nav__planet">
            <PlanetSelector />
          </div>
          <ul className="nav__list">
            {NAV.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className={`nav__item ${route === item.id ? 'nav__item--active' : ''}`}
                  onClick={() => navigate(item.id)}
                  aria-current={route === item.id ? 'page' : undefined}
                  data-tour={item.tour}
                  title={item.label}
                >
                  <Icon name={item.icon} />
                  <span>{item.label}</span>
                  <kbd
                    className="nav__shortcut"
                    title={`Raccourci ${item.key}`}
                    aria-label={`Raccourci ${item.key}`}
                  >
                    {item.key}
                  </kbd>
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className="nav__item nav__help" onClick={() => setHelpOpen(true)} data-tour="nav-help">
            <span>Aide et glossaire</span>
            <kbd>?</kbd>
          </button>
        </nav>
        <main id="main" className="main" tabIndex={-1}>
          {session.mode === 'server' && view.readOnly ? (
            <p className="banner">Reconnexion au serveur…</p>
          ) : view.readOnly ? (
            <p className="banner">Un autre onglet joue déjà cette partie : lecture seule.</p>
          ) : null}
          {view.notice === null ? null : (
            <p className="banner">
              {view.notice}{' '}
              <button type="button" className="btn btn--ghost" onClick={() => session.clearNotice()}>
                Fermer
              </button>
            </p>
          )}
          {route === 'today' ? null : <NextStep navigate={navigate} />}
          {children}
        </main>
        <aside className="context" aria-label="Panneau de contexte">
          <section>
            <h2>File de construction</h2>
            {planet === undefined || planet.buildingQueue.length === 0 ? (
              <p className="muted">Aucune construction.</p>
            ) : (
              planet.buildingQueue.map((order) => (
                <div key={order.id} className="queue-line">
                  <span>
                    {buildingName(order.buildingId)} → {order.targetLevel}
                  </span>
                  <small>{formatDuration(Math.max(0, order.finishAt - view.world.nowMs))}</small>
                  <ProgressBar
                    value={1 - Math.max(0, order.finishAt - view.world.nowMs) / order.durationMs}
                    label={`${buildingName(order.buildingId)} ${order.targetLevel}`}
                  />
                </div>
              ))
            )}
          </section>
          <section>
            <h2>Recherche</h2>
            {research === null || research === undefined ? (
              <p className="muted">Aucune recherche.</p>
            ) : (
              <div className="queue-line">
                <span>
                  {researchName(research.researchId)} → {research.targetLevel}
                </span>
                <small>{formatDuration(Math.max(0, research.finishAt - view.world.nowMs))}</small>
                <ProgressBar
                  value={1 - Math.max(0, research.finishAt - view.world.nowMs) / research.durationMs}
                  label="recherche"
                />
              </div>
            )}
          </section>
          <section>
            <h2>Prochains événements</h2>
            {nextEvents.length === 0 ? (
              <p className="muted">Rien de planifié.</p>
            ) : (
              nextEvents.map((event) => (
                <div key={`${event.at}-${event.seq}`} className="event-line">
                  <span>{eventLabel(event, view.world)}</span>
                  <small>{formatDuration(Math.max(0, event.at - view.world.nowMs))}</small>
                </div>
              ))
            )}
          </section>
          <section>
            <h2>Sélection</h2>
            {planet === undefined ? null : (
              <>
                <p className="strong">{planet.name}</p>
                <p className="muted">
                  {planet.coord.galaxy}:{planet.coord.system}:{planet.coord.position} ·{' '}
                  {planet.fields} champs ({availableFields(planet)} libres)
                </p>
                <p className="muted">Tmax {planet.maxTemp} °C</p>
              </>
            )}
          </section>
        </aside>
      </div>
      <footer className="ticker" aria-label="Fil d’actualité">
        <span className="ticker__date">{formatGameDate(view.world.nowMs)}</span>
        <div className="ticker__viewport">
          <div className="ticker__items">
            {view.world.journal.slice(-3).map((entry, index) => (
              <span key={`${entry.at}-${index}`}>{entry.text}</span>
            ))}
          </div>
        </div>
      </footer>
      <Tutorial route={route} navigate={navigate} />
      <Modal open={helpOpen} title="Aide et glossaire" onClose={() => setHelpOpen(false)}>
        <div className="chips">
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => {
              window.dispatchEvent(new Event('hs:tutorial-restart'));
              setHelpOpen(false);
            }}
          >
            Revoir le tutoriel
          </button>
        </div>
        <h3>Raccourcis clavier</h3>
        <dl className="kv">
          <dt>1 – 9, 0</dt>
          <dd>Tableau de bord, Empire, Ressources, Bâtiments, Recherche, Chantier, Flotte, Galaxie, Rapports, Diplomatie</dd>
          <dt>S</dt>
          <dd>Réglages</dd>
          <dt>?</dt>
          <dd>Cette aide</dd>
          <dt>Échap</dt>
          <dd>Fermer cette fenêtre</dd>
        </dl>
        <h3>Glossaire</h3>
        <GlossaryList />
      </Modal>
    </div>
  );
}
