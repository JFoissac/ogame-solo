import { useState, type JSX } from 'react';
import { totalFields } from '@ogame/sim';
import { useGame } from '../gameContext.ts';
import { runCommand } from '../actions.ts';
import { useToast } from '../components/Toast.tsx';
import {
  CardFilterToggle,
  EmptyState,
  FutureCards,
  Panel,
  ProgressBar,
  ScreenHead,
  type CardFilter,
  type CardQueue,
} from '../components/ui.tsx';
import { BuildingCard } from '../components/BuildingCard.tsx';
import { MicroModulesBar } from '../components/MicroModulesBar.tsx';
import { energyPercent, formatResource, plural } from '../format.ts';
import { satellitesForDeficit } from '../energy.ts';
import { GlossaryTerm } from '../components/Glossary.tsx';
import { tutorialAssistActive } from '../tutorial.ts';
import { audio } from '../audio.ts';
import type { Route } from '../components/Shell.tsx';
import type { BuildOption } from '../session/types.ts';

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
  'llmCore',
]);

/** Une carte est disponible quand tous ses prérequis sont remplis. */
const isAvailable = (option: BuildOption): boolean => option.requirementsMet && option.fieldsOk;

export function Buildings({ navigate }: { navigate?: (route: Route, query?: string) => void }): JSX.Element {
  const { view, previews, session } = useGame();
  const { notify } = useToast();
  const [filter, setFilter] = useState<CardFilter>('available');
  const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
  if (planet === undefined) return <EmptyState title="Planète absente" />;

  const build = async (id: BuildOption['id']): Promise<boolean> => {
    const ok = await runCommand(
      session,
      { type: 'enqueueBuilding', planetId: planet.id, buildingId: id, assist: tutorialAssistActive() },
      notify,
    );
    if (ok) audio.play('build');
    return ok;
  };

  const copyExemplars = async (id: BuildOption['id'], count: number): Promise<boolean> => {
    const ok = await runCommand(
      session,
      { type: 'copyBuilding', planetId: planet.id, buildingId: id, count },
      notify,
    );
    if (ok) audio.play('build');
    return ok;
  };

  const modernize = async (id: BuildOption['id'], wave = false): Promise<boolean> => {
    const ok = await runCommand(
      session,
      {
        type: 'modernizeBuilding',
        planetId: planet.id,
        buildingId: id,
        assist: tutorialAssistActive(),
        ...(wave ? { wave: true } : {}),
      },
      notify,
    );
    if (ok) audio.play('build');
    return ok;
  };

  const program = async (id: BuildOption['id']): Promise<boolean> => {
    const ok = await runCommand(
      session,
      { type: 'queueBuildingPreorder', planetId: planet.id, buildingId: id },
      notify,
    );
    if (ok) audio.play('uiClick');
    return ok;
  };

  const queueFor = (
    id: BuildOption['id'],
  ): CardQueue | undefined => {
    const orders = planet.buildingQueue.filter((item) => item.buildingId === id);
    const first = orders[0];
    if (first === undefined) return undefined;
    const last = orders[orders.length - 1] ?? first;
    const remainingMs = Math.max(0, first.finishAt - view.world.nowMs);
    return {
      value: 1 - remainingMs / first.durationMs,
      remainingMs,
      count: orders.length,
      totalRemainingMs: Math.max(0, last.finishAt - view.world.nowMs),
      mode: first.mode ?? 'upgrade',
    };
  };

  const visible = (option: BuildOption): boolean => filter === 'all' || isAvailable(option);
  const futureOptions = previews.buildings.filter((option) => !isAvailable(option));
  const produceSatellites = (energyDeficit: number): void => {
    if (navigate === undefined) return;
    const needed = satellitesForDeficit(energyDeficit, planet.maxTemp);
    navigate('shipyard', `unit=solarSatellite&count=${Math.max(1, needed)}`);
  };

  const renderCard = (option: BuildOption): JSX.Element => {
    // energyDelta = hausse de consommation (previews.ts) : seule une carte qui
    // consomme davantage peut créer un déficit « après amélioration ».
    const energyDelta = option.gain?.energyDelta ?? 0;
    const energyDeficit =
      energyDelta > 0
        ? Math.max(0, previews.energy.consumed + energyDelta - previews.energy.produced)
        : 0;
    const satellitesNeeded =
      energyDeficit > 0 ? satellitesForDeficit(energyDeficit, planet.maxTemp) : 0;
    return (
      <BuildingCard
        key={option.id}
        option={option}
        tour={`build-${option.id}`}
        queue={queueFor(option.id)}
        onBuild={() => build(option.id)}
        onProgram={() => program(option.id)}
        onCopy={
          option.multi === undefined ? undefined : (count) => copyExemplars(option.id, count)
        }
        onModernize={option.multi === undefined ? undefined : () => modernize(option.id, false)}
        onModernizeWave={option.multi === undefined ? undefined : () => modernize(option.id, true)}
        onNavigate={navigate}
        available={planet.resources}
        energyDeficit={energyDeficit}
        satellitesNeeded={satellitesNeeded}
        onSatellites={energyDeficit > 0 ? () => produceSatellites(energyDeficit) : undefined}
      />
    );
  };

  const groups = [
    {
      title: 'Mines et énergie',
      subtitle: 'Empilez plusieurs niveaux ; chaque ordre consomme un champ à son achèvement.',
      options: previews.buildings.filter((option) => MINES.has(option.id)),
      tour: 'build-list',
    },
    {
      title: 'Extensions de stockage',
      subtitle: 'Augmente la capacité maximale de chaque ressource.',
      options: previews.buildings.filter((option) => STORAGE.has(option.id)),
    },
    {
      title: 'Infrastructure',
      subtitle: 'Laboratoire et LLM sur la capitale uniquement ; le chantier débloque les vaisseaux.',
      options: previews.buildings.filter((option) => INFRA.has(option.id)),
    },
  ];

  return (
    <div>
      <ScreenHead
        hero="buildings"
        title="Bâtiments"
        subtitle={
          <>
            {planet.name} · {previews.usedFields}/{totalFields(planet)}{' '}
            <GlossaryTerm id="fields">champs</GlossaryTerm> utilisés ·{' '}
            <GlossaryTerm id="laboratory">laboratoire</GlossaryTerm> {previews.laboratoryLevel}
          </>
        }
        actions={<CardFilterToggle value={filter} onChange={setFilter} />}
      />

      {planet.buildings.naniteFactory === 0 && previews.availableFields <= 3 ? (
        <p className="banner" role="status">
          {previews.availableFields < 1
            ? 'Plus aucun champ libre et Nanite absente : exportez la sauvegarde ou reprenez une partie antérieure.'
            : `Il reste ${plural(previews.availableFields, 'champ')} : construisez la Nanite avant la saturation.`}
        </p>
      ) : null}

      {previews.energy.ratio < 1 ? (
        <div className="banner banner--action" role="status">
          <span>
            Déficit d’énergie (−
            {Math.max(0, previews.energy.consumed - previews.energy.produced)} E/h) · rendement
            mines : {energyPercent(previews.energy.ratio)} %
          </span>
          <button
            type="button"
            className="btn btn--ghost small"
            onClick={() =>
              produceSatellites(
                Math.max(0, previews.energy.consumed - previews.energy.produced),
              )
            }
          >
            Satellites solaires · +
            {satellitesForDeficit(
              Math.max(0, previews.energy.consumed - previews.energy.produced),
              planet.maxTemp,
            )}
          </button>
        </div>
      ) : null}

      <MicroModulesBar screen="buildings" planetId={planet.id} />

      <Panel title="Stockage" subtitle="La production s’arrête quand la soute est pleine.">
        {(
          [
            ['Métal', planet.resources.metal, previews.storage.metal, previews.fill.metal],
            ['Cristal', planet.resources.crystal, previews.storage.crystal, previews.fill.crystal],
            ['Deutérium', planet.resources.deuterium, previews.storage.deuterium, previews.fill.deuterium],
          ] as const
        ).map(([label, value, capacity, fill]) => (
          <div key={label} style={{ marginBottom: 'var(--space-2)' }}>
            <div className="storage-line">
              <span className="small">{label}</span>
              <span className="mono small">
                {formatResource(value)} / {formatResource(capacity)}
              </span>
            </div>
            <ProgressBar value={fill} tone={fill > 0.95 ? 'amber' : 'cyan'} label={`${label} stockage`} />
          </div>
        ))}
      </Panel>

      {groups.map((group) => {
        const options = group.options.filter(visible);
        if (options.length === 0) return null;
        return (
          <Panel key={group.title} title={group.title} subtitle={group.subtitle} tour={group.tour}>
            <div className="grid">{options.map(renderCard)}</div>
          </Panel>
        );
      })}

      {filter === 'available' ? (
        <FutureCards count={futureOptions.length} label="Voir les bâtiments futurs">
          {futureOptions.map(renderCard)}
        </FutureCards>
      ) : null}
    </div>
  );
}
