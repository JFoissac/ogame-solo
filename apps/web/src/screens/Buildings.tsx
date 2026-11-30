import type { JSX } from 'react';
import { totalFields } from '@ogame/sim';
import { useGame } from '../gameContext.ts';
import { runCommand } from '../actions.ts';
import { useToast } from '../components/Toast.tsx';
import { BuildCard, EmptyState, Panel, ProgressBar, Stat } from '../components/ui.tsx';
import { formatDurationPrecise, formatRate, formatResource } from '../format.ts';
import { buildingName } from '../labels.ts';
import { GlossaryTerm } from '../components/Glossary.tsx';
import { tutorialAssistActive } from '../tutorial.ts';

const MINES = new Set([
  'metalMine',
  'crystalMine',
  'deuteriumSynthesizer',
  'solarPlant',
  'fusionReactor',
]);

const STORAGE = new Set(['metalStorage', 'crystalStorage', 'deuteriumTank']);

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
  const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
  if (planet === undefined) return <EmptyState title="Planète absente" />;
  const mines = previews.buildings.filter((option) => MINES.has(option.id));
  const storage = previews.buildings.filter((option) => STORAGE.has(option.id));
  const infra = previews.buildings.filter((option) => INFRA.has(option.id));

  const build = (id: (typeof mines)[number]['id']): Promise<boolean> =>
    runCommand(
      session,
      { type: 'enqueueBuilding', planetId: planet.id, buildingId: id, assist: tutorialAssistActive() },
      notify,
    );

  const queueFor = (id: (typeof mines)[number]['id']): { value: number; remainingMs: number } | undefined => {
    const order = planet.buildingQueue.find((item) => item.buildingId === id);
    if (order === undefined) return undefined;
    const remainingMs = Math.max(0, order.finishAt - view.world.nowMs);
    return { value: 1 - remainingMs / order.durationMs, remainingMs };
  };

  return (
    <div>
      <div className="screen-head">
        <div>
          <h1>Bâtiments</h1>
          <p>
            {planet.name} · {previews.usedFields}/{totalFields(planet)}{' '}
            <GlossaryTerm id="fields">champs</GlossaryTerm> utilisés ·{' '}
            <GlossaryTerm id="laboratory">laboratoire</GlossaryTerm> {previews.laboratoryLevel}
          </p>
        </div>
      </div>

      {planet.buildings.naniteFactory === 0 && previews.availableFields <= 3 ? (
        <p className="banner" role="status">
          {previews.availableFields < 1
            ? 'Plus aucun champ libre et Nanite absente : exportez la sauvegarde ou reprenez une partie antérieure.'
            : `Il reste ${previews.availableFields} champ(s) : construisez la Nanite avant la saturation.`}
        </p>
      ) : null}

      <div className="stats-row">
        <Stat
          label="Métal"
          value={formatResource(planet.resources.metal)}
          sub={formatRate(previews.production.metal)}
        />
        <Stat
          label="Cristal"
          value={formatResource(planet.resources.crystal)}
          sub={formatRate(previews.production.crystal)}
        />
        <Stat
          label="Deutérium"
          value={formatResource(planet.resources.deuterium)}
          sub={formatRate(previews.production.deuterium)}
        />
        <Stat
          label={<GlossaryTerm id="energy">Énergie</GlossaryTerm>}
          value={`${Math.round(previews.energy.ratio * 100)} %`}
          sub={
            previews.energy.ratio < 0.999
              ? `Production réduite à ${Math.round(previews.energy.ratio * 100)} % : la consommation dépasse la production.`
              : 'Production / consommation équilibrées'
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

      <Panel
        title="Mines et énergie"
        subtitle="Une seule amélioration à la fois. Chaque niveau consomme un champ."
        tour="build-list"
      >
        <div className="grid">
          {mines.map((option) => (
            <BuildCard
              key={option.id}
              option={option}
              tour={`build-${option.id}`}
              queue={queueFor(option.id)}
              onBuild={() => build(option.id)}
            />
          ))}
        </div>
      </Panel>

      <Panel title="Extensions de stockage" subtitle="Augmente la capacité maximale de chaque ressource.">
        <div className="grid">
          {storage.map((option) => (
            <BuildCard
              key={option.id}
              option={option}
              tour={`build-${option.id}`}
              queue={queueFor(option.id)}
              onBuild={() => build(option.id)}
            />
          ))}
        </div>
      </Panel>

      <Panel
        title="Infrastructure"
        subtitle="Le laboratoire n’est proposé que sur la capitale ; le chantier débloque les vaisseaux."
      >
        <div className="grid">
          {infra.map((option) => (
            <BuildCard
              key={option.id}
              option={option}
              tour={`build-${option.id}`}
              queue={queueFor(option.id)}
              onBuild={() => build(option.id)}
            />
          ))}
        </div>
      </Panel>

      {planet.buildingQueue.length > 0 ? (
        <Panel title="File de construction">
          {planet.buildingQueue.map((order) => (
            <div key={order.id} className="queue-line" data-tour="build-queue">
              <span>
                {buildingName(order.buildingId)} → niveau {order.targetLevel}
              </span>
              <small>{formatDurationPrecise(Math.max(0, order.finishAt - view.world.nowMs))}</small>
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
