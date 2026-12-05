import { useEffect, useMemo, useState, type JSX } from 'react';
import { businessDay, capitalPlanet, retentionOf } from '@ogame/sim';
import { runCommand } from '../actions.ts';
import { useToast } from '../components/Toast.tsx';
import { tutorialIsGuiding } from '../components/ReturnRecap.tsx';
import { WorldEventCard } from '../components/WorldEventCard.tsx';
import { useAdviceCompletion } from '../components/useAdviceCompletion.ts';
import { formatAge, formatDurationPrecise, formatGameDate, formatResource } from '../format.ts';
import { useGame } from '../gameContext.ts';
import type { Route } from '../components/Shell.tsx';
import { ScreenHead, Stat } from '../components/ui.tsx';
import { recommendedAction } from '../advisor.ts';
import { GlossaryTerm } from '../components/Glossary.tsx';
import { LlmFeed } from '../components/LlmFeed.tsx';
import { Ritual } from '../components/Ritual.tsx';
import { buildAlerts } from '../alerts.ts';
import { buildingName, researchName, unitName } from '../labels.ts';

interface BandRow {
  key: string;
  title: string;
  text: string;
  action: string;
  onClick: () => void;
}

/** Même signal que la carte « Colis spécial reçu » (Ritual). */
function useTutorialGuiding(seed: number, empireId: number): boolean {
  const [guiding, setGuiding] = useState(() => tutorialIsGuiding(seed, empireId));
  useEffect(() => {
    const refresh = (): void => setGuiding(tutorialIsGuiding(seed, empireId));
    refresh();
    window.addEventListener('hs:tutorial-progress', refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener('hs:tutorial-progress', refresh);
      window.removeEventListener('storage', refresh);
    };
  }, [seed, empireId]);
  return guiding;
}

