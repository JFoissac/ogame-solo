import { useState, type JSX } from 'react';
import { SHIP_IDS, type ShipId } from '@ogame/data';
import { useGame } from '../gameContext.ts';
import { runCommand } from '../actions.ts';
import { useToast } from '../components/Toast.tsx';
import { EmptyState, Panel, Stat } from '../components/ui.tsx';
import type { Route } from '../components/Shell.tsx';
import { formatDuration, formatResource } from '../format.ts';
import { unitName } from '../labels.ts';
import { Illustration } from '../components/Illustration.tsx';
import { GlossaryTerm } from '../components/Glossary.tsx';
import { screenIllustration } from '../illustration.ts';

type Mission = 'attack' | 'transport' | 'colonize';

function hashTarget(): number | null {
  const query = window.location.hash.split('?')[1] ?? '';
  const value = new URLSearchParams(query).get('target');
  if (value === null) return null;
  const id = Number(value);
  return Number.isInteger(id) ? id : null;
}

export function Fleet({ navigate }: { navigate: (route: Route) => void }): JSX.Element {
  const { view, previews, session } = useGame();
  const { notify } = useToast();
  const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
  const [mission, setMission] = useState<Mission>('attack');
  const [targetId, setTargetId] = useState<number | null>(hashTarget());
  const [coords, setCoords] = useState({ galaxy: 1, system: 1, position: 4 });
  const [ships, setShips] = useState<Partial<Record<string, number>>>({});
  const [speed, setSpeed] = useState(100);
  const [cargoUnits, setCargoUnits] = useState({ metal: 0, crystal: 0, deuterium: 0 });

  if (planet === undefined) return <EmptyState title="Planète absente" />;
  const empire = view.world.empires[view.playerEmpireId];
  if (empire === undefined) return <EmptyState title="Empire absent" />;

  const targets = view.world.planets.filter(
    (item) => item.id !== planet.id && (mission === 'transport' ? true : item.ownerId !== view.playerEmpireId),
  );
  const target = targetId === null ? undefined : view.world.planets.find((item) => item.id === targetId);
  const ownPlanets = view.world.planets.filter((item) => item.ownerId === view.playerEmpireId);

  const selectedShips: Partial<Record<ShipId, number>> = {};
  for (const id of SHIP_IDS) {
    const count = ships[id] ?? 0;
    if (count > 0) selectedShips[id] = count;
  }

  const cargo = {
    metal: Math.max(0, Math.floor(cargoUnits.metal)) * 1000,
    crystal: Math.max(0, Math.floor(cargoUnits.crystal)) * 1000,
    deuterium: Math.max(0, Math.floor(cargoUnits.deuterium)) * 1000,
  };

  const preview =
    Object.keys(selectedShips).length > 0
      ? session.previewFlight({
          originPlanetId: planet.id,
          target:
            mission === 'colonize'
              ? { planetId: null, coord: coords }
              : target === undefined
                ? { planetId: null, coord: { galaxy: 1, system: 1, position: 1 } }
                : { planetId: target.id, coord: target.coord },
          ships: selectedShips,
          mission,
          cargo: mission === 'transport' ? cargo : { metal: 0, crystal: 0, deuterium: 0 },
          speedPercent: speed,
        })
      : { error: 'Choisissez des vaisseaux' };

  const launch = async (): Promise<void> => {
    if (mission !== 'colonize' && target === undefined) {
      notify('Choisissez une planète cible.', 'error');
      return;
    }
    const ok = await runCommand(
      session,
      {
        type: 'launchFleet',
        planetId: planet.id,
        mission,
        target:
          mission === 'colonize'
            ? { planetId: null, coord: coords }
            : { planetId: target?.id ?? null, coord: target?.coord ?? coords },
        ships: selectedShips,
        cargo: mission === 'transport' ? cargo : { metal: 0, crystal: 0, deuterium: 0 },
        speedPercent: speed,
      },
      notify,
    );
    if (ok) {
      setShips({});
      setCargoUnits({ metal: 0, crystal: 0, deuterium: 0 });
    }
  };

  const outgoing = view.world.fleets.filter((fleet) => fleet.ownerId === view.playerEmpireId);
  const incoming = view.world.fleets.filter((fleet) => {
    if (fleet.ownerId === view.playerEmpireId || fleet.targetPlanetId === null) return false;
    return ownPlanets.some((item) => item.id === fleet.targetPlanetId);
  });

  return (
    <div>
      <Illustration src={screenIllustration('fleet')} alt="Vaisseaux d’un empire en formation" size="banner" className="screen-banner" />
      <div className="screen-head">
        <div>
          <h1>Flotte</h1>
          <p>
            {planet.name} · <GlossaryTerm id="slot">emplacements</GlossaryTerm> {previews.activeFleets}/{previews.fleetSlots}
          </p>
        </div>
        <button type="button" className="btn" onClick={() => navigate('galaxy')}>
          Choisir dans la galaxie
        </button>
      </div>

      <div className="split">
        <div>
          <Panel title="Vos vaisseaux" subtitle="Saisissez les effectifs à envoyer.">
            {SHIP_IDS.every((id) => planet.ships[id] === 0) ? (
              <EmptyState title="Aucun vaisseau" art={screenIllustration('emptyFleet')}>
                Construisez des vaisseaux dans le Chantier.
              </EmptyState>
            ) : (
              SHIP_IDS.map((id) => {
                const available = planet.ships[id];
                if (available === 0) return null;
                return (
                  <label className="ship-line" key={id}>
                    <span>
                      {unitName(id)} <span className="muted small">({available})</span>
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={available}
                      value={ships[id] ?? 0}
                      onChange={(event) => {
                        const value = Math.max(0, Math.min(available, Math.floor(Number(event.target.value) || 0)));
                        setShips((current) => ({ ...current, [id]: value }));
                      }}
                      aria-label={`Nombre de ${unitName(id)}`}
                    />
                  </label>
                );
              })
            )}
            <div className="chips" style={{ marginTop: 'var(--space-2)' }}>
              <button type="button" className="btn btn--ghost" onClick={() => setShips({})}>
                Vider
              </button>
            </div>
          </Panel>

          <Panel title="Flottes en vol">
            {outgoing.length === 0 && incoming.length === 0 ? (
              <p className="muted">Aucune flotte en vol.</p>
            ) : (
              <div className="timeline">
                {outgoing.map((fleet) => (
                  <div key={fleet.id} className="timeline__item">
                    {fleet.mission === 'attack' ? 'Attaque' : fleet.mission === 'transport' ? 'Transport' : fleet.mission === 'colonize' ? 'Colonisation' : fleet.mission} vers{' '}
                    {fleet.targetCoord.galaxy}:{fleet.targetCoord.system}:{fleet.targetCoord.position} ·{' '}
                    {fleet.status === 'outbound' ? 'aller' : 'retour'}{' '}
                    {formatDuration(
                      Math.max(
                        0,
                        (fleet.status === 'returning' ? fleet.returnAt ?? 0 : fleet.arriveAt) -
                          view.world.nowMs,
                      ),
                    )}
                  </div>
                ))}
                {incoming.map((fleet) => (
                  <div key={fleet.id} className="timeline__item bad">
                    Flotte ennemie vers la planète {fleet.targetPlanetId} ·{' '}
                    {formatDuration(Math.max(0, fleet.arriveAt - view.world.nowMs))}
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>

        <div>
          <Panel title="Mission" tour="fleet-form">
            <div className="chips">
              {(['attack', 'transport', 'colonize'] as Mission[]).map((item) => (
                <button
                  key={item}
                  type="button"
                  className={`btn ${mission === item ? 'btn--primary' : ''}`}
                  onClick={() => setMission(item)}
                >
                  {item === 'attack' ? 'Attaque' : item === 'transport' ? 'Transport' : 'Colonisation'}
                </button>
              ))}
            </div>

            <div className="fleet-form" style={{ marginTop: 'var(--space-3)' }}>
              {mission === 'colonize' ? (
                <>
                  <p className="small muted">
                    Position libre (4–12 : astrophysique 1 ; 1/15 : astrophysique 8). Le vaisseau
                    colon est consommé.
                  </p>
                  <div className="form-row">
                    <label htmlFor="coord-system">Système</label>
                    <input
                      id="coord-system"
                      type="number"
                      min={1}
                      max={250}
                      value={coords.system}
                      onChange={(event) =>
                        setCoords((current) => ({ ...current, system: Number(event.target.value) || 1 }))
                      }
                    />
                  </div>
                  <div className="form-row">
                    <label htmlFor="coord-position">Position</label>
                    <input
                      id="coord-position"
                      type="number"
                      min={1}
                      max={15}
                      value={coords.position}
                      onChange={(event) =>
                        setCoords((current) => ({ ...current, position: Number(event.target.value) || 1 }))
                      }
                    />
                  </div>
                </>
              ) : (
                <div className="form-row">
                  <label htmlFor="fleet-target">Cible</label>
                  <select
                    id="fleet-target"
                    value={targetId ?? ''}
                    onChange={(event) =>
                      setTargetId(event.target.value === '' ? null : Number(event.target.value))
                    }
                  >
                    <option value="">Choisir…</option>
                    {targets.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.coord.galaxy}:{item.coord.system}:{item.coord.position} ·{' '}
                        {view.world.empires[item.ownerId]?.name ?? 'inconnu'}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="form-row">
                <label htmlFor="fleet-speed">Vitesse : {speed} %</label>
                <input
                  id="fleet-speed"
                  type="range"
                  min={10}
                  max={100}
                  step={10}
                  value={speed}
                  onChange={(event) => setSpeed(Number(event.target.value))}
                />
              </div>

              {mission === 'transport' ? (
                <>
                  {(['metal', 'crystal', 'deuterium'] as const).map((key) => (
                    <div className="form-row" key={key}>
                      <label htmlFor={`cargo-${key}`}>Cargaison {key} (unités)</label>
                      <input
                        id={`cargo-${key}`}
                        type="number"
                        min={0}
                        value={cargoUnits[key]}
                        onChange={(event) =>
                          setCargoUnits((current) => ({
                            ...current,
                            [key]: Math.max(0, Number(event.target.value) || 0),
                          }))
                        }
                      />
                    </div>
                  ))}
                </>
              ) : null}

              {'error' in preview ? (
                <p className="warn small" role="status">
                  {preview.error}
                </p>
              ) : (
                <dl className="kv">
                  <dt>Distance</dt>
                  <dd>{preview.distance}</dd>
                  <dt>Aller / retour</dt>
                  <dd>
                    {formatDuration(preview.travelMs)} / {formatDuration(preview.returnMs)}
                  </dd>
                  <dt>Carburant</dt>
                  <dd>{formatResource(preview.fuelMilli)} D</dd>
                  <dt>Soute</dt>
                  <dd>{formatResource(preview.cargoCapacityMilli)}</dd>
                </dl>
              )}
              <button type="button" className="btn btn--primary" onClick={() => void launch()}>
                Envoyer la flotte
              </button>
            </div>
          </Panel>

          <Panel title="Sélection">
            <Stat label="Vaisseaux sélectionnés" value={Object.values(selectedShips).reduce((a, b) => a + b, 0)} />
            <p className="muted small">
              Aucun rappel, stationnement, recyclage, expédition ni espionnage : ces missions ne sont
              pas implémentées.
            </p>
          </Panel>
        </div>
      </div>
    </div>
  );
}
