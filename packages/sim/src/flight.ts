import type { Catalog, ShipId } from '@ogame/data';
import { resolveCombat } from './combat.ts';
import {
  accruePlanet,
  computePlanetEconomy,
  planetCapacity,
  subtractResources,
  zeroResources,
} from './economy.ts';
import { schedule } from './events.ts';
import {
  fleetSlowestSpeed,
  shipEffectiveStats,
  totalShips,
} from './formulas.ts';
import { distance, flightTimeMs, fuelCostMilli } from './math.ts';
import { log, milestone } from './journal.ts';
import { deriveRng, nextRange } from './rng.ts';
import { nextId, planetById, zeroBuildings, zeroDefenses, zeroShips } from './state.ts';
import type {
  Fleet,
  Mission,
  Planet,
  ResearchLevels,
  ResourcesMilli,
  ShipCounts,
  World,
} from './types.ts';

export interface FleetTarget {
  planetId: number | null;
  coord: { galaxy: number; system: number; position: number };
}

export function findPlanetAt(world: World, coord: FleetTarget['coord']): Planet | undefined {
  return world.planets.find(
    (planet) =>
      planet.coord.galaxy === coord.galaxy &&
      planet.coord.system === coord.system &&
      planet.coord.position === coord.position,
  );
}

export function cargoCapacity(cat: Catalog, ships: Partial<Record<ShipId, number>>): number {
  let capacity = 0;
  for (const [id, count] of Object.entries(ships) as [ShipId, number][]) {
    if (count === undefined || count <= 0) continue;
    capacity += cat.ships[id].cargo * count;
  }
  return capacity;
}

export function fleetCargo(cat: Catalog, fleet: Fleet): number {
  return cargoCapacity(cat, fleet.ships);
}

function assertCoordinate(coord: FleetTarget['coord'], maxSystem: number): void {
  if (!Number.isInteger(coord.system) || coord.system < 1 || coord.system > maxSystem) {
    throw new Error(`coordonnée système invalide ${coord.system}`);
  }
  if (!Number.isInteger(coord.position) || coord.position < 1 || coord.position > 15) {
    throw new Error(`coordonnée position invalide ${coord.position}`);
  }
  if (!Number.isInteger(coord.galaxy) || coord.galaxy < 1) {
    throw new Error(`coordonnée galaxie invalide ${coord.galaxy}`);
  }
}

/** Vrai si aucune planète n'occupe ces coordonnées. */
export function isFreeCoordinate(world: World, coord: FleetTarget['coord']): boolean {
  return findPlanetAt(world, coord) === undefined;
}

function normalizeShips(ships: Partial<Record<ShipId, number>>): ShipCounts {
  const result = zeroShips();
  for (const [id, value] of Object.entries(ships) as [ShipId, number][]) {
    result[id] = value > 0 ? value : 0;
  }
  return result;
}

function countDestroyed(before: Record<string, number>, after: Record<string, number>): number {
  let lost = 0;
  for (const id of Object.keys(before)) {
    lost += Math.max(0, (before[id] ?? 0) - (after[id] ?? 0));
  }
  return lost;
}

