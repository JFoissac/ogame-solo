import type { BuildingId, Catalog, DefenseId, ResearchId, ShipId, UnitId } from '@ogame/data';
import {
  computePlanetEconomy,
  planetCapacity,
} from '../economy.ts';
import {
  buildingCost,
  mineRatePerHour,
  researchCost,
  unitCost,
} from '../formulas.ts';
import { cargoCapacity, findPlanetAt, isFreeCoordinate, launchFleet, previewFlight } from '../flight.ts';
import { accruePlanetWithRetention } from '../retention.ts';
import { mix32 } from '../rng.ts';
import { meetsRequirements, availableFields, capitalPlanet, canColonize } from '../rules.ts';
import * as rulesModule from '../rules.ts';
import { empirePlanets } from '../state.ts';
import type { Empire, Personality, Planet, ResourcesMilli, World } from '../types.ts';
import { COMBAT_SHIPS } from './combatShips.ts';
import { personalityOf } from './personalities.ts';
import { maybeRaid } from './raidOps.ts';
export * from './raidOps.ts';

const BUILD_CANDIDATES: readonly BuildingId[] = [
  'metalMine',
  'crystalMine',
  'deuteriumSynthesizer',
  'solarPlant',
  'fusionReactor',
  'metalStorage',
  'crystalStorage',
  'deuteriumTank',
  'roboticsFactory',
  'shipyard',
  'researchLab',
  'naniteFactory',
  'terraformer',
];

const SHIP_BATCH_CAP: Partial<Record<ShipId, number>> = {
  lightFighter: 8,
  heavyFighter: 4,
  cruiser: 2,
  battleship: 1,
  battlecruiser: 1,
  bomber: 1,
  destroyer: 1,
  reaper: 1,
  deathstar: 1,
};

interface ResearchGoal {
  readonly id: ResearchId;
  readonly target: number;
}

const RESEARCH_PLANS: Readonly<Record<string, readonly ResearchGoal[]>> = {
  miner: [
    { id: 'energyTechnology', target: 6 },
    { id: 'combustionDrive', target: 6 },
    { id: 'impulseDrive', target: 3 },
    { id: 'astrophysics', target: 4 },
    { id: 'computerTechnology', target: 6 },
    { id: 'computerTechnology', target: 10 },
    { id: 'energyTechnology', target: 12 },
    { id: 'laserTechnology', target: 6 },
    { id: 'armourTechnology', target: 6 },
    { id: 'espionageTechnology', target: 4 },
    { id: 'impulseDrive', target: 3 },
    { id: 'astrophysics', target: 4 },
    { id: 'shieldingTechnology', target: 4 },
    { id: 'ionTechnology', target: 5 },
    { id: 'hyperspaceTechnology', target: 5 },
    { id: 'plasmaTechnology', target: 5 },
  ],
  raider: [
    { id: 'combustionDrive', target: 6 },
    { id: 'impulseDrive', target: 3 },
    { id: 'astrophysics', target: 3 },
    { id: 'computerTechnology', target: 6 },
    { id: 'computerTechnology', target: 10 },
    { id: 'energyTechnology', target: 12 },
    { id: 'weaponsTechnology', target: 6 },
    { id: 'laserTechnology', target: 6 },
    { id: 'impulseDrive', target: 4 },
    { id: 'ionTechnology', target: 4 },
    { id: 'espionageTechnology', target: 4 },
    { id: 'hyperspaceDrive', target: 5 },
    { id: 'hyperspaceTechnology', target: 5 },
    { id: 'astrophysics', target: 3 },
    { id: 'shieldingTechnology', target: 4 },
    { id: 'armourTechnology', target: 6 },
  ],
  explorer: [
    { id: 'combustionDrive', target: 6 },
    { id: 'espionageTechnology', target: 4 },
    { id: 'impulseDrive', target: 3 },
    { id: 'astrophysics', target: 5 },
    { id: 'computerTechnology', target: 7 },
    { id: 'computerTechnology', target: 10 },
    { id: 'energyTechnology', target: 12 },
    { id: 'hyperspaceTechnology', target: 5 },
    { id: 'hyperspaceDrive', target: 5 },
    { id: 'shieldingTechnology', target: 4 },
    { id: 'armourTechnology', target: 6 },
    { id: 'laserTechnology', target: 6 },
  ],
  builder: [
    { id: 'energyTechnology', target: 6 },
    { id: 'combustionDrive', target: 6 },
    { id: 'impulseDrive', target: 3 },
    { id: 'astrophysics', target: 4 },
    { id: 'armourTechnology', target: 6 },
    { id: 'computerTechnology', target: 6 },
    { id: 'computerTechnology', target: 10 },
    { id: 'energyTechnology', target: 12 },
    { id: 'shieldingTechnology', target: 5 },
    { id: 'laserTechnology', target: 6 },
    { id: 'espionageTechnology', target: 4 },
    { id: 'impulseDrive', target: 3 },
    { id: 'astrophysics', target: 4 },
    { id: 'ionTechnology', target: 4 },
  ],
  opportunist: [
    { id: 'combustionDrive', target: 6 },
    { id: 'impulseDrive', target: 3 },
    { id: 'astrophysics', target: 4 },
    { id: 'computerTechnology', target: 6 },
    { id: 'computerTechnology', target: 10 },
    { id: 'energyTechnology', target: 12 },
    { id: 'weaponsTechnology', target: 6 },
    { id: 'impulseDrive', target: 3 },
    { id: 'espionageTechnology', target: 4 },
    { id: 'laserTechnology', target: 6 },
    { id: 'astrophysics', target: 4 },
    { id: 'shieldingTechnology', target: 4 },
    { id: 'ionTechnology', target: 4 },
    { id: 'armourTechnology', target: 6 },
  ],
};

