import { catalog } from '@ogame/data';
import { createWorld, DEFAULT_CONFIG, empirePlanets, Simulation, type Planet, type World } from '../src/index.ts';

/** Monde sans IA : la file d'événements est vidée pour tester un module isolé. */
export function testWorld(empireCount = 2): World {
  const world = createWorld(
    { ...DEFAULT_CONFIG, empireCount, galaxySystems: 120, positions: 15 },
    catalog,
  );
  world.queue = [];
  return world;
}

export function sim(world: World): Simulation {
  return new Simulation(world, catalog);
}

export function home(world: World, empireId = 0): Planet {
  const planet = empirePlanets(world, empireId)[0];
  if (planet === undefined) throw new Error(`home: empire ${empireId} sans planète`);
  return planet;
}

export function setResources(planet: Planet, metal: number, crystal: number, deuterium: number): void {
  planet.resources.metal = metal;
  planet.resources.crystal = crystal;
  planet.resources.deuterium = deuterium;
}

export function clearBuildings(planet: Planet): void {
  for (const id of Object.keys(planet.buildings) as (keyof Planet['buildings'])[]) {
    planet.buildings[id] = 0;
  }
}

export function resourcesOf(planet: Planet): [number, number, number] {
  return [planet.resources.metal, planet.resources.crystal, planet.resources.deuterium];
}
