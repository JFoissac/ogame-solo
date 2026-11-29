import type { JSX } from 'react';
import { formatGameDate, formatRate, formatResource } from '../format.ts';
import { useGame } from '../gameContext.ts';
import { computePlanetEconomy } from '@ogame/sim';
import { catalog } from '@ogame/data';
import { Icon } from './icons.tsx';
import { ProgressBar } from './ui.tsx';
import { Illustration } from './Illustration.tsx';
import { GlossaryTerm } from './Glossary.tsx';
import { resourceIllustration } from '../illustration.ts';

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
  const alertCount =
    (energyRatio < 1 ? 1 : 0) +
    (previews.fill.metal > 0.98 || previews.fill.crystal > 0.98 || previews.fill.deuterium > 0.98 ? 1 : 0);
  return (
    <header className="topbar">
      <div className="res-group">
        <span className="res" title={`${formatResource(planet.resources.metal)} métal`}>
          <Illustration src={resourceIllustration('metal')} alt="Métal" size="icon" />
          <b data-resource="metal" data-value={planet.resources.metal}>{formatResource(planet.resources.metal)}</b>
          <small>{formatRate(economy.ratesMilli.metal)}</small>
        </span>
        <span className="res" title={`${formatResource(planet.resources.crystal)} cristal`}>
          <Illustration src={resourceIllustration('crystal')} alt="Cristal" size="icon" />
          <b data-resource="crystal" data-value={planet.resources.crystal}>{formatResource(planet.resources.crystal)}</b>
          <small>{formatRate(economy.ratesMilli.crystal)}</small>
        </span>
        <span className="res" title={`${formatResource(planet.resources.deuterium)} deutérium`}>
          <Illustration src={resourceIllustration('deuterium')} alt="Deutérium" size="icon" />
          <b data-resource="deuterium" data-value={planet.resources.deuterium}>{formatResource(planet.resources.deuterium)}</b>
          <small>{formatRate(economy.ratesMilli.deuterium)}</small>
        </span>
        <span className={`res res--energy ${energyRatio < 1 ? 'res--warn' : ''}`} title={`Énergie : ${economy.energyProduced} produite / ${economy.energyConsumed} consommée`}>
          <Illustration src={resourceIllustration('energy')} alt="" size="icon" />
          <b>
            {economy.energyProduced}/{economy.energyConsumed}
          </b>
          <small>
            <GlossaryTerm id="energy">énergie</GlossaryTerm>
          </small>
          <ProgressBar value={energyRatio} tone={energyRatio < 0.99 ? 'amber' : 'cyan'} label="énergie" />
        </span>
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