function sumCost(cost: { metal: number; crystal: number; deuterium: number }): number {
  return cost.metal + cost.crystal + cost.deuterium;
}

function canPay(resources: ResourcesMilli, cost: { metal: number; crystal: number; deuterium: number }): boolean {
  return (
    resources.metal >= cost.metal * 1000 &&
    resources.crystal >= cost.crystal * 1000 &&
    resources.deuterium >= cost.deuterium * 1000
  );
}

function affordableCount(
  resources: ResourcesMilli,
  unit: { metal: number; crystal: number; deuterium: number },
): number {
  const limits: number[] = [];
  if (unit.metal > 0) limits.push(Math.floor(resources.metal / (unit.metal * 1000)));
  if (unit.crystal > 0) limits.push(Math.floor(resources.crystal / (unit.crystal * 1000)));
  if (unit.deuterium > 0) limits.push(Math.floor(resources.deuterium / (unit.deuterium * 1000)));
  if (limits.length === 0) return 0;
  return Math.min(...limits);
}

interface BuildingChoice {
  id: BuildingId;
  score: number;
}

function scoreBuilding(
  world: World,
  cat: Catalog,
  empire: Empire,
  planet: Planet,
  personality: Personality,
  reserve: { metal: number; crystal: number },
): BuildingChoice | null {
  const economy = computePlanetEconomy(cat, planet, empire.research);
  const ratio = economy.energyConsumed > 0 ? economy.energyProduced / economy.energyConsumed : 1;
  const caps = planetCapacity(cat, planet);
  const fields = availableFields(planet);
  const queuedFields = planet.buildingQueue.length;
  const freeAfterQueue = fields - queuedFields;
  const fieldReserve = planet.buildings.naniteFactory < 1 ? 3 : planet.buildings.terraformer < 1 ? 1 : 0;
  const chainBuilding = (id: BuildingId): boolean =>
    id === 'roboticsFactory' || id === 'naniteFactory' || id === 'terraformer';
  const isCapital = capitalPlanet(world, empire.id).id === planet.id;
  const naniteReady =
    planet.buildings.naniteFactory < 1 &&
    empire.research.computerTechnology >= 10 &&
    planet.buildings.roboticsFactory >= 10;
  const naniteCost = naniteReady ? buildingCost(cat, 'naniteFactory', 1) : null;
  let best: BuildingChoice | null = null;

  const consider = (id: BuildingId, score: number): void => {
    if (score <= 0) return;
    if (best === null || score > best.score) best = { id, score };
  };

  const pays = (id: BuildingId, cost: { metal: number; crystal: number; deuterium: number }): boolean => {
    const isStorage = id === 'metalStorage' || id === 'crystalStorage' || id === 'deuteriumTank';
    const reserveMetal = isStorage ? 0 : reserve.metal;
    const reserveCrystal = isStorage ? 0 : reserve.crystal;
    const naniteMetal =
      naniteReady && id !== 'naniteFactory' && !isStorage ? (naniteCost?.metal ?? 0) * 1000 : 0;
    const naniteCrystal =
      naniteReady && id !== 'naniteFactory' && !isStorage ? (naniteCost?.crystal ?? 0) * 1000 : 0;
    return (
      planet.resources.metal >= cost.metal * 1000 + reserveMetal + naniteMetal &&
      planet.resources.crystal >= cost.crystal * 1000 + reserveCrystal + naniteCrystal &&
      planet.resources.deuterium >= cost.deuterium * 1000
    );
  };

  for (const id of BUILD_CANDIDATES) {
    const def = cat.buildings[id];
    if (!meetsRequirements(cat, empire, planet, def.prerequisites)) continue;
    if (id === 'researchLab' && !isCapital) continue;
    const isStorage = id === 'metalStorage' || id === 'crystalStorage' || id === 'deuteriumTank';
    if (id !== 'terraformer' && freeAfterQueue < 1) continue;
    // Réserve de champs : les bâtiments de la chaîne Nanite/Terraformeur
    // peuvent consommer la réserve ; les autres non. C'est une règle d'IA,
    // pas une règle du moteur : le joueur peut saturer sa planète.
    const reserveStorage =
      isStorage && planet.buildings.naniteFactory >= 1; // le Terraformeur peut encore passer à 0 champ
    if (!chainBuilding(id) && !reserveStorage && freeAfterQueue <= fieldReserve) continue;
    if (
      ratio < 1 &&
      id !== 'solarPlant' &&
      id !== 'fusionReactor' &&
      id !== 'terraformer' &&
      !chainBuilding(id) &&
      !isStorage
    ) {
      continue;
    }
    const extraField = id === 'terraformer' ? 4 : 0;
    if (fields < 1 && extraField === 0) continue;
    const level = planet.buildings[id];
    const productionBuilding =
      id === 'metalMine' || id === 'crystalMine' || id === 'deuteriumSynthesizer';
    if (level >= (productionBuilding ? 22 : 30)) continue;
    const cost = buildingCost(cat, id, level + 1);
    if (!pays(id, cost)) continue;
    const costSum = Math.max(1, sumCost(cost));
    const eco = personality.economy;
    const mil = personality.military;
    const fieldsGoal = empire.plan?.goal === 'fields' || fields <= 30;

    // Chaîne de prérequis : un score très élevé, mais uniquement quand elle
    // est réellement utile (champs bas ou plan dédié).
    if (id === 'roboticsFactory' && level < 10) {
      consider(id, fieldsGoal ? 9_000 - level * 100 : 70 / (1 + level));
    }
    if (id === 'naniteFactory' && level < 1) {
      consider(id, fieldsGoal ? 9_500 : 25);
    }
    if (id === 'terraformer' && fields <= 12) {
      consider(id, 9_200);
    }

    switch (id) {
      case 'metalMine': {
        const gain =
          mineRatePerHour(cat, id, level + 1, planet.maxTemp) -
          mineRatePerHour(cat, id, level, planet.maxTemp);
        consider(id, (gain * 1000 * (0.6 + eco)) / costSum);
        break;
      }
      case 'crystalMine': {
        const gain =
          mineRatePerHour(cat, id, level + 1, planet.maxTemp) -
          mineRatePerHour(cat, id, level, planet.maxTemp);
        consider(id, (gain * 1300 * (0.6 + eco)) / costSum);
        break;
      }
      case 'deuteriumSynthesizer': {
        const gain =
          mineRatePerHour(cat, id, level + 1, planet.maxTemp) -
          mineRatePerHour(cat, id, level, planet.maxTemp);
        consider(id, (gain * 1600 * (0.6 + eco)) / costSum);
        break;
      }
      case 'solarPlant': {
        if (ratio < 1) consider(id, 800);
        else if (ratio < 1.15) consider(id, 260);
        else consider(id, 15 + 20 * eco);
        break;
      }
      case 'fusionReactor': {
        if (planet.buildings.deuteriumSynthesizer < 5) break;
        if (ratio < 1.1) consider(id, 2_000);
        else if (ratio < 1.25) consider(id, 240);
        break;
      }
      case 'metalStorage': {
        const fill = planet.resources.metal / caps.metal;
        if (fill > 0.8) consider(id, 1_200);
        else if (fill > 0.6) consider(id, 200);
        break;
      }
      case 'crystalStorage': {
        const fill = planet.resources.crystal / caps.crystal;
        if (fill > 0.8) consider(id, 1_000);
        else if (fill > 0.6) consider(id, 180);
        break;
      }
      case 'deuteriumTank': {
        const fill = planet.resources.deuterium / caps.deuterium;
        if (fill > 0.8) consider(id, 1_000);
        else if (fill > 0.6) consider(id, 180);
        break;
      }
      case 'roboticsFactory': {
        if (level < 10) consider(id, 70 / (1 + level));
        break;
      }
      case 'shipyard': {
        if (level < 6) consider(id, (110 * (0.4 + mil)) / (1 + level));
        break;
      }
      case 'researchLab': {
        if (level < 8) consider(id, (120 * (0.4 + eco)) / (1 + level));
        break;
      }
      case 'naniteFactory': {
        if (level < 2) consider(id, 25);
        break;
      }
      case 'terraformer': {
        if (fields < 12) consider(id, 90);
        break;
      }
      default:
        break;
    }
  }
  return best;
}