export function launchFleet(
  world: World,
  cat: Catalog,
  empireId: number,
  originPlanetId: number,
  target: FleetTarget,
  mission: Mission,
  ships: Partial<Record<ShipId, number>>,
  cargo: ResourcesMilli = zeroResources(),
  speedPercent = 100,
  maxSystem = 250,
): Fleet {
  const origin = planetById(world, originPlanetId);
  if (origin.ownerId !== empireId) throw new Error('launchFleet: planète d’origine étrangère');
  const empire = world.empires[empireId];
  if (empire === undefined) throw new Error('launchFleet: empire inconnu');
  assertCoordinate(target.coord, maxSystem);

  let count = 0;
  for (const [id, value] of Object.entries(ships) as [ShipId, number][]) {
    if (!Number.isInteger(value) || value < 0) {
      throw new Error(`launchFleet: effectif invalide ${id}=${value}`);
    }
    if (value > origin.ships[id]) {
      throw new Error(`launchFleet: ${value} ${id} absents de la planète`);
    }
    count += value;
  }
  if (count === 0) throw new Error('launchFleet: flotte vide');

  if (mission === 'colonize') {
    if ((ships.colonyShip ?? 0) < 1) throw new Error('launchFleet: vaisseau colon requis');
    if (target.planetId !== null) throw new Error('launchFleet: cible de colonisation occupée');
    if (!isFreeCoordinate(world, target.coord)) {
      throw new Error('launchFleet: coordonnée déjà habitée');
    }
  } else {
    if (target.planetId === null) throw new Error('launchFleet: cible sans planète');
    const targetPlanet = planetById(world, target.planetId);
    if (mission === 'attack' && targetPlanet.ownerId === empireId) {
      throw new Error('launchFleet: attaque de sa propre planète');
    }
  }

  const slowest = fleetSlowestSpeed(cat, ships, empire.research);
  if (slowest <= 0) throw new Error('launchFleet: vitesse nulle');
  const dist = distance(origin.coord, target.coord);
  const travelMs = flightTimeMs(dist, slowest, speedPercent);

  accruePlanet(cat, origin, empire.research, world.nowMs);
  const shipList: { count: number; fuel: number; speed: number }[] = [];
  for (const [id, value] of Object.entries(ships) as [ShipId, number][]) {
    if (value <= 0) continue;
    const stats = shipEffectiveStats(cat, id, empire.research);
    shipList.push({ count: value, fuel: stats.fuel, speed: stats.speed });
  }
  const fuel = fuelCostMilli(shipList, slowest, dist, speedPercent);
  if (origin.resources.deuterium < fuel) throw new Error('launchFleet: carburant insuffisant');

  if (mission === 'transport') {
    const capacity = cargoCapacity(cat, ships) * 1000;
    const total = cargo.metal + cargo.crystal + cargo.deuterium;
    if (total > capacity) throw new Error('launchFleet: cargaison au-delà de la soute');
    if (
      cargo.metal > origin.resources.metal ||
      cargo.crystal > origin.resources.crystal ||
      cargo.deuterium > origin.resources.deuterium
    ) {
      throw new Error('launchFleet: cargaison indisponible sur la planète');
    }
    subtractResources(origin.resources, cargo);
  }

  subtractResources(origin.resources, { metal: 0, crystal: 0, deuterium: fuel });

  const remaining = { ...origin.ships };
  for (const [id, value] of Object.entries(ships) as [ShipId, number][]) {
    remaining[id] -= value;
  }
  origin.ships = remaining;

  const fleet: Fleet = {
    id: nextId(world),
    ownerId: empireId,
    originPlanetId: origin.id,
    targetPlanetId: target.planetId,
    targetCoord: { ...target.coord },
    mission,
    ships: normalizeShips(ships),
    cargo: { ...cargo },
    departAt: world.nowMs,
    arriveAt: world.nowMs + travelMs,
    returnAt: null,
    status: 'outbound',
    fuelMilli: fuel,
  };
  world.fleets.push(fleet);
  schedule(world, { kind: 'fleetArrive', fleetId: fleet.id }, fleet.arriveAt);
  return fleet;
}

function lootPlanet(target: Planet, capacityMilli: number): ResourcesMilli {
  const loot = zeroResources();
  let remaining = capacityMilli;
  const take = (available: number, share: number): number => Math.min(available, share);

  const metal = take(Math.floor(target.resources.metal / 2), Math.floor(remaining / 3));
  loot.metal = metal;
  remaining -= metal;

  const crystal = take(Math.floor(target.resources.crystal / 2), Math.floor(remaining / 2));
  loot.crystal = crystal;
  remaining -= crystal;

  const deut = take(Math.floor(target.resources.deuterium / 2), remaining);
  loot.deuterium = deut;
  remaining -= deut;

  if (remaining > 0) {
    const extraMetal = take(Math.floor(target.resources.metal / 2) - loot.metal, remaining);
    loot.metal += extraMetal;
    remaining -= extraMetal;
  }
  if (remaining > 0) {
    const extraCrystal = take(Math.floor(target.resources.crystal / 2) - loot.crystal, remaining);
    loot.crystal += extraCrystal;
  }

  target.resources.metal -= loot.metal;
  target.resources.crystal -= loot.crystal;
  target.resources.deuterium -= loot.deuterium;
  return loot;
}

function startReturn(world: World, cat: Catalog, fleet: Fleet): void {
  const empire = world.empires[fleet.ownerId];
  if (empire === undefined) throw new Error('startReturn: empire inconnu');
  if (totalShips(fleet.ships) === 0) {
    world.fleets = world.fleets.filter((item) => item.id !== fleet.id);
    return;
  }
  const origin = planetById(world, fleet.originPlanetId);
  const slowest = fleetSlowestSpeed(cat, fleet.ships, empire.research);
  const travelMs = flightTimeMs(distance(origin.coord, fleet.targetCoord), slowest, 100);
  fleet.status = 'returning';
  const returnAt = world.nowMs + travelMs;
  fleet.returnAt = returnAt;
  schedule(world, { kind: 'fleetReturn', fleetId: fleet.id }, returnAt);
}

