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
    expect(economy.energyProduced).toBe(598);
    expect(economy.energyConsumed).toBe(259);
    expect(economy.energyRatioNum).toBe(1);
    expect(economy.ratesMilli.metal).toBe(1_287_000);
    expect(economy.ratesMilli.crystal).toBe(90_000);
    expect(economy.ratesMilli.deuterium).toBe(40_000);

    accruePlanet(catalog, planet, world.empires[0]!.research, 3_600_000);
    expect(planet.resources.metal).toBe(1_287_000);
    expect(planet.resources.crystal).toBe(90_000);
    expect(planet.resources.deuterium).toBe(40_000);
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
    expect(economy.energyProduced).toBe(102);
    expect(economy.energyConsumed).toBe(259);
    expect(economy.energyRatioNum).toBe(102);
    expect(economy.energyRatioDen).toBe(259);
    // 1167 × 102/259 ≈ 459, + 120 de base.
    expect(economy.ratesMilli.metal).toBe(579_000);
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

  it('applique le bonus Plasma exactement (+1% métal, +0,66% cristal, +0,33% deutérium) sans double comptage', () => {
    const world = testWorld(1);
    const planet = home(world);
    clearBuildings(planet);
    planet.buildings.metalMine = 10;
    planet.buildings.crystalMine = 10;
    planet.buildings.deuteriumSynthesizer = 10;
    planet.buildings.solarPlant = 20;
    planet.maxTemp = 0;
    setResources(planet, 0, 0, 0);
    planet.lastAccrualMs = 0;

    const research = world.empires[0]!.research;
    research.plasmaTechnology = 0;
    const base = computePlanetEconomy(catalog, planet, research);
    research.plasmaTechnology = 10;
    const withPlasma = computePlanetEconomy(catalog, planet, research);

    // Base mines sans production de base (+120M, +90C, +40D) :
    const rawMetal = base.ratesMilli.metal / 1000 - 120;
    const rawCrystal = base.ratesMilli.crystal / 1000 - 90;
    const rawDeut = base.ratesMilli.deuterium / 1000 - 40;

    expect(withPlasma.ratesMilli.metal / 1000 - 120).toBe(Math.floor((rawMetal * 110) / 100));
    expect(withPlasma.ratesMilli.crystal / 1000 - 90).toBe(
      Math.floor((rawCrystal * 10660) / 10000),
    );
    expect(withPlasma.ratesMilli.deuterium / 1000 - 40).toBe(
      Math.floor((rawDeut * 10330) / 10000),
    );
  });

  it('découpe exactement au plafond avant épuisement fusion et sans overflow BigInt (> 3M)', () => {
    const a = testWorld(1);
    const pa = home(a);
    clearBuildings(pa);
    pa.buildings.metalMine = 25;
    pa.buildings.metalStorage = 12; // > 3M de capacité
    pa.buildings.solarPlant = 25;
    pa.buildings.fusionReactor = 10;
    setResources(pa, 0, 0, 50_000_000);
    pa.lastAccrualMs = 0;
    accruePlanet(catalog, pa, a.empires[0]!.research, 500 * 3_600_000);

    const b = testWorld(1);
    const pb = home(b);
    clearBuildings(pb);
    pb.buildings.metalMine = 25;
    pb.buildings.metalStorage = 12;
    pb.buildings.solarPlant = 25;
    pb.buildings.fusionReactor = 10;
    setResources(pb, 0, 0, 50_000_000);
    pb.lastAccrualMs = 0;
    for (let h = 1; h <= 500; h += 1) {
      accruePlanet(catalog, pb, b.empires[0]!.research, h * 3_600_000);
    }

    expect(pb.resources).toEqual(pa.resources);
    expect(pb.accrualRemainder).toEqual(pa.accrualRemainder);
  });
});