/**
 * Vérifie que la planète d'origine peut payer le carburant du trajet avant de
 * lancer une flotte. Sans ce garde-fou, une IA sans deutérium accumule les
 * rejets `carburant insuffisant` à chaque tick (compteur d'erreurs faussé).
 */
function hasFuelFor(
  world: World,
  cat: Catalog,
  empire: Empire,
  origin: Planet,
  target: { galaxy: number; system: number; position: number },
  ships: Partial<Record<ShipId, number>>,
): boolean {
  accruePlanetWithRetention(world, cat, origin, empire.research, world.nowMs);
  try {
    const preview = previewFlight(cat, empire.research, origin.coord, target, ships);
    return origin.resources.deuterium >= preview.fuelMilli;
  } catch {
    // Trajet invalide : laissons `launchFleet` remonter l'erreur réelle.
    return true;
  }
}
export function maybeBuild(world: World, cat: Catalog, empire: Empire): void {
  const personality = personalityOf(empire.personality);
  for (const planet of empirePlanets(world, empire.id)) {
    accruePlanetWithRetention(world, cat, planet, empire.research, world.nowMs);
    const choice = scoreBuilding(world, cat, empire, planet, personality, { metal: 0, crystal: 0 });
    if (choice !== null && planet.buildingQueue.length < 1) {
      try {
        rulesModule.enqueueBuilding(world, cat, planet, choice.id);
      } catch (error) {
        world.stats.aiDecisionErrors += 1;
        world.aiLastError = error instanceof Error ? error.message : String(error);
      }
    }
    if (planet.buildingQueue.length === 0) {
      const economy = computePlanetEconomy(cat, planet, empire.research);
      if (economy.energyRatioNum < economy.energyRatioDen) {
        world.stats.energyCrises += 1;
      }
    }
  }
}

