import { describe, expect, it } from 'vitest';
import { catalog } from '@ogame/data';
import {
  cancelBuilding,
  cancelResearch,
  cancelUnit,
  enqueueBuilding,
  enqueueResearch,
  enqueueUnit,
  checkBuilding,
  retentionOf,
} from '../src/index.ts';
import { clearBuildings, home, setResources, sim, testWorld } from './helpers.ts';

describe('files de construction, recherche et chantier', () => {
  it('bâtiment : coût débité, niveau appliqué, événement planifié', () => {
    const world = testWorld(1);
    const planet = home(world);
    clearBuildings(planet);
    setResources(planet, 1_000_000, 1_000_000, 0);
    planet.lastAccrualMs = 0;
    const order = enqueueBuilding(world, catalog, planet, 'metalMine');
    expect(order.targetLevel).toBe(1);
    expect(order.durationMs).toBe(108_000);
    expect(planet.resources.metal).toBe(1_000_000 - 60_000);
    expect(planet.buildingQueue).toHaveLength(1);
    sim(world).advanceTo(order.finishAt);
    expect(planet.buildings.metalMine).toBe(1);
    expect(planet.buildingQueue).toHaveLength(0);
  });

  it('empile la même amélioration : niveaux successifs', () => {
    const world = testWorld(1);
    const planet = home(world);
    clearBuildings(planet);
    setResources(planet, 1_000_000_000, 1_000_000_000, 0);
    planet.lastAccrualMs = 0;
    const first = enqueueBuilding(world, catalog, planet, 'metalMine');
    expect(checkBuilding(world, catalog, planet, 'metalMine').ok).toBe(true);
    const second = enqueueBuilding(world, catalog, planet, 'metalMine');
    expect(first.targetLevel).toBe(1);
    expect(second.targetLevel).toBe(2);
    expect(planet.buildingQueue).toHaveLength(2);
  });

  it('durée réelle : niveau 1 autour de la minute et croissante avec le niveau', () => {
    const world = testWorld(1);
    const planet = home(world);
    clearBuildings(planet);
    setResources(planet, 1_000_000_000, 1_000_000_000, 0);
    planet.lastAccrualMs = 0;
    const level1 = checkBuilding(world, catalog, planet, 'metalMine').durationMs ?? 0;
    expect(level1).toBeGreaterThanOrEqual(20_000);
    expect(level1).toBeLessThan(5 * 60_000);
    const first = enqueueBuilding(world, catalog, planet, 'metalMine');
    sim(world).advanceTo(first.finishAt);
    const level2 = checkBuilding(world, catalog, planet, 'metalMine').durationMs ?? 0;
    expect(level2).toBeGreaterThan(level1);
  });

  it('annulation : remboursement intégral et file vidée', () => {
    const world = testWorld(1);
    const planet = home(world);
    clearBuildings(planet);
    setResources(planet, 1_000_000, 1_000_000, 0);
    planet.lastAccrualMs = 0;
    const before = { ...planet.resources };
    const order = enqueueBuilding(world, catalog, planet, 'crystalMine');
    expect(planet.resources.metal).toBeLessThan(before.metal);
    cancelBuilding(world, catalog, planet, order.id);
    expect(planet.resources).toEqual(before);
    expect(planet.buildingQueue).toHaveLength(0);
  });

  it('refuse un bâtiment sans ressources ou sans champs', () => {
    const world = testWorld(1);
    const planet = home(world);
    clearBuildings(planet);
    setResources(planet, 0, 0, 0);
    planet.lastAccrualMs = 0;
    expect(checkBuilding(world, catalog, planet, 'metalMine').ok).toBe(false);
    planet.fields = 1;
    setResources(planet, 1_000_000, 1_000_000, 0);
    enqueueBuilding(world, catalog, planet, 'metalMine');
    expect(() => enqueueBuilding(world, catalog, planet, 'crystalMine')).toThrow(/champs/);
  });

  it('recherche : laboratoire requis, une seule à la fois', () => {
    const world = testWorld(1);
    const empire = world.empires[0]!;
    const planet = home(world);
    clearBuildings(planet);
    setResources(planet, 1_000_000, 1_000_000, 1_000_000);
    planet.lastAccrualMs = 0;
    expect(() => enqueueResearch(world, catalog, empire, 'energyTechnology')).toThrow(/laboratoire/);
    planet.buildings.researchLab = 1;
    const order = enqueueResearch(world, catalog, empire, 'energyTechnology');
    expect(order.targetLevel).toBe(1);
    expect(planet.resources.crystal).toBe(1_000_000 - 800_000);
    expect(() => enqueueResearch(world, catalog, empire, 'computerTechnology')).toThrow(/déjà/);
    sim(world).advanceTo(order.finishAt);
    expect(empire.research.energyTechnology).toBe(1);
    expect(empire.researchOrder).toBeNull();
  });

  it('espionnage 8 : une clé de déchiffrement au joueur', () => {
    const world = testWorld(1);
    world.humanEmpireId = 0;
    const empire = world.empires[0]!;
    const planet = home(world);
    clearBuildings(planet);
    planet.buildings.researchLab = 3;
    setResources(planet, 1_000_000_000, 1_000_000_000, 1_000_000_000);
    planet.lastAccrualMs = 0;
    empire.research.espionageTechnology = 7;
    const order = enqueueResearch(world, catalog, empire, 'espionageTechnology', true);
    sim(world).advanceTo(order.finishAt);
    expect(empire.research.espionageTechnology).toBe(8);
    expect(retentionOf(world)?.items.decryptionKey).toBe(1);
  });

  it('graviton exige 300 000 énergie produite', () => {
    const world = testWorld(1);
    const empire = world.empires[0]!;
    const planet = home(world);
    clearBuildings(planet);
    planet.buildings.researchLab = 12;
    setResources(planet, 1_000_000_000, 1_000_000_000, 1_000_000_000);
    planet.lastAccrualMs = 0;
    expect(() => enqueueResearch(world, catalog, empire, 'gravitonTechnology')).toThrow(/énergie/);
  });

  it('annulation de recherche : remboursement', () => {
    const world = testWorld(1);
    const empire = world.empires[0]!;
    const planet = home(world);
    clearBuildings(planet);
    planet.buildings.researchLab = 1;
    setResources(planet, 1_000_000, 1_000_000, 1_000_000);
    planet.lastAccrualMs = 0;
    enqueueResearch(world, catalog, empire, 'energyTechnology');
    const afterPay = { ...planet.resources };
    cancelResearch(world, catalog, empire);
    expect(planet.resources.crystal).toBeGreaterThan(afterPay.crystal);
    expect(empire.researchOrder).toBeNull();
  });

  it('chantier : vaisseaux crédités à la fin du lot', () => {
    const world = testWorld(1);
    const empire = world.empires[0]!;
    const planet = home(world);
    clearBuildings(planet);
    planet.buildings.shipyard = 1;
    empire.research.combustionDrive = 1;
    setResources(planet, 10_000_000, 10_000_000, 1_000_000);
    planet.lastAccrualMs = 0;
    const order = enqueueUnit(world, catalog, planet, 'lightFighter', 3);
    expect(order.count).toBe(3);
    expect(order.finishAt - order.startedAt).toBe(3 * 1_800_000);
    expect(planet.ships.lightFighter).toBe(0);
    sim(world).advanceTo(order.finishAt);
    expect(planet.ships.lightFighter).toBe(3);
    expect(empire.stats.shipsBuilt).toBe(3);
  });

  it('annulation de chantier : remboursement du lot non construit', () => {
    const world = testWorld(1);
    const empire = world.empires[0]!;
    const planet = home(world);
    clearBuildings(planet);
    planet.buildings.shipyard = 1;
    empire.research.combustionDrive = 1;
    setResources(planet, 10_000_000, 10_000_000, 0);
    planet.lastAccrualMs = 0;
    const order = enqueueUnit(world, catalog, planet, 'lightFighter', 2);
    const afterPay = { ...planet.resources };
    cancelUnit(world, catalog, planet, order.id);
    expect(planet.resources.metal).toBe(afterPay.metal + 2 * 3000 * 1000);
    expect(planet.shipyardQueue).toHaveLength(0);
  });
});

