import type { JSX } from 'react';
import type { Fleet } from '@ogame/sim';
import { useGame } from '../gameContext.ts';
import { runCommand } from '../actions.ts';
import { useToast } from './Toast.tsx';
import { ProgressBar } from './ui.tsx';
import { formatDuration } from '../format.ts';
import { fleetStatusLabel, missionLabel, unitName } from '../labels.ts';

function progressOf(fleet: Fleet, nowMs: number): number | null {
  if (fleet.status === 'outbound') {
    const total = fleet.arriveAt - fleet.departAt;
    return total > 0 ? Math.max(0, Math.min(1, (nowMs - fleet.departAt) / total)) : null;
  }
  if (fleet.status === 'returning' && fleet.returnAt !== null) {
    const total = fleet.returnAt - fleet.arriveAt;
    return total > 0 ? Math.max(0, Math.min(1, (nowMs - fleet.arriveAt) / total)) : null;
  }
  return null;
}

function etaOf(fleet: Fleet): number | null {
  if (fleet.status === 'returning') return fleet.returnAt;
  if (fleet.status === 'stationed') return null;
  return fleet.arriveAt;
}

function compositionOf(fleet: Fleet): string {
  return Object.entries(fleet.ships)
    .filter(([, count]) => (count ?? 0) > 0)
    .map(([id, count]) => `${unitName(id)} ×${count}`)
    .join(' · ');
}

function FleetRow({
  fleet,
  nowMs,
  incoming,
  onRecall,
}: {
  fleet: Fleet;
  nowMs: number;
  incoming: boolean;
  onRecall?: (id: number) => void;
}): JSX.Element {
  const progress = progressOf(fleet, nowMs);
  const eta = etaOf(fleet);
  const composition = compositionOf(fleet);
  return (
    <article className={`fleet-movement${incoming ? ' fleet-movement--incoming' : ''}`}>
      <header className="fleet-movement__head">
        <strong>{missionLabel(fleet.mission)}</strong>
        <span className="mono small">
          {fleet.targetCoord.galaxy}:{fleet.targetCoord.system}:{fleet.targetCoord.position}
        </span>
        <span className="small muted">{fleetStatusLabel(fleet.status)}</span>
      </header>
      <p className="fleet-movement__composition small muted" title={composition}>
        {incoming ? 'Composition ennemie inconnue' : composition || 'Flotte vide'}
      </p>
      {progress === null ? null : (
        <ProgressBar value={progress} label={`${missionLabel(fleet.mission)} vers la cible`} />
      )}
      <div className="fleet-movement__footer">
        <span className="small">
          {eta === null
            ? 'En orbite'
            : eta <= nowMs
              ? 'Arrivée imminente'
              : `Eta ${formatDuration(eta - nowMs)}`}
        </span>
        {onRecall !== undefined && fleet.status !== 'returning' ? (
          <button
            type="button"
            className="btn btn--ghost small"
            onClick={() => onRecall(fleet.id)}
            aria-label={`Rappeler ${missionLabel(fleet.mission)} vers ${fleet.targetCoord.galaxy}:${fleet.targetCoord.system}:${fleet.targetCoord.position}`}
          >
            Rappeler
          </button>
        ) : null}
      </div>
    </article>
  );
}

export function FleetMovements({ compact = false }: { compact?: boolean }): JSX.Element {
  const { view, session } = useGame();
  const { notify } = useToast();
  const nowMs = view.world.nowMs;
  const player = view.playerEmpireId;
  const ownPlanets = view.world.planets.filter((planet) => planet.ownerId === player);
  const outgoing = view.world.fleets.filter(
    (fleet) => fleet.ownerId === player && fleet.status === 'outbound',
  );
  const returning = view.world.fleets.filter(
    (fleet) => fleet.ownerId === player && fleet.status === 'returning',
  );
  const stationed = view.world.fleets.filter(
    (fleet) => fleet.ownerId === player && fleet.status === 'stationed',
  );
  const incoming = view.world.fleets.filter((fleet) => {
    if (fleet.ownerId === player || fleet.status !== 'outbound' || fleet.targetPlanetId === null) {
      return false;
    }
    return ownPlanets.some((planet) => planet.id === fleet.targetPlanetId);
  });
  const recall = (id: number): void => {
    void runCommand(session, { type: 'recallFleet', fleetId: id }, notify);
  };
  const groups = [
    { key: 'outgoing', label: 'Sortantes', fleets: outgoing, incoming: false },
    { key: 'incoming', label: 'Entrantes / Raids', fleets: incoming, incoming: true },
    { key: 'returning', label: 'Retours', fleets: returning, incoming: false },
    { key: 'stationed', label: 'Stationnées', fleets: stationed, incoming: false },
  ].filter((group) => group.fleets.length > 0);

  if (groups.length === 0) {
    return <p className="context__empty">Aucune flotte en vol.</p>;
  }

  return (
    <div className={`fleet-movements${compact ? ' fleet-movements--compact' : ''}`}>
      {groups.map((group) => (
        <section className="fleet-movements__group" key={group.key}>
          <h3>
            {group.label} <span className="muted">({group.fleets.length})</span>
          </h3>
          {group.fleets.map((fleet) => (
            <FleetRow
              key={fleet.id}
              fleet={fleet}
              nowMs={nowMs}
              incoming={group.incoming}
              onRecall={recall}
            />
          ))}
        </section>
      ))}
    </div>
  );
}