function unmetResearchPrerequisite(cat: Catalog, empire: Empire, id: ResearchId): ResearchId | null {
  for (const req of cat.research[id].prerequisites) {
    if (req.kind !== 'research') continue;
    if (empire.research[req.id] < req.level) return req.id;
  }
  return null;
}

interface ResearchSelection {
  id: ResearchId;
  cost: { metal: number; crystal: number; deuterium: number };
}

function selectResearch(world: World, cat: Catalog, empire: Empire): ResearchSelection | null {
  const plan = RESEARCH_PLANS[empire.personality] ?? RESEARCH_PLANS.miner;
  if (plan === undefined) return null;
  const capital = capitalPlanet(world, empire.id);
  accruePlanetWithRetention(world, cat, capital, empire.research, world.nowMs);
  const lab = Math.max(
    ...empirePlanets(world, empire.id).map((planet) => planet.buildings.researchLab),
    0,
  );
  const deficit = empirePlanets(world, empire.id).some((planet) => {
    const economy = computePlanetEconomy(cat, planet, empire.research);
    return economy.energyRatioNum < economy.energyRatioDen;
  });
  const ordered = deficit
    ? [
        { id: 'energyTechnology' as ResearchId, target: 12 },
        ...plan,
      ]
    : [...plan];
  for (const goal of ordered) {
    if (empire.research[goal.id] >= goal.target) continue;
    const id = unmetResearchPrerequisite(cat, empire, goal.id) ?? goal.id;
    const def = cat.research[id];
    if (!meetsRequirements(cat, empire, capital, def.prerequisites)) continue;
    if (lab < def.laboratory) continue;
    const cost = researchCost(cat, id, empire.research[id] + 1);
    if (!canPay(capital.resources, cost)) continue;
    return { id, cost };
  }

  // Fallback : les objectifs de personnalité atteints, l'IA continue à
  // progresser sur une technologie répétable, un niveau tous les deux ans.
  const repeatable: readonly ResearchId[] = [
    'energyTechnology',
    'weaponsTechnology',
    'armourTechnology',
    'shieldingTechnology',
    'combustionDrive',
    'impulseDrive',
    'hyperspaceDrive',
  ];
  const year = Math.floor(world.nowMs / (365 * 86_400_000));
  const target = Math.min(20, 8 + Math.floor(year / 2));
  let best: ResearchId | null = null;
  let bestLevel = Number.POSITIVE_INFINITY;
  for (const id of repeatable) {
    const level = empire.research[id];
    if (level >= target) continue;
    const def = cat.research[id];
    if (lab < def.laboratory) continue;
    if (!meetsRequirements(cat, empire, capital, def.prerequisites)) continue;
    if (level < bestLevel) {
      const cost = researchCost(cat, id, level + 1);
      if (!canPay(capital.resources, cost)) continue;
      best = id;
      bestLevel = level;
    }
  }
  if (best === null) return null;
  return { id: best, cost: researchCost(cat, best, empire.research[best] + 1) };
}

