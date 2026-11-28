import type { BuildingId, Catalog, DefenseId, ResearchId, ShipId, UnitId } from '@ogame/data';
import {
  accruePlanet,
  computePlanetEconomy,
  planetCapacity,
  planetPowerMilli,
  totalResourceValue,
} from '../economy.ts';
import {
  buildingCost,
  fleetSlowestSpeed,
  mineRatePerHour,
  researchCost,
  shipEffectiveStats,
  unitCost,
} from '../formulas.ts';
import { distance, fuelCostMilli } from '../math.ts';
import { cargoCapacity, findPlanetAt, isFreeCoordinate, launchFleet } from '../flight.ts';
import { log } from '../journal.ts';
import { mix32 } from '../rng.ts';
import { meetsRequirements, availableFields, capitalPlanet, canColonize } from '../rules.ts';
import * as rulesModule from '../rules.ts';
import { empirePlanets } from '../state.ts';
import type { Empire, Personality, Planet, ResourcesMilli, World } from '../types.ts';
import { personalityOf } from './personalities.ts';
import { fleetPowerMilli } from './power.ts';

const BUILD_CANDIDATES: readonly BuildingId[] = [
  'metalMine',
  'crystalMine',
  'deuteriumSynthesizer',
  'solarPlant',
  'metalStorage',
  'crystalStorage',
  'deuteriumTank',
  'roboticsFactory',
  'shipyard',
  'researchLab',
  'naniteFactory',
  'terraformer',
];

