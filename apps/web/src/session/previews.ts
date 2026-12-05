import {
  DEFENSE_IDS,
  RESEARCH_IDS,
  SHIP_IDS,
  catalog,
  type BuildingDef,
  type BuildingId,
  type ResearchId,
  type ShipId,
  type UnitId,
  type Requirement,
} from '@ogame/data';
import { tutorialAssistActive } from '../tutorial.ts';
import { formatResource } from '../format.ts';
import { shortName } from '../labels.ts';
import {
  activeExemplarLevels,
  activeFleetCount,
  astrophysicsForPosition,
  availableFields,
  buildingCost,
  buildingTimeMs,
  canColonize,
  capitalPlanet,
  cargoBonusPctOf,
  checkBuyModule,
  checkModernizeWave,
  computePlanetEconomy,
  buildingDurationMs,
  divPctFloor,
  empirePlanets,
  fleetSlots,
  findDebrisField,
  debrisValue,
  laboratoryLevel,
  lowestProjectedExemplar,
  MICRO_MODULE_IDS,
  MICRO_MODULES,
  miningDroneCap,
  nextBuildingLevel,
  meetsRequirements,
  planetCapacity,
  preorderQuote,
  previewFlight,
  queuedModernizeIndices,
  researchCost,
  researchTimeMs,
  shipEffectiveStats,
  totalShips,
  unitCost,
  unitTimeMs,
  usedFields,
  MAX_EXEMPLARS,
  buildingExemplars,
  copyCost,
  exemplarCount,
  isMultiBuilding,
  lowestExemplar,
  mineRatePerHour,
  pendingCopies,
  queuedFieldReservation,
  solarEnergyPerHour,
  stoppedExemplar,
  totalFields,
  TUTORIAL_ASSIST_MS,
} from '@ogame/sim';
import type { Planet, ResourcesMilli, World, Coord } from '@ogame/sim';
import type {
  BuildGain,
  BuildOption,
  FlightInput,
  ModulePreview,
  MultiBuildView,
  FlightPreviewView,
  Previews,
  RequirementStatus,
  TechOption,
  UnitOption,
  UnitPreview,
} from './types.ts';

const costMilli = (cost: {
  metal: number;
  crystal: number;
  deuterium: number;
}): ResourcesMilli => ({
  metal: cost.metal * 1000,
  crystal: cost.crystal * 1000,
  deuterium: cost.deuterium * 1000,
});

const has = (res: ResourcesMilli, cost: ResourcesMilli): boolean =>
  res.metal >= cost.metal && res.crystal >= cost.crystal && res.deuterium >= cost.deuterium;

const RESOURCE_KEYS = ['metal', 'crystal', 'deuterium'] as const;

const RESOURCE_LABELS: Record<(typeof RESOURCE_KEYS)[number], string> = {
  metal: 'métal',
  crystal: 'cristal',
  deuterium: 'deutérium',
};

function formatRate(value: number): string {
  return `${formatResource(value * 1000)}/h`;
}

function formatAmount(value: number): string {
  return formatResource(value * 1000);
}

function requirementStatuses(
  def: { prerequisites: readonly Requirement[] },
  planet: Planet,
  empire: { research: Record<string, number> },
): RequirementStatus[] {
  const statuses: RequirementStatus[] = [];
  for (const req of def.prerequisites) {
    if (req.kind === 'building') {
      statuses.push({
        key: `b:${req.id}:${req.level}`,
        label: `${shortName(req.id)} ${req.level}`,
        met: planet.buildings[req.id] >= req.level,
        route: 'buildings',
      });
    } else if (req.kind === 'research') {
      statuses.push({
        key: `r:${req.id}:${req.level}`,
        label: `${shortName(req.id)} ${req.level}`,
        met: (empire.research[req.id] ?? 0) >= req.level,
        route: 'research',
      });
    } else {
      statuses.push({
        key: 'moon',
        label: 'Lune',
        met: planet.isMoon,
        route: 'buildings',
      });
    }
  }
  return statuses;
}

function dedupeRequirements(statuses: RequirementStatus[]): RequirementStatus[] {
  const seen = new Set<string>();
  return statuses.filter((status) => {
    if (seen.has(status.key)) return false;
    seen.add(status.key);
    return true;
  });
}

function missingRequirementLabels(
  def: { prerequisites: readonly Requirement[] },
  planet: Planet,
  empire: { research: Record<string, number> },
): string[] {
  return requirementStatuses(def, planet, empire)
    .filter((status) => !status.met)
    .map((status) => status.label);
}