function chooseResearch(world: World, cat: Catalog, empire: Empire): ResearchId | null {
  const selection = selectResearch(world, cat, empire);
  if (selection === null) return null;
  const capital = capitalPlanet(world, empire.id);
  if (!canPay(capital.resources, selection.cost)) return null;
  return selection.id;
}

export function maybeResearch(world: World, cat: Catalog, empire: Empire): void {
  if (empire.researchOrder !== null) return;
  const id = chooseResearch(world, cat, empire);
  if (id === null) return;
  try {
    rulesModule.enqueueResearch(world, cat, empire, id);
  } catch (error) {
    world.stats.aiDecisionErrors += 1;
    world.aiLastError = error instanceof Error ? error.message : String(error);
  }
}

function chooseUnit(
  world: World,
  cat: Catalog,
  empire: Empire,
  planet: Planet,
): { unit: UnitId; count: number } | null {
  if (planet.buildings.shipyard < 1) return null;
  const hasColonyShip = empirePlanets(world, empire.id).some((item) => item.ships.colonyShip > 0);
  const colonyInFlight = world.fleets.some(
    (fleet) => fleet.ownerId === empire.id && fleet.mission === 'colonize',
  );
  if (
    empire.research.astrophysics >= 1 &&
    canColonize(world, empire) &&
    !hasColonyShip &&
    !colonyInFlight &&
    meetsRequirements(cat, empire, planet, cat.ships.colonyShip.prerequisites) &&
    planet.buildings.shipyard >= cat.ships.colonyShip.shipyard &&
    canPay(planet.resources, unitCost(cat, 'colonyShip'))
  ) {
    return { unit: 'colonyShip', count: 1 };
  }

  const smallCargoCount = empirePlanets(world, empire.id).reduce(
    (total, item) => total + item.ships.smallCargo,
    0,
  );
  if (
    smallCargoCount < 8 &&
    meetsRequirements(cat, empire, planet, cat.ships.smallCargo.prerequisites) &&
    planet.buildings.shipyard >= cat.ships.smallCargo.shipyard
  ) {
    const affordable = affordableCount(planet.resources, unitCost(cat, 'smallCargo'));
    if (affordable >= 1) return { unit: 'smallCargo', count: Math.min(2, affordable) };
  }

  for (const id of [...COMBAT_SHIPS].reverse()) {
    const def = cat.ships[id];
    if (planet.buildings.shipyard < def.shipyard) continue;
    if (!meetsRequirements(cat, empire, planet, def.prerequisites)) continue;
    const affordable = affordableCount(planet.resources, def.cost);
    if (affordable >= 1) {
      const cap = SHIP_BATCH_CAP[id] ?? 1;
      return { unit: id, count: Math.min(cap, affordable, Math.max(1, Math.floor(affordable / 2))) };
    }
  }

  // Défenses : si menace récente ou personnalité prudente.
  const threatened =
    empire.lastAttackedAt !== null && world.nowMs - empire.lastAttackedAt < 7 * 86_400_000;
  const atWar = Object.values(empire.relations).some((relation) => relation.state === 'war');
  const wantsDefense = threatened || atWar;
  if (wantsDefense) {
    const defenseChoices: readonly DefenseId[] = ['rocketLauncher', 'lightLaser', 'heavyLaser'];
    for (const id of defenseChoices) {
      const def = cat.defenses[id];
      if (planet.buildings.shipyard < def.shipyard) continue;
      if (!meetsRequirements(cat, empire, planet, def.prerequisites)) continue;
      const affordable = affordableCount(planet.resources, def.cost);
      if (affordable >= 1) return { unit: id, count: Math.min(10, affordable) };
    }
  }
  return null;
}

