import {
  activeDecree,
  DECREE_LABELS,
  FLEETLESS_GRACE_MS,
  availableFields,
  businessDay,
  maxPreorderSlots,
  orderProgress,
  preorderStartEstimates,
  retentionOf,
  totalFields,
} from '@ogame/sim';
import { catalog } from '@ogame/data';
import { useEffect, useMemo, useRef, useState, type JSX, type ReactNode } from 'react';
import { formatDuration, formatDurationPrecise, formatGameDate } from '../format.ts';
import { useGame } from '../gameContext.ts';
import { eventLabel, buildingName, fleetStatusLabel, missionLabel, playerEvents, researchName, unitName } from '../labels.ts';
import { PlanetSelector, ResourceBar } from './ResourceBar.tsx';
import { incomingRaids as listIncomingRaids } from '../alerts.ts';
import { Icon, type IconName } from './icons.tsx';
import { ProgressBar, QueueActions } from './ui.tsx';
import { Tutorial } from './Tutorial.tsx';
import { PrivacyBanner } from './PrivacyBanner.tsx';
import { DefeatScreen } from '../screens/Defeat.tsx';
import { ChangelogGate } from './ChangelogGate.tsx';
import { MissionRecapGate } from './MissionRecap.tsx';
import { useToast } from './Toast.tsx';
import { routeLabel, routeLock } from '../unlocks.ts';
import { AudioBridge } from './AudioBridge.tsx';
import { FloatingNumbers } from './FloatingNumbers.tsx';
import { DailyGiftModal } from './DailyGiftModal.tsx';
import { ReturnRecapModal, useReturnRecap } from './ReturnRecap.tsx';
import { Illustration } from './Illustration.tsx';
import {
  buildingIllustration,
  researchIllustration,
  unitIllustration,
} from '../illustration.ts';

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
  | 'settings'
  | 'help';