function requirementGap(
  def: { prerequisites: readonly Requirement[] },
  planet: Planet,
  empire: { research: Record<string, number> },
): number {
  let gap = 0;
  for (const req of def.prerequisites) {
    if (req.kind === 'building') {
      gap = Math.max(gap, req.level - planet.buildings[req.id]);
    } else if (req.kind === 'research') {
      gap = Math.max(gap, req.level - (empire.research[req.id] ?? 0));
    }
  }
  return Math.max(0, gap);
}

interface AffordabilityWait {
  readyInMs: number | null;
  waitingFor: (typeof RESOURCE_KEYS)[number] | null;
}

function timeUntilAffordable(
  resources: ResourcesMilli,
  ratesMilli: ResourcesMilli,
  cost: ResourcesMilli,
): AffordabilityWait {
  let longest = 0;
  let blockedBy: (typeof RESOURCE_KEYS)[number] | null = null;
  for (const key of RESOURCE_KEYS) {
    const deficit = cost[key] - resources[key];
    if (deficit <= 0) continue;
    const rate = ratesMilli[key];
    if (rate <= 0) {
      blockedBy ??= key;
      continue;
    }
    longest = Math.max(longest, Math.ceil((deficit * 3_600_000) / rate));
  }
  if (blockedBy !== null) return { readyInMs: null, waitingFor: blockedBy };
  return { readyInMs: longest, waitingFor: null };
}

function speedGain(label: string, from: number, to: number): BuildGain {
  const reduction = Math.round((1 - from / to) * 100);
  return {
    headline: `${label} : ×${from} → ×${to}`,
    detail: `−${reduction} % de temps`,
    tone: 'good',
  };
}

function buildingGain(
  world: World,
  planet: Planet,
  id: BuildingId,
  targetLevel: number,
  exemplar = 0,
): BuildGain | null {
  const def: BuildingDef = catalog.buildings[id];
  const empire = world.empires[planet.ownerId];
  if (empire === undefined) return null;
  const level = planet.buildings[id];
  if (def.storage) {
    const from =
      catalog.storageCapacity[Math.max(0, Math.min(level, catalog.storageCapacity.length - 1))] ??
      0;
    const to =
      catalog.storageCapacity[
        Math.max(0, Math.min(targetLevel, catalog.storageCapacity.length - 1))
      ] ?? 0;
    return {
      headline: `${formatAmount(from)} → ${formatAmount(to)}`,
      detail: `+${formatAmount(to - from)} de capacité`,
      tone: 'good',
    };
  }
  if (id === 'roboticsFactory')
    return speedGain('Vitesse construction', 1 + level, 1 + targetLevel);
  if (id === 'naniteFactory')
    return speedGain('Vitesse construction', 2 ** level, 2 ** targetLevel);
  if (id === 'shipyard') return speedGain('Vitesse chantier', 1 + level, 1 + targetLevel);
  if (id === 'researchLab') return speedGain('Vitesse recherche', 1 + level, 1 + targetLevel);
  if (id === 'terraformer') {
    return { headline: '+5 champs', detail: `Occupe 1 champ`, tone: 'good' };
  }

  const before = computePlanetEconomy(catalog, planet, empire.research, undefined, world.tuning, world.adminEvents);
  const projected = {
    ...planet,
    buildings: exemplar === 0 ? { ...planet.buildings, [id]: targetLevel } : planet.buildings,
  };
  if (exemplar > 0) {
    // Exemplaire supplémentaire ciblé (modernisation du plus bas) : le
    // niveau vit dans `buildingsExtra`, pas dans `buildings`.
    const extra = (planet.buildingsExtra?.[id] ?? []).slice();
    extra[exemplar - 1] = targetLevel;
    projected.buildingsExtra = { ...planet.buildingsExtra, [id]: extra };
  }
  const after = computePlanetEconomy(catalog, projected, empire.research, undefined, world.tuning, world.adminEvents);

  if (def.production !== undefined) {
    const resource = def.production.resource;
    const from = Math.round(before.ratesMilli[resource] / 1000);
    const to = Math.round(after.ratesMilli[resource] / 1000);
    const delta = to - from;
    const energyDelta = after.energyConsumed - before.energyConsumed;
    const ratio =
      after.energyConsumed > 0 ? Math.min(1, after.energyProduced / after.energyConsumed) : 1;
    return {
      headline: `${delta >= 0 ? '+' : ''}${formatAmount(delta)} ${RESOURCE_LABELS[resource]}/h`,
      production: { resource, perHour: delta, blocked: ratio < 1 },
      energyDelta,
      detail: `${formatRate(from)} → ${formatRate(to)}`,
      side:
        energyDelta > 0
          ? {
              text: `−${formatAmount(energyDelta)} énergie/h`,
              tone: ratio < 1 ? 'warn' : 'default',
            }
          : undefined,
      tone: delta > 0 ? 'good' : 'warn',
    };
  }

  if (def.energyProduction !== undefined) {
    const from = Math.round(before.energyProduced);
    const to = Math.round(after.energyProduced);
    const delta = to - from;
    const deutDelta = Math.round((after.ratesMilli.deuterium - before.ratesMilli.deuterium) / 1000);
    return {
      headline: `+${formatAmount(delta)} énergie/h`,
      production: { resource: 'energy', perHour: delta, blocked: false },
      detail: `${formatAmount(from)} → ${formatAmount(to)} énergie/h`,
      side:
        deutDelta < 0 ? { text: `−${formatAmount(-deutDelta)} deut/h`, tone: 'warn' } : undefined,
      tone: 'good',
    };
  }

  return null;
}

