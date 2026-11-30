import { useMemo, useState, type JSX } from 'react';
import { SHIP_IDS, type ShipId } from '@ogame/data';
import { PHALANX_SCAN_DEUT_MILLI, phalanxRange } from '@ogame/sim';
import { useGame } from '../gameContext.ts';
import { runCommand } from '../actions.ts';
import { useToast } from '../components/Toast.tsx';
import { EmptyState, Panel, Stat } from '../components/ui.tsx';
import type { Route } from '../components/Shell.tsx';
import { formatDuration, formatResource } from '../format.ts';
import { missionLabel, unitName } from '../labels.ts';
import { Illustration } from '../components/Illustration.tsx';
import { screenIllustration } from '../illustration.ts';

export default function Moon({ navigate }: { navigate: (route: Route) => void }): JSX.Element {
  const { view, session } = useGame();
  const { notify } = useToast();
  const moons = useMemo(
    () =>
      view.world.planets.filter(
        (planet) => planet.ownerId === view.playerEmpireId && planet.isMoon,
      ),
    [view],
  );
  const selected = view.world.planets.find(
    (planet) => planet.id === view.selectedPlanetId && planet.isMoon,
  );
  const moon = selected ?? moons[0];
  const [system, setSystem] = useState<number>(moon?.coord.system ?? 1);
  const [destination, setDestination] = useState<number | null>(null);
  const [ships, setShips] = useState<Partial<Record<ShipId, number>>>({});

  if (moon === undefined) {
    return (
      <EmptyState
        title="Aucune lune"
        art={screenIllustration('emptyFleet')}
        action={
          <button type="button" className="btn btn--primary" onClick={() => navigate('reports')}>
            Ouvrir les rapports
          </button>
        }
      >
        Un combat important laisse des débris ; une lune peut alors se former autour de la planète.
        Ouvrez les Rapports pour suivre vos combats.
      </EmptyState>
    );
  }

  const level = moon.buildings.sensorPhalanx;
  const range = phalanxRange(level);
  const report = [...view.world.phalanxReports].reverse().find((entry) => entry.moonId === moon.id);
  const destinations = moons.filter(
    (item) => item.id !== moon.id && item.buildings.jumpGate >= 1,
  );
  const destinationMoon = destinations.find((item) => item.id === destination) ?? destinations[0];
  const cooldown = Math.max(
    0,
    Math.max(moon.jumpGateReadyAt, destinationMoon?.jumpGateReadyAt ?? 0) - view.world.nowMs,
  );
  const selectedShips = Object.fromEntries(
    Object.entries(ships).filter(([, count]) => (count ?? 0) > 0),
  ) as Partial<Record<ShipId, number>>;
  const shipTotal = Object.values(selectedShips).reduce((total, count) => total + count, 0);

  const scan = async (): Promise<void> => {
    const ok = await runCommand(
      session,
      { type: 'phalanxScan', moonId: moon.id, system },
      notify,
    );
    if (ok) notify('Scan phalange effectué : 5 000 deutérium consommés.', 'success');
  };

  const jump = async (): Promise<void> => {
    if (destinationMoon === undefined) {
      notify('Choisissez une lune dotée d’une porte spatiale.', 'error');
      return;
    }
    const ok = await runCommand(
      session,
      {
        type: 'jumpGate',
        fromMoonId: moon.id,
        toMoonId: destinationMoon.id,
        ships: selectedShips,
      },
      notify,
    );
    if (ok) {
      notify('Saut effectué : porte spatiale en recharge une heure.', 'success');
      setShips({});
    }
  };

  return (
    <div>
      <Illustration
        src={screenIllustration('fleet')}
        alt="Une lune et sa base lunaire au-dessus d’une planète"
        size="banner"
        className="screen-banner"
      />
      <div className="screen-head">
        <div>
          <h1>Lune</h1>
          <p>
            {moon.name} · {moon.coord.galaxy}:{moon.coord.system}:{moon.coord.position} ·{' '}
            {moon.moonDiameter ?? '—'} km
          </p>
        </div>
        <div className="chips">
          {moons.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`btn ${item.id === moon.id ? 'btn--primary' : ''}`}
              onClick={() => {
                setSystem(item.coord.system);
                void session.command({ type: 'selectPlanet', planetId: item.id });
              }}
            >
              {item.name}
            </button>
          ))}
        </div>
      </div>

      <div className="split">
        <div>
          <Panel title="Base lunaire" subtitle={`${moon.fields} champs au total.`}>
            <dl className="kv">
              <dt>Base lunaire</dt>
              <dd>niveau {moon.buildings.lunarBase}</dd>
              <dt>Phalange de capteurs</dt>
              <dd>niveau {level} · portée {range} système(s)</dd>
              <dt>Porte spatiale</dt>
              <dd>niveau {moon.buildings.jumpGate}</dd>
              <dt>Déblocage</dt>
              <dd>
                La base lunaire ajoute 3 champs par niveau. La phalange et la porte exigent une base
                lunaire.
              </dd>
            </dl>
            <div className="chips" style={{ marginTop: 'var(--space-3)' }}>
              <button type="button" className="btn" onClick={() => navigate('buildings')}>
                Bâtiments de la lune
              </button>
              <button type="button" className="btn" onClick={() => navigate('fleet')}>
                Envoyer une flotte depuis la lune
              </button>
            </div>
          </Panel>

          <Panel
            title="Phalange de capteurs"
            subtitle={`Coût : 5 000 deutérium · portée ${range} système(s).`}
          >
            {level < 1 ? (
              <p className="muted">
                Construisez une phalange de capteurs sur cette lune pour observer les flottes en vol.
              </p>
            ) : (
              <>
                <div className="form-row">
                  <label htmlFor="phalanx-system">Système à scanner</label>
                  <input
                    id="phalanx-system"
                    type="number"
                    min={1}
                    max={250}
                    value={system}
                    onChange={(event) => setSystem(Number(event.target.value) || 1)}
                  />
                </div>
                <p className="small muted">
                  Deutérium disponible : {formatResource(moon.resources.deuterium)} ·{' '}
                  {moon.resources.deuterium >= PHALANX_SCAN_DEUT_MILLI
                    ? 'scan possible'
                    : '5 000 requis'}
                </p>
                <button
                  type="button"
                  className="btn btn--primary"
                  disabled={moon.resources.deuterium < PHALANX_SCAN_DEUT_MILLI}
                  onClick={() => void scan()}
                >
                  Scanner le système {system}
                </button>
                {report === undefined ? (
                  <p className="muted small">Aucun scan pour cette lune.</p>
                ) : (
                  <div style={{ marginTop: 'var(--space-3)' }}>
                    <h3 className="small">
                      Dernier scan · système {report.system} ·{' '}
                      {report.fleets.length} flotte(s) détectée(s)
                    </h3>
                    {report.fleets.length === 0 ? (
                      <p className="muted small">Aucune flotte en vol dans la portée.</p>
                    ) : (
                      <div className="timeline">
                        {report.fleets.map((entry) => (
                          <div key={entry.fleetId} className="timeline__item">
                            <span>
                              {view.world.empires[entry.ownerId]?.name ?? 'Empire inconnu'} ·{' '}
                              {missionLabel(entry.mission)} · {entry.from.galaxy}:
                              {entry.from.system}:{entry.from.position} → {entry.to.galaxy}:
                              {entry.to.system}:{entry.to.position} ·{' '}
                              {formatDuration(Math.max(0, entry.arriveAt - view.world.nowMs))}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </Panel>
        </div>

        <div>
          <Panel title="Porte spatiale" subtitle="Saut instantané entre deux lunes, recharge 1 h.">
            {moon.buildings.jumpGate < 1 ? (
              <p className="muted">
                Construisez une porte spatiale niveau 1 sur cette lune (et sur la destination) pour
                déplacer une flotte instantanément.
              </p>
            ) : destinations.length === 0 ? (
              <p className="muted">
                Aucune autre lune avec une porte spatiale. Construisez-en une sur une seconde lune.
              </p>
            ) : (
              <>
                <div className="form-row">
                  <label htmlFor="jump-destination">Lune de destination</label>
                  <select
                    id="jump-destination"
                    value={destinationMoon?.id ?? ''}
                    onChange={(event) => setDestination(Number(event.target.value))}
                  >
                    {destinations.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name} · {item.coord.galaxy}:{item.coord.system}:{item.coord.position}
                      </option>
                    ))}
                  </select>
                </div>
                {SHIP_IDS.filter((id) => moon.ships[id] > 0).length === 0 ? (
                  <p className="muted small">Aucun vaisseau sur cette lune.</p>
                ) : (
                  SHIP_IDS.map((id) => {
                    const available = moon.ships[id];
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
                            const value = Math.max(
                              0,
                              Math.min(available, Math.floor(Number(event.target.value) || 0)),
                            );
                            setShips((current) => ({ ...current, [id]: value }));
                          }}
                          aria-label={`Nombre de ${unitName(id)} à sauter`}
                        />
                      </label>
                    );
                  })
                )}
                <Stat label="Vaisseaux à sauter" value={shipTotal} />
                <p className="muted small">
                  {cooldown > 0
                    ? `Porte en recharge : ${formatDuration(cooldown)}.`
                    : 'Portes prêtes.'}
                </p>
                <button
                  type="button"
                  className="btn btn--primary"
                  disabled={shipTotal === 0 || cooldown > 0}
                  onClick={() => void jump()}
                >
                  Sauter vers la lune
                </button>
              </>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}
