import { useEffect, useRef, useState, type JSX } from 'react';
import { formatGameDate, formatRate, formatResource } from '../format.ts';
import { useGame } from '../gameContext.ts';
import { computePlanetEconomy } from '@ogame/sim';
import { catalog } from '@ogame/data';
import { Icon, type IconName } from './icons.tsx';
import { ProgressBar } from './ui.tsx';
import { GlossaryTerm } from './Glossary.tsx';

type ResourceTone = 'cyan' | 'amber' | 'red' | 'green';

interface ResourceView {
  id: 'metal' | 'crystal' | 'deuterium';
  label: string;
  icon: IconName;
  value: number;
  rate: number;
  fill: number;
  capacity: number;
}

function useAnimatedNumber(target: number, duration = 350): number {
  const [display, setDisplay] = useState(target);
  const current = useRef(target);

  useEffect(() => {
    const from = current.current;
    const to = target;
    if (from === to) return;
    const start = performance.now();
    let timer = 0;
    const tick = (): void => {
      const t = Math.min(1, (performance.now() - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const next = Math.round(from + (to - from) * eased);
      current.current = next;
      setDisplay(next);
      if (t < 1) timer = window.setTimeout(tick, 16);
    };
    timer = window.setTimeout(tick, 16);
    return () => window.clearTimeout(timer);
  }, [target, duration]);

  return display;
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
  const display = useAnimatedNumber(resource.value);
  const delta = useSpendDelta(resource.value);
  const percent = Math.round(resource.fill * 100);
  return (
    <div
      className={`res res--cell ${resource.fill >= 1 ? 'res--warn' : ''}`}
      title={`${resource.label} : ${formatResource(resource.value)} / ${formatResource(resource.capacity)} (${percent} %)`}
    >
      <span className="res__icon">
        <Icon name={resource.icon} />
      </span>
      <div className="res__body">
        <div className="res__line">
          <b data-resource={resource.id} data-value={resource.value}>
            {formatResource(display)}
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

export function ResourceBar({
  onOpenSettings,
}: {
  onOpenSettings: () => void;
}): JSX.Element {
  const { view, previews } = useGame();
  const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
  const empire = view.world.empires[view.playerEmpireId];
  if (planet === undefined || empire === undefined) return <header className="topbar" />;
  const economy = computePlanetEconomy(catalog, planet, empire.research);
  const energyRatio = previews.energy.ratio;
  const resources: ResourceView[] = [
    {
      id: 'metal',
      label: 'Métal',
      icon: 'metal',
      value: planet.resources.metal,
      rate: economy.ratesMilli.metal,
      fill: previews.fill.metal,
      capacity: previews.storage.metal,
    },
    {
      id: 'crystal',
      label: 'Cristal',
      icon: 'crystal',
      value: planet.resources.crystal,
      rate: economy.ratesMilli.crystal,
      fill: previews.fill.crystal,
      capacity: previews.storage.crystal,
    },
    {
      id: 'deuterium',
      label: 'Deutérium',
      icon: 'deuterium',
      value: planet.resources.deuterium,
      rate: economy.ratesMilli.deuterium,
      fill: previews.fill.deuterium,
      capacity: previews.storage.deuterium,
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
      <div className="topbar__right">
        {view.timeScale !== 1 ? <span className="badge">×{view.timeScale}</span> : null}
        <time className="game-clock" dateTime={new Date(view.world.nowMs).toISOString()}>
          {formatGameDate(view.world.nowMs)}
        </time>
        {alertCount > 0 ? (
          <span className="alert-badge" title={`${alertCount} alerte(s)`}>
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
