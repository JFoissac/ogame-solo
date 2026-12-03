import { useEffect, useRef, useState, type JSX } from 'react';
import { formatExactResource, formatParisClock, formatRate, formatResource, plural } from '../format.ts';
import { useGame } from '../gameContext.ts';
import { computePlanetEconomy, llmTokenRatePerHour, tokenCapMilli } from '@ogame/sim';
import { catalog } from '@ogame/data';
import { Icon, type IconName } from './icons.tsx';
import { ProgressBar } from './ui.tsx';
import { GlossaryTerm } from './Glossary.tsx';
import { formatLiveResource, useLiveResource } from '../liveResources.ts';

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

export function ResourceBar({
  onOpenSettings,
}: {
  onOpenSettings: () => void;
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
