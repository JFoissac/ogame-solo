import { describe, expect, it } from 'vitest';
import { catalog } from '@ogame/data';
import { accruePlanet, computePlanetEconomy, planetCapacity } from '../src/index.ts';
import { clearBuildings, home, setResources, testWorld } from './helpers.ts';

describe('économie planétaire', () => {
  it('production, consommation et rendement', () => {
    const world = testWorld(1);
    const planet = home(world);
    clearBuildings(planet);
    planet.buildings.metalMine = 10;
    planet.buildings.solarPlant = 10;
    setResources(planet, 0, 0, 0);
    planet.lastAccrualMs = 0;

    const economy = computePlanetEconomy(catalog, planet, world.empires[0]!.research);
    expect(economy.energyProduced).toBe(518);
    expect(economy.energyConsumed).toBe(259);
    expect(economy.energyRatioNum).toBe(1);
    expect(economy.ratesMilli.metal).toBe(1_227_000);
    expect(economy.ratesMilli.crystal).toBe(30_000);
    expect(economy.ratesMilli.deuterium).toBe(0);

    accruePlanet(catalog, planet, world.empires[0]!.research, 3_600_000);
    expect(planet.resources.metal).toBe(1_227_000);
    expect(planet.resources.crystal).toBe(30_000);
    expect(planet.resources.deuterium).toBe(0);
  });

  it('découper l’intervalle ne change ni ressources ni restes', () => {
    const a = testWorld(1);
    const pa = home(a);
    clearBuildings(pa);
    pa.buildings.metalMine = 12;
    pa.buildings.crystalMine = 7;
    pa.buildings.solarPlant = 12;
    setResources(pa, 0, 0, 0);
    pa.lastAccrualMs = 0;
    accruePlanet(catalog, pa, a.empires[0]!.research, 3_600_000);

    const b = testWorld(1);
    const pb = home(b);
    clearBuildings(pb);
    pb.buildings.metalMine = 12;
    pb.buildings.crystalMine = 7;
    pb.buildings.solarPlant = 12;
    setResources(pb, 0, 0, 0);
    pb.lastAccrualMs = 0;
    for (let i = 0; i < 60; i += 1) {
      accruePlanet(catalog, pb, b.empires[0]!.research, (i + 1) * 60_000);
    }

    expect(pb.resources).toEqual(pa.resources);
    expect(pb.accrualRemainder).toEqual(pa.accrualRemainder);
  });

  it('le stockage plafonne et jette le surplus', () => {
    const world = testWorld(1);
    const planet = home(world);
    clearBuildings(planet);
    planet.buildings.metalMine = 20;
    planet.buildings.solarPlant = 20;
    setResources(planet, 0, 0, 0);
    planet.lastAccrualMs = 0;
    const caps = planetCapacity(catalog, planet);
    expect(caps.metal).toBe(10_000_000);
    accruePlanet(catalog, planet, world.empires[0]!.research, 1_000 * 3_600_000);
    expect(planet.resources.metal).toBe(caps.metal);
    expect(planet.accrualRemainder.metal).toBe(0);
  });

  it('le manque d’énergie réduit la production mais pas la production de base', () => {
    const world = testWorld(1);
    const planet = home(world);
    clearBuildings(planet);
    planet.buildings.metalMine = 10;
    planet.buildings.solarPlant = 1;
    setResources(planet, 0, 0, 0);
    planet.lastAccrualMs = 0;
    const economy = computePlanetEconomy(catalog, planet, world.empires[0]!.research);
    expect(economy.energyProduced).toBe(22);
    expect(economy.energyConsumed).toBe(259);
    expect(economy.energyRatioNum).toBe(22);
    expect(economy.energyRatioDen).toBe(259);
    // 1167 × 22/259 ≈ 99, + 60 de base.
    expect(economy.ratesMilli.metal).toBe(159_000);
  });

  it('les ressources ne deviennent jamais négatives', () => {
    const world = testWorld(1);
    const planet = home(world);
    setResources(planet, 0, 0, 0);
    planet.lastAccrualMs = 0;
    accruePlanet(catalog, planet, world.empires[0]!.research, 3_600_000);
    expect(planet.resources.metal).toBeGreaterThanOrEqual(0);
    expect(planet.resources.crystal).toBeGreaterThanOrEqual(0);
    expect(planet.resources.deuterium).toBeGreaterThanOrEqual(0);
  });

  it('rejette un recul du temps', () => {
    const world = testWorld(1);
    const planet = home(world);
    planet.lastAccrualMs = 5_000;
    expect(() => accruePlanet(catalog, planet, world.empires[0]!.research, 4_000)).toThrow();
  });
});
