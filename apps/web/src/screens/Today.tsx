import { useMemo, type JSX } from 'react';
import { useAdviceCompletion } from '../components/useAdviceCompletion.ts';
import { energyPercent, formatDuration, formatGameDate, formatResource } from '../format.ts';
import { useGame } from '../gameContext.ts';
import type { Route } from '../components/Shell.tsx';
import { Panel, Stat } from '../components/ui.tsx';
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
  help: 'reports',
};

export function Today({ navigate }: { navigate: (route: Route) => void }): JSX.Element {
  const { view, previews, session } = useGame();
  const player = view.playerEmpireId;
  const lastSeen = session.getLastSeenAtGameMs();
  const planets = view.world.planets.filter((planet) => planet.ownerId === player);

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
  const advice = recommendedAction(view, previews);
  const adviceCompleted = useAdviceCompletion(advice.title);
  const storageAlert =
    previews.fill.metal > 0.98 || previews.fill.crystal > 0.98 || previews.fill.deuterium > 0.98;
  const energyAlert = previews.energy.ratio < 1;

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

      <div className="stats-row dash-recap" aria-label="Recapitulatif de l’empire">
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

      <div className="dash-bento">
        <section
          className="objective dash-bento__objective"
          data-tour="today-objective"
          aria-label="Objectif conseillé"
        >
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

        <Panel title="Alertes" className="dash-bento__alerts">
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
                  Déficit d’énergie (−
                  {Math.max(0, previews.energy.consumed - previews.energy.produced)} E) ·
                  rendement mines : {energyPercent(previews.energy.ratio)} %
                </div>
              ) : null}
            </div>
          )}
        </Panel>

        <Panel title="Rapports récents" className="dash-bento__reports">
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

        <Ritual bento />

        <LlmFeed
          kind="news"
          title="Actualités du monde"
          subtitle="Un appel groupé par jour ; sans LLM, aucun panneau n’est affiché."
          emptyTitle="Pas encore d’actualités générées"
          emptyText="Les titres apparaissent au fil des jours de jeu."
          className="dash-bento__news"
        />
      </div>
    </div>
  );
}