const NAV: { id: Route; label: string; shortLabel?: string; icon: IconName; key: string; tour: string }[] = [
  { id: 'today', label: 'Tableau de bord', shortLabel: 'Accueil', icon: 'today', key: '1', tour: 'nav-today' },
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

/** Écrans critiques gardés sur la barre mobile à une ligne. */
const MOBILE_PRIMARY: readonly Route[] = ['today', 'buildings', 'fleet', 'galaxy'];

export function Shell({
  route,
  navigate,
  children,
}: {
  route: Route;
  navigate: (route: Route, query?: string) => void;
  children: ReactNode;
}): JSX.Element {
  const { view, session } = useGame();
  const { notify } = useToast();
  const returnRecap = useReturnRecap();
  const [drawerState, setDrawerState] = useState<'closed' | 'open' | 'closing'>('closed');
  const drawerTimerRef = useRef<number | null>(null);
  const mobileMenuOpen = drawerState === 'open';
  const drawerMounted = drawerState !== 'closed';
  const openDrawer = (): void => {
    if (drawerTimerRef.current !== null) {
      window.clearTimeout(drawerTimerRef.current);
      drawerTimerRef.current = null;
    }
    setDrawerState('open');
  };
  const closeDrawer = (): void => {
    if (drawerTimerRef.current !== null) {
      window.clearTimeout(drawerTimerRef.current);
      drawerTimerRef.current = null;
    }
    const reduced =
      document.documentElement.dataset['motion'] === 'reduced' ||
      (typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (reduced) {
      setDrawerState('closed');
      return;
    }
    setDrawerState((prev) => (prev === 'closed' ? 'closed' : 'closing'));
    drawerTimerRef.current = window.setTimeout(() => {
      drawerTimerRef.current = null;
      setDrawerState('closed');
    }, 220);
  };
  useEffect(
    () => () => {
      if (drawerTimerRef.current !== null) window.clearTimeout(drawerTimerRef.current);
    },
    [],
  );
  const lastRoute = useRef<Route>('today');
  const playerPseudo = session.getPlayerPseudo?.() ?? null;
  const switchPlayer = (): void => {
    if (session.logoutPlayer === undefined) return;
    void session.logoutPlayer();
  };
  const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
  const research = view.world.empires[view.playerEmpireId]?.researchOrder;
  const researchQueue = view.world.empires[view.playerEmpireId]?.researchQueue ?? [];
  const playerEmpire = view.world.empires[view.playerEmpireId];
  const preorderStarts =
    planet === undefined ? [] : preorderStartEstimates(view.world, catalog, planet);
  const preorderSlots = maxPreorderSlots(playerEmpire?.research.aiInference ?? 0);
  const retention = retentionOf(view.world);
  const decree = activeDecree(retention, view.world.nowMs);
  const orderStatus = retention === null ? [] : orderProgress(view.world, retention);
  const rewardReady =
    retention !== null &&
    (retention.lastClaimedDay !== businessDay(view.world.nowMs) ||
      retention.orders.some((order, index) => !order.claimed && (orderStatus[index]?.done ?? false)));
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
    if (route !== 'help') lastRoute.current = route;
  }, [route]);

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
      if (event.key === '?') {
        event.preventDefault();
        navigate(route === 'help' ? lastRoute.current : 'help');
        return;
      }
      if (event.key === 'Escape') {
        closeDrawer();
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
  }, [navigate, route, visibleNav]);

  const nextEvents = useMemo(() => {
    return playerEvents(view.world, view.playerEmpireId, 3);
  }, [view]);

  const incomingRaids = listIncomingRaids(view);

  const nextRaid = incomingRaids[0];

  const ownFleets = useMemo(() => {
    const etaOf = (fleet: (typeof view.world.fleets)[number]): number => {
      if (fleet.status === 'stationed') return Number.MAX_SAFE_INTEGER;
      if (fleet.status === 'returning') return fleet.returnAt ?? Number.MAX_SAFE_INTEGER;
      return fleet.arriveAt;
    };
    return view.world.fleets
      .filter((fleet) => fleet.ownerId === view.playerEmpireId)
      .sort((left, right) => etaOf(left) - etaOf(right));
  }, [view]);

  if (playerEmpire !== undefined && !playerEmpire.alive) {
    return <DefeatScreen empire={playerEmpire} />;
  }
  const fleetlessSince = playerEmpire?.fleetlessSince ?? null;
  const eliminationRemainingMs =
    fleetlessSince === null
      ? null
      : Math.max(0, FLEETLESS_GRACE_MS - (view.world.nowMs - fleetlessSince));

  return (
    <div className="app">
      <AudioBridge />
      <DailyGiftModal blocked={returnRecap.recap !== null} />
      <ReturnRecapModal
        recap={returnRecap.recap}
        navigate={navigate}
        onClose={returnRecap.close}
      />
      {nextRaid !== undefined ? (
        <div
          className="raid-alert-banner"
          role="alert"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            padding: '8px 16px',
            background: 'linear-gradient(90deg, rgba(185,28,28,0.92), rgba(127,29,29,0.88))',
            color: '#fff',
            borderBottom: '1px solid rgba(255,93,108,0.65)',
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          <span>
            ⚠ RAID HOSTILE EN APPROCHE ({incomingRaids.length}) —{' '}
            {view.world.empires[nextRaid.ownerId]?.name ?? 'Inconnu'} vers{' '}
            {view.world.planets.find((p) => p.id === nextRaid.targetPlanetId)?.name ?? 'Colonie'}{' '}
            · Impact dans {formatDurationPrecise(Math.max(0, nextRaid.arriveAt - view.world.nowMs))}
          </span>
          <div className="chips">
            <button type="button" className="btn btn--ghost" onClick={() => navigate('fleet')}>
              Flotte
            </button>
            <button type="button" className="btn btn--ghost" onClick={() => navigate('galaxy')}>
              Galaxie 3D
            </button>
          </div>
        </div>
      ) : null}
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
        navigate={navigate}
        onOpenSettings={() => {
          const lock = routeLock(view, 'settings');
          if (lock.locked) {
            notify(`Réglages verrouillés — ${lock.requirement ?? 'prérequis manquant'}`, 'info');
            return;
          }
          navigate('settings');
        }}
      />
      {eliminationRemainingMs === null ? null : (
        <div className="elimination-warning" role="status">
          <span aria-hidden="true">⚠</span> Aucun vaisseau depuis{' '}
          {formatDuration(FLEETLESS_GRACE_MS - eliminationRemainingMs)}. Élimination dans{' '}
          {formatDuration(eliminationRemainingMs)} si aucun vaisseau n’est construit.
        </div>
      )}
      {decree === null ? null : (
        <div className="decree-badge" role="status" aria-live="polite">
          <span aria-hidden="true">✦</span> Décret actif : {DECREE_LABELS[decree]}
        </div>
      )}
      <div
        className={
          route === 'galaxy'
            ? 'layout layout--wide'
            : route === 'help'
              ? 'layout layout--wide layout--help'
              : 'layout'
        }
      >
        <nav className="nav" aria-label="Navigation principale">
          <div className="nav__brand">
            <img
              className="nav__brand-full"
              src="/logo-heritage-stellaire.svg"
              alt="Héritage Stellaire"
              width={144}
              height={36}
            />
            <img
              className="nav__brand-compact"
              src="/logo-emblem.svg"
              alt="Héritage Stellaire"
              width={32}
              height={32}
            />
          </div>
          <div className="nav__planet">
            <PlanetSelector navigate={navigate} />
          </div>
          <ul className="nav__list">
            {visibleNav.map((item) => (
              <li
                key={item.id}
                className={MOBILE_PRIMARY.includes(item.id) ? 'nav__primary' : 'nav__secondary'}
              >
                <button
                  type="button"
                  className={`nav__item ${route === item.id ? 'nav__item--active' : ''}`}
                  onClick={() => navigate(item.id)}
                  aria-current={route === item.id ? 'page' : undefined}
                  data-tour={item.tour}
                  aria-label={item.label}
                  title={`${item.label} (raccourci clavier : ${item.key})`}
                >
                  <Icon name={item.icon} />
                  {item.shortLabel === undefined ? (
                    <span>{item.label}</span>
                  ) : (
                    <>
                      <span className="nav__label-full">{item.label}</span>
                      <span className="nav__label-short" aria-hidden="true">
                        {item.shortLabel}
                      </span>
                    </>
                  )}
                  {item.id === 'today' && rewardReady ? (
                    <span
                      className="nav__dot"
                      role="img"
                      aria-label="Récompense à réclamer"
                      title="Récompense à réclamer"
                    />
                  ) : null}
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
          <button
            type="button"
            className="nav__item nav__more"
            aria-expanded={mobileMenuOpen}
            aria-controls="nav-more-panel"
            onClick={() => (mobileMenuOpen ? closeDrawer() : openDrawer())}
          >
            <Icon name="menu" />
            <span>Menu</span>
          </button>
          {playerPseudo === null ? null : (
            <div className="nav__player">
              <span className="nav__player-label">Joueur</span>
              <strong className="nav__player-name">{playerPseudo}</strong>
              <button type="button" className="nav__player-switch" onClick={switchPlayer}>
                Changer de pseudo
              </button>
            </div>
          )}
          <button
            type="button"
            className={`nav__item nav__help ${route === 'help' ? 'nav__item--active' : ''}`}
            onClick={() => navigate('help')}
            aria-current={route === 'help' ? 'page' : undefined}
            data-tour="nav-help"
          >
            <span>Aide et glossaire</span>
            <kbd>?</kbd>
          </button>
          {drawerMounted ? (
            <div
              className={`nav__drawer${drawerState === 'closing' ? ' nav__drawer--closing' : ''}`}
              id="nav-more-panel"
              role="group"
              aria-label="Autres écrans"
            >
              <div className="nav__drawer-head">
                <span>Autres écrans</span>
                <button type="button" className="btn btn--ghost small" onClick={closeDrawer}>
                  Fermer
                </button>
              </div>
              {playerPseudo === null ? null : (
                <div className="nav__player nav__player--drawer">
                  <span className="nav__player-label">Joueur</span>
                  <strong className="nav__player-name">{playerPseudo}</strong>
                  <button
                    type="button"
                    className="nav__player-switch"
                    onClick={() => {
                      closeDrawer();
                      switchPlayer();
                    }}
                  >
                    Changer de pseudo
                  </button>
                </div>
              )}
              <ul>
                {visibleNav.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      className={`nav__item ${route === item.id ? 'nav__item--active' : ''}`}
                      onClick={() => {
                        closeDrawer();
                        navigate(item.id);
                      }}
                    >
                      <Icon name={item.icon} />
                      <span>{item.label}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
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
          {children}
        </main>
        {route === 'galaxy' || route === 'help' ? null : (
        <aside className="context" aria-label="Centre de contrôle">
          <div className="context__eyebrow">
            <span>Centre de contrôle</span>
            <span className="context__pulse" aria-hidden="true" />
          </div>
          <section className="context__section" data-tour="context-build-queue">
            <h2>File de construction</h2>
            {planet === undefined || planet.buildingQueue.length === 0 ? (
              <p className="context__empty">Aucune construction.</p>
            ) : (
              planet.buildingQueue.map((order) => {
                const remaining = Math.max(0, order.finishAt - view.world.nowMs);
                return (
                  <div key={order.id} className="queue-line queue-card">
                    <Illustration
                      src={buildingIllustration(order.buildingId)}
                      alt=""
                      size="icon"
                      className="queue-card__art"
                    />
                    <div className="queue-card__body">
                      <div className="queue-card__top">
                        <span>{buildingName(order.buildingId)}</span>
                        <small>{formatDurationPrecise(remaining)}</small>
                      </div>
                      <div className="queue-card__sub">Niveau {order.targetLevel} · fin {formatGameDate(order.finishAt)}</div>
                      <ProgressBar
                        value={1 - remaining / order.durationMs}
                        label={`${buildingName(order.buildingId)} ${order.targetLevel}`}
                      />
                      <QueueActions
                        boost={{ target: 'building', planetId: planet.id }}
                        cancelTitle="Annuler la construction"
                        onCancel={() => {
                          void session
                            .command({
                              type: 'cancelBuilding',
                              planetId: planet.id,
                              orderId: order.id,
                            })
                            .then((result) => {
                              if (!result.ok) notify(result.message ?? 'Annulation refusée', 'error');
                            });
                        }}
                      />
                    </div>
                  </div>
                );
              })
            )}
            {planet !== undefined && planet.buildingPreorders.length > 0 ? (
              <>
                <div className="context__subhead">
                  <span>Pré-commandes</span>
                  <span className="mono">
                    {planet.buildingPreorders.length}/{preorderSlots}
                  </span>
                </div>
                {planet.buildingPreorders.map((entry, index) => {
                  const startAt = preorderStarts[index] ?? view.world.nowMs;
                  const blocked = startAt >= Number.MAX_SAFE_INTEGER;
                  const remaining = blocked ? 0 : Math.max(0, startAt - view.world.nowMs);
                  const waitingQueue = planet.buildingQueue.length > 0 || index > 0;
                  return (
                    <div key={entry.id} className="queue-line queue-card queue-card--preorder">
                      <Illustration
                        src={buildingIllustration(entry.buildingId)}
                        alt=""
                        size="icon"
                        className="queue-card__art"
                      />
                      <div className="queue-card__body">
                        <div className="queue-card__top">
                          <span>
                            {buildingName(entry.buildingId)} → niv. {entry.targetLevel}
                          </span>
                          <small className="queue-card__badge">
                            {blocked
                              ? 'Production ou stockage insuffisant'
                              : waitingQueue
                                ? 'En attente de file'
                                : 'En attente de ressources'}
                          </small>
                        </div>
                        <div className="queue-card__sub">
                          {blocked
                            ? 'Démarrage impossible pour le moment'
                            : `Démarrage dans ${formatDuration(remaining)}`}{' '}
                          · {Math.floor(entry.tokensPaid / 1_000)} Tokens payés
                        </div>
                        <QueueActions
                          cancelTitle="Rembourse 50 % des Tokens"
                          onCancel={() => {
                            void session
                              .command({
                                type: 'cancelBuildingPreorder',
                                planetId: planet.id,
                                preorderId: entry.id,
                              })
                              .then((result) => {
                                if (!result.ok) notify(result.message, 'error');
                              });
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </>
            ) : null}
          </section>
          {(() => {
            const pending = view.world.worldEvents.find((e) => e.resolvedAtMs === null);
            if (pending === undefined) return null;
            const text = view.llm?.worldEvents?.find((m) => m.eventId === pending.id);
            const remaining = Math.max(0, pending.expiresAtMs - view.world.nowMs);
            return (
              <section className="context__section" data-tour="context-world-event">
                <h2>Événement en cours</h2>
                <div className="queue-card__top">
                  <span>{text?.source === 'llm' ? text.title : pending.template.title}</span>
                </div>
                <p className="context__empty">
                  {remaining > 0 ? `Expire dans ${formatDuration(remaining)}` : 'Expiré'}
                </p>
                <button type="button" className="btn btn--ghost small" onClick={() => navigate('today')}>
                  Voir
                </button>
              </section>
            );
          })()}
          <section className="context__section">
            <h2>Recherche</h2>
            {research === null || research === undefined ? (
              <p className="context__empty">Aucune recherche.</p>
            ) : (
              (() => {
                const remaining = Math.max(0, research.finishAt - view.world.nowMs);
                return (
                  <div className="queue-line queue-card">
                    <Illustration
                      src={researchIllustration(research.researchId)}
                      alt=""
                      size="icon"
                      className="queue-card__art"
                    />
                    <div className="queue-card__body">
                      <div className="queue-card__top">
                        <span>{researchName(research.researchId)}</span>
                        <small>{formatDurationPrecise(remaining)}</small>
                      </div>
                      <div className="queue-card__sub">Niveau {research.targetLevel} · fin {formatGameDate(research.finishAt)}</div>
                      <ProgressBar
                        value={1 - remaining / research.durationMs}
                        label="recherche"
                      />
                      <QueueActions
                        boost={{ target: 'research' }}
                        cancelTitle="Annuler la recherche (remboursement)"
                        onCancel={() => {
                          void session.command({ type: 'cancelResearch' }).then((result) => {
                            if (!result.ok) notify(result.message ?? 'Annulation refusée', 'error');
                          });
                        }}
                      />
                    </div>
                  </div>
                );
              })()
            )}
          </section>
          <section className="context__section" data-tour="context-research-queue">
            <h2>File de recherche</h2>
            {researchQueue.length === 0 ? (
              <p className="context__empty">Aucune recherche en file.</p>
            ) : (
              researchQueue.map((item, index) => (
                <div key={item.id} className="queue-line queue-card">
                  <Illustration
                    src={researchIllustration(item.researchId)}
                    alt=""
                    size="icon"
                    className="queue-card__art"
                  />
                  <div className="queue-card__body">
                    <div className="queue-card__top">
                      <span>
                        {index + 1}. {researchName(item.researchId)}
                      </span>
                      <small>en attente</small>
                    </div>
                    <div className="queue-card__actions">
                      <button
                        type="button"
                        className="btn btn--ghost small"
                        disabled={index === 0}
                        aria-label={`Monter ${researchName(item.researchId)}`}
                        onClick={() =>
                          void session.command({
                            type: 'moveQueuedResearch',
                            queueId: item.id,
                            direction: -1,
                          })
                        }
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        className="btn btn--ghost small"
                        disabled={index === researchQueue.length - 1}
                        aria-label={`Descendre ${researchName(item.researchId)}`}
                        onClick={() =>
                          void session.command({
                            type: 'moveQueuedResearch',
                            queueId: item.id,
                            direction: 1,
                          })
                        }
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        className="btn btn--ghost small"
                        aria-label={`Annuler ${researchName(item.researchId)}`}
                        onClick={() =>
                          void session.command({ type: 'cancelQueuedResearch', queueId: item.id })
                        }
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </section>
          <section className="context__section">
            <h2>Chantier</h2>
            {planet === undefined || planet.shipyardQueue.length === 0 ? (
              <p className="context__empty">Aucun lot en chantier.</p>
            ) : (
              planet.shipyardQueue.map((order) => {
                const remaining = Math.max(0, order.finishAt - view.world.nowMs);
                return (
                  <div key={order.id} className="queue-line queue-card">
                    <Illustration
                      src={unitIllustration(order.unitId)}
                      alt=""
                      size="icon"
                      className="queue-card__art"
                    />
                    <div className="queue-card__body">
                      <div className="queue-card__top">
                        <span>
                          {unitName(order.unitId)} ×{order.count}
                        </span>
                        <small>{formatDurationPrecise(remaining)}</small>
                      </div>
                      <div className="queue-card__sub">Lot en cours · fin {formatGameDate(order.finishAt)}</div>
                      <ProgressBar value={1 - remaining / order.durationMs} label="chantier" />
                      <QueueActions
                        boost={{ target: 'shipyard', planetId: planet.id }}
                        cancelTitle="Annuler le lot"
                        onCancel={() => {
                          void session
                            .command({
                              type: 'cancelUnit',
                              planetId: planet.id,
                              orderId: order.id,
                            })
                            .then((result) => {
                              if (!result.ok) notify(result.message ?? 'Annulation refusée', 'error');
                            });
                        }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </section>
          <section className="context__section" data-tour="context-fleets">
            <h2>Flottes</h2>
            {ownFleets.length === 0 ? (
              <p className="context__empty">Aucune flotte en vol.</p>
            ) : (
              ownFleets.map((fleet) => {
                const remaining =
                  fleet.status === 'stationed'
                    ? null
                    : Math.max(
                        0,
                        (fleet.status === 'returning'
                          ? fleet.returnAt ?? view.world.nowMs
                          : fleet.arriveAt) - view.world.nowMs,
                      );
                const target =
                  fleet.targetPlanetId === null
                    ? undefined
                    : view.world.planets.find((planet) => planet.id === fleet.targetPlanetId);
                const targetLabel =
                  target === undefined
                    ? `${fleet.targetCoord.galaxy}:${fleet.targetCoord.system}:${fleet.targetCoord.position}`
                    : target.name;
                const ships = Object.values(fleet.ships).reduce(
                  (total, count) => total + (count ?? 0),
                  0,
                );
                const canRecall = fleet.status !== 'returning';
                return (
                  <div
                    key={fleet.id}
                    className="event-line"
                    style={
                      canRecall
                        ? { gridTemplateColumns: '1fr auto auto', alignItems: 'center' }
                        : undefined
                    }
                  >
                    <span>
                      {missionLabel(fleet.mission)} vers {targetLabel} · {ships} vaisseau(x)
                    </span>
                    <small>
                      {remaining === null
                        ? fleetStatusLabel(fleet.status)
                        : `${fleetStatusLabel(fleet.status)} · ${formatDurationPrecise(remaining)}`}
                    </small>
                    {canRecall ? (
                      <button
                        type="button"
                        className="btn btn--ghost small"
                        disabled={view.readOnly}
                        onClick={() => {
                          void session
                            .command({ type: 'recallFleet', fleetId: fleet.id })
                            .then((result) => {
                              if (!result.ok) notify(result.message ?? 'Rappel refusé', 'error');
                            });
                        }}
                      >
                        Rappeler
                      </button>
                    ) : null}
                  </div>
                );
              })
            )}
          </section>
          <section className="context__section">
            <h2>Prochains événements</h2>
            {nextEvents.length === 0 ? (
              <p className="context__empty">Rien de planifié.</p>
            ) : (
              nextEvents.map((event) => (
                <div key={`${event.at}-${event.seq}`} className="event-line">
                  <span>{eventLabel(event, view.world)}</span>
                  <small>{formatDuration(Math.max(0, event.at - view.world.nowMs))}</small>
                </div>
              ))
            )}
          </section>
          <section className="context__section context__section--selection">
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
        )}
      </div>
      <footer className="ticker" aria-label="Fil d’actualité">
        <time
          className="ticker__date"
          dateTime={new Date(view.world.nowMs).toISOString()}
          title={`Heure de jeu · ×${view.timeScale}`}
        >
          {formatGameDate(view.world.nowMs)}
        </time>
        <div className="ticker__viewport">
          <div className="ticker__items">
            {view.world.journal.slice(-3).map((entry, index) => (
              <span key={`${entry.at}-${index}`}>{entry.text}</span>
            ))}
          </div>
        </div>
      </footer>
      <Tutorial route={route} navigate={navigate} />
      <PrivacyBanner />
      <ChangelogGate />
      <MissionRecapGate navigate={navigate} />
      <FloatingNumbers />
    </div>
  );
}