describe('assistance du tutoriel', () => {
  it('batiment : gratuit et plafonne a 6 s meme sans ressources', () => {
    const world = testWorld(1);
    const planet = home(world);
    setResources(planet, 0, 0, 0);
    planet.lastAccrualMs = world.nowMs;
    expect(() => enqueueBuilding(world, catalog, planet, 'crystalMine')).toThrow(/ressources/);
    const order = enqueueBuilding(world, catalog, planet, 'crystalMine', true);
    expect(order.durationMs).toBe(6_000);
    expect(order.costPaid).toEqual({ metal: 0, crystal: 0, deuterium: 0 });
    const before = planet.buildings.crystalMine;
    sim(world).advanceTo(order.finishAt);
    expect(planet.buildings.crystalMine).toBe(before + 1);
  });

  it('recherche : gratuite et plafonnee', () => {
    const world = testWorld(1);
    const planet = home(world);
    planet.buildings.researchLab = 1;
    setResources(planet, 0, 0, 0);
    planet.lastAccrualMs = world.nowMs;
    const empire = world.empires[0];
    if (empire === undefined) throw new Error('empire absent');
    expect(() => enqueueResearch(world, catalog, empire, 'energyTechnology')).toThrow(/ressources/);
    const order = enqueueResearch(world, catalog, empire, 'energyTechnology', true);
    expect(order.durationMs).toBe(6_000);
    expect(order.costPaid).toEqual({ metal: 0, crystal: 0, deuterium: 0 });
  });

  it('chantier : gratuit et plafonne', () => {
    const world = testWorld(1);
    const planet = home(world);
    planet.buildings.shipyard = 1;
    const empire = world.empires[0];
    if (empire === undefined) throw new Error('empire absent');
    empire.research.combustionDrive = 1;
    setResources(planet, 0, 0, 0);
    planet.lastAccrualMs = world.nowMs;
    expect(() => enqueueUnit(world, catalog, planet, 'lightFighter', 1)).toThrow(/ressources/);
    const order = enqueueUnit(world, catalog, planet, 'lightFighter', 1, true);
    expect(order.durationMs).toBe(6_000);
    expect(order.costPaid).toEqual({ metal: 0, crystal: 0, deuterium: 0 });
  });
});