const RESOURCE_BUILDINGS: readonly BuildingId[] = [
  'metalMine',
  'crystalMine',
  'deuteriumSynthesizer',
  'solarPlant',
  'fusionReactor',
  'metalStorage',
  'crystalStorage',
  'deuteriumTank',
];

const INFRASTRUCTURE_BUILDINGS: readonly BuildingId[] = [
  'roboticsFactory',
  'naniteFactory',
  'shipyard',
  'researchLab',
  'terraformer',
  'llmCore',
];


/** Parc multi-exemplaires d'un bâtiment (D129) : achat et modernisation. */
function multiView(
  world: World,
  planet: Planet,
  id: BuildingId,
): MultiBuildView {
  const count = exemplarCount(planet, id);
  const pending = pendingCopies(planet, id);
  const nextNumber = count + pending + 1;
  const firstCost = copyCost(catalog, id, nextNumber);
  const freeFields = Math.max(
    0,
    totalFields(planet) - (usedFields(planet) + queuedFieldReservation(planet)),
  );
  const capLeft = Math.max(0, MAX_EXEMPLARS - (count + pending));
  const maxByFields = Math.min(capLeft, freeFields);
  let copyMax = 0;
  let running = { metal: 0, crystal: 0, deuterium: 0 };
  for (let index = 0; index < maxByFields; index += 1) {
    const cost = copyCost(catalog, id, nextNumber + index);
    const next = {
      metal: running.metal + cost.metal * 1000,
      crystal: running.crystal + cost.crystal * 1000,
      deuterium: running.deuterium + cost.deuterium * 1000,
    };
    if (
      next.metal > planet.resources.metal ||
      next.crystal > planet.resources.crystal ||
      next.deuterium > planet.resources.deuterium
    ) {
      break;
    }
    running = next;
    copyMax += 1;
  }
  const copyReason =
    capLeft === 0
      ? 'Plafond de 15 exemplaires atteint'
      : freeFields === 0
        ? 'Aucun champ libre'
        : copyMax === 0
          ? 'Ressources insuffisantes'
          : null;
  const lowest = lowestProjectedExemplar(planet, id);
  const targetLevel = lowest.level + 1;
  const modernizeCost = buildingCost(catalog, id, targetLevel);
  const modernizeAffordable =
    planet.resources.metal >= modernizeCost.metal * 1000 &&
    planet.resources.crystal >= modernizeCost.crystal * 1000 &&
    planet.resources.deuterium >= modernizeCost.deuterium * 1000;
  const levels = buildingExemplars(planet, id);
  const minLevel = Math.min(...levels);
  const maxLevel = Math.max(...levels);
  const waveCheck = checkModernizeWave(world, catalog, planet, id, tutorialAssistActive());
  const wave =
    waveCheck.exemplars !== undefined &&
    waveCheck.exemplars.length > 0 &&
    waveCheck.cost !== undefined &&
    waveCheck.durationMs !== undefined &&
    waveCheck.targetLevel !== undefined
      ? {
          count: waveCheck.exemplars.length,
          targetLevel: waveCheck.targetLevel,
          cost: costMilli(waveCheck.cost),
          durationMs: waveCheck.durationMs,
          affordable: waveCheck.ok,
          reason: waveCheck.ok ? null : (waveCheck.reason ?? 'Indisponible'),
        }
      : null;
  const productionPerHour = activeExemplarLevels(planet, id, world.nowMs).reduce((total, level) => {
    return (
      total +
      (id === 'solarPlant'
        ? solarEnergyPerHour(catalog, level)
        : mineRatePerHour(catalog, id, level, planet.maxTemp))
    );
  }, 0);
  const marginalPerHour =
    id === 'solarPlant'
      ? solarEnergyPerHour(catalog, 1)
      : mineRatePerHour(catalog, id, 1, planet.maxTemp);
  return {
    count,
    max: MAX_EXEMPLARS,
    minLevel,
    maxLevel,
    levels,
    queuedModernize: queuedModernizeIndices(planet, id),
    wave,
    pending,
    nextNumber,
    copyCost: costMilli(firstCost),
    copyMax,
    copyReason,
    modernize: {
      exemplar: lowest.index,
      level: lowest.level,
      targetLevel,
      cost: costMilli(modernizeCost),
      durationMs: buildingDurationMs(
        world,
        buildingTimeMs(catalog, id, targetLevel, planet.buildings.roboticsFactory, planet.buildings.naniteFactory),
      ),
      affordable: modernizeAffordable,
      reason: modernizeAffordable ? null : 'Ressources insuffisantes',
    },
    stopped: stoppedExemplar(planet, id, world.nowMs),
    productionPerHour,
    marginalPerHour,
  };
}

