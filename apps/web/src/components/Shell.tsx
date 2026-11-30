import { availableFields, totalFields } from '@ogame/sim';
import { Fragment, useEffect, useMemo, useRef, useState, type JSX, type ReactNode } from 'react';
import { formatDuration, formatDurationPrecise, formatGameDate } from '../format.ts';
import { useGame } from '../gameContext.ts';
import { eventLabel, buildingName, playerEvents, researchName } from '../labels.ts';
import { PlanetSelector, ResourceBar } from './ResourceBar.tsx';
import { Icon, type IconName } from './icons.tsx';
import { Modal, ProgressBar } from './ui.tsx';
import { GlossaryList } from './Glossary.tsx';
import { NextStep } from './NextStep.tsx';
import { Tutorial } from './Tutorial.tsx';
import { useToast } from './Toast.tsx';
import { routeLabel, routeLock, UNLOCK_GUIDE } from '../unlocks.ts';
import { loadTutorial, tutorialDisabledByQuery } from '../tutorial.ts';
import { AudioBridge } from './AudioBridge.tsx';

export type Route =
  | 'today'
  | 'empire'
  | 'buildings'
  | 'research'
  | 'shipyard'
  | 'fleet'
  | 'galaxy'
  | 'moon'
  | 'reports'
  | 'diplomacy'
  | 'settings';

const NAV: { id: Route; label: string; icon: IconName; key: string; tour: string }[] = [
  { id: 'today', label: 'Tableau de bord', icon: 'today', key: '1', tour: 'nav-today' },
  { id: 'empire', label: 'Empire', icon: 'empire', key: '2', tour: 'nav-empire' },
  { id: 'buildings', label: 'Bâtiments', icon: 'buildings', key: '3', tour: 'nav-buildings' },
  { id: 'research', label: 'Recherche', icon: 'research', key: '4', tour: 'nav-research' },
  { id: 'shipyard', label: 'Chantier', icon: 'shipyard', key: '5', tour: 'nav-shipyard' },
  { id: 'fleet', label: 'Flotte', icon: 'fleet', key: '6', tour: 'nav-fleet' },
  { id: 'galaxy', label: 'Galaxie', icon: 'galaxy', key: '7', tour: 'nav-galaxy' },
  { id: 'moon', label: 'Lune', icon: 'galaxy', key: '0', tour: 'nav-moon' },
  { id: 'reports', label: 'Rapports', icon: 'reports', key: '8', tour: 'nav-reports' },
  { id: 'diplomacy', label: 'Diplomatie', icon: 'diplomacy', key: '9', tour: 'nav-diplomacy' },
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
  const { notify } = useToast();
  const [helpOpen, setHelpOpen] = useState(false);
  const [tutorialActive, setTutorialActive] = useState(() => {
    const stored = loadTutorial(view.world.seed, view.playerEmpireId);
    return !stored.done && !stored.skipped && !tutorialDisabledByQuery();
  });
  useEffect(() => {
    const onTutorial = (event: Event): void => {
      setTutorialActive((event as CustomEvent<boolean>).detail === true);
    };
    window.addEventListener('hs:tutorial-active', onTutorial);
    return () => window.removeEventListener('hs:tutorial-active', onTutorial);
  }, []);
  const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
  const research = view.world.empires[view.playerEmpireId]?.researchOrder;
  const visibleNav = NAV.filter((item) => !routeLock(view, item.id).locked);
  const visibleKeys = visibleNav.map((item) => item.id).join(',');
  const knownUnlocks = useRef<Set<string> | null>(null);

  useEffect(() => {
    const nowUnlocked = new Set(visibleNav.map((item) => item.id));
    if (knownUnlocks.current === null) {
      // Partie reprise : on retrouve les menus sans rejouer les notifications.
      knownUnlocks.current = nowUnlocked;
      return;
    }
    for (const item of NAV) {
      if (nowUnlocked.has(item.id) && knownUnlocks.current.has(item.id) === false) {
        notify(`${routeLabel(item.id)} déverrouillé`, 'success');
      }
    }
    knownUnlocks.current = nowUnlocked;
  }, [visibleKeys, notify, visibleNav]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.target instanceof HTMLElement) {
        const tag = event.target.tagName;
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          event.target.isContentEditable
        ) {
          return;
        }
      }
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (document.querySelector('[role="dialog"]') !== null) {
        // Une fenêtre modale capture déjà Échap ; les raccourcis de navigation
        // ne doivent pas agir derrière elle.
        if (event.key === 'Escape') setHelpOpen(false);
        return;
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
      const match = visibleNav.find((item) => item.key === event.key.toLowerCase());
      if (match !== undefined) {
        event.preventDefault();
        navigate(match.id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navigate, visibleNav]);

  const nextEvents = useMemo(() => {
    return playerEvents(view.world, view.playerEmpireId, 3);
  }, [view]);

  return (
    <div className="app">
      <AudioBridge />
      <a
        className="skip-link"
        href="#main"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById('main')?.focus();
        }}
      >
        Aller au contenu
      </a>
      <ResourceBar
        onOpenSettings={() => {
          const lock = routeLock(view, 'settings');
          if (lock.locked) {
            notify(`Réglages verrouillés — ${lock.requirement ?? 'prérequis manquant'}`, 'info');
            return;
          }
          navigate('settings');
        }}
      />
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
            {visibleNav.map((item) => (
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
          {route === 'today' || tutorialActive ? null : <NextStep navigate={navigate} />}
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
                  <small>{formatDurationPrecise(Math.max(0, order.finishAt - view.world.nowMs))}</small>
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
                <small>{formatDurationPrecise(Math.max(0, research.finishAt - view.world.nowMs))}</small>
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
                  {totalFields(planet)} champs ({availableFields(planet)} libres)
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
          <dd>Écrans de gauche, dans l’ordre où ils se débloquent</dd>
          <dt>S</dt>
          <dd>Réglages</dd>
          <dt>?</dt>
          <dd>Cette aide</dd>
          <dt>Échap</dt>
          <dd>Fermer cette fenêtre</dd>
        </dl>
        <h3>Déblocage des écrans</h3>
        <dl className="kv" data-tour="unlock-guide">
          {UNLOCK_GUIDE.map((entry) => {
            const locked = routeLock(view, entry.route).locked;
            return (
              <Fragment key={entry.route}>
                <dt>{routeLabel(entry.route)}</dt>
                <dd>
                  {entry.requirement} — {locked ? 'verrouillé' : 'débloqué'} · à faire dans{' '}
                  {routeLabel(entry.where)}
                </dd>
              </Fragment>
            );
          })}
        </dl>
        <p className="muted small">
          Ces seuils sont des hypothèses de conception, pas une règle confirmée : ils sont
          identiques sur l’écran verrouillé.
        </p>
        <h3>Glossaire</h3>
        <GlossaryList />
      </Modal>
    </div>
  );
}
