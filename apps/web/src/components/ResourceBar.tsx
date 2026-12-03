import { useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { formatExactResource, formatParisClock, formatRate, formatResource, plural } from '../format.ts';
import { useGame } from '../gameContext.ts';
import { computePlanetEconomy, llmTokenRatePerHour, tokenCapMilli } from '@ogame/sim';
import { catalog } from '@ogame/data';
import { Icon, type IconName } from './icons.tsx';
import { ProgressBar } from './ui.tsx';
import { GlossaryTerm } from './Glossary.tsx';
import { formatLiveResource, useLiveResource } from '../liveResources.ts';
import { Illustration } from './Illustration.tsx';
import {
  buildingIllustration,
  researchIllustration,
  unitIllustration,
} from '../illustration.ts';
import { buildTechGraph, goalProgress, type TechActionRoute, type TechNode } from '../techTree.ts';
import { savePinnedGoal, usePinnedGoal } from '../pinnedGoal.ts';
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

export function ResourceBar({
  onOpenSettings,
  navigate,
}: {
  onOpenSettings: () => void;
  navigate?: (route: Route) => void;
}): JSX.Element {
  const { view, previews } = useGame();
  const [clock, setClock] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date()), 15_000);
    return () => window.clearInterval(timer);
  }, []);
  const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
  const empire = view.world.empires[view.playerEmpireId];
  if (planet === undefined || empire === undefined) return <header className="topbar" />;
  const economy = computePlanetEconomy(catalog, planet, empire.research);
  const energyRatio = previews.energy.ratio;
  const capital = view.world.planets
    .filter((item) => item.ownerId === view.playerEmpireId && !item.isMoon)
    .sort((a, b) => a.id - b.id)[0];
  const tokensCap = tokenCapMilli(empire.research.aiInference);
  let tokensRate = 0;
  if (capital !== undefined && capital.buildings.llmCore > 0) {
    const capitalEconomy = computePlanetEconomy(catalog, capital, empire.research);
    tokensRate = llmTokenRatePerHour(capital.buildings.llmCore) * 1_000;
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
  const alertCount =
    (energyRatio < 1 ? 1 : 0) +
    (previews.fill.metal >= 1 || previews.fill.crystal >= 1 || previews.fill.deuterium >= 1
      ? 1
      : 0);
  return (
    <header className="topbar">
      <div className="res-group">
        {resources.map((resource) => (
          <ResourceCell key={resource.id} resource={resource} />
        ))}
        <TokenCell value={empire.tokens} rate={tokensRate} cap={tokensCap} />
        <div
          className={`res res--cell res--energy ${energyRatio < 1 ? 'res--warn' : ''}`}
          title={`Énergie : ${economy.energyProduced} produite / ${economy.energyConsumed} consommée`}
        >
          <span className="res__icon">
            <Icon name="energy" />
          </span>
          <div className="res__body">
            <div className="res__line">
              <b>
                {economy.energyProduced}/{economy.energyConsumed}
              </b>
              <small>
                <GlossaryTerm id="energy">énergie</GlossaryTerm>
              </small>
            </div>
            <ProgressBar
              value={energyRatio}
              tone={energyRatio < 0.99 ? 'amber' : 'green'}
              label="énergie"
            />
          </div>
        </div>
      </div>
      <div className="topbar__planet">
        <PlanetSelector />
      </div>
      <div className="topbar__right">
        <PinnedGoalWidget navigate={navigate} />
        {view.timeScale !== 1 ? <span className="badge">×{view.timeScale}</span> : null}
        <time className="game-clock" dateTime={clock.toISOString()} title="Heure de Paris">
          J{Math.floor(view.world.nowMs / 86_400_000)} · {formatParisClock(clock)}
        </time>
        {alertCount > 0 ? (
          <span className="alert-badge" title={plural(alertCount, 'alerte')}>
            <Icon name="alert" /> {alertCount}
          </span>
        ) : null}
        <button type="button" className="icon-btn" onClick={onOpenSettings} aria-label="Réglages">
          <Icon name="settings" />
        </button>
      </div>
    </header>
  );
}

export function PlanetSelector(): JSX.Element {
  const { view, session } = useGame();
  const planets = view.world.planets.filter((planet) => planet.ownerId === view.playerEmpireId);
  return (
    <label className="planet-selector">
      <span className="sr-only">Planète sélectionnée</span>
      <select
        value={view.selectedPlanetId}
        onChange={(event) => {
          void session.command({ type: 'selectPlanet', planetId: Number(event.target.value) });
        }}
      >
        {planets.map((planet) => (
          <option key={planet.id} value={planet.id}>
            {planet.name} · {planet.coord.galaxy}:{planet.coord.system}:{planet.coord.position}
            {planet.isMoon ? ' (lune)' : ''}
          </option>
        ))}
      </select>
    </label>
  );
}