export function buildOptions(world: World, planet: Planet): BuildOption[] {
  const assist = tutorialAssistActive();
  const empire = world.empires[planet.ownerId];
  if (empire === undefined) return [];
  const economy = computePlanetEconomy(catalog, planet, empire.research, undefined, world.tuning, world.adminEvents);
  const options: BuildOption[] = [];
  for (const id of [...RESOURCE_BUILDINGS, ...INFRASTRUCTURE_BUILDINGS]) {
    const def = catalog.buildings[id];
    if (id === 'researchLab' && capitalPlanet(world, empire.id).id !== planet.id) {
      // Le laboratoire n'est utile que sur la capitale pour cette version.
      continue;
    }
    if (id === 'llmCore' && capitalPlanet(world, empire.id).id !== planet.id) {
      // Le LLM est unique par empire et vit sur la capitale.
      continue;
    }
    const targetLevel = nextBuildingLevel(planet, id);
    // Bâtiment multi : l'action principale « Moderniser » cible l'exemplaire
    // le plus bas, pas l'exemplaire 1 ; coût, durée et gain suivent cette
    // cible. `targetLevel` reste le niveau de l'exemplaire 1 pour la
    // pré-commande, qui utilise encore `enqueueBuilding`.
    const actionLevel = isMultiBuilding(id) ? lowestExemplar(planet, id).level + 1 : targetLevel;
    const cost = buildingCost(catalog, id, actionLevel);
    const costMilliValue = costMilli(cost);
    const requirementsMet = meetsRequirements(catalog, empire, planet, def.prerequisites);
    const extraField = id === 'terraformer' ? 4 : 0;
    const fieldsOk = availableFields(planet) + extraField >= 1;
    const durationMs = buildingDurationMs(
      world,
      buildingTimeMs(catalog, id, actionLevel, planet.buildings.roboticsFactory, planet.buildings.naniteFactory),
    );
    const blockers: string[] = [];
    const requirements = requirementStatuses(def, planet, empire);
    const missing = missingRequirementLabels(def, planet, empire);
    if (missing.length > 0) blockers.push(`Prérequis : ${missing.join(', ')}`);
    if (!fieldsOk) blockers.push('Champs insuffisants');
    if (!assist && !has(planet.resources, costMilliValue))
      blockers.push('Ressources insuffisantes');
    const wait = has(planet.resources, costMilliValue)
      ? { readyInMs: 0, waitingFor: null }
      : timeUntilAffordable(planet.resources, economy.ratesMilli, costMilliValue);
    const canPreorder = requirementsMet && fieldsOk;
    const quote = canPreorder ? preorderQuote(world, catalog, planet, id) : null;
    options.push({
      id,
      name: def.name,
      effect: def.effect,
      level: planet.buildings[id],
      targetLevel,
      cost: assist ? { metal: 0, crystal: 0, deuterium: 0 } : costMilliValue,
      durationMs: assist ? Math.min(durationMs, TUTORIAL_ASSIST_MS) : durationMs,
      affordable: assist || has(planet.resources, costMilliValue),
      requirementsMet,
      fieldsOk,
      blockers,
      requirements,
      gain: buildingGain(
        world,
        planet,
        id,
        actionLevel,
        isMultiBuilding(id) ? lowestExemplar(planet, id).index : 0,
      ),
      readyInMs: wait.readyInMs,
      waitingFor: wait.waitingFor,
      lockDepth: requirementsMet
        ? fieldsOk
          ? 0
          : 1
        : Math.max(1, requirementGap(def, planet, empire)),
      multi: isMultiBuilding(id) ? multiView(world, planet, id) : undefined,
      preorder:
        quote === null
          ? null
          : quote.ok
            ? {
                available: true,
                tokensCost: quote.tokensCost,
                reason: null,
                startInMs: Math.max(0, quote.startAtMs - world.nowMs),
              }
            : {
                available: false,
                tokensCost: quote.tokensCost ?? 0,
                reason: quote.message,
                startInMs: 0,
              },
    });
  }
  return options;
}