const COMBAT_SHIPS: readonly ShipId[] = [
  'lightFighter',
  'heavyFighter',
  'cruiser',
  'battleship',
  'battlecruiser',
  'bomber',
  'destroyer',
  'reaper',
  'deathstar',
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
    { id: 'laserTechnology', target: 6 },
    { id: 'armourTechnology', target: 6 },
    { id: 'espionageTechnology', target: 4 },
    { id: 'computerTechnology', target: 6 },
    { id: 'impulseDrive', target: 3 },
    { id: 'astrophysics', target: 4 },
    { id: 'shieldingTechnology', target: 4 },
    { id: 'ionTechnology', target: 5 },
    { id: 'hyperspaceTechnology', target: 5 },
    { id: 'plasmaTechnology', target: 5 },
  ],
  raider: [
    { id: 'combustionDrive', target: 6 },
    { id: 'weaponsTechnology', target: 6 },
    { id: 'laserTechnology', target: 6 },
    { id: 'impulseDrive', target: 4 },
    { id: 'ionTechnology', target: 4 },
    { id: 'computerTechnology', target: 6 },
    { id: 'espionageTechnology', target: 4 },
    { id: 'hyperspaceDrive', target: 5 },
    { id: 'hyperspaceTechnology', target: 5 },
    { id: 'astrophysics', target: 3 },
    { id: 'shieldingTechnology', target: 4 },
    { id: 'armourTechnology', target: 6 },
  ],
  explorer: [
    { id: 'espionageTechnology', target: 4 },
    { id: 'impulseDrive', target: 3 },
    { id: 'astrophysics', target: 5 },
    { id: 'combustionDrive', target: 6 },
    { id: 'computerTechnology', target: 7 },
    { id: 'hyperspaceTechnology', target: 5 },
    { id: 'hyperspaceDrive', target: 5 },
    { id: 'shieldingTechnology', target: 4 },
    { id: 'armourTechnology', target: 6 },
    { id: 'laserTechnology', target: 6 },
  ],
  builder: [
    { id: 'armourTechnology', target: 6 },
    { id: 'energyTechnology', target: 6 },
    { id: 'shieldingTechnology', target: 5 },
    { id: 'laserTechnology', target: 6 },
    { id: 'computerTechnology', target: 6 },
    { id: 'espionageTechnology', target: 4 },
    { id: 'impulseDrive', target: 3 },
    { id: 'astrophysics', target: 4 },
    { id: 'ionTechnology', target: 4 },
    { id: 'combustionDrive', target: 6 },
  ],
  opportunist: [
    { id: 'combustionDrive', target: 6 },
    { id: 'computerTechnology', target: 6 },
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
  const isCapital = capitalPlanet(world, empire.id).id === planet.id;
  let best: BuildingChoice | null = null;

  const consider = (id: BuildingId, score: number): void => {
    if (score <= 0) return;
    if (best === null || score > best.score) best = { id, score };
  };

  const pays = (id: BuildingId, cost: { metal: number; crystal: number; deuterium: number }): boolean => {
    const isStorage = id === 'metalStorage' || id === 'crystalStorage' || id === 'deuteriumTank';
    const reserveMetal = isStorage ? 0 : reserve.metal;
    const reserveCrystal = isStorage ? 0 : reserve.crystal;
    return (
      planet.resources.metal >= cost.metal * 1000 + reserveMetal &&
      planet.resources.crystal >= cost.crystal * 1000 + reserveCrystal &&
      planet.resources.deuterium >= cost.deuterium * 1000
    );
  };

  for (const id of BUILD_CANDIDATES) {
    const def = cat.buildings[id];
    if (!meetsRequirements(cat, empire, planet, def.prerequisites)) continue;
    if (id === 'researchLab' && !isCapital) continue;
    const isStorage = id === 'metalStorage' || id === 'crystalStorage' || id === 'deuteriumTank';
    // En déficit d'énergie, seule la centrale solaire (et le stockage, et le
    // terraformeur quand les champs manquent) compte : on économise pour elle
    // au lieu de construire des mines qui ralentissent.
    if (ratio < 1 && id !== 'solarPlant' && id !== 'terraformer' && !isStorage) continue;
    const extraField = id === 'terraformer' ? 4 : 0;
    if (fields < 1 && extraField === 0) continue;
    const level = planet.buildings[id];
    if (level >= 30) continue;
    const cost = buildingCost(cat, id, level + 1);
    if (!pays(id, cost)) continue;
    const costSum = Math.max(1, sumCost(cost));
    const eco = personality.economy;
    const mil = personality.military;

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
      case 'metalStorage': {
        const fill = planet.resources.metal / caps.metal;
        if (fill > 0.85) consider(id, 320);
        else if (fill > 0.65) consider(id, 25);
        break;
      }
      case 'crystalStorage': {
        const fill = planet.resources.crystal / caps.crystal;
        if (fill > 0.85) consider(id, 300);
        else if (fill > 0.65) consider(id, 22);
        break;
      }
      case 'deuteriumTank': {
        const fill = planet.resources.deuterium / caps.deuterium;
        if (fill > 0.85) consider(id, 280);
        else if (fill > 0.65) consider(id, 18);
        break;
      }
      case 'roboticsFactory': {
        if (level < 5) consider(id, 70 / (1 + level));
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

export function maybeBuild(world: World, cat: Catalog, empire: Empire): void {
  const personality = personalityOf(empire.personality);
  for (const planet of empirePlanets(world, empire.id)) {
    accruePlanet(cat, planet, empire.research, world.nowMs);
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
  accruePlanet(cat, capital, empire.research, world.nowMs);
  const lab = Math.max(
    ...empirePlanets(world, empire.id).map((planet) => planet.buildings.researchLab),
    0,
  );
  for (const goal of plan) {
    if (empire.research[goal.id] >= goal.target) continue;
    const id = unmetResearchPrerequisite(cat, empire, goal.id) ?? goal.id;
    const def = cat.research[id];
    if (!meetsRequirements(cat, empire, capital, def.prerequisites)) continue;
    if (lab < def.laboratory) continue;
    const cost = researchCost(cat, id, empire.research[id] + 1);
    return { id, cost };
  }
  return null;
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
    smallCargoCount < 4 &&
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
  for (const planet of empirePlanets(world, empire.id)) {
    if (planet.shipyardQueue.length > 0) continue;
    accruePlanet(cat, planet, empire.research, world.nowMs);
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
      if (system < 1 || system > 250) continue;
      for (let position = 4; position <= 12; position += 1) {
        if (astro < 1) continue;
        const coord = { galaxy: 1, system, position };
        if (isFreeCoordinate(world, coord) && findPlanetAt(world, coord) === undefined) return coord;
      }
    }
  }
  return null;
}

interface RaidEvaluation {
  target: Planet;
  power: number;
  distance: number;
}

function evaluateTargets(world: World, cat: Catalog, empire: Empire, origin: Planet): RaidEvaluation[] {
  const results: RaidEvaluation[] = [];
  for (const target of world.planets) {
    if (target.ownerId === empire.id) continue;
    const dist = distance(origin.coord, target.coord);
    if (dist > 6_000) continue;
    const owner = world.empires[target.ownerId];
    if (owner === undefined) continue;
    // Les ressources lues par l'IA doivent être à l'instant de la décision,
    // pas celles du dernier événement de la planète : sinon le résultat dépend
    // du découpage des appels (divergence rattrapage).
    accruePlanet(cat, target, owner.research, world.nowMs);
    const power = planetPowerMilli(cat, target, owner.research);
    results.push({ target, power, distance: dist });
  }
  return results;
}

function shipsForRaid(
  cat: Catalog,
  origin: Planet,
  commitment: number,
  research: Empire['research'],
): { ships: Partial<Record<ShipId, number>>; power: number } {
  const ships: Partial<Record<ShipId, number>> = {};
  for (const id of COMBAT_SHIPS) {
    const available = origin.ships[id];
    if (available <= 1) continue;
    const take = Math.max(1, Math.floor(available * commitment));
    if (take <= 0) continue;
    ships[id] = take;
  }
  const cargoShips = Math.min(origin.ships.smallCargo, 4);
  if (cargoShips > 0) ships.smallCargo = cargoShips;
  const power = fleetPowerMilli(cat, ships, research);
  return { ships, power };
}

export function maybeRaid(world: World, cat: Catalog, empire: Empire): void {
  const personality = personalityOf(empire.personality);
  if (empire.lastRaidAt !== null && world.nowMs - empire.lastRaidAt < 6 * 3_600_000) return;
  const slots = 1 + empire.research.computerTechnology;
  const active = world.fleets.filter((fleet) => fleet.ownerId === empire.id).length;
  if (active >= slots) return;
  const activeRaids = world.fleets.filter(
    (fleet) => fleet.ownerId === empire.id && fleet.mission === 'attack',
  ).length;
  if (activeRaids >= 1) return;

  let origin: Planet | null = null;
  let bestPower = 0;
  for (const planet of empirePlanets(world, empire.id)) {
    const power = fleetPowerMilli(cat, planet.ships, empire.research);
    if (power > bestPower) {
      bestPower = power;
      origin = planet;
    }
  }
  if (origin === null || bestPower === 0) return;

  accruePlanet(cat, origin, empire.research, world.nowMs);
  const { ships } = shipsForRaid(cat, origin, personality.raidCommitment, empire.research);
  const raidPower = fleetPowerMilli(cat, ships, empire.research);
  if (raidPower === 0) return;

  let best: { entry: RaidEvaluation; score: number } | null = null;
  for (const entry of evaluateTargets(world, cat, empire, origin)) {
    const targetOwner = world.empires[entry.target.ownerId];
    if (targetOwner === undefined || !targetOwner.alive) continue;
    if (
      empire.lastRaidTargetId === entry.target.id &&
      empire.lastRaidTargetAt !== null &&
      world.nowMs - empire.lastRaidTargetAt < 3 * 86_400_000
    ) {
      continue;
    }
    const relation = empire.relations[String(targetOwner.id)];
    const atWar = relation?.state === 'war' || relation?.state === 'hostile';
    // Un raider peut piller sans déclaration (raid limité, doc diplomatie).
    const canRaid = atWar || personality.risk >= 0.5;
    if (!canRaid) continue;

    const capacity = cargoCapacity(cat, ships);
    const lootValue = Math.min(
      Math.floor(totalResourceValue(entry.target.resources) * 0.5),
      capacity,
    );
    if (lootValue < 5_000) continue;

    const fog =
      100 +
      (mix32(world.seed, empire.id * 1_000 + entry.target.id, Math.floor(world.nowMs / 3_600_000)) %
        13);
    const estimate = (entry.power * fog) / 100;
    const needed = estimate * (0.55 - personality.risk * 0.2);
    if (raidPower < needed) continue;

    const fuelMilli = estimateFuel(cat, empire, origin, entry.target, ships);
    if (origin.resources.deuterium < fuelMilli) continue;
    if (lootValue * 1000 < fuelMilli * (1 + personality.raidProfitThreshold)) continue;

    const score = lootValue / (1 + estimate / 1_000_000) / (1 + entry.distance / 2_000);
    if (best === null || score > best.score) best = { entry, score };
  }
  if (best === null) return;

  const target = best.entry.target;
  const targetOwner = world.empires[target.ownerId];
  try {
    launchFleet(
      world,
      cat,
      empire.id,
      origin.id,
      { planetId: target.id, coord: target.coord },
      'attack',
      ships,
    );
    empire.lastRaidAt = world.nowMs;
    empire.lastRaidTargetId = target.id;
    empire.lastRaidTargetAt = world.nowMs;
    log(
      world,
      world.nowMs,
      'raid',
      `${empire.name} lance un raid sur ${target.name} (${targetOwner?.name ?? 'inconnu'}).`,
      { empireId: empire.id, otherId: target.ownerId, planetId: target.id },
    );
  } catch (error) {
    world.stats.aiDecisionErrors += 1;
    world.aiLastError = error instanceof Error ? error.message : String(error);
  }
}

function estimateFuel(
  cat: Catalog,
  empire: Empire,
  origin: Planet,
  target: Planet,
  ships: Partial<Record<ShipId, number>>,
): number {
  const list: { count: number; fuel: number; speed: number }[] = [];
  for (const [id, count] of Object.entries(ships) as [ShipId, number][]) {
    if (count <= 0) continue;
    const stats = shipEffectiveStats(cat, id, empire.research);
    list.push({ count, fuel: stats.fuel, speed: stats.speed });
  }
  const slowest = fleetSlowestSpeed(cat, ships, empire.research);
  if (slowest <= 0) return Number.MAX_SAFE_INTEGER;
  const dist = distance(origin.coord, target.coord);
  return fuelCostMilli(list, slowest, dist, 100);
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
    accruePlanet(cat, planet, empire.research, world.nowMs);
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
    accruePlanet(cat, planet, empire.research, world.nowMs);
    const economy = computePlanetEconomy(cat, planet, empire.research);
    if (economy.energyRatioNum < economy.energyRatioDen) energyDeficit = true;
  }
  if (energyDeficit) {
    // Crise énergétique : on construit la centrale solaire, rien d'autre.
    maybeBuild(world, cat, empire);
    return;
  }
  maybeResearch(world, cat, empire);
  maybeBuildColonyShip(world, cat, empire);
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
  if (militaryTurn) {
    maybeMilitary(world, cat, empire);
  } else {
    maybeBuild(world, cat, empire);
  }
  maybeColonize(world, cat, empire);
  maybeRaid(world, cat, empire);
}