export function maybeMilitary(world: World, cat: Catalog, empire: Empire): void {
  const personality = personalityOf(empire.personality);
  // Après la fenêtre de démarrage, les empires financent d'abord la chaîne
  // Nanite/Énergie : sans ce gel temporaire, le cristal part en vaisseaux et
  // Ordinateur 10 n'est jamais atteint (diagnostic long game).
  if (empire.research.computerTechnology < 10 && world.nowMs > 30 * 86_400_000) return;
  let combatShips = 0;
  for (const planet of empirePlanets(world, empire.id)) {
    for (const id of COMBAT_SHIPS) combatShips += planet.ships[id];
  }
  // Plafond de flotte : sans lui, l'IA consacre tout le cristal aux vaisseaux
  // et n'atteint jamais les prérequis Nanite (diagnostic long game).
  const fleetCap = 600 + Math.floor(personality.military * 1_800);
  for (const planet of empirePlanets(world, empire.id)) {
    if (planet.shipyardQueue.length > 0) continue;
    if (combatShips >= fleetCap && planet.ships.smallCargo >= 8) continue;
    const savingForNanite =
      planet.buildings.naniteFactory < 1 &&
      empire.research.computerTechnology >= 10 &&
      planet.buildings.roboticsFactory >= 10 &&
      (planet.resources.metal < 1_000_000_000 || planet.resources.crystal < 500_000_000);
    if (savingForNanite) continue;
    accruePlanetWithRetention(world, cat, planet, empire.research, world.nowMs);
    // Réserve : ne pas acheter d'unité si le prochain bâtiment économique
    // n'est pas encore payable (sinon la file de bâtiment se vide pour
    // toujours et le monde stagne, cf. critique Sprint 0).
    const nextBuilding = buildingCost(cat, 'metalMine', planet.buildings.metalMine + 1);
    const nextSolar = buildingCost(cat, 'solarPlant', planet.buildings.solarPlant + 1);
    const reserveMetal = Math.min(nextBuilding.metal, nextSolar.metal) * 1000;
    if (planet.resources.metal < reserveMetal) continue;
    const choice = chooseUnit(world, cat, empire, planet);
    if (choice === null) continue;
    try {
      rulesModule.enqueueUnit(world, cat, planet, choice.unit, choice.count);
    } catch (error) {
      world.stats.aiDecisionErrors += 1;
      world.aiLastError = error instanceof Error ? error.message : String(error);
    }
  }
}

export function maybeColonize(world: World, cat: Catalog, empire: Empire): void {
  if (!canColonize(world, empire)) return;
  if (world.fleets.some((fleet) => fleet.ownerId === empire.id && fleet.mission === 'colonize')) return;
  for (const planet of empirePlanets(world, empire.id)) {
    if (planet.ships.colonyShip < 1) continue;
    const target = findColonyTarget(world, planet, empire);
    if (target === null) continue;
    const ships = { colonyShip: 1, smallCargo: planet.ships.smallCargo > 0 ? 1 : 0 };
    if (!hasFuelFor(world, cat, empire, planet, target, ships)) continue;
    try {
      launchFleet(world, cat, empire.id, planet.id, { planetId: null, coord: target }, 'colonize', ships);
      return;
    } catch (error) {
      world.stats.aiDecisionErrors += 1;
      world.aiLastError = error instanceof Error ? error.message : String(error);
    }
  }
}

function findColonyTarget(
  world: World,
  source: Planet,
  empire: Empire,
): { galaxy: number; system: number; position: number } | null {
  const astro = empire.research.astrophysics;
  for (let offset = 1; offset <= 25; offset += 1) {
    for (const direction of [1, -1]) {
      const system = source.coord.system + offset * direction;
      if (system < 1 || system > 80) continue;
      for (let position = 4; position <= 12; position += 1) {
        if (astro < 1) continue;
        const coord = { galaxy: 1, system, position };
        if (isFreeCoordinate(world, coord) && findPlanetAt(world, coord) === undefined) return coord;
      }
    }
  }
  return null;
}