export function techOptions(world: World, empireId: number): TechOption[] {
  const assist = tutorialAssistActive();
  const empire = world.empires[empireId];
  if (empire === undefined) return [];
  const capital = capitalPlanet(world, empireId);
  const labLevel = laboratoryLevel(world, empireId);
  return RESEARCH_IDS.map((id: ResearchId) => {
    const def = catalog.research[id];
    const level = empire.research[id] + 1;
    const cost = researchCost(catalog, id, level);
    const costMilliValue = costMilli(cost);
    const requirementsMet = meetsRequirements(catalog, empire, capital, def.prerequisites);
    const labOk = labLevel >= def.laboratory;
    const blockers: string[] = [];
    const requirements = dedupeRequirements([
      {
        key: `lab:${def.laboratory}`,
        label: `Labo ${def.laboratory}`,
        met: labOk,
        route: 'buildings',
      },
      ...requirementStatuses(def, capital, empire),
    ]);
    const missing = requirementStatuses(def, capital, empire)
      .filter((status) => !status.met)
      .map((status) => status.label);
    if (missing.length > 0) blockers.push(`Prérequis : ${missing.join(', ')}`);
    if (!labOk) blockers.push(`Laboratoire niveau ${def.laboratory} requis`);
    if (empire.researchOrder !== null) blockers.push('Recherche déjà en cours');
    if (!assist && !has(capital.resources, costMilliValue))
      blockers.push('Ressources insuffisantes (capitale)');
    const economy = computePlanetEconomy(catalog, capital, empire.research, undefined, world.tuning, world.adminEvents);
    const wait = has(capital.resources, costMilliValue)
      ? { readyInMs: 0, waitingFor: null }
      : timeUntilAffordable(capital.resources, economy.ratesMilli, costMilliValue);
    return {
      id,
      name: def.name,
      effect: def.effect,
      level: empire.research[id],
      targetLevel: level,
      cost: assist ? { metal: 0, crystal: 0, deuterium: 0 } : costMilliValue,
      durationMs: assist
        ? Math.min(
            divPctFloor(researchTimeMs(catalog, id, level, labLevel), world.tuning.researchSpeedPct),
            TUTORIAL_ASSIST_MS,
          )
        : divPctFloor(researchTimeMs(catalog, id, level, labLevel), world.tuning.researchSpeedPct),
      affordable: assist || has(capital.resources, costMilliValue),
      requirementsMet,
      labOk,
      laboratory: def.laboratory,
      laboratoryLevel: labLevel,
      blockers,
      requirements,
      readyInMs: wait.readyInMs,
      waitingFor: wait.waitingFor,
      lockDepth:
        requirementsMet && labOk
          ? 0
          : Math.max(
              1,
              requirementGap(def, capital, empire),
              labOk ? 0 : def.laboratory - labLevel,
            ),
    };
  });
}

function unitBlockers(world: World, planet: Planet, id: UnitId, count: number): string[] {
  const empire = world.empires[planet.ownerId];
  if (empire === undefined) return ['Empire inconnu'];
  const isShip = (SHIP_IDS as readonly string[]).includes(id);
  const def = isShip
    ? catalog.ships[id as keyof typeof catalog.ships]
    : catalog.defenses[id as keyof typeof catalog.defenses];
  const blockers: string[] = [];
  if (!Number.isInteger(count) || count < 1) blockers.push('Quantité invalide');
  const missing = missingRequirementLabels(def, planet, empire);
  if (missing.length > 0) blockers.push(`Prérequis : ${missing.join(', ')}`);
  if (planet.buildings.shipyard < def.shipyard) {
    blockers.push(`Chantier spatial niveau ${def.shipyard} requis`);
  }
  const cap = 'maxPerPlanet' in def ? def.maxPerPlanet : undefined;
  if (cap !== undefined) {
    const queued = planet.shipyardQueue
      .filter((order) => order.unitId === id)
      .reduce((sum, order) => sum + order.count, 0);
    const owned = planet.defenses[id as keyof typeof planet.defenses] ?? 0;
    if (owned + queued + count > cap) {
      blockers.push(
        cap === 1 ? 'Un seul dôme de ce type' : `${cap} maximum par planète (${owned + queued} déjà)`,
      );
    }
  }
  if (id === 'miningDrone') {
    const droneCap = miningDroneCap(planet);
    const queued = planet.shipyardQueue
      .filter((order) => order.unitId === 'miningDrone')
      .reduce((sum, order) => sum + order.count, 0);
    const owned = planet.ships.miningDrone ?? 0;
    if (owned + queued + count > droneCap) {
      blockers.push(`${droneCap} maximum (10 × mines, ${owned + queued} déjà)`);
    }
  }
  const unit = unitCost(catalog, id);
  const total = {
    metal: unit.metal * count * 1000,
    crystal: unit.crystal * count * 1000,
    deuterium: unit.deuterium * count * 1000,
  };
  if (!tutorialAssistActive() && !has(planet.resources, total))
    blockers.push('Ressources insuffisantes');
  return blockers;
}

