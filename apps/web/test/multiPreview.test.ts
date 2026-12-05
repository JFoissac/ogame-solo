import { describe, expect, it } from 'vitest';
import { catalog } from '@ogame/data';
import { DEFAULT_CONFIG, applyCommand, buildingCost, clampTuning, computePlanetEconomy, createWorld } from '@ogame/sim';
import { buildOptions, buildPreviews, unitPreview } from '../src/session/previews.ts';

function optionFor(extra: number[]) {
  const world = createWorld({ ...DEFAULT_CONFIG, seed: 42, humanEmpireId: 0 }, catalog);
  const planet = world.planets.find((p) => p.ownerId === 0)!;
  planet.buildings.metalMine = 3;
  planet.buildingsExtra = { metalMine: extra };
  planet.resources = { metal: 1_000_000_000, crystal: 1_000_000_000, deuterium: 1_000_000_000 };
  world.nowMs = 1_000_000;
  planet.lastAccrualMs = world.nowMs;
  return buildOptions(world, planet).find((o) => o.id === 'metalMine')!;
}

describe('prévisualisation des bâtiments multi-exemplaires', () => {
  it('« Moderniser » cible le plus bas et annonce un gain positif', () => {
    const option = optionFor([1]);
    expect(option.multi?.count).toBe(2);
    expect(option.multi?.modernize?.targetLevel).toBe(2);
    const cost = buildingCost(catalog, 'metalMine', 2);
    expect(option.cost).toEqual({
      metal: cost.metal * 1000,
      crystal: cost.crystal * 1000,
      deuterium: cost.deuterium * 1000,
    });
    expect(option.gain?.production?.perHour ?? 0).toBeGreaterThan(0);
  });

  it('l’aperçu suit le tuning économie, le boost métal et le boost construction', () => {
    const world = createWorld({ ...DEFAULT_CONFIG, seed: 42, humanEmpireId: 0 }, catalog);
    const planet = world.planets.find((p) => p.ownerId === 0)!;
    planet.buildings.metalMine = 5;
    planet.buildings.solarPlant = 10;
    const research = world.empires[0]!.research;
    const rate = () => buildPreviews(world, 0, planet.id).production;
    const engine = () =>
      computePlanetEconomy(catalog, planet, research, undefined, world.tuning, world.adminEvents).ratesMilli;
    const base = rate();
    const baseDuration = buildOptions(world, planet).find((o) => o.id === 'metalMine')!.durationMs;

    world.tuning = clampTuning({ economyPct: 200 }, world.tuning);
    const tuned = rate();
    expect(tuned).toEqual(engine());
    // Seule la part « mines » double : la production de base du catalogue reste fixe.
    expect(tuned.metal).toBeGreaterThan(base.metal);
    expect(tuned.metal).toBeLessThan(base.metal * 2);

    const event = (modifierKind: 'metalBoost' | 'buildSpeedBoost', modifierPct: number) => ({
      id: `evt-${modifierKind}`,
      kind: 'globalModifier' as const,
      title: modifierKind,
      description: '',
      startsAtMs: world.nowMs,
      endsAtMs: world.nowMs + 3_600_000,
      modifierKind,
      modifierPct,
      journal: false,
    });
    world.adminEvents.push(event('metalBoost', 100));
    const boosted = rate();
    expect(boosted).toEqual(engine());
    expect(boosted.metal).toBeGreaterThan(tuned.metal);

    world.tuning = clampTuning({ economyPct: 100 }, world.tuning);
    world.adminEvents = [event('buildSpeedBoost', 25)];
    const duration = buildOptions(world, planet).find((o) => o.id === 'metalMine')!.durationMs;
    expect(duration).toBe(Math.floor((baseDuration * 100) / 125));
  });

  it('l’exemplaire 1 plus bas reste la cible', () => {
    const option = optionFor([7]);
    expect(option.multi?.modernize?.exemplar).toBe(0);
    expect(option.multi?.modernize?.targetLevel).toBe(4);
    expect(option.gain?.production?.perHour ?? 0).toBeGreaterThan(0);
  });

  it('expose la vague de modernisation en cascade, le plafond des drones miniers et les micro-modules', () => {
    const world = createWorld({ ...DEFAULT_CONFIG, seed: 42, humanEmpireId: 0 }, catalog);
    const planet = world.planets.find((p) => p.ownerId === 0)!;
    planet.buildings.shipyard = 1;
    planet.buildings.metalMine = 5;
    planet.buildingsExtra = { metalMine: [3, 3] };
    planet.resources = { metal: 1_000_000_000, crystal: 1_000_000_000, deuterium: 1_000_000_000 };
    world.nowMs = 1_000_000;
    planet.lastAccrualMs = world.nowMs;

    const option = buildOptions(world, planet).find((o) => o.id === 'metalMine')!;
    expect(option.multi?.levels).toEqual([5, 3, 3]);
    expect(option.multi?.wave?.count).toBe(2);
    expect(option.multi?.wave?.targetLevel).toBe(4);

    // 4 mines construites (metalMine x3 + crystalMine x1) => plafond 40 drones miniers
    const droneOk = unitPreview(world, planet.id, 'miningDrone', 40);
    expect(droneOk.maxCount).toBe(40);
    expect(droneOk.unlocked).toBe(true);
    const droneTooMany = unitPreview(world, planet.id, 'miningDrone', 41);
    expect(droneTooMany.unlocked).toBe(false);

    const previewsBefore = buildPreviews(world, 0, planet.id);
    expect(previewsBefore.modules?.find((m) => m.id === 'calibratedDrills')?.level).toBe(0);
    applyCommand(world, catalog, 0, {
      type: 'buyModule',
      moduleId: 'calibratedDrills',
      planetId: planet.id,
    });
    const previewsAfter = buildPreviews(world, 0, planet.id);
    expect(previewsAfter.modules?.find((m) => m.id === 'calibratedDrills')?.level).toBe(1);
  });
});
