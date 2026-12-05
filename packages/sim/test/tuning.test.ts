import { describe, expect, it } from 'vitest';
import { catalog } from '@ogame/data';
import {
  DEFAULT_GAME_TUNING,
  TUNING_SPECS,
  accruePlanetWithRetention,
  checkBuilding,
  clampTuning,
  computePlanetEconomy,
  divPctFloor,
  flightTimeMs,
  hashWorld,
  mulPctFloor,
  type GameTuning,
  type Planet,
  type World,
} from '../src/index.ts';
import { home, setResources, sim, testWorld } from './helpers.ts';

const HOUR = 3_600_000;
const BASE = catalog.baseProductionPerHour;

/** Planète productive, énergie excédentaire, stockage large : aucun plafond sur 24 h. */
function productiveWorld(): { world: World; planet: Planet } {
  const world = testWorld(1);
  const planet = home(world);
  planet.buildings.metalMine = 12;
  planet.buildings.crystalMine = 10;
  planet.buildings.deuteriumSynthesizer = 8;
  planet.buildings.solarPlant = 20;
  planet.buildings.metalStorage = 8;
  planet.buildings.crystalStorage = 8;
  planet.buildings.deuteriumTank = 8;
  setResources(planet, 0, 0, 0);
  return { world, planet };
}

function minePart(ratesMilli: { metal: number; crystal: number; deuterium: number }) {
  return {
    metal: ratesMilli.metal - BASE.metal * 1000,
    crystal: ratesMilli.crystal - BASE.crystal * 1000,
    deuterium: ratesMilli.deuterium - BASE.deuterium * 1000,
  };
}

describe('GameTuning : bornes et helpers', () => {
  it('clampTuning borne, tronque, ignore les inconnues et renvoie 15 entiers', () => {
    const base: GameTuning = { ...DEFAULT_GAME_TUNING };
    const frozen = JSON.stringify(base);
    const out = clampTuning(
      {
        economyPct: 9_999,
        buildSpeedPct: 1,
        fleetSpeedPct: 150.9,
        tokenProdPct: Number.NaN,
        aiScoutRatePct: Number.POSITIVE_INFINITY,
        directorIncidentCooldownDays: 0,
        aiBluffTolerancePct: -5,
        unknownKey: 3,
      } as Partial<GameTuning>,
      base,
    );
    expect(out.economyPct).toBe(500);
    expect(out.buildSpeedPct).toBe(50);
    expect(out.fleetSpeedPct).toBe(150);
    expect(out.tokenProdPct).toBe(100);
    expect(out.aiScoutRatePct).toBe(100);
    expect(out.directorIncidentCooldownDays).toBe(2);
    expect(out.aiBluffTolerancePct).toBe(0);
    expect(Object.keys(out).sort()).toEqual(Object.keys(TUNING_SPECS).sort());
    expect(Object.keys(out)).toHaveLength(15);
    for (const value of Object.values(out)) expect(Number.isInteger(value)).toBe(true);
    expect(JSON.stringify(base)).toBe(frozen);
    expect('unknownKey' in out).toBe(false);
  });

  it('valeur absente = base ; défauts dans les bornes ; identité à 100', () => {
    const base = clampTuning({ economyPct: 250 }, DEFAULT_GAME_TUNING);
    expect(clampTuning({}, base)).toEqual(base);
    expect(clampTuning({}, DEFAULT_GAME_TUNING)).toEqual(DEFAULT_GAME_TUNING);
    expect(DEFAULT_GAME_TUNING.directorIncidentCooldownDays).toBe(5);
    expect(DEFAULT_GAME_TUNING.aiBluffTolerancePct).toBe(35);
    for (const value of [0, 1, 7, 123_456_789, 2 ** 52 + 1]) {
      expect(mulPctFloor(value, 100)).toBe(value);
      expect(divPctFloor(value, 100)).toBe(value);
    }
    expect(mulPctFloor(25, 25)).toBe(6);
    expect(divPctFloor(12 * HOUR, 200)).toBe(6 * HOUR);
  });
});

