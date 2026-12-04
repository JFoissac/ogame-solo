import { describe, expect, it } from 'vitest';
import { catalog } from '@ogame/data';
import {
  DEFAULT_GAME_TUNING,
  applyAdminAction,
  capitalPlanet,
  clampTuning,
  computePlanetEconomy,
  createWorld,
  productionForMinutes,
  DEFAULT_CONFIG,
  hashWorld,
  planetCapacity,
  retentionOf,
  tokenCap,
  type World,
} from '../src/index.ts';

function humanWorld(): World {
  const world = createWorld(
    { ...DEFAULT_CONFIG, empireCount: 2, galaxySystems: 120, humanEmpireId: 0 },
    catalog,
  );
  world.queue = [];
  return world;
}

describe('applyAdminAction', () => {
  it('updateTuning clampe et ne touche ni ressources ni files', () => {
    const world = humanWorld();
    const planet = capitalPlanet(world, 0);
    const resources = { ...planet.resources };
    const lastAccrual = planet.lastAccrualMs;
    const result = applyAdminAction(world, catalog, {
      type: 'updateTuning',
      patch: { economyPct: 9_000, fleetSpeedPct: 150 },
    });
    expect(result).toEqual({
      ok: true,
      type: 'updateTuning',
      before: { ...DEFAULT_GAME_TUNING },
      after: { ...DEFAULT_GAME_TUNING, economyPct: 500, fleetSpeedPct: 150 },
    });
    expect(world.tuning.economyPct).toBe(500);
    expect(planet.resources).toEqual(resources);
    expect(planet.lastAccrualMs).toBe(lastAccrual);
    expect(world.queue).toEqual([]);
  });

  it('grant ressources : plafond de stockage respecté, montant crédité renvoyé', () => {
    const world = humanWorld();
    const planet = capitalPlanet(world, 0);
    const caps = planetCapacity(catalog, planet);
    const before = { ...planet.resources };
    const result = applyAdminAction(world, catalog, {
      type: 'grant',
      resources: { metal: 1_000_000_000, crystal: 10 },
    });
    expect(result.ok).toBe(true);
    if (!result.ok || result.type !== 'grant') throw new Error('grant refusé');
    expect(planet.resources.metal).toBe(caps.metal);
    expect(result.credited.planetId).toBe(planet.id);
    expect(result.credited.resourcesMilli).toEqual({
      metal: caps.metal - before.metal,
      crystal: 10_000,
      deuterium: 0,
    });
  });

  it('grant tokens : plafond de fenêtre de contexte respecté', () => {
    const world = humanWorld();
    const empire = world.empires[0]!;
    const before = empire.tokens;
    const result = applyAdminAction(world, catalog, { type: 'grant', tokens: 10_000_000 });
    if (!result.ok || result.type !== 'grant') throw new Error('grant refusé');
    expect(empire.tokens).toBe(tokenCap(empire));
    expect(result.credited.tokensMilli).toBe(tokenCap(empire) - before);
  });

  it('objet inconnu : refus atomique, rien crédité', () => {
    const world = humanWorld();
    const hash = hashWorld(world);
    const result = applyAdminAction(world, catalog, {
      type: 'grant',
      resources: { metal: 100 },
      tokens: 5,
      items: [
        { itemId: 'fuelCell', count: 1 },
        { itemId: 'nope', count: 1 },
      ],
    });
    expect(result).toEqual({ ok: false, reason: 'objet inconnu' });
    expect(hashWorld(world)).toBe(hash);
  });

  it('grant vide ou montants négatifs/non finis refusés', () => {
    const world = humanWorld();
    const hash = hashWorld(world);
    expect(applyAdminAction(world, catalog, { type: 'grant' }).ok).toBe(false);
    expect(applyAdminAction(world, catalog, { type: 'grant', resources: { metal: 0 } }).ok).toBe(false);
    expect(applyAdminAction(world, catalog, { type: 'grant', resources: { metal: -1 } }).ok).toBe(false);
    expect(applyAdminAction(world, catalog, { type: 'grant', tokens: Number.NaN }).ok).toBe(false);
    expect(applyAdminAction(world, catalog, { type: 'grant', relics: Infinity }).ok).toBe(false);
    expect(
      applyAdminAction(world, catalog, { type: 'grant', items: [{ itemId: 'fuelCell', count: 0 }] }).ok,
    ).toBe(false);
    expect(hashWorld(world)).toBe(hash);
  });

  it('deux grants successifs sont additifs (objets, reliques, fragments, ressources)', () => {
    const world = humanWorld();
    const planet = capitalPlanet(world, 0);
    const state = retentionOf(world)!;
    const metal = planet.resources.metal;
    const relics = state.relics;
    const action = {
      type: 'grant' as const,
      resources: { metal: 50 },
      items: [{ itemId: 'fuelCell', count: 1 }],
      relics: 2,
      fragments: 3,
    };
    expect(applyAdminAction(world, catalog, action).ok).toBe(true);
    expect(applyAdminAction(world, catalog, action).ok).toBe(true);
    expect(planet.resources.metal).toBe(metal + 100_000);
    expect(state.items.fuelCell).toBe(2);
    expect(state.relics).toBe(relics + 4);
    expect(state.items.blueprintFragment).toBe(6);
  });

  it('setWorldLlm écrit le flag du monde', () => {
    const world = humanWorld();
    expect(applyAdminAction(world, catalog, { type: 'setWorldLlm', enabled: true })).toEqual({
      ok: true,
      type: 'setWorldLlm',
      enabled: true,
    });
    expect(world.ai.llm).toBe(true);
    applyAdminAction(world, catalog, { type: 'setWorldLlm', enabled: false });
    expect(world.ai.llm).toBe(false);
  });

  it.each([
    ['inexistante', (): number => 999_999],
    ['IA', (world: World): number => capitalPlanet(world, 1).id],
  ])('grant refuse une planète %s sans rien créditer', (_label, pickId) => {
    const world = humanWorld();
    const state = retentionOf(world);
    if (state === null) throw new Error('rétention absente');
    const before = JSON.stringify({ planets: world.planets, empires: world.empires, state });
    const result = applyAdminAction(world, catalog, {
      type: 'grant',
      planetId: pickId(world),
      resources: { metal: 1_000 },
      tokens: 5,
      items: [{ itemId: 'fuelCell', count: 1 }],
    });
    expect(result).toEqual({ ok: false, reason: 'planète inconnue' });
    expect(JSON.stringify({ planets: world.planets, empires: world.empires, state })).toBe(before);
  });
});

describe('productionForMinutes et tuning', () => {
  it('défaut identique à computePlanetEconomy, economyPct 200 double la production', () => {
    const world = humanWorld();
    const planet = capitalPlanet(world, 0);
    const research = world.empires[0]!.research;
    const rates = computePlanetEconomy(catalog, planet, research).ratesMilli;
    const base = productionForMinutes(catalog, planet, research, 60);
    expect(base).toEqual({
      metal: Math.max(0, Math.floor((rates.metal * 60) / 60)),
      crystal: Math.max(0, Math.floor((rates.crystal * 60) / 60)),
      deuterium: Math.max(0, Math.floor((rates.deuterium * 60) / 60)),
    });
    expect(base.metal).toBeGreaterThan(0);
    world.tuning = clampTuning({ economyPct: 200 }, world.tuning);
    const doubled = productionForMinutes(catalog, planet, research, 60, world.tuning);
    // economyPct ne s'applique qu'aux mines : la production de base reste fixe.
    for (const key of ['metal', 'crystal', 'deuterium'] as const) {
      const flat = catalog.baseProductionPerHour[key] * 1_000;
      expect(Math.abs(doubled[key] - flat - (base[key] - flat) * 2)).toBeLessThanOrEqual(2);
    }
  });
});