export function Today({ navigate }: { navigate: (route: Route) => void }): JSX.Element {
  const { view, previews, session } = useGame();
  const { notify } = useToast();
  const player = view.playerEmpireId;
  const tutorialGuiding = useTutorialGuiding(view.world.seed, player);
  const planets = view.world.planets.filter((planet) => planet.ownerId === player);
  const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
  const empire = view.world.empires[player];

  const advice = recommendedAction(view, previews);
  const adviceCompleted = useAdviceCompletion(advice.title);
  const alerts = buildAlerts(view, previews);
  const firstAlert = alerts[0];
  const retention = retentionOf(view.world);
  const giftReady =
    retention !== null && retention.lastClaimedDay !== businessDay(view.world.nowMs);

  const focusGift = (): void => {
    navigate('today');
    window.requestAnimationFrame(() => {
      const target = document.getElementById('ritual-gift');
      if (target === null) return;
      target.setAttribute('tabindex', '-1');
      target.focus();
      target.scrollIntoView?.({ block: 'center' });
    });
  };

  const todoRows: BandRow[] = [
    {
      key: 'advice',
      title: adviceCompleted ? 'Étape complétée' : 'Prochaine étape',
      text: `${advice.title} — ${advice.text}`,
      action: advice.action,
      onClick: () => navigate(advice.route),
    },
    ...(firstAlert === undefined
      ? []
      : [
          {
            key: 'alert',
            title: 'Alerte',
            text: firstAlert.text,
            action: firstAlert.action,
            onClick: () => navigate(firstAlert.route),
          },
        ]),
    ...(giftReady
      ? [
          {
            key: 'gift',
            title: 'Cadeau du jour',
            text: 'Le cadeau du jour n’a pas encore été réclamé.',
            action: 'Réclamer',
            onClick: focusGift,
          },
        ]
      : []),
  ].slice(0, 3);

  const buildingOrder = planet?.buildingQueue[0];
  const researchOrder = empire?.researchOrder ?? null;
  const shipyardOrder = planet?.shipyardQueue[0];
  const queueRows: BandRow[] = [
    ...(buildingOrder === undefined
      ? []
      : [
          {
            key: 'building',
            title: `${buildingName(buildingOrder.buildingId)} → niv. ${buildingOrder.targetLevel}`,
            text: `Fin dans ${formatDurationPrecise(
              Math.max(0, buildingOrder.finishAt - view.world.nowMs),
            )}`,
            action: 'Bâtiments',
            onClick: () => navigate('buildings'),
          },
        ]),
    ...(researchOrder === null
      ? []
      : [
          {
            key: 'research',
            title: `${researchName(researchOrder.researchId)} → niv. ${researchOrder.targetLevel}`,
            text: `Fin dans ${formatDurationPrecise(
              Math.max(0, researchOrder.finishAt - view.world.nowMs),
            )}`,
            action: 'Recherche',
            onClick: () => navigate('research'),
          },
        ]),
    ...(shipyardOrder === undefined
      ? []
      : [
          {
            key: 'shipyard',
            title: `${unitName(shipyardOrder.unitId)} ×${shipyardOrder.count}`,
            text: `Fin dans ${formatDurationPrecise(
              Math.max(0, shipyardOrder.finishAt - view.world.nowMs),
            )}`,
            action: 'Chantier',
            onClick: () => navigate('shipyard'),
          },
        ]),
  ];

  const recentReports = useMemo(() => {
    const missions = view.world.missionReports
      .filter((report) => report.empireId === player)
      .map((report) => ({
        key: `mission-${report.id}`,
        at: report.at,
        label: report.title,
        detail: formatAge(view.world.nowMs - report.at),
      }));
    const combats = view.world.combats
      .filter((combat) => combat.attackerId === player || combat.defenderId === player)
      .map((combat) => {
        const attacking = combat.attackerId === player;
        const other =
          view.world.empires[attacking ? combat.defenderId : combat.attackerId]?.name ??
          'inconnu';
        const outcome =
          combat.winner === 'draw'
            ? 'match nul'
            : (combat.winner === 'attacker') === attacking
              ? 'victoire'
              : 'défaite';
        return {
          key: `combat-${combat.id}`,
          at: combat.at,
          label: `${attacking ? 'Attaque contre' : 'Défense contre'} ${other}`,
          detail: `${outcome} · ${formatAge(view.world.nowMs - combat.at)}`,
        };
      });
    return [...missions, ...combats].sort((left, right) => right.at - left.at).slice(0, 3);
  }, [view, player]);

  const pendingEvent = view.world.worldEvents.find((e) => e.resolvedAtMs === null);

  return (
    <div>
      <ScreenHead
        hero="common"
        title="Tableau de bord"
        subtitle={
          <>
            {view.world.empires[player]?.name} · jour {Math.floor(view.world.nowMs / 86_400_000)} ·{' '}
            {formatGameDate(view.world.nowMs)}
          </>
        }
        actions={
          <button
            type="button"
            className="btn btn--ghost"
            onClick={() => {
              session.markSeen();
            }}
          >
            Tout marquer comme lu
          </button>
        }
      />

      <div className="stats-row dash-recap" aria-label="Recapitulatif de l’empire">
        <Stat label="Planètes" value={planets.length} />
        <Stat
          label="Emplacements de flotte"
          value={`${previews.activeFleets}/${previews.fleetSlots}`}
          sub={<GlossaryTerm id="slot">en vol ou stationnées</GlossaryTerm>}
        />
        <Stat
          label="Puissance"
          value={formatResource(view.world.empires[player]?.lastPower ?? 0)}
          sub={<GlossaryTerm id="power">estimation militaire</GlossaryTerm>}
        />
      </div>

      <div className="dash-bands">
        <section
          className="dash-band dash-band--todo"
          aria-label="À faire maintenant"
          data-tour="today-objective"
        >
          <h2>À faire maintenant</h2>
          {todoRows.map((row) => (
            <div className="dash-band__row" key={row.key}>
              <div className="dash-band__text">
                <strong>{row.title}</strong>
                <span>{row.text}</span>
              </div>
              <button type="button" className="btn btn--primary small" onClick={row.onClick}>
                {row.action}
              </button>
            </div>
          ))}
          <Ritual parts={['orders']} dense />
          <Ritual parts={['event']} dense />
          {pendingEvent !== undefined && !tutorialGuiding ? (
            <WorldEventCard
              event={pendingEvent}
              nowMs={view.world.nowMs}
              llmText={view.llm?.worldEvents?.find((m) => m.eventId === pendingEvent.id) ?? null}
              readOnly={view.readOnly}
              available={capitalPlanet(view.world, player).resources}
              navigate={navigate}
              onResolve={async (optionId) => {
                const ok = await runCommand(
                  session,
                  { type: 'resolveWorldEvent', eventId: pendingEvent.id, optionId },
                  notify,
                );
                if (ok) {
                  const llm = view.llm?.worldEvents?.find((m) => m.eventId === pendingEvent.id);
                  const label =
                    (llm?.source === 'llm' ? llm.optionLabels[optionId] : undefined) ||
                    (pendingEvent.template.optionLabels[optionId] ?? optionId);
                  notify(`Choix appliqué : ${label}`, 'success');
                }
                return ok;
              }}
            />
          ) : null}
          {/* Colis envoyés par l'administration (phase 5) : rien sans cadeau non réclamé. */}
          <Ritual parts={['adminGift']} dense />
        </section>

        {/* Sur grand écran, le Centre de contrôle affiche déjà ces files en
            détail : cette bande ne sert qu'aux petits écrans (DASH-06). */}
        <section className="dash-band dash-band--queues" aria-label="En cours">
          <h2>En cours</h2>
          {queueRows.length === 0 ? (
            <p className="dash-band__empty">Aucun chantier en cours</p>
          ) : (
            queueRows.map((row) => (
              <div className="dash-band__row" key={row.key}>
                <div className="dash-band__text">
                  <strong>{row.title}</strong>
                  <span>{row.text}</span>
                </div>
                <button type="button" className="btn btn--ghost small" onClick={row.onClick}>
                  {row.action}
                </button>
              </div>
            ))
          )}
        </section>

        <section className="dash-band dash-band--reports" aria-label="Derniers rapports">
          <h2>Derniers rapports</h2>
          {recentReports.length === 0 ? (
            <p className="dash-band__empty">Aucun rapport récent.</p>
          ) : (
            recentReports.map((report) => (
              <div className="dash-band__row" key={report.key}>
                <div className="dash-band__text">
                  <strong>{report.label}</strong>
                  <span title={formatGameDate(report.at)}>{report.detail}</span>
                </div>
              </div>
            ))
          )}
          <div className="dash-band__footer">
            <button type="button" className="btn btn--ghost small" onClick={() => navigate('reports')}>
              Tous les rapports
            </button>
          </div>
        </section>
      </div>

      <div className="dash-compact">
        <Ritual parts={['return', 'decree', 'sector', 'collection']} dense />
      </div>

      <LlmFeed
        kind="news"
        title="Actualités du monde"
        subtitle="Le récit du monde, renouvelé à chaque jour de jeu."
        emptyTitle="Pas encore d’actualités générées"
        emptyText="Les titres apparaissent au fil des jours de jeu."
        className="dash-bento__news"
      />
    </div>
  );
}
