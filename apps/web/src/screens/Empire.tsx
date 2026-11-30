import type { JSX } from 'react';
import { catalog } from '@ogame/data';
import { computePlanetEconomy, totalFields } from '@ogame/sim';
import { useGame } from '../gameContext.ts';
import { runCommand } from '../actions.ts';
import { useToast } from '../components/Toast.tsx';
import { formatResource } from '../format.ts';
import { personalityLabel } from '../labels.ts';
import { Panel } from '../components/ui.tsx';
import { Illustration } from '../components/Illustration.tsx';
import { screenIllustration } from '../illustration.ts';

export function Empire(): JSX.Element {
  const { view, session } = useGame();
  const { notify } = useToast();
  const empire = view.world.empires[view.playerEmpireId];
  const planets = view.world.planets.filter((planet) => planet.ownerId === view.playerEmpireId);
  const research = empire?.research;
  if (research === undefined) return <p className="muted">Empire absent.</p>;
  return (
    <div>
      <Illustration src={screenIllustration('empire')} alt="Emblème de votre empire" size="banner" className="screen-banner" />
      <div className="screen-head">
        <div>
          <h1>Empire</h1>
          <p>
            {empire?.name} · {personalityLabel(empire?.personality ?? '')} · {planets.length} planète(s)
          </p>
        </div>
      </div>
      <Panel title="Planètes" subtitle="Cliquez une ligne pour la sélectionner. La capitale est le laboratoire de recherche.">
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">Planète</th>
              <th scope="col">Coordonnée</th>
              <th scope="col" className="num">Champs</th>
              <th scope="col" className="num">Temp.</th>
              <th scope="col" className="num">Énergie</th>
              <th scope="col" className="num">Métal</th>
              <th scope="col" className="num">Cristal</th>
              <th scope="col" className="num">Deut.</th>
              <th scope="col" className="num">Vaisseaux</th>
              <th scope="col">File</th>
            </tr>
          </thead>
          <tbody>
            {planets.map((planet) => {
              const economy = computePlanetEconomy(catalog, planet, research);
              const storage = planet.resources;
              const used = Object.values(planet.buildings).reduce((a, b) => a + b, 0);
              const ships = Object.values(planet.ships).reduce((a, b) => a + b, 0);
              return (
                <tr key={planet.id}>
                  <td>
                    <button
                      type="button"
                      className="linklike"
                      onClick={() => {
                        void runCommand(
                          session,
                          { type: 'selectPlanet', planetId: planet.id },
                          notify,
                        );
                      }}
                    >
                      {planet.name}
                    </button>
                    {planet.id === view.selectedPlanetId ? ' ◂' : ''}
                  </td>
                  <td className="mono">
                    {planet.coord.galaxy}:{planet.coord.system}:{planet.coord.position}
                  </td>
                  <td className="num">
                    {used}/{totalFields(planet)}
                  </td>
                  <td className="num">{planet.maxTemp} °C</td>
                  <td className={`num ${economy.energyProduced < economy.energyConsumed ? 'warn' : ''}`}>
                    {economy.energyProduced}/{economy.energyConsumed}
                  </td>
                  <td className="num">{formatResource(storage.metal)}</td>
                  <td className="num">{formatResource(storage.crystal)}</td>
                  <td className="num">{formatResource(storage.deuterium)}</td>
                  <td className="num">{ships}</td>
                  <td>{planet.buildingQueue.length}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Panel>
    </div>
  );
}
