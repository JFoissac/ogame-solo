import { useState, type JSX } from 'react';
import { useGame } from '../gameContext.ts';
import { runCommand } from '../actions.ts';
import { useToast } from '../components/Toast.tsx';
import { BuildCard, EmptyState, Panel, ProgressBar, Stat } from '../components/ui.tsx';
import { formatDuration, formatRate, formatResource } from '../format.ts';
import { buildingName } from '../labels.ts';

const RESOURCE_IDS = new Set([
  'metalMine',
  'crystalMine',
  'deuteriumSynthesizer',
  'solarPlant',
  'fusionReactor',
  'metalStorage',
  'crystalStorage',
  'deuteriumTank',
]);

export function Resources(): JSX.Element {
  const { view, previews, session } = useGame();
  const { notify } = useToast();
  const [busy, setBusy] = useState(false);
  const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
  const empire = view.world.empires[view.playerEmpireId];
  if (planet === undefined || empire === undefined) return <EmptyState title="Planète absente" />;
  const options = previews.buildings.filter((option) => RESOURCE_IDS.has(option.id));

  const build = async (id: (typeof options)[number]['id']): Promise<void> => {
    setBusy(true);
    await runCommand(
      session,
      { type: 'enqueueBuilding', planetId: planet.id, buildingId: id },
      notify,
    );
    setBusy(false);
  };

  return (
    <div>
      <div className="screen-head">
        <div>
          <h1>Ressources</h1>
          <p>
            {planet.name} · énergie {previews.energy.produced}/{previews.energy.consumed} ·{' '}
            {previews.availableFields} champ(s) libre(s)
          </p>
        </div>
      </div>
      {planet.buildings.naniteFactory === 0 && previews.availableFields <= 3 ? (
        <p className="banner" role="status">
          {previews.availableFields < 1
            ? 'Partie bloquée : plus aucun champ libre et Nanite absente. Exportez la sauvegarde ou importez une partie antérieure.'
            : `Il reste ${previews.availableFields} champ(s) : construisez la Nanite avant la saturation, sinon le Terraformeur sera bloqué.`}
        </p>
      ) : null}
      <div className="stats-row">
        <Stat label="Métal" value={formatResource(planet.resources.metal)} sub={formatRate(previews.production.metal)} />
        <Stat label="Cristal" value={formatResource(planet.resources.crystal)} sub={formatRate(previews.production.crystal)} />
        <Stat label="Deutérium" value={formatResource(planet.resources.deuterium)} sub={formatRate(previews.production.deuterium)} />
        <Stat
          label="Rendement énergétique"
          value={`${Math.round(previews.energy.ratio * 100)} %`}
          sub={
            previews.energy.ratio < 0.999
              ? `Production réduite à ${Math.round(previews.energy.ratio * 100)} % tant que la consommation dépasse la production.`
              : undefined
          }
          tone={previews.energy.ratio < 0.999 ? 'warn' : 'good'}
        />
      </div>

      <Panel title="Stockage" subtitle="La production s’arrête quand la soute est pleine.">
        {(
          [
            ['Métal', planet.resources.metal, previews.storage.metal, previews.fill.metal],
            ['Cristal', planet.resources.crystal, previews.storage.crystal, previews.fill.crystal],
            ['Deutérium', planet.resources.deuterium, previews.storage.deuterium, previews.fill.deuterium],
          ] as const
        ).map(([label, value, capacity, fill]) => (
          <div key={label} style={{ marginBottom: 'var(--space-2)' }}>
            <div className="screen-head" style={{ margin: 0 }}>
              <span className="small">{label}</span>
              <span className="mono small">
                {formatResource(value)} / {formatResource(capacity)}
              </span>
            </div>
            <ProgressBar value={fill} tone={fill > 0.95 ? 'amber' : 'cyan'} label={`${label} stockage`} />
          </div>
        ))}
      </Panel>

      <Panel title="Mines et énergie" subtitle="Chaque niveau consomme un champ." tour="build-list">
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
