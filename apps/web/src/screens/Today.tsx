import { useMemo, type JSX } from 'react';
import { useAdviceCompletion } from '../components/useAdviceCompletion.ts';
import { formatDuration, formatGameDate, formatResource } from '../format.ts';
import { useGame } from '../gameContext.ts';
import type { Route } from '../components/Shell.tsx';
import { EmptyState, Panel, ProgressBar, Stat } from '../components/ui.tsx';
import { buildingName, eventLabel, playerEvents, researchName } from '../labels.ts';
import { recommendedAction } from '../advisor.ts';
import { GlossaryTerm } from '../components/Glossary.tsx';
import { Icon, type IconName } from '../components/icons.tsx';
import { LlmFeed } from '../components/LlmFeed.tsx';
import { Ritual } from '../components/Ritual.tsx';

const ADVICE_ICONS: Record<Route, IconName> = {
  today: 'today',
  empire: 'empire',
  buildings: 'buildings',
  research: 'research',
  shipyard: 'shipyard',
  fleet: 'fleet',
  galaxy: 'galaxy',
  moon: 'galaxy',
  reports: 'reports',
  diplomacy: 'diplomacy',
  settings: 'settings',
};

export function Today({ navigate }: { navigate: (route: Route) => void }): JSX.Element {
  const { view, previews, session } = useGame();
  const player = view.playerEmpireId;
  const lastSeen = session.getLastSeenAtGameMs();
  const planets = view.world.planets.filter((planet) => planet.ownerId === player);
  const planet = planets.find((item) => item.id === view.selectedPlanetId) ?? planets[0];

  const since = useMemo(
    () =>
      view.world.journal.filter(
        (entry) =>
          entry.at >= lastSeen &&
          (entry.empireId === player || entry.otherId === player || entry.empireId === undefined),
      ),
    [view, lastSeen, player],
  );
  const combats = useMemo(
    () =>
      view.world.combats.filter(
        (combat) =>
          combat.at >= lastSeen && (combat.attackerId === player || combat.defenderId === player),
      ),
    [view, lastSeen, player],
  );
  const incoming = view.world.fleets.filter((fleet) => {
    if (fleet.ownerId === player) return false;
    if (fleet.status !== 'outbound') return false;
    const target = fleet.targetPlanetId;
    return target !== null && planets.some((item) => item.id === target);
  });
  const nextEvents = playerEvents(view.world, player, 3);
  const advice = recommendedAction(view, previews);
  const adviceCompleted = useAdviceCompletion(advice.title);
  const storageAlert =
    previews.fill.metal > 0.98 || previews.fill.crystal > 0.98 || previews.fill.deuterium > 0.98;
  const energyAlert = previews.energy.ratio < 0.999;

  return (
    <div>
      <div className="screen-head">
        <div>
          <h1>Tableau de bord</h1>
          <p>
            {view.world.empires[player]?.name} · jour {Math.floor(view.world.nowMs / 86_400_000)} ·{' '}
            {formatGameDate(view.world.nowMs)}
          </p>
        </div>
        <button
          type="button"
          className="btn btn--ghost"
          onClick={() => {
            session.markSeen();
          }}
        >
          Marquer comme lu
        </button>
      </div>

      <section className="objective" data-tour="today-objective" aria-label="Objectif conseillé">
        <span className="objective__icon" aria-hidden="true">
          <Icon name={ADVICE_ICONS[advice.route]} width={30} height={30} />
        </span>
        <div className="objective__text">
          <span className={`next-step__label${adviceCompleted ? ' is-done' : ''}`}>
            {adviceCompleted ? '✓ Étape complétée !' : 'Prochaine étape conseillée'}
          </span>
          <h2>{advice.title}</h2>
          <p>{advice.text}</p>
        </div>
        <button type="button" className="btn btn--primary btn--hero" onClick={() => navigate(advice.route)}>
          {advice.action}
        </button>
      </section>

      <Ritual />

      <div className="stats-row">
        <Stat label="Planètes" value={planets.length} sub={`${previews.availableFields} champs libres`} />
        <Stat
          label="Emplacements de flotte"
          value={`${previews.activeFleets}/${previews.fleetSlots}`}
          sub={<GlossaryTerm id="slot">en vol ou stationnées</GlossaryTerm>}
        />
        <Stat
          label="Énergie"
          value={`${previews.energy.produced}/${previews.energy.consumed}`}
          tone={energyAlert ? 'warn' : 'good'}
          sub={energyAlert ? 'production insuffisante' : 'production / consommation'}
        />
        <Stat
          label="Puissance"
          value={formatResource(view.world.empires[player]?.lastPower ?? 0)}
          sub={<GlossaryTerm id="power">estimation militaire</GlossaryTerm>}
        />
      </div>

      <div className="split" style={{ marginTop: 'var(--space-4)' }}>
        <div>
          <Panel title="Actions rapides" subtitle="Une seule action principale : celle conseillée ci-dessus.">
            <div className="chips">
              <button type="button" className="btn" onClick={() => navigate('buildings')}>
                Produire
              </button>
              <button type="button" className="btn" onClick={() => navigate('research')}>
                Rechercher
              </button>
              <button type="button" className="btn" onClick={() => navigate('shipyard')}>
                Construire
              </button>
              <button type="button" className="btn" onClick={() => navigate('fleet')}>
                Envoyer une flotte
              </button>
            </div>
          </Panel>

          <Panel
            title="Pendant votre absence"
            subtitle={`${combats.length} combat(s), ${since.length} événement(s) depuis la dernière visite`}
          >
            {combats.length === 0 && since.length === 0 ? (
              <EmptyState title="Rien de nouveau" icon="today">
                Votre empire a produit pendant votre absence, sans incident.
              </EmptyState>
            ) : (
              <div className="timeline">
                {since.slice(-8).map((entry, index) => (
                  <div className="timeline__item" key={`${entry.at}-${index}`}>
                    <span className="muted">{formatGameDate(entry.at)}</span> · {entry.text}
                  </div>
                ))}
              </div>
            )}
          </Panel>

          <LlmFeed
            kind="news"
            title="Actualités du monde"
            subtitle="Un appel groupé par jour ; sans LLM, aucun panneau n’est affiché."
            emptyTitle="Pas encore d’actualités générées"
            emptyText="Les titres apparaissent au fil des jours de jeu."
          />

          <Panel title="Files en cours">
            {planet === undefined ? null : (
              <>
                {planet.buildingQueue.length === 0 ? (
                  <p className="muted">Aucune construction.</p>
                ) : (
                  planet.buildingQueue.map((order) => (
                    <div key={order.id} className="queue-line">
                      <span>
                        {buildingName(order.buildingId)} → niveau {order.targetLevel}
                      </span>
                      <small>{formatDuration(Math.max(0, order.finishAt - view.world.nowMs))}</small>
                      <ProgressBar
                        value={1 - Math.max(0, order.finishAt - view.world.nowMs) / order.durationMs}
                        label="construction"
                      />
                    </div>
                  ))
                )}
                {view.world.empires[player]?.researchOrder === null ||
                view.world.empires[player]?.researchOrder === undefined ? (
                  <p className="muted" style={{ marginTop: 'var(--space-2)' }}>
                    Aucune recherche.
                  </p>
                ) : (
                  <div className="queue-line" style={{ marginTop: 'var(--space-2)' }}>
                    <span>
                      Recherche {researchName(view.world.empires[player]?.researchOrder?.researchId ?? '')} →{' '}
                      {view.world.empires[player]?.researchOrder?.targetLevel}
                    </span>
                    <small>
                      {formatDuration(
                        Math.max(
                          0,
                          (view.world.empires[player]?.researchOrder?.finishAt ?? 0) - view.world.nowMs,
                        ),
                      )}
                    </small>
                  </div>
                )}
              </>
            )}
          </Panel>
        </div>

        <div>
          <Panel title="Alertes">
            {incoming.length === 0 && !storageAlert && !energyAlert ? (
              <p className="good">Aucune alerte.</p>
            ) : (
              <div className="timeline">
                {incoming.map((fleet) => (
                  <div key={fleet.id} className="timeline__item bad">
                    Flotte ennemie vers la planète {fleet.targetPlanetId} ·{' '}
                    {formatDuration(Math.max(0, fleet.arriveAt - view.world.nowMs))}
                  </div>
                ))}
                {storageAlert ? (
                  <div className="timeline__item warn">
                    Stockage plein : une partie de la production est perdue.
                  </div>
                ) : null}
                {energyAlert ? (
                  <div className="timeline__item warn">
                    Déficit d’énergie : construisez une centrale solaire.
                  </div>
                ) : null}
              </div>
            )}
          </Panel>

          <Panel title="Prochains événements">
            {nextEvents.length === 0 ? (
              <p className="muted">Aucun événement planifié.</p>
            ) : (
              nextEvents.map((event) => (
                <div className="event-line" key={`${event.at}-${event.seq}`}>
                  <span>{eventLabel(event, view.world)}</span>
                  <small>{formatDuration(Math.max(0, event.at - view.world.nowMs))}</small>
                </div>
              ))
            )}
          </Panel>

          <Panel title="Rapports récents">
            {combats.length === 0 ? (
              <p className="muted">Aucun combat récent.</p>
            ) : (
              combats
                .slice(-5)
                .reverse()
                .map((combat) => (
                  <div className="report-row" key={combat.id}>
                    <span className="mono">#{combat.id}</span>
                    <span>{combat.attackerId === player ? 'Attaque' : 'Défense'}</span>
                    <span className="small muted">{formatGameDate(combat.at)}</span>
                  </div>
                ))
            )}
            <button
              type="button"
              className="btn"
              onClick={() => navigate('reports')}
              style={{ marginTop: 'var(--space-3)' }}
            >
              Tous les rapports
            </button>
          </Panel>
        </div>
      </div>
    </div>
  );
}
