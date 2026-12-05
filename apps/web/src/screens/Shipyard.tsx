import { useState, type JSX } from 'react';
import { catalog, type UnitId } from '@ogame/data';
import { useGame } from '../gameContext.ts';
import { runCommand } from '../actions.ts';
import { useToast } from '../components/Toast.tsx';
import {
  CardFilterToggle,
  EmptyState,
  Panel,
  ProgressBar,
  QueueActions,
  ScreenHead,
  Tabs,
  UnitCard,
  type CardFilter,
  type CardQueue,
} from '../components/ui.tsx';
import { miningDroneCap, satelliteEnergy } from '@ogame/sim';
import { formatDurationPrecise } from '../format.ts';
import { unitName } from '../labels.ts';
import { shipStats } from '../session/previews.ts';
import { tutorialAssistActive } from '../tutorial.ts';
import { soundEngine } from '../audio/SoundEngine.ts';
import type { Route } from '../components/Shell.tsx';
import type { UnitOption } from '../session/types.ts';

type Kind = 'ships' | 'defenses';

/** Une carte est disponible quand ses prérequis sont remplis. */
const isAvailable = (option: UnitOption): boolean => option.requirementsMet;

/** Quantité préremplie par le raccourci « Satellites solaires » (`#/shipyard?unit=…`). */
function initialUnitQuery(): { unit: UnitId | null; count: number | null } {
  const query = window.location.hash.split('?')[1] ?? '';
  const params = new URLSearchParams(query);
  const unit = params.get('unit');
  const count = Number.parseInt(params.get('count') ?? '', 10);
  return {
    unit: unit === null ? null : (unit as UnitId),
    count: Number.isFinite(count) && count > 0 ? count : null,
  };
}

