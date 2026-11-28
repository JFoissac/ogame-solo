import type { JSX } from 'react';
import { distance } from '@ogame/sim';
import { useGame } from '../gameContext.ts';
import { Panel } from '../components/ui.tsx';
import { formatGameDate, formatResource } from '../format.ts';
import { relationLabel } from '../labels.ts';

export function Diplomacy(): JSX.Element {
  const { view } = useGame();
  const player = view.world.empires[view.playerEmpireId];
  if (player === undefined) return <p className="muted">Empire absent.</p>;
  const capitals = view.world.planets.filter((planet) => planet.ownerId === player.id);
  const capital = capitals[0];

  return (
    <div>
      <div className="screen-head">
        <div>
          <h1>Diplomatie</h1>
          <p>Relations de {player.name}. Lecture seule : les actions joueur arrivent en phase diplomatie.</p>
        </div>
      </div>
      <Panel title="Relations" subtitle="Les IA décident ; le joueur ne peut pas encore déclarer la guerre ni proposer la paix.">
        <table className="data-table">
          <thead>
            <tr>
              <th>Empire</th>
              <th>Relation</th>
              <th className="num">Score</th>
              <th className="num">Rancune</th>
              <th className="num">Puissance</th>
              <th className="num">Distance</th>
              <th>Dernière évolution</th>
            </tr>
          </thead>
          <tbody>
            {view.world.empires
              .filter((empire) => empire.id !== player.id)
              .map((empire) => {
                const relation = player.relations[String(empire.id)];
                const theirCapital = view.world.planets.find((planet) => planet.ownerId === empire.id);
                const dist =
                  capital !== undefined && theirCapital !== undefined
                    ? distance(capital.coord, theirCapital.coord)
                    : null;
                return (
                  <tr key={empire.id}>
                    <td>{empire.name}</td>
                    <td
                      className={
                        relation?.state === 'war' || relation?.state === 'hostile' ? 'bad' : ''
                      }
                    >
                      {relationLabel(relation?.state)}
                    </td>
                    <td className="num">{relation?.score ?? 0}</td>
                    <td className="num">{relation?.grudge ?? 0}</td>
                    <td className="num">{formatResource(empire.lastPower)}</td>
                    <td className="num">{dist ?? '—'}</td>
                    <td className="small muted">
                      {relation === undefined ? '—' : formatGameDate(relation.lastChangeAt)}
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      </Panel>
    </div>
  );
}
