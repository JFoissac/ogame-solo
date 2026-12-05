import { catalog, type Catalog } from '@ogame/data';
import { Simulation } from './engine.ts';
import { computePlanetEconomy, planetCapacity, planetPowerMilli, totalResourceValue } from './economy.ts';
import { fleetPowerMilli } from './ai/power.ts';
import { availableFields } from './rules.ts';
import { createWorld, DEFAULT_CONFIG, empirePlanets } from './state.ts';
import type { GameMs, SimConfig, World } from './types.ts';

export const DAY_MS = 86_400_000;

export interface EmpireSnapshot {
  empireId: number;
  name: string;
  planets: number;
  power: number;
  resources: number;
  ships: number;
  wars: number;
  colonies: number;
  alive: boolean;
  fieldsAvailable: number;
  nanite: number;
  lastFleetAt: GameMs | null;
  energyDeficit: boolean;
  energyDeficitPlanets: number;
  storageFull: boolean;
  negativeResources: boolean;
  shipsBuilt: number;
  shipsLost: number;
}

export interface DaySnapshot {
  day: number;
  at: GameMs;
  combats: number;
  warsDeclared: number;
  peacesSigned: number;
  coloniesFounded: number;
  shipsBuilt: number;
  shipsLost: number;
  resourcesLooted: number;
  storageFullEvents: number;
  energyCrises: number;
  empires: EmpireSnapshot[];
}

export interface SimulationRun {
  world: World;
  hash: string;
  series: DaySnapshot[];
}

export interface SimulateOptions {
  seed: number;
  days: number;
  empires: number;
  cat?: Catalog;
  config?: Partial<SimConfig>;
  humanEmpireId?: number | null;
  aiPerception?: 'estimated' | 'full';
  aiDirector?: boolean;
  snapshots?: boolean;
}

export function snapshotDay(world: World, cat: Catalog, day: number): DaySnapshot {
  const empires: EmpireSnapshot[] = [];
  let storageFullEvents = 0;
  for (const empire of world.empires) {
    const planets = empirePlanets(world, empire.id);
    let resources = 0;
    let ships = 0;
    let power = 0;
    let colonies = 0;
    let energyDeficit = false;
    let energyDeficitPlanets = 0;
    let storageFull = false;
    let negativeResources = false;
    for (const planet of planets) {
      resources += totalResourceValue(planet.resources);
      if (
        planet.resources.metal < 0 ||
        planet.resources.crystal < 0 ||
        planet.resources.deuterium < 0
      ) {
        negativeResources = true;
      }
      for (const count of Object.values(planet.ships)) ships += count;
      power += Math.floor(planetPowerMilli(cat, planet, empire.research) / 1000);
      if (planet.colonizedAt > 0) colonies += 1;
      const economy = computePlanetEconomy(cat, planet, empire.research, undefined, world.tuning, world.adminEvents);
      if (economy.energyRatioNum < economy.energyRatioDen) {
        energyDeficit = true;
        energyDeficitPlanets += 1;
      }
      const caps = planetCapacity(cat, planet);
      if (
        planet.resources.metal >= caps.metal ||
        planet.resources.crystal >= caps.crystal ||
        planet.resources.deuterium >= caps.deuterium
      ) {
        storageFull = true;
        storageFullEvents += 1;
      }
    }
    for (const fleet of world.fleets) {
      if (fleet.ownerId !== empire.id) continue;
      for (const count of Object.values(fleet.ships)) ships += count;
      power += Math.floor(fleetPowerMilli(cat, fleet.ships, empire.research) / 1000);
    }
    let wars = 0;
    for (const relation of Object.entries(empire.relations)) {
      if (relation[1].state === 'war') wars += 1;
    }
    const capital = planets[0];
    empires.push({
      empireId: empire.id,
      name: empire.name,
      planets: planets.length,
      power,
      resources,
      ships,
      wars,
      colonies,
      alive: empire.alive,
      fieldsAvailable: capital === undefined ? 0 : availableFields(capital),
      nanite: capital?.buildings.naniteFactory ?? 0,
      lastFleetAt: empire.lastFleetAt,
      energyDeficit,
      energyDeficitPlanets,
      storageFull,
      negativeResources,
      shipsBuilt: empire.stats.shipsBuilt,
      shipsLost: empire.stats.shipsLost,
    });
  }
  return {
    day,
    at: world.nowMs,
    combats: world.stats.combats,
    warsDeclared: world.stats.warsDeclared,
    peacesSigned: world.stats.peacesSigned,
    coloniesFounded: world.stats.coloniesFounded,
    shipsBuilt: world.empires.reduce((total, empire) => total + empire.stats.shipsBuilt, 0),
    shipsLost: world.empires.reduce((total, empire) => total + empire.stats.shipsLost, 0),
    resourcesLooted: world.stats.resourcesLooted,
    storageFullEvents,
    energyCrises: world.stats.energyCrises,
    empires,
  };
}

/** Crée une simulation prête à avancer. */
export function createSimulation(options: SimulateOptions): { sim: Simulation; world: World } {
  const cat = options.cat ?? catalog;
  const base = options.config ?? {};
  const config: SimConfig = {
    ...DEFAULT_CONFIG,
    seed: options.seed,
    empireCount: options.empires,
    humanEmpireId: options.humanEmpireId ?? null,
    aiPerception: options.aiPerception ?? 'estimated',
    aiDirector: options.aiDirector ?? true,
    ...base,
  };
  const world = createWorld(config, cat);
  world.plannedEndMs = options.days * DAY_MS;
  return { sim: new Simulation(world, cat), world };
}

/**
 * Simule `days` jours. Les snapshots sont pris aux frontières de jour, ce qui
 * exerce le découpage des appels : le hash final doit être identique à un seul
 * saut de `days × DAY_MS`.
 */
export function simulate(options: SimulateOptions): SimulationRun {
  if (!Number.isInteger(options.days) || options.days < 0) {
    throw new Error(`simulate: nombre de jours invalide ${options.days}`);
  }
  const { sim, world } = createSimulation(options);
  const cat = options.cat ?? catalog;
  const series: DaySnapshot[] = [];
  const wantSnapshots = options.snapshots !== false;
  if (wantSnapshots) series.push(snapshotDay(world, cat, 0));
  for (let day = 1; day <= options.days; day += 1) {
    sim.advanceTo(day * DAY_MS);
    if (wantSnapshots) series.push(snapshotDay(world, cat, day));
  }
  return { world, hash: sim.hash(), series };
}