export function unitPreview(
  world: World,
  planetId: number,
  id: UnitId,
  count: number,
): UnitPreview {
  const planet = world.planets.find((item) => item.id === planetId);
  if (planet === undefined) {
    return {
      unitId: id,
      count,
      cost: { metal: 0, crystal: 0, deuterium: 0 },
      durationMs: 0,
      affordable: false,
      unlocked: false,
      requirementsMet: false,
      blockers: ['Planète inconnue'],
      requirements: [],
      readyInMs: null,
      waitingFor: null,
      lockDepth: 1,
      maxCount: 1,
    };
  }
  const isShip = (SHIP_IDS as readonly string[]).includes(id);
  const def = isShip
    ? catalog.ships[id as keyof typeof catalog.ships]
    : catalog.defenses[id as keyof typeof catalog.defenses];
  const empire = world.empires[planet.ownerId];
  const cost = {
    metal: def.cost.metal * count * 1000,
    crystal: def.cost.crystal * count * 1000,
    deuterium: def.cost.deuterium * count * 1000,
  };
  const blockers = unitBlockers(world, planet, id, count);
  const shipyardOk = planet.buildings.shipyard >= def.shipyard;
  const prerequisitesMet =
    empire !== undefined && meetsRequirements(catalog, empire, planet, def.prerequisites);
  const requirementsMet = shipyardOk && prerequisitesMet;
  const requirements = dedupeRequirements([
    {
      key: `b:shipyard:${def.shipyard}`,
      label: `Chantier ${def.shipyard}`,
      met: shipyardOk,
      route: 'buildings',
    },
    ...(empire === undefined ? [] : requirementStatuses(def, planet, empire)),
  ]);
  const economy =
    empire === undefined ? null : computePlanetEconomy(catalog, planet, empire.research, undefined, world.tuning, world.adminEvents);
  const limits: number[] = [];
  for (const key of RESOURCE_KEYS) {
    const unitCostMilli = def.cost[key] * 1000;
    if (unitCostMilli > 0) limits.push(Math.floor(planet.resources[key] / unitCostMilli));
  }
  let maxCount = limits.length === 0 ? 1 : Math.min(...limits);
  const cap = 'maxPerPlanet' in def ? def.maxPerPlanet : undefined;
  if (cap !== undefined) {
    const queued = planet.shipyardQueue
      .filter((order) => order.unitId === id)
      .reduce((sum, order) => sum + order.count, 0);
    const owned = planet.defenses[id as keyof typeof planet.defenses] ?? 0;
    maxCount = Math.min(maxCount, Math.max(1, cap - owned - queued));
  }
  if (id === 'miningDrone') {
    const droneCap = miningDroneCap(planet);
    const queued = planet.shipyardQueue
      .filter((order) => order.unitId === 'miningDrone')
      .reduce((sum, order) => sum + order.count, 0);
    const owned = planet.ships.miningDrone ?? 0;
    maxCount = Math.min(maxCount, Math.max(1, droneCap - owned - queued));
  }
  maxCount = Math.max(1, Math.min(maxCount, 1_000_000));
  const affordable = has(planet.resources, cost);
  const wait = affordable
    ? { readyInMs: 0, waitingFor: null }
    : economy === null
      ? { readyInMs: null, waitingFor: null }
      : timeUntilAffordable(planet.resources, economy.ratesMilli, cost);
  const assist = tutorialAssistActive();
  return {
    unitId: id,
    count,
    cost: assist ? { metal: 0, crystal: 0, deuterium: 0 } : cost,
    durationMs: assist
      ? Math.min(
          divPctFloor(
            unitTimeMs(catalog, id, planet.buildings.shipyard, planet.buildings.naniteFactory),
            world.tuning.shipyardSpeedPct,
          ) * count,
          TUTORIAL_ASSIST_MS,
        )
      : divPctFloor(
          unitTimeMs(catalog, id, planet.buildings.shipyard, planet.buildings.naniteFactory),
          world.tuning.shipyardSpeedPct,
        ) * count,
    affordable: assist || affordable,
    unlocked: blockers.length === 0,
    requirementsMet,
    blockers,
    requirements,
    readyInMs: wait.readyInMs,
    waitingFor: wait.waitingFor,
    lockDepth: requirementsMet
      ? 0
      : Math.max(
          1,
          shipyardOk ? 0 : def.shipyard - planet.buildings.shipyard,
          empire === undefined ? 1 : requirementGap(def, planet, empire),
        ),
    maxCount,
  };
}