describe('GameTuning : branchements moteur', () => {
  it('economyPct : identité à 100, mines doublées à 200, énergie inchangée, cache invalidé', () => {
    const { world, planet } = productiveWorld();
    const research = world.empires[0]!.research;
    const legacy = computePlanetEconomy(catalog, planet, research);
    const at100 = computePlanetEconomy(catalog, planet, research, undefined, world.tuning);
    expect(at100).toEqual(legacy);
    const at200 = computePlanetEconomy(catalog, planet, research, undefined, {
      ...DEFAULT_GAME_TUNING,
      economyPct: 200,
    });
    expect(at200.energyProduced).toBe(legacy.energyProduced);
    expect(at200.energyConsumed).toBe(legacy.energyConsumed);
    const mines100 = minePart(legacy.ratesMilli);
    expect(mines100.metal).toBeGreaterThan(0);
    expect(minePart(at200.ratesMilli)).toEqual({
      metal: mines100.metal * 2,
      crystal: mines100.crystal * 2,
      deuterium: mines100.deuterium * 2,
    });
    // Retour au défaut : le cache ne doit pas resservir la valeur à 200.
    expect(computePlanetEconomy(catalog, planet, research)).toEqual(legacy);
  });

  it('buildSpeedPct 200 divise la durée de bâtiment par 2, coût inchangé', () => {
    const world = testWorld(1);
    const planet = home(world);
    setResources(planet, 10_000_000_000, 10_000_000_000, 10_000_000_000);
    const before = checkBuilding(world, catalog, planet, 'metalMine');
    world.tuning.buildSpeedPct = 200;
    const after = checkBuilding(world, catalog, planet, 'metalMine');
    expect(before.ok && after.ok).toBe(true);
    expect(after.cost).toEqual(before.cost);
    expect(after.durationMs).toBe(Math.floor(before.durationMs! / 2));
  });

  it('fleetSpeedPct 200 divise le temps de vol par 2', () => {
    const base = flightTimeMs(5_000, 12_500, 100);
    expect(flightTimeMs(5_000, 12_500, 100, 1, 100)).toBe(base);
    expect(flightTimeMs(5_000, 12_500, 100, 1, 200)).toBe(Math.floor(base / 2));
  });

  it('changement à mi-journée : 12 h à 100 + 12 h à 200 = 1,5 × la part mines de 24 h à 100', () => {
    const ref = productiveWorld();
    const r = computePlanetEconomy(catalog, ref.planet, ref.world.empires[0]!.research).ratesMilli;
    accruePlanetWithRetention(ref.world, catalog, ref.planet, ref.world.empires[0]!.research, 24 * HOUR);
    const full = { ...ref.planet.resources };

    const { world, planet } = productiveWorld();
    const research = world.empires[0]!.research;
    accruePlanetWithRetention(world, catalog, planet, research, 12 * HOUR);
    world.tuning.economyPct = 200;
    accruePlanetWithRetention(world, catalog, planet, research, 24 * HOUR);

    for (const key of ['metal', 'crystal', 'deuterium'] as const) {
      const base24 = BASE[key] * 1000 * 24;
      expect(full[key]).toBe(r[key] * 24);
      // Part des mines : (12 × m) + (12 × 2m) = 1,5 × (24 × m), exactement.
      expect((planet.resources[key] - base24) * 2).toBe((full[key] - base24) * 3);
    }
  });

  it('additivité : 2 sauts de 12 h = 4 sauts de 6 h autour du même changement de tuning', () => {
    const run = (step: number): string => {
      const { world } = productiveWorld();
      const simulation = sim(world);
      for (let at = step; at <= 12 * HOUR; at += step) simulation.advanceTo(at);
      world.tuning = clampTuning({ economyPct: 200, tokenProdPct: 300 }, world.tuning);
      for (let at = 12 * HOUR + step; at <= 24 * HOUR; at += step) simulation.advanceTo(at);
      return hashWorld(world);
    };
    expect(run(6 * HOUR)).toBe(run(12 * HOUR));
  });
});
