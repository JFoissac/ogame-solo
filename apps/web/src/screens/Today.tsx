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
import { PlanetaryCore } from '../components/PlanetaryCore.tsx';
import { emitFloatingPop } from '../components/FloatingNumbers.tsx';
import { soundEngine } from '../audio/SoundEngine.ts';
import { recommendedAction } from '../advisor.ts';
import { GlossaryTerm } from '../components/Glossary.tsx';
import { LlmFeed } from '../components/LlmFeed.tsx';
import { Ritual } from '../components/Ritual.tsx';
import { buildAlerts } from '../alerts.ts';
import { buildingName, researchName, unitName } from '../labels.ts';
import { energySubtitleCompact, energyTone } from '../energy.ts';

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

  const [launchTrigger, setLaunchTrigger] = useState(0);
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
        dateTitle: formatGameDate(report.at),
      }));
    const combats = view.world.combats
      .filter((combat) => combat.attackerId === player || combat.defenderId === player)
      .map((combat) => {
        const isAttacker = combat.attackerId === player;
        const otherId = isAttacker ? combat.defenderId : combat.attackerId;
        const otherName = view.world.empires[otherId]?.name ?? 'Inconnu';
        const won =
          (isAttacker && combat.winner === 'attacker') ||
          (!isAttacker && combat.winner === 'defender');
        const outcome =
          combat.winner === 'draw' ? 'Égalité' : won ? 'Victoire' : 'Défaite';
        return {
          key: `combat-${combat.id}`,
          at: combat.at,
          label: `${isAttacker ? 'Attaque' : 'Défense'} contre ${otherName} · ${outcome}`,
          detail: formatAge(view.world.nowMs - combat.at),
          dateTitle: formatGameDate(combat.at),
        };
      });
    return [...missions, ...combats].sort((left, right) => right.at - left.at).slice(0, 3);
  }, [view, player]);

  const pendingEvent = view.world.worldEvents.find((e) => e.resolvedAtMs === null);

  const tone = energyTone(previews.energy.consumed, previews.energy.produced);
  const statTone = tone === 'red' ? 'bad' : tone === 'amber' ? 'warn' : 'good';

  const totalProdMilli =
    previews.production.metal + previews.production.crystal + previews.production.deuterium;
  const satellitesCount = planet?.ships.solarSatellite ?? 0;
  const defensesCount = planet
    ? Object.values(planet.defenses).reduce((acc, n) => acc + n, 0)
    : 0;
  const shipsCount = planet
    ? Object.entries(planet.ships).reduce(
        (acc, [id, n]) => (id === 'solarSatellite' ? acc : acc + n),
        0,
      )
    : 0;
  const activeFleetsCount = view.world.fleets.filter(
    (fleet) => fleet.ownerId === player && fleet.status !== 'stationed',
  ).length;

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
            Marquer comme lu
          </button>
        }
      />

      <div className="hs-today-hero">
        {planet === undefined ? null : (
          <PlanetaryCore
            planetName={planet.name}
            coords={`${planet.coord.galaxy}:${planet.coord.system}:${planet.coord.position}`}
            headlineValue={`${formatResource(totalProdMilli)}/h`}
            headlineLabel="Production totale planète"
            satellitesCount={satellitesCount}
            defensesCount={defensesCount}
            shipsCount={shipsCount}
            activeFleetsCount={activeFleetsCount}
            launchTrigger={launchTrigger}
            onPlanetClick={(point) => {
              setLaunchTrigger((v) => v + 1);
              soundEngine().play('uiClick');
              emitFloatingPop({
                x: point?.x ?? (typeof window !== 'undefined' ? window.innerWidth / 2 : 300),
                y: point?.y ?? 220,
                text: 'Scan orbital',
                tone: 'cyan',
              });
            }}
          />
        )}

        <div className="hs-today-hero__side">
          <div className="stats-row dash-recap" aria-label="Recapitulatif de l’empire">
            <Stat label="Planètes" value={planets.length} sub={`${previews.availableFields} champs libres`} />
            <Stat
              label="Emplacements de flotte"
              value={`${previews.activeFleets}/${previews.fleetSlots}`}
              sub={<GlossaryTerm id="slot">en vol ou stationnées</GlossaryTerm>}
            />
            <Stat
              label="Énergie"
              value={`${previews.energy.consumed}/${previews.energy.produced}`}
              tone={statTone}
              sub={energySubtitleCompact(previews.energy.consumed, previews.energy.produced)}
            />
            <Stat
              label="Puissance"
              value={formatResource(view.world.empires[player]?.lastPower ?? 0)}
              sub={<GlossaryTerm id="power">estimation militaire</GlossaryTerm>}
            />
          </div>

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
          </section>
        </div>
      </div>

      <div className="hs-today-secondary">
        <div className="dash-bands">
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

          <section className="dash-band" aria-label="En attente">
            <h2>En attente</h2>
            {recentReports.length === 0 ? (
              <p className="dash-band__empty">Aucun rapport récent.</p>
            ) : (
              recentReports.map((report) => (
                <div className="dash-band__row" key={report.key}>
                  <div className="dash-band__text">
                    <strong>{report.label}</strong>
                    <span title={report.dateTitle}>{report.detail}</span>
                  </div>
                </div>
              ))
            )}
            <div className="dash-band__footer">
              <button type="button" className="btn btn--ghost small" onClick={() => navigate('reports')}>
                Tous les rapports
              </button>
            </div>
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
        </div>

        <div className="dash-compact">
          <Ritual parts={['return', 'decree', 'sector', 'collection']} dense />
        </div>
      </div>

      <LlmFeed
        kind="news"
        title="Actualités du monde"
        subtitle="Chronique quotidienne des événements galactiques."
        emptyTitle="Pas encore d’actualités générées"
        emptyText="Les titres apparaissent au fil des jours de jeu."
        className="dash-bento__news"
      />
    </div>
  );
}