function unitOption(
  world: World,
  planet: Planet,
  id: UnitId,
  kind: 'ship' | 'defense',
): UnitOption {
  const def =
    kind === 'ship'
      ? catalog.ships[id as keyof typeof catalog.ships]
      : catalog.defenses[id as keyof typeof catalog.defenses];
  const preview = unitPreview(world, planet.id, id, 1);
  return {
    ...preview,
    name: def.name,
    kind,
  };
}

export function fleetPreview(
  world: World,
  playerEmpireId: number,
  input: FlightInput,
): FlightPreviewView | { error: string } {
  const origin = world.planets.find((planet) => planet.id === input.originPlanetId);
  if (origin === undefined) return { error: 'Planète d’origine inconnue' };
  if (origin.ownerId !== playerEmpireId) return { error: 'Planète étrangère' };
  const empire = world.empires[playerEmpireId];
  if (empire === undefined) return { error: 'Empire inconnu' };
  if (totalShips(input.ships) === 0) return { error: 'Flotte vide' };
  for (const [id, count] of Object.entries(input.ships) as [ShipId, number][]) {
    if ((count ?? 0) > 0 && catalog.ships[id].speed <= 0) {
      return { error: `${catalog.ships[id].name} reste sur la planète.` };
    }
  }
  for (const [id, count] of Object.entries(input.ships) as [ShipId, number][]) {
    if ((count ?? 0) > origin.ships[id]) return { error: `Pas assez de ${id}` };
  }
  if (activeFleetCount(world, playerEmpireId) >= fleetSlots(empire)) {
    return { error: 'Aucun slot de flotte libre' };
  }
  const targetPlanet =
    input.target.planetId === null
      ? undefined
      : world.planets.find((planet) => planet.id === input.target.planetId);
  if (input.mission === 'colonize') {
    if ((input.ships.colonyShip ?? 0) < 1) return { error: 'Vaisseau colon requis' };
    if (input.target.planetId !== null) return { error: 'Cible occupée' };
    const free = world.planets.every(
      (planet) =>
        planet.coord.galaxy !== input.target.coord.galaxy ||
        planet.coord.system !== input.target.coord.system ||
        planet.coord.position !== input.target.coord.position,
    );
    if (!free) return { error: 'Coordonnée occupée' };
    const required = astrophysicsForPosition(input.target.coord.position);
    if (empire.research.astrophysics < required) {
      return { error: `Astrophysique ${required} requise pour cette position` };
    }
    if (!canColonize(world, empire)) return { error: 'Limite de colonies atteinte' };
  } else if (input.mission === 'expedition') {
    if (input.target.planetId !== null) return { error: 'Expédition sans planète cible' };
    if (input.target.coord.position !== 16)
      return { error: 'Position 16 requise pour une expédition' };
  } else if (input.mission === 'recycle') {
    if ((input.ships.recycler ?? 0) < 1) return { error: 'Recycleur requis' };
    const field = findDebrisField(world, input.target.coord);
    if (field === undefined || debrisValue(field) <= 0) {
      return { error: 'Aucun champ de débris à cette coordonnée' };
    }
  } else if (input.mission === 'station') {
    if (targetPlanet === undefined) return { error: 'Planète cible inconnue' };
    if (targetPlanet.ownerId !== playerEmpireId) {
      const relation = empire.relations[String(targetPlanet.ownerId)];
      if (relation?.state !== 'alliance')
        return { error: 'Stationnement sur une planète alliée uniquement' };
    }
  } else if (input.mission === 'espionage') {
    if (targetPlanet === undefined) return { error: 'Planète cible inconnue' };
    if (targetPlanet.ownerId === playerEmpireId)
      return { error: 'Espionnage de sa propre planète impossible' };
    if ((input.ships.espionageProbe ?? 0) < 1) return { error: 'Sonde requise' };
  } else {
    if (targetPlanet === undefined) return { error: 'Planète cible inconnue' };
    if (input.mission === 'attack' && targetPlanet.ownerId === playerEmpireId) {
      return { error: 'Impossible d’attaquer sa propre planète' };
    }
    if (
      input.mission === 'transport' &&
      totalShips(input.ships) > 0 &&
      input.cargo.metal + input.cargo.crystal + input.cargo.deuterium > 0 &&
      (input.cargo.metal > origin.resources.metal ||
        input.cargo.crystal > origin.resources.crystal ||
        input.cargo.deuterium > origin.resources.deuterium)
    ) {
      return { error: 'Cargaison indisponible' };
    }
  }
  try {
    const preview = previewFlight(
      catalog,
      empire.research,
      origin.coord,
      input.target.coord,
      input.ships,
      input.speedPercent,
      world.tuning.fleetSpeedPct,
      cargoBonusPctOf(empire),
    );
    if (input.mission !== 'transport' && totalShips(input.ships) > 0) {
      const cargo = input.cargo.metal + input.cargo.crystal + input.cargo.deuterium;
      if (cargo > 0) return { error: 'Cargaison réservée au transport' };
    }
    if (origin.resources.deuterium < preview.fuelMilli) return { error: 'Carburant insuffisant' };
    const cargoTotal = input.cargo.metal + input.cargo.crystal + input.cargo.deuterium;
    if (cargoTotal > preview.cargoCapacityMilli) return { error: 'Cargaison au-delà de la soute' };
    return {
      distance: preview.distance,
      travelMs: preview.travelMs,
      returnMs: preview.returnMs,
      fuelMilli: preview.fuelMilli,
      cargoCapacityMilli: preview.cargoCapacityMilli,
      slowestSpeed: preview.slowestSpeed,
    };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

export function buildPreviews(world: World, playerEmpireId: number, planetId: number): Previews {
  const planet = world.planets.find((item) => item.id === planetId);
  if (planet === undefined) throw new Error('buildPreviews: planète inconnue');
  const empire = world.empires[playerEmpireId];
  if (empire === undefined) throw new Error('buildPreviews: empire inconnu');
  const economy = computePlanetEconomy(catalog, planet, empire.research, undefined, world.tuning, world.adminEvents);
  const caps = planetCapacity(catalog, planet);
  const modules: ModulePreview[] = MICRO_MODULE_IDS.map((id) => {
    const def = MICRO_MODULES[id];
    const check = checkBuyModule(world, catalog, empire, planet, id);
    return {
      id,
      scope: def.scope,
      screen: def.screen,
      name: def.name,
      bonusLabel: def.bonusLabel,
      level: check.level,
      maxLevel: check.maxLevel,
      cost: costMilli(check.cost),
      affordable: check.ok,
      reason: check.ok ? null : (check.reason ?? 'Indisponible'),
    };
  });
  return {
    version: world.nowMs,
    planetId,
    buildings: buildOptions(world, planet),
    research: techOptions(world, playerEmpireId),
    ships: SHIP_IDS.map((id) => unitOption(world, planet, id, 'ship')),
    defenses: DEFENSE_IDS.map((id) => unitOption(world, planet, id, 'defense')),
    energy: {
      produced: economy.energyProduced,
      consumed: economy.energyConsumed,
      ratio:
        economy.energyConsumed > 0
          ? Math.min(1, economy.energyProduced / economy.energyConsumed)
          : 1,
    },
    storage: caps,
    production: economy.ratesMilli,
    fill: {
      metal: caps.metal > 0 ? planet.resources.metal / caps.metal : 0,
      crystal: caps.crystal > 0 ? planet.resources.crystal / caps.crystal : 0,
      deuterium: caps.deuterium > 0 ? planet.resources.deuterium / caps.deuterium : 0,
    },
    usedFields: usedFields(planet),
    availableFields: availableFields(planet),
    laboratoryLevel: laboratoryLevel(world, playerEmpireId),
    fleetSlots: fleetSlots(empire),
    activeFleets: activeFleetCount(world, playerEmpireId),
    modules,
  };
}

export function shipStats(
  id: ShipId,
  world: World,
  empireId: number,
): {
  structure: number;
  shield: number;
  attack: number;
  cargo: number;
  speed: number;
  fuel: number;
} {
  const empire = world.empires[empireId];
  const def = catalog.ships[id];
  if (empire === undefined) {
    return {
      structure: def.structure,
      shield: def.shield,
      attack: def.attack,
      cargo: def.cargo,
      speed: def.speed,
      fuel: def.fuel,
    };
  }
  const effective = shipEffectiveStats(catalog, id, empire.research);
  return {
    structure: def.structure,
    shield: def.shield,
    attack: def.attack,
    cargo: def.cargo,
    speed: effective.speed,
    fuel: effective.fuel,
  };
}

export function planetList(world: World, empireId: number): Planet[] {
  return empirePlanets(world, empireId);
}

export function distanceLabel(coord: Coord): string {
  return `${coord.galaxy}:${coord.system}:${coord.position}`;
}

export { catalog };
