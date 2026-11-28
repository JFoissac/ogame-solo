import { catalog, type Catalog } from '@ogame/data';
import { Simulation } from './engine.ts';
import { planetPowerMilli, totalResourceValue } from './economy.ts';
import { fleetPowerMilli } from './ai/power.ts';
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
}

export interface DaySnapshot {
  day: number;
  at: GameMs;
  combats: number;
  warsDeclared: number;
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
  for (const empire of world.empires) {
    const planets = empirePlanets(world, empire.id);
    let resources = 0;
    let ships = 0;
    let power = 0;
    let colonies = 0;
    for (const planet of planets) {
      resources += totalResourceValue(planet.resources);
      for (const count of Object.values(planet.ships)) ships += count;
      power += Math.floor(planetPowerMilli(cat, planet, empire.research) / 1000);
      if (planet.colonizedAt > 0) colonies += 1;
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
    empires.push({
      empireId: empire.id,
      name: empire.name,
      planets: planets.length,
      power,
      resources,
      ships,
      wars,
      colonies,
    });
  }
  return {
    day,
    at: world.nowMs,
    combats: world.stats.combats,
    warsDeclared: world.stats.warsDeclared,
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
