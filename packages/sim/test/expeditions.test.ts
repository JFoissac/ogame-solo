import { describe, expect, it } from 'vitest';
import { catalog } from '@ogame/data';
import type { Fleet, World } from '../src/types.ts';
import {
  expeditionKind,
  maxExpeditionPoints,
  playerProgressScore,
  resolveExpedition,
} from '../src/expeditions.ts';
import { ensureRetention } from '../src/retention.ts';
import { home, testWorld } from './helpers.ts';
import { zeroShips } from '../src/state.ts';

function fleetStub(overrides: Partial<Fleet> = {}): Fleet {
  return {
    id: 1,
    ownerId: 0,
    originPlanetId: 1,
    targetPlanetId: null,
    targetCoord: { galaxy: 1, system: 1, position: 16 },
    mission: 'expedition',
    ships: { ...zeroShips(), lightFighter: 100, smallCargo: 20 },
    cargo: { metal: 0, crystal: 0, deuterium: 0 },
    departAt: 0,
    arriveAt: 0,
    returnAt: 0,
    status: 'outbound',
    fuelMilli: 0,
    speedPercent: 100,
    slowestSpeed: 10,
    combatId: null,
    fuelRefunded: false,
    stationedAt: null,
    ...overrides,
  };
}

function run(world: World, fleetId: number) {
  const fleet = fleetStub({ id: fleetId });
  const empire = world.empires[0];
  if (empire === undefined) throw new Error('empire absent');
  return resolveExpedition(catalog, world, fleet, empire);
}