function fillRatio(planet: Planet, cat: Catalog): number {
  const caps = planetCapacity(cat, planet);
  return Math.max(
    caps.metal > 0 ? planet.resources.metal / caps.metal : 0,
    caps.crystal > 0 ? planet.resources.crystal / caps.crystal : 0,
    caps.deuterium > 0 ? planet.resources.deuterium / caps.deuterium : 0,
  );
}

/** Logistique interne : une seule flotte de transport par empire, cooldown 6 h. */
export function maybeLogistics(world: World, cat: Catalog, empire: Empire): void {
  if (empire.lastTransportAt !== null && world.nowMs - empire.lastTransportAt < 6 * 3_600_000) {
    return;
  }
  if (world.fleets.some((fleet) => fleet.ownerId === empire.id && fleet.mission === 'transport')) {
    return;
  }
  const planets = empirePlanets(world, empire.id);
  if (planets.length < 2) return;
  const capital = capitalPlanet(world, empire.id);
  const candidates = [...planets].sort((a, b) => fillRatio(b, cat) - fillRatio(a, cat));
  for (const origin of candidates) {
    if (fillRatio(origin, cat) <= 0.8) break;
    const cargoShips: Partial<Record<ShipId, number>> = {};
    if (origin.ships.largeCargo > 0) cargoShips.largeCargo = origin.ships.largeCargo;
    if (origin.ships.smallCargo > 0) cargoShips.smallCargo = origin.ships.smallCargo;
    const capacityMilli = cargoCapacity(cat, cargoShips) * 1000;
    // La planète la plus pleine peut être une colonie sans transporteur :
    // essayer l'origine suivante au lieu de bloquer toute la logistique.
    if (capacityMilli < 1) continue;
    let destination: Planet | undefined;
    if (
      capital.id !== origin.id &&
      fillRatio(capital, cat) < 0.8 &&
      (capital.buildingQueue.length > 0 || empire.researchOrder !== null)
    ) {
      destination = capital;
    } else {
      destination = [...planets]
        .filter((planet) => planet.id !== origin.id && fillRatio(planet, cat) < 0.6)
        .sort((a, b) => fillRatio(a, cat) - fillRatio(b, cat))[0];
    }
    if (destination === undefined) continue;

    const caps = planetCapacity(cat, origin);
    const surplus = {
      metal: Math.max(0, origin.resources.metal - Math.floor(caps.metal * 0.6)),
      crystal: Math.max(0, origin.resources.crystal - Math.floor(caps.crystal * 0.6)),
      deuterium: Math.max(0, origin.resources.deuterium - Math.floor(caps.deuterium * 0.6)),
    };
    const total = surplus.metal + surplus.crystal + surplus.deuterium;
    const maxCargo = Math.min(Math.floor(capacityMilli * 0.8), total);
    if (maxCargo <= 0) continue;
    const ratio = maxCargo / total;
    const cargo = {
      metal: Math.floor(surplus.metal * ratio),
      crystal: Math.floor(surplus.crystal * ratio),
      deuterium: Math.floor(surplus.deuterium * ratio),
    };
    const remaining = maxCargo - (cargo.metal + cargo.crystal + cargo.deuterium);
    if (remaining > 0) cargo.metal += remaining;
    if (!hasFuelFor(world, cat, empire, origin, destination.coord, cargoShips)) continue;

    try {
      launchFleet(
        world,
        cat,
        empire.id,
        origin.id,
        { planetId: destination.id, coord: destination.coord },
        'transport',
        cargoShips,
        cargo,
      );
      return;
    } catch (error) {
      world.stats.aiDecisionErrors += 1;
      world.aiLastError = error instanceof Error ? error.message : String(error);
      return;
    }
  }
}

