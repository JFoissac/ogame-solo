import { useState, type JSX } from 'react';
import { useGame } from '../gameContext.ts';
import { runCommand } from '../actions.ts';
import { useToast } from '../components/Toast.tsx';
import { BuildCard, EmptyState, Panel, ProgressBar } from '../components/ui.tsx';
import { formatDuration } from '../format.ts';
import { buildingName } from '../labels.ts';

const INFRA = new Set([
  'roboticsFactory',
  'naniteFactory',
  'shipyard',
  'researchLab',
  'terraformer',
  'allianceDepot',
]);

export function Buildings(): JSX.Element {
  const { view, previews, session } = useGame();
  const { notify } = useToast();
  const [busy, setBusy] = useState(false);
  const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
  if (planet === undefined) return <EmptyState title="Planète absente" />;
  const options = previews.buildings.filter((option) => INFRA.has(option.id));

  const build = async (id: (typeof options)[number]['id']): Promise<void> => {
    setBusy(true);
    await runCommand(session, { type: 'enqueueBuilding', planetId: planet.id, buildingId: id }, notify);
    setBusy(false);
  };

  return (
    <div>
      <div className="screen-head">
        <div>
          <h1>Bâtiments</h1>
          <p>
            {planet.name} · {previews.usedFields}/{planet.fields} champs · labo impérial{' '}
            {previews.laboratoryLevel}
          </p>
        </div>
      </div>
      <Panel title="Infrastructure" subtitle="Le laboratoire n’est proposé que sur la capitale ; le chantier débloque les vaisseaux.">
        <div className="grid">
          {options.map((option) => (
            <BuildCard
              key={option.id}
              option={option}
              onBuild={() => {
                void build(option.id);
              }}
              actionLabel={busy ? 'Envoi…' : 'Améliorer'}
            />
          ))}
        </div>
      </Panel>
      {planet.buildingQueue.length > 0 ? (
        <Panel title="File de construction">
          {planet.buildingQueue.map((order) => (
            <div key={order.id} className="queue-line">
              <span>
                {buildingName(order.buildingId)} → niveau {order.targetLevel}
              </span>
              <small>{formatDuration(Math.max(0, order.finishAt - view.world.nowMs))}</small>
              <ProgressBar
                value={1 - Math.max(0, order.finishAt - view.world.nowMs) / order.durationMs}
                label="construction"
              />
              <button
                type="button"
                className="btn btn--ghost"
                onClick={() => {
                  void runCommand(
                    session,
                    { type: 'cancelBuilding', planetId: planet.id, orderId: order.id },
                    notify,
                  );
                }}
              >
                Annuler
              </button>
            </div>
          ))}
        </Panel>
      ) : null}
    </div>
  );
}