export function handleFleetArrival(world: World, cat: Catalog, fleet: Fleet): void {
  const empire = world.empires[fleet.ownerId];
  if (empire === undefined) throw new Error('handleFleetArrival: empire inconnu');
  const targetPlanet =
    fleet.targetPlanetId === null
      ? undefined
      : world.planets.find((planet) => planet.id === fleet.targetPlanetId);

  if (fleet.mission === 'colonize') {
    if (fleet.targetPlanetId !== null || !isFreeCoordinate(world, fleet.targetCoord)) {
      log(world, world.nowMs, 'colony', 'Colonisation impossible : coordonnée occupée.', {
        empireId: empire.id,
      });
      startReturn(world, cat, fleet);
      return;
    }
    const position = fleet.targetCoord.position;
    const fields = cat.planetFieldsByPosition[position];
    const temp = cat.planetTempByPosition[position];
    if (fields === undefined || temp === undefined) throw new Error('colonize: position hors table');
    const rng = deriveRng(world.seed, 500 + empire.id, fleet.id);
    const maxTemp = nextRange(rng, temp.min, temp.max);
    const planet: Planet = {
      id: nextId(world),
      ownerId: empire.id,
      name: `${empire.name} — Colonie ${world.planets.filter((p) => p.ownerId === empire.id).length}`,
      coord: { ...fleet.targetCoord },
      isMoon: false,
      fields: nextRange(rng, fields.min, fields.max),
      maxTemp,
      minTemp: maxTemp - 40,
      buildings: zeroBuildings(),
      defenses: zeroDefenses(),
      ships: zeroShips(),
      resources: zeroResources(),
      accrualRemainder: zeroResources(),
      lastAccrualMs: world.nowMs,
      buildingQueue: [],
      shipyardQueue: [],
      colonizedAt: world.nowMs,
    };
    world.planets.push(planet);
    empire.stats.coloniesFounded += 1;
    world.stats.coloniesFounded += 1;
    fleet.ships.colonyShip -= 1;
    log(world, world.nowMs, 'colony', `${empire.name} fonde une colonie en ${coordLabel(planet.coord)}.`, {
      empireId: empire.id,
      planetId: planet.id,
    });
    milestone(
      world,
      `colony:${empire.id}`,
      world.nowMs,
      `Première colonie de ${empire.name}.`,
      empire.id,
    );
    startReturn(world, cat, fleet);
    return;
  }

  if (targetPlanet === undefined) {
    log(world, world.nowMs, 'combat', 'Cible disparue, flotte renvoyée.', { empireId: empire.id });
    startReturn(world, cat, fleet);
    return;
  }
  const targetOwner = world.empires[targetPlanet.ownerId];
  if (targetOwner === undefined) throw new Error('handleFleetArrival: propriétaire inconnu');

  if (fleet.mission === 'transport') {
    accruePlanet(cat, targetPlanet, targetOwner.research, world.nowMs);
    const caps = planetCapacity(cat, targetPlanet);
    targetPlanet.resources.metal = Math.min(
      caps.metal,
      targetPlanet.resources.metal + fleet.cargo.metal,
    );
    targetPlanet.resources.crystal = Math.min(
      caps.crystal,
      targetPlanet.resources.crystal + fleet.cargo.crystal,
    );
    targetPlanet.resources.deuterium = Math.min(
      caps.deuterium,
      targetPlanet.resources.deuterium + fleet.cargo.deuterium,
    );
    fleet.cargo = zeroResources();
    startReturn(world, cat, fleet);
    return;
  }

  if (fleet.mission === 'espionage') {
    log(
      world,
      world.nowMs,
      'raid',
      `Sonde de ${empire.name} en orbite de ${coordLabel(targetPlanet.coord)}.`,
      { empireId: empire.id, otherId: targetOwner.id, planetId: targetPlanet.id },
    );
    startReturn(world, cat, fleet);
    return;
  }

  // Attaque
  accruePlanet(cat, targetPlanet, targetOwner.research, world.nowMs);
  const combatRng = deriveRng(world.seed, 1_000, world.nextCombatId);
  world.nextCombatId += 1;
  const result = resolveCombat(
    cat,
    { ships: fleet.ships, research: empire.research },
    { ships: targetPlanet.ships, defenses: targetPlanet.defenses, research: targetOwner.research },
    combatRng,
  );

  const attackerBefore = { ...fleet.ships };
  const defenderShipsBefore = { ...targetPlanet.ships };
  const defenderDefensesBefore = { ...targetPlanet.defenses };

  fleet.ships = result.attackerSurvivors;
  targetPlanet.ships = result.defenderShipSurvivors;
  targetPlanet.defenses = result.defenderDefenseSurvivors;

  const attackerDestroyed = countDestroyed(attackerBefore, fleet.ships);
  const defenderShipsDestroyed = countDestroyed(defenderShipsBefore, targetPlanet.ships);
  const defenderDefensesDestroyed = countDestroyed(defenderDefensesBefore, targetPlanet.defenses);

  empire.stats.shipsLost += attackerDestroyed;
  empire.stats.attacksLaunched += 1;
  targetOwner.stats.shipsLost += defenderShipsDestroyed;
  targetOwner.stats.defensesLost += defenderDefensesDestroyed;
  targetOwner.stats.raidsSurvived += 1;
  targetOwner.lastAttackedAt = world.nowMs;
  targetOwner.lastAttackerId = empire.id;

  const attackerRelation = empire.relations[String(targetOwner.id)];
  if (attackerRelation !== undefined) {
    attackerRelation.grudge = Math.min(100, attackerRelation.grudge + 15);
    attackerRelation.score = Math.max(-100, attackerRelation.score - 20);
  }
  const defenderRelation = targetOwner.relations[String(empire.id)];
  if (defenderRelation !== undefined) {
    defenderRelation.grudge = Math.min(100, defenderRelation.grudge + 25);
    defenderRelation.score = Math.max(-100, defenderRelation.score - 25);
    defenderRelation.state = 'hostile';
  }

  world.stats.combats += 1;
  world.stats.shipsDestroyed += attackerDestroyed + defenderShipsDestroyed;
  world.stats.debrisMetal += result.debris.metal;
  world.stats.debrisCrystal += result.debris.crystal;

  let loot = zeroResources();
  if (result.winner === 'attacker') {
    loot = lootPlanet(targetPlanet, cargoCapacity(cat, fleet.ships) * 1000);
    fleet.cargo = { ...loot };
    empire.stats.attacksWon += 1;
    const amount = Math.floor((loot.metal + loot.crystal + loot.deuterium) / 1000);
    empire.stats.resourcesLooted += amount;
    targetOwner.stats.resourcesLost += amount;
    world.stats.resourcesLooted += amount;
  } else if (result.winner === 'defender') {
    empire.stats.attacksLost += 1;
    milestone(
      world,
      `defense:${targetOwner.id}`,
      world.nowMs,
      `${targetOwner.name} repousse une attaque.`,
      targetOwner.id,
    );
  }

  log(
    world,
    world.nowMs,
    'combat',
    `${empire.name} attaque ${coordLabel(targetPlanet.coord)} (${targetOwner.name}) : ` +
      `${result.winner}, ${result.rounds} rounds, pertes ${result.lossValue.attacker}/${result.lossValue.defender}, ` +
      `butin ${Math.floor((loot.metal + loot.crystal + loot.deuterium) / 1000)}.`,
    { empireId: empire.id, otherId: targetOwner.id, planetId: targetPlanet.id },
  );

  startReturn(world, cat, fleet);
}