function maybeScout(world: World, cat: Catalog, empire: Empire): void {
  const scoutIntervalMs = world.humanEmpireId !== null ? 12 * 3_600_000 : 30 * 86_400_000;
  if (empire.lastFleetAt !== null && world.nowMs - empire.lastFleetAt < scoutIntervalMs) {
    return;
  }
  if (empire.research.combustionDrive < 3) return;
  if (world.fleets.some((fleet) => fleet.ownerId === empire.id && fleet.mission === 'espionage')) {
    return;
  }
  const planets = empirePlanets(world, empire.id);
  const source = planets.find((planet) => planet.ships.espionageProbe > 0);
  if (source === undefined) {
    for (const planet of planets) {
      if (planet.buildings.shipyard < 3 || planet.shipyardQueue.length > 0) continue;
      accruePlanetWithRetention(world, cat, planet, empire.research, world.nowMs);
      try {
        if (rulesModule.checkUnit(world, cat, planet, 'espionageProbe', 1).ok) {
          rulesModule.enqueueUnit(world, cat, planet, 'espionageProbe', 1);
          return;
        }
      } catch {
        // prochaine décision
      }
    }
    return;
  }
  const candidates = world.planets.filter(
    (planet) => planet.ownerId !== empire.id && planet.ownerId >= 0 && !planet.isMoon,
  );
  if (candidates.length === 0) return;
  const pickIdx =
    world.humanEmpireId !== null
      ? mix32(world.seed, empire.id * 97 + 13, Math.floor(world.nowMs / (6 * 3_600_000))) %
        candidates.length
      : 0;
  const target = candidates[pickIdx];
  if (target === undefined) return;
  if (!hasFuelFor(world, cat, empire, source, target.coord, { espionageProbe: 1 })) return;
  try {
    launchFleet(
      world,
      cat,
      empire.id,
      source.id,
      { planetId: target.id, coord: target.coord },
      'espionage',
      { espionageProbe: 1 },
    );
  } catch (error) {
    world.stats.aiDecisionErrors += 1;
    world.aiLastError = error instanceof Error ? error.message : String(error);
  }
}

function maybeBuildColonyShip(world: World, cat: Catalog, empire: Empire): void {
  if (empire.research.astrophysics < 1 || !canColonize(world, empire)) return;
  if (empirePlanets(world, empire.id).some((planet) => planet.ships.colonyShip > 0)) return;
  if (world.fleets.some((fleet) => fleet.ownerId === empire.id && fleet.mission === 'colonize')) {
    return;
  }
  for (const planet of empirePlanets(world, empire.id)) {
    if (planet.shipyardQueue.length > 0) continue;
    if (planet.buildings.shipyard < cat.ships.colonyShip.shipyard) continue;
    accruePlanetWithRetention(world, cat, planet, empire.research, world.nowMs);
    try {
      if (rulesModule.checkUnit(world, cat, planet, 'colonyShip', 1).ok) {
        rulesModule.enqueueUnit(world, cat, planet, 'colonyShip', 1);
        return;
      }
    } catch {
      // ignore, on réessaiera à la prochaine décision
    }
  }
}

/** Politique complète d'opérations, appelée à chaque décision `aiOps`. */
export function runOps(world: World, cat: Catalog, empire: Empire): void {
  if (!empire.alive) return;
  const planets = empirePlanets(world, empire.id);
  let energyDeficit = false;
  for (const planet of planets) {
    accruePlanetWithRetention(world, cat, planet, empire.research, world.nowMs);
    const economy = computePlanetEconomy(cat, planet, empire.research);
    if (economy.energyRatioNum < economy.energyRatioDen) energyDeficit = true;
  }

  // Le déficit est traité par planète dans maybeBuild ; il ne gèle plus la
  // recherche, la colonisation ni les raids de tout l'empire (B2).
  maybeResearch(world, cat, empire);
  maybeBuildColonyShip(world, cat, empire);
  maybeScout(world, cat, empire);
  maybeLogistics(world, cat, empire);
  if (energyDeficit) {
    maybeBuild(world, cat, empire);
    maybeColonize(world, cat, empire);
    maybeRaid(world, cat, empire);
    return;
  }
  const personality = personalityOf(empire.personality);
  let militaryTurn: boolean;
  if (empire.posture === 'defend' || empire.posture === 'raid') {
    militaryTurn = true;
  } else if (empire.posture === 'expand') {
    militaryTurn = false;
  } else {
    const hour = Math.floor(world.nowMs / 3_600_000);
    militaryTurn = hour % 2 === 0 === (personality.risk >= 0.5);
  }
  // La file de bâtiment ne doit jamais être affamée par la guerre : les
  // empires en `defend` construisaient uniquement des vaisseaux et restaient
  // bloqués à leurs stockages de départ (diagnostic long game).
  maybeBuild(world, cat, empire);
  if (militaryTurn) {
    maybeMilitary(world, cat, empire);
  }
  maybeColonize(world, cat, empire);
  maybeRaid(world, cat, empire);
}
