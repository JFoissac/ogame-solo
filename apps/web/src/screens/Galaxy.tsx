import { lazy, Suspense, useEffect, useMemo, useState, type JSX } from 'react';
import { useGame } from '../gameContext.ts';
import {
  playerObservationForPlanet,
  sumDefenses,
  sumShips,
  totalResourceValue,
} from '@ogame/sim';
import { EmptyState, Panel } from '../components/ui.tsx';
import type { Route } from '../components/Shell.tsx';
import { formatAge, formatResource, plural } from '../format.ts';
import { relationLabel } from '../labels.ts';
import { GlossaryTerm } from '../components/Glossary.tsx';

import {
  worldViewToGalaxySnapshot,
  worldViewToSystemSnapshot,
} from '../render/simTo3DAdapter.ts';
import { heatmapCaption, maxPublicPower } from '../render/contracts.ts';
import type { PickEvent, Planet3DNode, StarSystemNode } from '../render/contracts.ts';

const Viewport3D = lazy(() =>
  import('../components/Viewport3D.tsx').then((module) => ({ default: module.Viewport3D })),
);

type Filter = 'all' | 'mine' | 'free';
type ViewMode = '3d' | '2d';

export function Galaxy({ navigate }: { navigate: (route: Route) => void }): JSX.Element {
  const { view } = useGame();
  const [viewMode, setViewMode] = useState<ViewMode>(() =>
    typeof window !== 'undefined' && window.innerWidth < 640 ? '2d' : '3d',
  );
  const [sceneDepth, setSceneDepth] = useState<'galaxy' | 'system'>('galaxy');
  const [activeSystem, setActiveSystem] = useState<number>(1);
  const [pickedSystem, setPickedSystem] = useState<StarSystemNode | null>(null);
  const [pickedPlanet, setPickedPlanet] = useState<Planet3DNode | null>(null);
  const [heatmap, setHeatmap] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const player = view.playerEmpireId;
  const galaxySnapshot = useMemo(() => worldViewToGalaxySnapshot(view), [view]);
  const systemSnapshot = useMemo(
    () => worldViewToSystemSnapshot(view, activeSystem),
    [view, activeSystem],
  );
  const maxPower = useMemo(() => maxPublicPower(galaxySnapshot), [galaxySnapshot]);
  const handlePick3D = (event: PickEvent): void => {
    if (event.kind === 'system') {
      setPickedSystem(event.node);
      setPickedPlanet(null);
      setActiveSystem(event.systemIndex);
    } else if (event.kind === 'planet') {
      setPickedPlanet(event.node);
    }
  };
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('hs:overlay', { detail: viewMode !== '2d' }));
    return () => {
      window.dispatchEvent(new CustomEvent('hs:overlay', { detail: false }));
    };
  }, [viewMode]);
  const inhabited = view.world.planets;
  const systems = Array.from({ length: 250 }, (_, index) => index + 1);

  const rows = useMemo(() => {
    const base = inhabited.filter((planet) => {
      if (filter === 'mine' && planet.ownerId !== player) return false;
      if (filter === 'free') return false;
      const label = `${planet.coord.galaxy}:${planet.coord.system}:${planet.coord.position}`;
      return query === '' || label.includes(query);
    });
    if (filter === 'free') {
      return systems
        .flatMap((system) =>
          Array.from({ length: 9 }, (_, index) => ({ system, position: index + 4 })),
        )
        .filter((coord) => {
          const occupied = inhabited.some(
            (planet) =>
              planet.coord.galaxy === 1 &&
              planet.coord.system === coord.system &&
              planet.coord.position === coord.position,
          );
          return !occupied;
        })
        .slice(0, 300)
        .map((coord) => ({ coord: { galaxy: 1, ...coord }, planet: undefined }));
    }
    return base.map((planet) => ({ coord: planet.coord, planet }));
  }, [filter, query, player, inhabited, systems]);

  return (
    <div>
      <div className="screen-head">
        <div>
          <h1>Galaxie</h1>
          <p>
            Galaxie 1 · {inhabited.length} planètes habitées ·{' '}
            <GlossaryTerm id="fog">brouillard</GlossaryTerm> : une planète étrangère ne montre
            que ce qu’une sonde a réellement observé.
          </p>
        </div>
      </div>
      <div className="galaxy-view-toggle chips" role="group" aria-label="Mode d’affichage de la galaxie">
        <button
          type="button"
          className={`btn ${viewMode === '3d' ? 'btn--primary' : ''}`}
          onClick={() => setViewMode('3d')}
          aria-pressed={viewMode === '3d'}
        >
          Carte 3D
        </button>
        <button
          type="button"
          className={`btn ${viewMode === '2d' ? 'btn--primary' : ''}`}
          onClick={() => setViewMode('2d')}
          aria-pressed={viewMode === '2d'}
        >
          Liste 2D
        </button>
      </div>

      {viewMode === '3d' ? (
        <div data-map-mode="3d" style={{ display: 'grid', gap: 12 }}>
          <div className="chips" style={{ alignItems: 'center', justifyContent: 'space-between' }}>
            <div className="chips">
              <button
                type="button"
                className={`btn ${sceneDepth === 'galaxy' ? 'btn--primary' : ''}`}
                onClick={() => {
                  setSceneDepth('galaxy');
                  setPickedPlanet(null);
                }}
              >
                Voie Lactée (250 systèmes)
              </button>
              <button
                type="button"
                className={`btn ${sceneDepth === 'system' ? 'btn--primary' : ''}`}
                onClick={() => setSceneDepth('system')}
              >
                Système 1:{activeSystem}
              </button>
              <label className="chip-toggle">
                <input
                  type="checkbox"
                  checked={heatmap}
                  disabled={sceneDepth !== 'galaxy'}
                  onChange={(event) => setHeatmap(event.target.checked)}
                />
                Heatmap
              </label>
            </div>
            {pickedSystem && sceneDepth === 'galaxy' ? (
              <div className="chips">
                <span className="small muted">
                  Système 1:{pickedSystem.systemIndex}
                  {pickedSystem.ownerName ? ` · ${pickedSystem.ownerName}` : ' · Inhabité'}
                </span>
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => setSceneDepth('system')}
                >
                  Explorer en 3D →
                </button>
              </div>
            ) : null}
            {pickedPlanet && sceneDepth === 'system' ? (
              <div className="chips">
                <span className="small muted">
                  {pickedPlanet.name} (1:{activeSystem}:{pickedPlanet.position})
                  {pickedPlanet.ownerName ? ` · ${pickedPlanet.ownerName}` : ''}
                </span>
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => {
                    const numericId = Number(pickedPlanet.planetId.replace('planet:', ''));
                    if (Number.isInteger(numericId) && numericId > 0) {
                      window.location.hash = `#/fleet?target=${numericId}`;
                      navigate('fleet');
                    }
                  }}
                >
                  Cibler en Flotte →
                </button>
              </div>
            ) : null}
          </div>
          {heatmap && sceneDepth === 'galaxy' ? (
            <p className="small muted" data-testid="heatmap-caption">
              {heatmapCaption(maxPower)}{' '}
              <span aria-hidden="true">
                <span style={{ color: '#5ad1ff' }}>■</span> faible
                <span style={{ color: '#ffb547' }}> ■</span> moyenne
                <span style={{ color: '#ff5d6c' }}> ■</span> forte
              </span>
            </p>
          ) : null}
          <div style={{ height: '62vh', minHeight: 480 }}>
            <Suspense fallback={<p className="muted small">Chargement de la carte 3D…</p>}>
              <Viewport3D
                mode={sceneDepth}
                galaxySnapshot={galaxySnapshot}
                systemSnapshot={systemSnapshot}
                heatmap={heatmap}
                onPick={handlePick3D}
                onFallback2D={() => setViewMode('2d')}
              />
            </Suspense>
          </div>
        </div>
      ) : (
        <div data-map-mode="2d">
      <Panel title="Systèmes 1 à 250" subtitle="Cliquez un système pour filtrer ses coordonnées. La galaxie 1 est la seule simulée.">
        <div className="system-grid">
          {systems.map((system) => {
            const count = inhabited.filter((planet) => planet.coord.system === system).length;
            return (
              <button
                key={system}
                type="button"
                className={`system-cell ${count > 0 ? 'system-cell--inhabited' : ''}`}
                onClick={() => {
                  setFilter('all');
                  setQuery(`1:${system}:`);
                }}
              >
                <span className="sr-only">
                  Système {system}, {count} planète{count > 1 ? 's' : ''} habitée
                  {count > 1 ? 's' : ''}
                </span>
                <span>{system}</span>
                <small>{count}</small>
              </button>
            );
          })}
        </div>
      </Panel>
      <Panel
        title="Systèmes habités"
        subtitle={<><GlossaryTerm id="intel">Renseignements</GlossaryTerm> : les défenses et flottes exactes demandent une sonde et un rapport daté.</>}
      >
        <div className="form-row">
          <label htmlFor="galaxy-filter">Filtre</label>
          <select
            id="galaxy-filter"
            value={filter}
            onChange={(event) => setFilter(event.target.value as Filter)}
          >
            <option value="all">Tout</option>
            <option value="mine">Mes planètes</option>
            <option value="free">Positions libres proches</option>
          </select>
        </div>
        <div className="form-row">
          <label htmlFor="galaxy-search">Recherche coordonnée (ex. 1:45)</label>
          <input
            id="galaxy-search"
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        {rows.length === 0 ? (
          <EmptyState
            title="Aucun résultat"
            icon="galaxy"
            action={
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => {
                  setFilter('all');
                  setQuery('');
                }}
              >
                Réinitialiser les filtres
              </button>
            }
          >
            Modifiez le filtre ou la recherche.
          </EmptyState>
        ) : (
          <table className="data-table galaxy-table">
            <thead>
              <tr>
                <th scope="col">Coordonnée</th>
                <th scope="col">Propriétaire</th>
                <th scope="col">Relation</th>
                <th scope="col" className="num">Temp.</th>
                <th scope="col" className="num">Puissance</th>
                <th scope="col">Renseignements</th>
                <th scope="col" className="num">Colonisée</th>
                <th scope="col">Action</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ coord, planet }) => {
                const owner = planet === undefined ? undefined : view.world.empires[planet.ownerId];
                const relation =
                  owner === undefined
                    ? undefined
                    : view.world.empires[player]?.relations[String(owner.id)];
                return (
                  <tr key={`${coord.system}-${coord.position}-${planet?.id ?? 'free'}`}>
                    <td className="mono" data-label="Coordonnée">
                      {coord.galaxy}:{coord.system}:{coord.position}
                      {planet?.isMoon === true ? ' (lune)' : ''}
                    </td>
                    <td data-label="Propriétaire">{owner?.name ?? 'libre'}</td>
                    <td data-label="Relation">{relationLabel(relation?.state)}</td>
                    <td className="num" data-label="Temp.">
                      {planet === undefined ? '—' : `${planet.maxTemp} °C`}
                    </td>
                    <td className="num" data-label="Puissance">
                      {planet === undefined || owner === undefined
                        ? '—'
                        : formatResource(owner.lastPower)}
                    </td>
                    <td data-label="Renseignements">
                      {planet === undefined ? (
                        '—'
                      ) : planet.ownerId === player ? (
                        <span className="small muted">Vision directe</span>
                      ) : (
                        (() => {
                          const observation = playerObservationForPlanet(
                            view.world,
                            player,
                            planet.id,
                          );
                          if (observation === null) {
                            return <span className="muted small">Jamais observée</span>;
                          }
                          const { detail, ageMs } = observation;
                          return (
                            <span className="small">
                              {plural(sumShips(detail.ships), 'vaisseau', 'vaisseaux')} ·{' '}
                              {plural(sumDefenses(detail.defenses), 'défense', 'défenses')} ·{' '}
                              {formatResource(totalResourceValue(detail.resources))} ressources ·{' '}
                              {formatAge(ageMs)}
                            </span>
                          );
                        })()
                      )}
                    </td>
                    <td className="num" data-label="Colonisée">
                      {planet === undefined
                        ? '—'
                        : planet.colonizedAt > 0
                          ? `J${Math.floor(planet.colonizedAt / 86_400_000)}`
                          : 'départ'}
                    </td>
                    <td data-label="Action">
                      {planet !== undefined && planet.ownerId !== player ? (
                        <button
                          type="button"
                          className="btn btn--ghost"
                          onClick={() => {
                            window.location.hash = `#/fleet?target=${planet.id}`;
                            navigate('fleet');
                          }}
                        >
                          Cibler
                        </button>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Panel>
        </div>
      )}
    </div>
  );
}