export function handleFleetReturn(world: World, cat: Catalog, fleet: Fleet): void {
  const origin = planetById(world, fleet.originPlanetId);
  const empire = world.empires[fleet.ownerId];
  if (empire === undefined) throw new Error('handleFleetReturn: empire inconnu');
  accruePlanet(cat, origin, empire.research, world.nowMs);
  const caps = planetCapacity(cat, origin);
  for (const id of Object.keys(fleet.ships) as ShipId[]) {
    origin.ships[id] += fleet.ships[id];
  }
  origin.resources.metal = Math.min(caps.metal, origin.resources.metal + fleet.cargo.metal);
  origin.resources.crystal = Math.min(caps.crystal, origin.resources.crystal + fleet.cargo.crystal);
  origin.resources.deuterium = Math.min(
    caps.deuterium,
    origin.resources.deuterium + fleet.cargo.deuterium,
  );
  const looted = fleet.cargo.metal + fleet.cargo.crystal + fleet.cargo.deuterium;
  if (looted > 0) {
    log(
      world,
      world.nowMs,
      'raid',
      `Retour de flotte de ${empire.name} : ${Math.floor(looted / 1000)} ressources rapportées.`,
      { empireId: empire.id, planetId: origin.id },
    );
  }
  world.fleets = world.fleets.filter((item) => item.id !== fleet.id);
}

export function coordLabel(coord: { galaxy: number; system: number; position: number }): string {
  return `${coord.galaxy}:${coord.system}:${coord.position}`;
}

/** Énergie courante d'une planète, pour les rapports. */
export function planetEnergy(
  cat: Catalog,
  planet: Planet,
  research: ResearchLevels,
): { produced: number; consumed: number } {
  const economy = computePlanetEconomy(cat, planet, research);
  return { produced: economy.energyProduced, consumed: economy.energyConsumed };
}
