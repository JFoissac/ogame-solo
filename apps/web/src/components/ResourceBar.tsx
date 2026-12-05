import { useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { formatExactResource, formatGameDate, formatRate, formatResource } from '../format.ts';
import { useGame } from '../gameContext.ts';
import {
  COLONIAL_REACTOR_ENERGY,
  computePlanetEconomy,
  fusionEnergyPerHour,
  llmTokenRatePerHour,
  mulPctFloor,
  retentionOf,
  satelliteEnergy,
  solarEnergyPerHour,
  tokenCapMilli,
  type Planet,
  type ResearchLevels,
} from '@ogame/sim';
import {
  energyCoverage,
  energySubtitle,
  energySubtitleCompact,
  energyTone,
  satellitesForDeficit,
} from '../energy.ts';
import { catalog } from '@ogame/data';
import { Icon, type IconName } from './icons.tsx';
import { ProgressBar } from './ui.tsx';
import { formatLiveResource, useLiveResource } from '../liveResources.ts';
import { Illustration } from './Illustration.tsx';
import {
  buildingIllustration,
  researchIllustration,
  unitIllustration,
} from '../illustration.ts';
import { buildTechGraph, goalProgress, type TechActionRoute, type TechNode } from '../techTree.ts';
import { savePinnedGoal, usePinnedGoal } from '../pinnedGoal.ts';
import { buildAlerts } from '../alerts.ts';
import { AlertBadge } from './AlertBadge.tsx';
import type { Route } from './Shell.tsx';

type ResourceTone = 'cyan' | 'amber' | 'red' | 'green';

interface ResourceView {
  id: 'metal' | 'crystal' | 'deuterium';
  label: string;
  icon: IconName;
  value: number;
  rate: number;
  fill: number;
  capacity: number;
  anchorMs: number;
}

function useSpendDelta(value: number): { id: number; value: number } | null {
  const previous = useRef(value);
  const [delta, setDelta] = useState<{ id: number; value: number } | null>(null);

  useEffect(() => {
    const before = previous.current;
    previous.current = value;
    if (value < before) setDelta({ id: Date.now(), value: value - before });
  }, [value]);

  useEffect(() => {
    if (delta === null) return;
    const timer = window.setTimeout(() => setDelta(null), 850);
    return () => window.clearTimeout(timer);
  }, [delta]);

  return delta;
}

function ResourceCell({ resource }: { resource: ResourceView }): JSX.Element {
  const display = useLiveResource({
    value: resource.value,
    ratePerHour: resource.rate,
    capacity: resource.capacity,
    anchorMs: resource.anchorMs,
  });
  const delta = useSpendDelta(resource.value);
  const percent = Math.round(resource.fill * 100);
  return (
    <div
      className={`res res--cell ${resource.fill >= 1 ? 'res--warn' : ''}`}
      title={`${resource.label} : ${formatExactResource(resource.value)} / ${formatExactResource(resource.capacity)} (${percent} %)`}
    >
      <span className="res__icon">
        <Icon name={resource.icon} />
      </span>
      <div className="res__body">
        <div className="res__line">
          <b
            data-resource={resource.id}
            data-value={resource.value}
            title={`${formatExactResource(resource.value)} / ${formatExactResource(resource.capacity)}`}
          >
            {formatLiveResource(display, resource.rate)}
          </b>
          <small>{formatRate(resource.rate)}</small>
        </div>
        <ProgressBar
          value={resource.fill}
          tone={storageTone(resource.fill)}
          label={`Stockage ${resource.label.toLowerCase()}`}
        />
      </div>
      {delta === null ? null : (
        <span className="res__delta" key={delta.id} aria-hidden="true">
          {formatResource(delta.value).replace('-', '−')}
        </span>
      )}
    </div>
  );
}

function storageTone(fill: number): ResourceTone {
  if (fill >= 0.999) return 'red';
  if (fill > 0.85) return 'amber';
  return 'cyan';
}

function TokenCell({
  value,
  rate,
  cap,
}: {
  value: number;
  rate: number;
  cap: number;
}): JSX.Element {
  const display = useLiveResource({
    value,
    ratePerHour: rate,
    capacity: cap,
    anchorMs: 0,
  });
  const fill = cap > 0 ? value / cap : 0;
  return (
    <div
      className="res res--cell res--tokens"
      title={`Tokens : ${formatExactResource(value)} / ${formatExactResource(cap)} (${formatRate(rate)} via LLM — 1 Token = 1 min de pré-commande)`}
    >
      <span className="res__icon res__icon--tokens">
        <Icon name="tokens" />
      </span>
      <div className="res__body">
        <div className="res__line">
          <b data-resource="tokens" data-value={value}>
            {formatLiveResource(display, rate)} / {formatExactResource(cap)}
          </b>
          <small>Tokens</small>
        </div>
        <ProgressBar value={fill} tone="cyan" label="Fenêtre de contexte des Tokens" />
      </div>
    </div>
  );
}

const ACTION_ROUTE_LABELS: Record<TechActionRoute, string> = {
  buildings: 'Bâtiments',
  research: 'Recherche',
  shipyard: 'Chantier',
  fleet: 'Flotte',
};

function goalArt(node: TechNode): string {
  if (node.kind === 'building') return buildingIllustration(node.id);
  if (node.kind === 'research') return researchIllustration(node.id);
  return unitIllustration(node.id);
}

function PinnedGoalWidget({
  navigate,
}: {
  navigate?: (route: Route) => void;
}): JSX.Element | null {
  const { view, session } = useGame();
  const scope = session.getTutorialScope?.() ?? session.getPlayerPseudo?.() ?? null;
  const seed = view.world.seed;
  const empireId = view.playerEmpireId;
  const pinnedKey = usePinnedGoal(scope, seed, empireId);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setOpen(false);
    };
    const onPointerDown = (event: PointerEvent): void => {
      if (rootRef.current !== null && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [open]);

  const progress = useMemo(() => {
    if (pinnedKey === null) return null;
    const graph = buildTechGraph(view.world, view.playerEmpireId, view.selectedPlanetId);
    return goalProgress(graph, pinnedKey);
  }, [pinnedKey, view.world, view.playerEmpireId, view.selectedPlanetId]);

  if (progress === null) return null;

  const { node, done, total, nextStep, nextRoute } = progress;
  const goTo = (hashRoute: Route, fullHash?: string): void => {
    setOpen(false);
    if (fullHash !== undefined && typeof window !== 'undefined') {
      window.location.hash = fullHash;
      return;
    }
    if (navigate !== undefined) {
      navigate(hashRoute);
    } else if (typeof window !== 'undefined') {
      window.location.hash = `#/${hashRoute}`;
    }
  };

  const statusText =
    node.state === 'owned' ? 'Acquis' : nextStep === null ? 'Prêt' : `${done}/${total}`;

  return (
    <div className="pinned-goal" ref={rootRef}>
      <button
        type="button"
        className="pinned-goal__trigger"
        aria-expanded={open}
        aria-haspopup="dialog"
        title={`Objectif épinglé : ${node.name} (${done}/${total})`}
        onClick={() => setOpen((value) => !value)}
      >
        <Illustration src={goalArt(node)} alt="" size="icon" className="pinned-goal__art" />
        <span className="pinned-goal__name">{node.name}</span>
        <span
          className={`pinned-goal__progress ${nextStep === null ? 'is-ready' : ''}`}
          aria-label={`Progression ${done} sur ${total}`}
        >
          {statusText}
        </span>
      </button>
      <button
        type="button"
        className="pinned-goal__unpin"
        aria-label="Désépingler l’objectif"
        title="Désépingler l’objectif"
        onClick={() => {
          setOpen(false);
          savePinnedGoal(scope, seed, empireId, null);
        }}
      >
        ×
      </button>
      {open ? (
        <div
          className="pinned-goal__popover"
          role="dialog"
          aria-label={`Objectif ${node.name}`}
        >
          <div className="pinned-goal__pop-head">
            <Illustration src={goalArt(node)} alt="" size="icon" className="pinned-goal__art" />
            <div className="pinned-goal__pop-title">
              <span className="pinned-goal__eyebrow">Objectif épinglé</span>
              <strong>{node.name}</strong>
            </div>
            <span className="pinned-goal__progress">{done}/{total}</span>
          </div>
          <ProgressBar
            value={total > 0 ? done / total : 0}
            tone={nextStep === null ? 'green' : 'cyan'}
            label={`Objectif ${node.name}`}
          />
          <p className="pinned-goal__step">
            {nextStep === null
              ? node.state === 'owned'
                ? 'Entité déjà acquise sur ce monde.'
                : 'Tous les prérequis sont remplis.'
              : `Prochaine étape : ${nextStep.name} (${nextStep.current}/${nextStep.required})`}
          </p>
          <div className="pinned-goal__actions">
            <button
              type="button"
              className="btn btn--primary small"
              onClick={() => goTo(nextRoute)}
            >
              Aller à {ACTION_ROUTE_LABELS[nextRoute]}
            </button>
            <button
              type="button"
              className="btn btn--ghost small"
              onClick={() => goTo('help', `#/help?tab=tree&node=${encodeURIComponent(node.key)}`)}
            >
              Voir dans l’arbre
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

const ENERGY_TONE: Record<'green' | 'amber' | 'red', 'green' | 'amber' | 'red'> = {
  green: 'green',
  amber: 'amber',
  red: 'red',
};

/**
 * Cellule énergie : consommée / produite, couverture plafonnée, repère 100 %,
 * et popover du détail par source avec le raccourci satellites (lot B, D122).
 */
function EnergyCell({
  planet,
  research,
  onSatellites,
}: {
  planet: Planet;
  research: ResearchLevels;
  onSatellites?: () => void;
}): JSX.Element {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const { world } = useGame().view;
  const economy = computePlanetEconomy(catalog, planet, research, undefined, world.tuning, world.adminEvents);
  const consumed = economy.energyConsumed;
  const produced = economy.energyProduced;
  const solar = solarEnergyPerHour(catalog, planet.buildings.solarPlant);
  const satellites = planet.ships.solarSatellite;
  const satellitePower = satellites * satelliteEnergy(planet.maxTemp);
  const fusion =
    planet.buildings.fusionReactor > 0 && planet.resources.deuterium > 0
      ? fusionEnergyPerHour(catalog, planet.buildings.fusionReactor, research.energyTechnology)
      : 0;
  const deficit = Math.max(0, consumed - produced);
  const needed = satellitesForDeficit(deficit, planet.maxTemp);
  const tone = energyTone(consumed, produced);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent): void => {
      if (wrapRef.current !== null && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className={`res res--cell res--energy res--energy-${tone}`} ref={wrapRef}>
      <button
        type="button"
        ref={buttonRef}
        className="energy-cell"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={`Énergie : ${consumed} consommée / ${produced} produite — ${energySubtitle(consumed, produced)}`}
        title={`Énergie : ${consumed} consommée / ${produced} produite — ${energySubtitle(consumed, produced)}`}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="res__icon">
          <Icon name="energy" />
        </span>
        <span className="res__body">
          <span className="res__line">
            <b>
              {consumed}/{produced}
            </b>
            <small>énergie</small>
          </span>
          <span className="energy-meter">
            <ProgressBar
              value={energyCoverage(consumed, produced)}
              tone={ENERGY_TONE[tone]}
              label="couverture énergétique"
            />
            <span className="energy-meter__mark" aria-hidden="true" />
          </span>
          <span className="energy-cell__sub">{energySubtitleCompact(consumed, produced)}</span>
        </span>
      </button>
      {open ? (
        <div className="energy-popover" role="dialog" aria-label="Détail de l'énergie">
          <h3>Énergie de {planet.name}</h3>
          <dl className="energy-sources">
            <div>
              <dt>Centrale solaire</dt>
              <dd>+{solar} E/h</dd>
            </div>
            <div>
              <dt>Satellites solaires ×{satellites}</dt>
              <dd>+{satellitePower} E/h</dd>
            </div>
            <div>
              <dt>Réacteur à fusion</dt>
              <dd>{fusion > 0 ? `+${fusion} E/h` : 'inactif'}</dd>
            </div>
            <div>
              <dt>Réacteur colonial</dt>
              <dd>+{COLONIAL_REACTOR_ENERGY} E/h</dd>
            </div>
            <div className="energy-sources__total">
              <dt>Production</dt>
              <dd>{produced} E/h</dd>
            </div>
            <div>
              <dt>Consommation</dt>
              <dd>−{consumed} E/h</dd>
            </div>
          </dl>
          <p className={deficit > 0 ? 'warn' : 'small muted'}>
            {deficit > 0
              ? `Déficit −${deficit} E/h · rendement ${Math.floor((produced * 100) / Math.max(1, consumed))} %`
              : `Marge +${produced - consumed} E/h`}
          </p>
          {deficit > 0 && onSatellites !== undefined ? (
            <button type="button" className="btn btn--primary" onClick={onSatellites}>
              Produire {needed} satellite{needed > 1 ? 's' : ''}
            </button>
          ) : null}
          <p className="small muted">
            À {planet.maxTemp} °C, un satellite solaire fournit{' '}
            {satelliteEnergy(planet.maxTemp)} E/h et n'occupe aucun champ.
          </p>
        </div>
      ) : null}
    </div>
  );
}

export function ResourceBar({
  onOpenSettings,
  navigate,
}: {
  onOpenSettings: () => void;
  navigate?: (route: Route, query?: string) => void;
}): JSX.Element {
  const { view, previews } = useGame();
  const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
  const empire = view.world.empires[view.playerEmpireId];
  if (planet === undefined || empire === undefined) return <header className="topbar" />;
  const { world } = view;
  const economy = computePlanetEconomy(catalog, planet, empire.research, undefined, world.tuning, world.adminEvents);
  const capital = view.world.planets
    .filter((item) => item.ownerId === view.playerEmpireId && !item.isMoon)
    .sort((a, b) => a.id - b.id)[0];
  const tokensCap = tokenCapMilli(empire.research.aiInference);
  let tokensRate = 0;
  if (capital !== undefined && capital.buildings.llmCore > 0) {
    const capitalEconomy = computePlanetEconomy(catalog, capital, empire.research, undefined, world.tuning, world.adminEvents);
    // Même ordre que `accrueTokens` : tuning puis rationnement énergétique.
    tokensRate = mulPctFloor(llmTokenRatePerHour(capital.buildings.llmCore) * 1_000, world.tuning.tokenProdPct);
    if (capitalEconomy.energyConsumed > capitalEconomy.energyProduced) {
      tokensRate = Math.floor(
        (tokensRate * capitalEconomy.energyProduced) / capitalEconomy.energyConsumed,
      );
    }
  }
  const resources: ResourceView[] = [
    {
      id: 'metal',
      label: 'Métal',
      icon: 'metal',
      value: planet.resources.metal,
      rate: economy.ratesMilli.metal,
      fill: previews.fill.metal,
      capacity: previews.storage.metal,
      anchorMs: view.world.nowMs,
    },
    {
      id: 'crystal',
      label: 'Cristal',
      icon: 'crystal',
      value: planet.resources.crystal,
      rate: economy.ratesMilli.crystal,
      fill: previews.fill.crystal,
      capacity: previews.storage.crystal,
      anchorMs: view.world.nowMs,
    },
    {
      id: 'deuterium',
      label: 'Deutérium',
      icon: 'deuterium',
      value: planet.resources.deuterium,
      rate: economy.ratesMilli.deuterium,
      fill: previews.fill.deuterium,
      capacity: previews.storage.deuterium,
      anchorMs: view.world.nowMs,
    },
  ];
  const alerts = buildAlerts(view, previews);
  const clockTitle = `Heure de jeu · ×${view.timeScale}`;
  return (
    <header className="topbar">
      <div className="res-group">
        {resources.map((resource) => (
          <ResourceCell key={resource.id} resource={resource} />
        ))}
        <TokenCell value={empire.tokens} rate={tokensRate} cap={tokensCap} />
        <div
          className="res res--cell res--boost"
          title="Cellules d'accélération — retirer 30 min sur un chantier ; offertes par le cadeau du jour et les ordres du jour"
        >
          <b className="res--boost__count">⚡ {retentionOf(view.world)?.items.boostCell ?? 0}</b>
        </div>
        <EnergyCell
          planet={planet}
          research={empire.research}
          onSatellites={
            navigate === undefined
              ? undefined
              : () => {
                  const needed = satellitesForDeficit(
                    Math.max(0, economy.energyConsumed - economy.energyProduced),
                    planet.maxTemp,
                  );
                  navigate('shipyard', `unit=solarSatellite&count=${Math.max(1, needed)}`);
                }
          }
        />
      </div>
      <div className="topbar__planet">
        <PlanetSelector navigate={navigate} />
      </div>
      <div className="topbar__right">
        <PinnedGoalWidget navigate={navigate} />
        {view.timeScale !== 1 ? <span className="badge">×{view.timeScale}</span> : null}
        <time
          className="game-clock"
          dateTime={new Date(view.world.nowMs).toISOString()}
          title={clockTitle}
        >
          {formatGameDate(view.world.nowMs)}
        </time>
        <AlertBadge alerts={alerts} navigate={navigate} />
        <button type="button" className="icon-btn" onClick={onOpenSettings} aria-label="Réglages">
          <Icon name="settings" />
        </button>
      </div>
    </header>
  );
}

export function PlanetSelector({
  navigate,
}: {
  navigate?: (route: Route, query?: string) => void;
} = {}): JSX.Element {
  const { view, session } = useGame();
  const planets = view.world.planets.filter((planet) => planet.ownerId === view.playerEmpireId);
  const systemKeys = Array.from(
    new Set(planets.map((planet) => `${planet.coord.galaxy}:${planet.coord.system}`)),
  );
  const canColonize = planets.some((planet) => planet.ships.colonyShip > 0);
  const optionLabel = (planet: (typeof planets)[number]): string =>
    `${planet.name} · ${planet.coord.galaxy}:${planet.coord.system}:${planet.coord.position}${
      planet.isMoon ? ' (lune)' : ''
    }`;

  return (
    <label className="planet-selector">
      <span className="sr-only">Planète sélectionnée</span>
      <select
        value={view.selectedPlanetId}
        onChange={(event) => {
          if (event.target.value === 'colonize') {
            if (typeof window !== 'undefined') {
              window.location.hash = '#/galaxy?filter=colonize';
            }
            navigate?.('galaxy', 'filter=colonize');
            return;
          }
          void session.command({ type: 'selectPlanet', planetId: Number(event.target.value) });
        }}
      >
        {systemKeys.map((key) => {
          const inSystem = planets.filter(
            (planet) => `${planet.coord.galaxy}:${planet.coord.system}` === key,
          );
          const systemPlanets = inSystem
            .filter((planet) => !planet.isMoon)
            .sort((left, right) => left.coord.position - right.coord.position || left.id - right.id);
          return (
            <optgroup key={key} label={`Système ${key}`}>
              {systemPlanets.flatMap((planet) => {
                const moons = inSystem
                  .filter(
                    (moon) =>
                      moon.isMoon && moon.coord.position === planet.coord.position,
                  )
                  .sort((left, right) => left.id - right.id);
                return [
                  <option key={planet.id} value={planet.id}>
                    {optionLabel(planet)}
                  </option>,
                  ...moons.map((moon) => (
                    <option key={moon.id} value={moon.id}>
                      {optionLabel(moon)}
                    </option>
                  )),
                ];
              })}
            </optgroup>
          );
        })}
        {canColonize ? (
          <optgroup label="Nouveau">
            <option value="colonize">Coloniser un système…</option>
          </optgroup>
        ) : null}
      </select>
    </label>
  );
}