export function Shipyard({ navigate }: { navigate?: (route: Route) => void }): JSX.Element {
  const { view, previews, session } = useGame();
  const { notify } = useToast();
  const [tab, setTab] = useState<Kind>('ships');
  const [filter, setFilter] = useState<CardFilter>('available');
  const [counts, setCounts] = useState<Partial<Record<UnitId, number>>>(() => {
    const preset = initialUnitQuery();
    if (preset.unit === null || preset.count === null) return {};
    return { [preset.unit]: preset.count };
  });
  const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
  if (planet === undefined) return <EmptyState title="Planète absente" />;
  const options = tab === 'ships' ? previews.ships : previews.defenses;
  const lockedCount = options.filter((option) => !isAvailable(option)).length;
  const visibleOptions = options.filter((option) => filter === 'all' || isAvailable(option));
  const energyOptions =
    tab === 'ships' ? visibleOptions.filter((option) => option.unitId === 'solarSatellite') : [];
  const otherShips = visibleOptions.filter((option) => option.unitId !== 'solarSatellite');

  const build = async (unitId: UnitId): Promise<boolean> => {
    const raw = counts[unitId] ?? 1;
    const count = Math.max(1, Math.min(raw, session.previewUnit(planet.id, unitId, raw).maxCount));
    const ok = await runCommand(
      session,
      { type: 'enqueueUnit', planetId: planet.id, unitId, count, assist: tutorialAssistActive() },
      notify,
    );
    if (ok) soundEngine().play('shipLaunch');
    return ok;
  };

  const queueFor = (unitId: UnitId): CardQueue | undefined => {
    const orders = planet.shipyardQueue.filter((order) => order.unitId === unitId);
    const first = orders[0];
    if (first === undefined) return undefined;
    const last = orders[orders.length - 1] ?? first;
    const remainingMs = Math.max(0, first.finishAt - view.world.nowMs);
    return {
      value: first.durationMs > 0 ? 1 - remainingMs / first.durationMs : 1,
      remainingMs,
      count: orders.length,
      totalRemainingMs: Math.max(0, last.finishAt - view.world.nowMs),
    };
  };

  const renderCard = (option: UnitOption): JSX.Element => {
    const count = counts[option.unitId] ?? 1;
    const radarLevel = planet.defenses.radar;
    const preview = session.previewUnit(planet.id, option.unitId, count);
    // Les stats affichées sont celles du catalogue, complétées par la recherche.
    const stats = option.kind === 'ship' ? shipStats(option.unitId as never, view.world, view.playerEmpireId) : undefined;
    const merged = {
      ...option,
      cost: preview.cost,
      durationMs: preview.durationMs,
      affordable: preview.affordable,
      blockers: preview.blockers,
      readyInMs: preview.readyInMs,
      maxCount: preview.maxCount,
    };
    return (
      <UnitCard
        key={option.unitId}
        option={merged}
        tour={`unit-${option.unitId}`}
        queue={queueFor(option.unitId)}
        count={count}
        onCount={(value) =>
          setCounts((current) => ({
            ...current,
            [option.unitId]: Math.max(1, Math.min(value, preview.maxCount)),
          }))
        }
        onBuild={() => build(option.unitId)}
        stats={option.unitId === 'solarSatellite' ? undefined : stats}
        energyPerUnit={
          option.unitId === 'solarSatellite' ? satelliteEnergy(planet.maxTemp) : undefined
        }
        onNavigate={navigate}
        available={planet.resources}
        note={
          option.unitId === 'radar'
            ? `Portée : détecte les raids IA à ${radarLevel} systèmes (même galaxie). N = niveau construit, 0 = aucune alerte avant impact.`
            : undefined
        }
        limit={
          option.unitId === 'orbitalSentinel'
            ? {
                label: 'Limite orbitale',
                owned: planet.defenses.orbitalSentinel,
                max: catalog.defenses.orbitalSentinel.maxPerPlanet ?? 3,
              }
            : option.unitId === 'miningDrone'
              ? {
                  label: 'Limite drones',
                  owned: planet.ships.miningDrone ?? 0,
                  max: miningDroneCap(planet),
                }
              : undefined
        }
      />
    );
  };

  return (
    <div>
      <ScreenHead
        hero="shipyard"
        title="Chantier"
        subtitle={
          <>
            {planet.name} · chantier niveau {planet.buildings.shipyard} ·{' '}
            {planet.shipyardQueue.length} lot{planet.shipyardQueue.length > 1 ? 's' : ''} en file
          </>
        }
        actions={<CardFilterToggle value={filter} onChange={setFilter} />}
      />
      <Tabs
        tabs={[
          { id: 'ships', label: 'Vaisseaux' },
          { id: 'defenses', label: 'Défenses' },
        ]}
        active={tab}
        onChange={setTab}
      />
      {tab === 'ships' ? (
        <>
          {energyOptions.length > 0 ? (
            <Panel
              title="Énergie"
              subtitle={`Satellite solaire : +${satelliteEnergy(planet.maxTemp)} E/h à ${planet.maxTemp} °C, aucun champ utilisé.`}
              tour="shipyard-energy"
            >
              <div className="grid grid--wide">{energyOptions.map(renderCard)}</div>
            </Panel>
          ) : null}
          <Panel title="Vaisseaux" tour="shipyard-list">
            <div className="grid grid--wide">{otherShips.map(renderCard)}</div>
          </Panel>
        </>
      ) : (
        <Panel title="Défenses" tour="shipyard-list">
          <div className="grid grid--wide">{visibleOptions.map(renderCard)}</div>
        </Panel>
      )}
      {filter === 'available' && lockedCount > 0 ? (
        <p className="small muted">
          {lockedCount}{' '}
          {tab === 'ships'
            ? lockedCount > 1
              ? 'vaisseaux'
              : 'vaisseau'
            : lockedCount > 1
              ? 'défenses'
              : 'défense'}{' '}
          verrouillé{lockedCount > 1 ? 's' : ''} — « Tout afficher » les révèle.
        </p>
      ) : null}
      {planet.shipyardQueue.length > 0 ? (
        <Panel title="File de chantier">
          {planet.shipyardQueue.map((order) => (
            <div key={order.id} className="queue-line">
              <span>
                {unitName(order.unitId)} × {order.count}
              </span>
              <small>{formatDurationPrecise(Math.max(0, order.finishAt - view.world.nowMs))}</small>
              <ProgressBar
                value={1 - Math.max(0, order.finishAt - view.world.nowMs) / order.durationMs}
                label="chantier"
              />
              <QueueActions
                boost={{ target: 'shipyard', planetId: planet.id }}
                cancelTitle="Annuler le lot"
                onCancel={() => {
                  void runCommand(
                    session,
                    { type: 'cancelUnit', planetId: planet.id, orderId: order.id },
                    notify,
                  );
                }}
              />
            </div>
          ))}
        </Panel>
      ) : null}
    </div>
  );
}
