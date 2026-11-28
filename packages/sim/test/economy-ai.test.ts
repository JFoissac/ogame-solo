import { describe, expect, it } from 'vitest';
import { catalog } from '@ogame/data';
import { clearBuildings, home, setResources, testWorld } from './helpers.ts';
import { maybeBuild, maybeResearch } from '../src/ai/ops.ts';
import { zeroResearch } from '../src/state.ts';
import type { Empire, Planet } from '../src/types.ts';

function preparePlanet(world: ReturnType<typeof testWorld>, planet: Planet): Empire {
  clearBuildings(planet);
  planet.fields = 163;
  planet.buildings.metalMine = 150;
  planet.buildings.solarPlant = 10;
  planet.buildingQueue = [];
  setResources(planet, 10_000_000_000, 10_000_000_000, 10_000_000_000);
  const empire = world.empires[planet.ownerId];
  if (empire === undefined) throw new Error('empire absent');
  empire.research = zeroResearch();
  empire.research.computerTechnology = 10;
  empire.research.energyTechnology = 12;
  empire.plan = { goal: 'fields', since: 0 };
  return empire;
}

describe('planification économique long terme', () => {
  it('réserve les champs et construit la Nanite avant une mine', () => {
    const world = testWorld(2);
    const planet = home(world, 0);
    const empire = preparePlanet(world, planet);
    // 160 champs utilisés : 3 libres.
    planet.buildings.metalMine = 140;
    planet.buildings.solarPlant = 10;
    planet.buildings.roboticsFactory = 10;
    maybeBuild(world, catalog, empire);
    expect(planet.buildingQueue[0]?.buildingId).toBe('naniteFactory');
  });

  it('construit la Robotique 10 avant de saturer, puis la Nanite', () => {
    const world = testWorld(2);
    const planet = home(world, 0);
    const empire = preparePlanet(world, planet);
    planet.buildings.roboticsFactory = 9;
    planet.buildings.naniteFactory = 0;
    planet.buildings.metalMine = 140;
    planet.buildings.solarPlant = 10;
    maybeBuild(world, catalog, empire);
    expect(planet.buildingQueue[0]?.buildingId).toBe('roboticsFactory');
    expect(planet.buildingQueue[0]?.targetLevel).toBe(10);
  });

  it('n’utilise pas la réserve pour une mine', () => {
    const world = testWorld(2);
    const planet = home(world, 0);
    const empire = preparePlanet(world, planet);
    planet.buildings.roboticsFactory = 10;
    planet.buildings.naniteFactory = 1;
    planet.buildings.terraformer = 1;
    // 143 champs utilisés, terraformeur +5 : 30 libres, réserve 0.
    planet.buildings.metalMine = 120;
    planet.buildings.solarPlant = 9;
    planet.buildings.metalStorage = 1;
    planet.buildings.roboticsFactory = 10;
    planet.buildings.naniteFactory = 1;
    planet.buildings.terraformer = 2;
    maybeBuild(world, catalog, empire);
    const first = planet.buildingQueue[0];
    expect(first).toBeDefined();
    expect(first?.buildingId).not.toBe('terraformer');
  });

  it('propose la fusion en déficit avec deutérium et Énergie 3', () => {
    const world = testWorld(2);
    const planet = home(world, 0);
    const empire = preparePlanet(world, planet);
    planet.buildings.roboticsFactory = 10;
    planet.buildings.naniteFactory = 1;
    planet.buildings.terraformer = 1;
    planet.buildings.deuteriumSynthesizer = 5;
    planet.buildings.solarPlant = 1;
    planet.buildings.metalMine = 10;
    empire.research.energyTechnology = 3;
    planet.buildings.fusionReactor = 0;
    maybeBuild(world, catalog, empire);
    expect(['fusionReactor', 'solarPlant']).toContain(planet.buildingQueue[0]?.buildingId);
  });

  it('la recherche continue sur une planète en déficit', () => {
    const world = testWorld(2);
    const capital = home(world, 0);
    const empire = preparePlanet(world, capital);
    empire.research = zeroResearch();
    empire.research.computerTechnology = 0;
    empire.plan = { goal: 'fields', since: 0 };
    capital.buildings.researchLab = 1;
    capital.buildings.solarPlant = 0;
    maybeResearch(world, catalog, empire);
    expect(empire.researchOrder).not.toBeNull();
  });

  it('choisit une recherche répétable quand les objectifs sont atteints', () => {
    const world = testWorld(2);
    const capital = home(world, 0);
    const empire = preparePlanet(world, capital);
    for (const id of Object.keys(empire.research) as (keyof typeof empire.research)[]) {
      empire.research[id] = 30;
    }
    empire.research.energyTechnology = 7;
    capital.buildings.researchLab = 10;
    capital.resources = { metal: 10 ** 12, crystal: 10 ** 12, deuterium: 10 ** 12 };
    maybeResearch(world, catalog, empire);
    expect(empire.researchOrder).not.toBeNull();
    expect(empire.researchOrder?.researchId).toBe('energyTechnology');
  });
});
