import { describe, expect, it } from 'vitest';
import { catalog } from '@ogame/data';
import { cancelBuilding, enqueueBuilding, planetCapacity, queueResearch } from '../src/index.ts';
import { clearBuildings, home, setResources, sim, testWorld } from './helpers.ts';

describe('empilement des améliorations', () => {
  it('deux ordres du même bâtiment : niveaux N+1 puis N+2, coûts exacts', () => {
    const world = testWorld(1);
    const planet = home(world);
    clearBuildings(planet);
    planet.buildings.metalMine = 3;
    setResources(planet, 50_000_000, 50_000_000, 0);
    planet.lastAccrualMs = 0;

    const first = enqueueBuilding(world, catalog, planet, 'metalMine');
    const second = enqueueBuilding(world, catalog, planet, 'metalMine');
    expect(first.targetLevel).toBe(4);
    expect(second.targetLevel).toBe(5);
    expect(planet.buildingQueue).toHaveLength(2);
    expect(second.finishAt).toBeGreaterThan(first.finishAt);

    sim(world).advanceTo(second.finishAt);
    expect(planet.buildings.metalMine).toBe(5);
  });

  it('refuse quand les ressources ne couvrent pas le second ordre', () => {
    const world = testWorld(1);
    const planet = home(world);
    clearBuildings(planet);
    setResources(planet, 100_000, 100_000, 0);
    planet.lastAccrualMs = 0;
    enqueueBuilding(world, catalog, planet, 'metalMine');
    expect(() => enqueueBuilding(world, catalog, planet, 'metalMine')).toThrow(/ressources/);
  });

  it('annule le second ordre et rembourse son coût payé', () => {
    const world = testWorld(1);
    const planet = home(world);
    clearBuildings(planet);
    setResources(planet, 50_000_000_000, 50_000_000_000, 0);
    planet.buildings.metalStorage = 12;
    planet.buildings.crystalStorage = 12;
    planet.lastAccrualMs = 0;
    enqueueBuilding(world, catalog, planet, 'metalMine');
    const walletBefore = planet.resources.metal;
    const second = enqueueBuilding(world, catalog, planet, 'metalMine');
    const afterPay = planet.resources.metal;
    expect(afterPay).toBeLessThan(walletBefore);
    const caps = planetCapacity(catalog, planet);
    cancelBuilding(world, catalog, planet, second.id);
    expect(planet.buildingQueue).toHaveLength(1);
    expect(planet.resources.metal).toBe(Math.min(caps.metal, afterPay + second.costPaid.metal));
  });

  it('file de recherche : le même id deux fois démarre aux niveaux successifs', () => {
    const world = testWorld(1);
    const planet = home(world);
    clearBuildings(planet);
    planet.buildings.researchLab = 3;
    setResources(planet, 50_000_000, 50_000_000, 50_000_000);
    planet.lastAccrualMs = 0;
    const empire = world.empires[0];
    if (empire === undefined) throw new Error('empire absent');
    // File vide : la première entrée démarre immédiatement.
    const started = queueResearch(world, catalog, empire, 'energyTechnology');
    expect(empire.researchOrder?.researchId).toBe(started.researchId);
    expect(empire.researchQueue).toEqual([]);
    queueResearch(world, catalog, empire, 'energyTechnology');
    queueResearch(world, catalog, empire, 'energyTechnology');
    sim(world).advanceTo(empire.researchOrder?.finishAt ?? 0);
    expect(empire.research.energyTechnology).toBe(1);
    sim(world).advanceTo(empire.researchOrder?.finishAt ?? 0);
    expect(empire.research.energyTechnology).toBe(2);
    sim(world).advanceTo(empire.researchOrder?.finishAt ?? 0);
    expect(empire.research.energyTechnology).toBe(3);
  });
});
