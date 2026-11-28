import { useMemo, type JSX } from 'react';
import { formatDuration, formatGameDate, formatResource } from '../format.ts';
import { useGame } from '../gameContext.ts';
import type { Route } from '../components/Shell.tsx';
import { EmptyState, Panel, ProgressBar, Stat } from '../components/ui.tsx';
import { buildingName, eventLabel, personalityLabel, playerEvents, researchName, winnerLabel } from '../labels.ts';

export function Today({ navigate }: { navigate: (route: Route) => void }): JSX.Element {
  const { view, previews, session } = useGame();
  const player = view.playerEmpireId;
  const lastSeen = session.getLastSeenAtGameMs();
  const planets = view.world.planets.filter((planet) => planet.ownerId === player);
  const planet = planets.find((item) => item.id === view.selectedPlanetId) ?? planets[0];

  const since = useMemo(() => {
    return view.world.journal.filter(
      (entry) =>
        entry.at >= lastSeen &&
        (entry.empireId === player || entry.otherId === player || entry.empireId === undefined),
    );
  }, [view, lastSeen, player]);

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
  const outgoing = view.world.fleets.filter((fleet) => fleet.ownerId === player);
  const nextEvents = playerEvents(view.world, player, 3);

  const storageAlert =
    previews.fill.metal > 0.98 || previews.fill.crystal > 0.98 || previews.fill.deuterium > 0.98;
  const energyAlert = previews.energy.ratio < 0.999;

  const attacked = combats.filter((combat) => combat.defenderId === player);
  const launched = combats.filter((combat) => combat.attackerId === player);
  const destroyed = combats.reduce(
    (total, combat) =>
      total +
      Object.values(combat.attackerShipLosses).reduce((sum, value) => sum + value, 0) +
      Object.values(combat.defenderShipLosses).reduce((sum, value) => sum + value, 0),
    0,
  );

  return (
    <div>
      <div className="screen-head">
        <div>
          <h1>Aujourd’hui</h1>
          <p>
            Rapport depuis le {formatGameDate(lastSeen)} · maintenant {formatGameDate(view.world.nowMs)}
          </p>
        </div>
        <button type="button" className="btn" onClick={() => {
          session.markSeen();
        }}>
          Marquer comme lu
        </button>
      </div>

      {view.readOnly ? <p className="banner">Un autre onglet joue déjà : lecture seule.</p> : null}

      <div className="stats-row">
        <Stat label="Planètes" value={planets.length} sub={`${previews.availableFields} libres / ${planet?.fields ?? 0} champs`} />
        <Stat label="Puissance" value={formatResource(view.world.empires[player]?.lastPower ?? 0)} sub="militaire" />
        <Stat label="Flottes en vol" value={outgoing.length} sub={`${previews.activeFleets}/${previews.fleetSlots} slots`} />
        <Stat
          label="Énergie"
          value={`${previews.energy.produced} / ${previews.energy.consumed}`}
          tone={energyAlert ? 'warn' : 'good'}
          sub={energyAlert ? 'production / consommation — déficit' : 'production / consommation'}
        />
      </div>

      <Panel title="Actions rapides" subtitle="La boucle du jour : une mine, une recherche, un vaisseau, une flotte.">
        <div className="chips">
          <button type="button" className="btn btn--primary" onClick={() => navigate('resources')}>
            Améliorer une mine
          </button>
          <button type="button" className="btn" onClick={() => navigate('research')}>
            Lancer une recherche
          </button>
          <button type="button" className="btn" onClick={() => navigate('shipyard')}>
            Construire un vaisseau
          </button>
          <button type="button" className="btn" onClick={() => navigate('fleet')}>
            Envoyer une flotte
          </button>
        </div>
      </Panel>

      <div className="split" style={{ marginTop: 'var(--space-4)' }}>
        <div>
          <Panel
            title="Pendant votre absence"
            subtitle={`${combats.length} combat(s), ${since.length} événement(s) depuis la dernière visite`}
          >
            {combats.length === 0 && since.length === 0 ? (
              <EmptyState title="Rien à signaler">
                Aucun combat ni événement majeur depuis votre dernière visite.
              </EmptyState>
            ) : (
              <div className="timeline">
                {attacked.length > 0 ? (
                  <div className="timeline__item">
                    <b className="bad">{attacked.length} attaque(s) subie(s)</b> ·{' '}
                    {destroyed} vaisseau(x) détruit(s) au total
                  </div>
                ) : null}
                {launched.length > 0 ? (
                  <div className="timeline__item">
                    <b className="good">{launched.length} attaque(s) lancée(s)</b>
                  </div>
                ) : null}
                {since.slice(-12).map((entry, index) => (
                  <div className="timeline__item" key={`${entry.at}-${index}`}>
                    <span className="muted">{formatGameDate(entry.at)}</span> · {entry.text}
                  </div>
                ))}
              </div>
            )}
          </Panel>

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
                {view.world.empires[player]?.researchOrder === null ? (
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
                    Stockage plein : production perdue. Construisez un stockage.
                  </div>
                ) : null}
                {energyAlert ? (
                  <div className="timeline__item warn">
                    Déficit énergétique : centrale solaire ou terraformeur requis.
                  </div>
                ) : null}
              </div>
            )}
          </Panel>

          <Panel title="Votre empire">
            <dl className="kv">
              <dt>Nom</dt>
              <dd>{view.world.empires[player]?.name}</dd>
            </dl>
            <dl className="kv">
              <dt>Profil</dt>
              <dd>{personalityLabel(view.world.empires[player]?.personality ?? '')}</dd>
            </dl>
            <dl className="kv">
              <dt>Ressources stockées</dt>
              <dd>
                {formatResource(planets.reduce((total, item) => total + item.resources.metal, 0))} M ·{' '}
                {formatResource(planets.reduce((total, item) => total + item.resources.crystal, 0))} C
              </dd>
            </dl>
            <dl className="kv">
              <dt>Recherches</dt>
              <dd>{Object.values(view.world.empires[player]?.research ?? {}).reduce((a, b) => a + b, 0)} niveaux</dd>
            </dl>
            <button type="button" className="btn" onClick={() => navigate('empire')} style={{ marginTop: 'var(--space-3)' }}>
              Voir l’empire
            </button>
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
                    <span>
                      {combat.attackerId === player ? 'Attaque' : 'Défense'} · {winnerLabel(combat.winner)}
                    </span>
                    <span className="small muted">{formatGameDate(combat.at)}</span>
                  </div>
                ))
            )}
            <button type="button" className="btn" onClick={() => navigate('reports')} style={{ marginTop: 'var(--space-3)' }}>
              Tous les rapports
            </button>
          </Panel>
        </div>
      </div>
    </div>
  );
}
