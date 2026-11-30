import {
  DEFENSE_IDS,
  RESEARCH_IDS,
  SHIP_IDS,
  catalog,
  type BuildingId,
  type ResearchId,
  type ShipId,
  type UnitId,
  type Requirement,
} from '@ogame/data';
import { tutorialAssistActive } from '../tutorial.ts';
import {
  activeFleetCount,
  astrophysicsForPosition,
  availableFields,
  buildingCost,
  buildingTimeMs,
  canColonize,
  capitalPlanet,
  computePlanetEconomy,
  empirePlanets,
  fleetSlots,
  findDebrisField,
  debrisValue,
  laboratoryLevel,
  meetsRequirements,
  planetCapacity,
  previewFlight,
  queuedBuildingLevels,
  researchCost,
  researchTimeMs,
  shipEffectiveStats,
  totalShips,
  unitCost,
  unitTimeMs,
  usedFields,
} from '@ogame/sim';
import type { Planet, ResourcesMilli, World, Coord } from '@ogame/sim';
import type {
  BuildOption,
  FlightInput,
  FlightPreviewView,
  Previews,
  TechOption,
  UnitOption,
  UnitPreview,
} from './types.ts';

const costMilli = (cost: { metal: number; crystal: number; deuterium: number }): ResourcesMilli => ({
  metal: cost.metal * 1000,
  crystal: cost.crystal * 1000,
  deuterium: cost.deuterium * 1000,
});

const has = (res: ResourcesMilli, cost: ResourcesMilli): boolean =>
  res.metal >= cost.metal && res.crystal >= cost.crystal && res.deuterium >= cost.deuterium;


function missingRequirementLabels(
  def: { prerequisites: readonly Requirement[] },
  planet: Planet,
  empire: { research: Record<string, number> },
): string[] {
  const missing: string[] = [];
  for (const req of def.prerequisites) {
    if (req.kind === 'building') {
      const level = planet.buildings[req.id];
      if (level < req.level) {
        missing.push(`${catalog.buildings[req.id].name} niveau ${req.level}`);
      }
    } else if (req.kind === 'research') {
      const level = empire.research[req.id] ?? 0;
      if (level < req.level) {
        missing.push(`${catalog.research[req.id].name} niveau ${req.level}`);
      }
    } else if (req.kind === 'moon') {
      missing.push('Une lune');
    }
  }
  return missing;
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
  'allianceDepot',
];

export function buildOptions(world: World, planet: Planet): BuildOption[] {
  const assist = tutorialAssistActive();
  const empire = world.empires[planet.ownerId];
  if (empire === undefined) return [];
  const options: BuildOption[] = [];
  for (const id of [...RESOURCE_BUILDINGS, ...INFRASTRUCTURE_BUILDINGS]) {
    const def = catalog.buildings[id];
    if (id === 'researchLab' && capitalPlanet(world, empire.id).id !== planet.id) {
      // Le laboratoire n'est utile que sur la capitale pour cette version.
      continue;
    }
    const targetLevel = planet.buildings[id] + 1;
    const cost = buildingCost(catalog, id, targetLevel);
    const costMilliValue = costMilli(cost);
    const requirementsMet = meetsRequirements(catalog, empire, planet, def.prerequisites);
    const extraField = id === 'terraformer' ? 4 : 0;
    const fieldsOk = availableFields(planet) + extraField >= 1;
    const durationMs = buildingTimeMs(
      catalog,
      id,
      targetLevel,
      planet.buildings.roboticsFactory,
      planet.buildings.naniteFactory,
    );
    const blockers: string[] = [];
    const missing = missingRequirementLabels(def, planet, empire);
    if (missing.length > 0) blockers.push(`Prérequis : ${missing.join(', ')}`);
    if (queuedBuildingLevels(planet, id) > 0) blockers.push('Déjà en file de construction');
    if (!fieldsOk) blockers.push('Champs insuffisants');
    if (!assist && !has(planet.resources, costMilliValue)) blockers.push('Ressources insuffisantes');
    options.push({
      id,
      name: def.name,
      effect: def.effect,
      level: planet.buildings[id],
      targetLevel,
      cost: costMilliValue,
      durationMs,
      affordable: assist || has(planet.resources, costMilliValue),
      requirementsMet,
      fieldsOk,
      blockers,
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
    const missing = missingRequirementLabels(def, capital, empire);
    if (missing.length > 0) blockers.push(`Prérequis : ${missing.join(', ')}`);
    if (!labOk) blockers.push(`Laboratoire niveau ${def.laboratory} requis`);
    if (empire.researchOrder !== null) blockers.push('Recherche déjà en cours');
    if (!assist && !has(capital.resources, costMilliValue)) blockers.push('Ressources insuffisantes (capitale)');
    return {
      id,
      name: def.name,
      effect: def.effect,
      level: empire.research[id],
      targetLevel: level,
      cost: costMilliValue,
      durationMs: researchTimeMs(catalog, id, level, labLevel),
      affordable: assist || has(capital.resources, costMilliValue),
      requirementsMet,
      labOk,
      laboratory: def.laboratory,
      laboratoryLevel: labLevel,
      blockers,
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
  if (id === 'smallShieldDome' || id === 'largeShieldDome') {
    const queued = planet.shipyardQueue
      .filter((order) => order.unitId === id)
      .reduce((sum, order) => sum + order.count, 0);
    if (planet.defenses[id] + queued > 0) blockers.push('Un seul dôme de ce type');
    if (count > 1) blockers.push('Un seul dôme de ce type');
  }
  const unit = unitCost(catalog, id);
  const total = {
    metal: unit.metal * count * 1000,
    crystal: unit.crystal * count * 1000,
    deuterium: unit.deuterium * count * 1000,
  };
  if (!tutorialAssistActive() && !has(planet.resources, total)) blockers.push('Ressources insuffisantes');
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
      blockers: ['Planète inconnue'],
    };
  }
  const def = unitCost(catalog, id);
  const cost = {
    metal: def.metal * count * 1000,
    crystal: def.crystal * count * 1000,
    deuterium: def.deuterium * count * 1000,
  };
  const blockers = unitBlockers(world, planet, id, count);
  return {
    unitId: id,
    count,
    cost,
    durationMs:
      unitTimeMs(catalog, id, planet.buildings.shipyard, planet.buildings.naniteFactory) * count,
    affordable: tutorialAssistActive() || has(planet.resources, cost),
    unlocked: blockers.length === 0,
    blockers,
  };
}

function unitOption(world: World, planet: Planet, id: UnitId, kind: 'ship' | 'defense'): UnitOption {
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
    if (input.target.coord.position !== 16) return { error: 'Position 16 requise pour une expédition' };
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
      if (relation?.state !== 'alliance') return { error: 'Stationnement sur une planète alliée uniquement' };
    }
  } else if (input.mission === 'espionage') {
    if (targetPlanet === undefined) return { error: 'Planète cible inconnue' };
    if (targetPlanet.ownerId === playerEmpireId) return { error: 'Espionnage de sa propre planète impossible' };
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
  const economy = computePlanetEconomy(catalog, planet, empire.research);
  const caps = planetCapacity(catalog, planet);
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
  };
}

export function shipStats(id: ShipId, world: World, empireId: number): {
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