describe('expéditions position 16 (F7)', () => {
  it('classifie les plages de la table', () => {
    expect(expeditionKind(0, 100_000)).toBe('resources');
    expect(expeditionKind(32, 100_000)).toBe('resources');
    expect(expeditionKind(33, 100_000)).toBe('ships');
    expect(expeditionKind(54, 100_000)).toBe('ships');
    expect(expeditionKind(55, 100_000)).toBe('item');
    expect(expeditionKind(68, 100_000)).toBe('item');
    expect(expeditionKind(69, 100_000)).toBe('ambush');
    expect(expeditionKind(81, 100_000)).toBe('ambush');
    expect(expeditionKind(82, 100_000)).toBe('delay');
    expect(expeditionKind(91, 100_000)).toBe('delay');
    expect(expeditionKind(92, 100_000)).toBe('empty');
    expect(expeditionKind(98, 100_000)).toBe('empty');
    expect(expeditionKind(99, 100_000)).toBe('blackhole');
  });

  it('protection early-game : jamais de trou noir sous 50 000 de structure', () => {
    expect(expeditionKind(99, 49_999)).toBe('empty');
    expect(expeditionKind(99, 50_000)).toBe('blackhole');
  });

  it('plafonne les points selon la progression', () => {
    expect(maxExpeditionPoints(0)).toBe(2_500);
    expect(maxExpeditionPoints(100)).toBe(2_500);
    expect(maxExpeditionPoints(1_000_000)).toBe(25_000);
    const world = testWorld(1);
    const empire = world.empires[0];
    if (empire === undefined) throw new Error('empire absent');
    const planet = home(world);
    planet.buildings.metalMine = 5;
    expect(playerProgressScore(catalog, world, empire)).toBeGreaterThan(500);
  });

  it('fuzz 1 000 expéditions seedées : catégories variées, aucun crash, aucune ressource négative', () => {
    const world = testWorld(2);
    const kinds = new Map<string, number>();
    for (let id = 1; id <= 1_000; id += 1) {
      const result = run(world, id);
      kinds.set(result.kind, (kinds.get(result.kind) ?? 0) + 1);
      if (result.resources !== undefined) {
        expect(result.resources.metal).toBeGreaterThanOrEqual(0);
        expect(result.resources.crystal).toBeGreaterThanOrEqual(0);
        expect(result.resources.deuterium).toBeGreaterThanOrEqual(0);
      }
    }
    expect(kinds.get('resources') ?? 0).toBeGreaterThan(200);
    expect(kinds.get('ships') ?? 0).toBeGreaterThan(100);
    expect(kinds.get('ambush') ?? 0).toBeGreaterThan(50);
    expect(kinds.get('delay') ?? 0).toBeGreaterThan(40);
  });

  it('déterminisme : même graine et même flotte = même résultat', () => {
    const worldA = testWorld(1);
    const worldB = testWorld(1);
    expect(run(worldA, 7)).toEqual(run(worldB, 7));
  });

  it('préserve la cargaison existante lors d’une découverte de ressources', () => {
    const world = testWorld(2);
    const empire = world.empires[0]!;
    for (let id = 1; id <= 200; id += 1) {
      const fleet = fleetStub({
        id,
        cargo: { metal: 1_000, crystal: 2_000, deuterium: 3_000 },
      });
      const result = resolveExpedition(catalog, world, fleet, empire);
      if (result.kind === 'resources') {
        expect(fleet.cargo.metal).toBeGreaterThanOrEqual(1_000);
        expect(fleet.cargo.crystal).toBeGreaterThanOrEqual(2_000);
        expect(fleet.cargo.deuterium).toBeGreaterThanOrEqual(3_000);
        return;
      }
    }
    throw new Error('aucune expédition ressources trouvée');
  });

  it('cellule de saut : seulement en expédition lunaire', () => {
    const planetWorld = testWorld(2);
    const lunarWorld = testWorld(2);
    planetWorld.humanEmpireId = 0;
    lunarWorld.humanEmpireId = 0;
    ensureRetention(planetWorld);
    ensureRetention(lunarWorld);
    const moon = home(lunarWorld, 0);
    moon.isMoon = true;
    const planet = home(planetWorld, 0);
    const empire = planetWorld.empires[0]!;
    const lunarEmpire = lunarWorld.empires[0]!;
    let planetJump = 0;
    let lunarJump = 0;
    for (let id = 1; id <= 2_000; id += 1) {
      const onPlanet = resolveExpedition(
        catalog,
        planetWorld,
        fleetStub({ id, originPlanetId: planet.id }),
        empire,
      );
      if (onPlanet.itemId === 'jumpCell') planetJump += 1;
      const onMoon = resolveExpedition(
        catalog,
        lunarWorld,
        fleetStub({ id, originPlanetId: moon.id }),
        lunarEmpire,
      );
      if (onMoon.itemId === 'jumpCell') lunarJump += 1;
    }
    expect(planetJump).toBe(0);
    expect(lunarJump).toBeGreaterThan(0);
  });

  it('ne droppe jamais d’objets non droppables et n’attribue pas d’objet d’une IA au joueur', () => {
    const world = testWorld(2);
    const nonDroppable = new Set(['continuitySeal', 'blueprintFragment', 'returnBeacon']);
    const aiEmpire = world.empires[1]!;
    const humanEmpire = world.empires[0]!;

    for (let id = 1; id <= 400; id += 1) {
      const humanFleet = fleetStub({ id, ownerId: humanEmpire.id });
      const res = resolveExpedition(catalog, world, humanFleet, humanEmpire);
      if (res.itemId !== undefined) {
        expect(nonDroppable.has(res.itemId)).toBe(false);
      }
    }

    const beforeItems = JSON.stringify(world.retention?.items ?? {});
    const beforeRelics = world.retention?.relics ?? 0;
    for (let id = 1; id <= 200; id += 1) {
      const aiFleet = fleetStub({ id, ownerId: aiEmpire.id });
      resolveExpedition(catalog, world, aiFleet, aiEmpire);
    }
    expect(JSON.stringify(world.retention?.items ?? {})).toBe(beforeItems);
    expect(world.retention?.relics ?? 0).toBe(beforeRelics);
  });
});
