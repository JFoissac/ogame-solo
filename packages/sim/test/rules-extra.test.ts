import { computeEffectiveLabLevel } from '../src/index.ts';
import { describe, expect, it } from 'vitest';
import { catalog } from '@ogame/data';
import {
  canColonize,
  computePlanetEconomy,
  DAY_MS,
  enqueueBuilding,
  enqueueResearch,
  enqueueUnit,
  findPlanetAt,
  launchFleet,
  replayCombatRecord,
  Simulation,
  cancelBuilding,
  availableFields,
} from '../src/index.ts';
import { runOps } from '../src/ai/index.ts';
import { clearBuildings, home, setResources, sim, testWorld } from './helpers.ts';

describe('règles dures du moteur', () => {
  it('un raid enregistré se rejoue à l’identique', () => {
    const world = testWorld(2);
    const origin = home(world);
    const target = home(world, 1);
    setResources(origin, 10_000_000, 10_000_000, 10_000_000);
    origin.lastAccrualMs = 0;
    origin.ships.lightFighter = 5;
    origin.ships.cruiser = 1;
    setResources(target, 1_000_000, 1_000_000, 1_000_000);
    target.lastAccrualMs = 0;
    const fleet = launchFleet(
      world,
      catalog,
      0,
      origin.id,
      { planetId: target.id, coord: target.coord },
      'attack',
      { lightFighter: 5, cruiser: 1 },
    );
    sim(world).advanceTo(fleet.arriveAt);
    const record = world.combats[0];
    expect(record).toBeDefined();
    if (record === undefined) return;
    const replay = replayCombatRecord(catalog, record);
    expect(replay.winner).toBe(record.winner);
    expect(replay.rounds).toBe(record.rounds);
    expect(replay.debris).toEqual(record.debris);
    expect(replay.attackerSurvivors).toEqual(
      Object.fromEntries(
        Object.entries(record.attackerShipsBefore).map(([id, count]) => [
          id,
          count - record.attackerShipLosses[id as keyof typeof record.attackerShipLosses],
        ]),
      ),
    );
  });

  it('refuse une cargaison négative ou non entière', () => {
    const world = testWorld(2);
    const origin = home(world);
    const target = home(world, 1);
    setResources(origin, 10_000_000, 10_000_000, 10_000_000);
    origin.lastAccrualMs = 0;
    origin.ships.smallCargo = 2;
    expect(() =>
      launchFleet(
        world,
        catalog,
        0,
        origin.id,
        { planetId: target.id, coord: target.coord },
        'transport',
        { smallCargo: 1 },
        { metal: -1_000, crystal: 0, deuterium: 0 },
      ),
    ).toThrow(/cargaison invalide/);
    expect(() =>
      launchFleet(
        world,
        catalog,
        0,
        origin.id,
        { planetId: target.id, coord: target.coord },
        'attack',
        { smallCargo: 1 },
        { metal: 1_000, crystal: 0, deuterium: 0 },
      ),
    ).toThrow(/transport/);
  });

  it('respecte l’astrophysique par position et la limite de colonies', () => {
    const world = testWorld(1);
    const empire = world.empires[0]!;
    const origin = home(world);
    setResources(origin, 1_000_000_000, 1_000_000_000, 1_000_000_000);
    origin.lastAccrualMs = 0;
    origin.ships.colonyShip = 1;
    empire.research.astrophysics = 1;
    expect(() =>
      launchFleet(
        world,
        catalog,
        0,
        origin.id,
        { planetId: null, coord: { galaxy: 1, system: 10, position: 15 } },
        'colonize',
        { colonyShip: 1 },
      ),
    ).toThrow(/astrophysique 8/);

    empire.research.astrophysics = 8;
    const fleet = launchFleet(
      world,
      catalog,
      0,
      origin.id,
      { planetId: null, coord: { galaxy: 1, system: 10, position: 15 } },
      'colonize',
      { colonyShip: 1 },
    );
    sim(world).advanceTo(fleet.arriveAt);
    expect(findPlanetAt(world, { galaxy: 1, system: 10, position: 15 })?.ownerId).toBe(0);
    // Limite : astro 8 → 4 colonies autorisées, pas 1.
    expect(canColonize(world, empire)).toBe(true);
  });

  it('respecte les slots de flotte (1 + Ordinateur)', () => {
    const world = testWorld(2);
    const origin = home(world);
    const target = home(world, 1);
    setResources(origin, 10_000_000, 10_000_000, 10_000_000);
    origin.lastAccrualMs = 0;
    origin.ships.lightFighter = 4;
    launchFleet(
      world,
      catalog,
      0,
      origin.id,
      { planetId: target.id, coord: target.coord },
      'attack',
      { lightFighter: 1 },
    );
    expect(() =>
      launchFleet(
        world,
        catalog,
        0,
        origin.id,
        { planetId: target.id, coord: target.coord },
        'attack',
        { lightFighter: 1 },
      ),
    ).toThrow(/slot/);
    world.empires[0]!.research.computerTechnology = 1;
    expect(() =>
      launchFleet(
        world,
        catalog,
        0,
        origin.id,
        { planetId: target.id, coord: target.coord },
        'attack',
        { lightFighter: 1 },
      ),
    ).not.toThrow();
  });

  it('un seul dôme de chaque type par planète', () => {
    const world = testWorld(1);
    const empire = world.empires[0]!;
    const planet = home(world);
    clearBuildings(planet);
    planet.buildings.shipyard = 1;
    empire.research.shieldingTechnology = 2;
    setResources(planet, 10_000_000, 10_000_000, 10_000_000);
    planet.lastAccrualMs = 0;
    expect(() => enqueueUnit(world, catalog, planet, 'smallShieldDome', 2)).toThrow(/dôme/);
    enqueueUnit(world, catalog, planet, 'smallShieldDome', 1);
    expect(() => enqueueUnit(world, catalog, planet, 'smallShieldDome', 1)).toThrow(/dôme/);
  });

  it('annuler une commande ne redémarre pas celles du début de file', () => {
    const world = testWorld(1);
    const planet = home(world);
    clearBuildings(planet);
    setResources(planet, 1_000_000_000, 1_000_000_000, 1_000_000_000);
    planet.lastAccrualMs = 0;
    const first = enqueueBuilding(world, catalog, planet, 'metalMine');
    const second = enqueueBuilding(world, catalog, planet, 'crystalMine');
    const firstFinish = first.finishAt;
    sim(world).advanceTo(10_000);
    // Retire la seconde commande : la première ne doit pas repartir de zéro.
    cancelBuilding(world, catalog, planet, second.id);
    expect(planet.buildingQueue[0]?.finishAt).toBe(firstFinish);
  });

  it('le retour conserve le pourcentage de vitesse du départ', () => {
    const world = testWorld(2);
    const origin = home(world);
    const target = home(world, 1);
    setResources(origin, 10_000_000, 10_000_000, 10_000_000);
    origin.lastAccrualMs = 0;
    origin.ships.lightFighter = 2;
    const fleet = launchFleet(
      world,
      catalog,
      0,
      origin.id,
      { planetId: target.id, coord: target.coord },
      'attack',
      { lightFighter: 2 },
      { metal: 0, crystal: 0, deuterium: 0 },
      50,
    );
    const outbound = fleet.arriveAt - fleet.departAt;
    sim(world).advanceTo(fleet.arriveAt);
    expect(fleet.status).toBe('returning');
    expect((fleet.returnAt ?? 0) - fleet.arriveAt).toBe(outbound);
  });

  it('fusion : un saut de 10 jours = 10 jours horaires', () => {
    function run(mode: 'jump' | 'daily'): string {
      const world = testWorld(1);
      const planet = home(world);
      clearBuildings(planet);
      planet.buildings.metalMine = 10;
      planet.buildings.crystalMine = 5;
      planet.buildings.fusionReactor = 5;
      setResources(planet, 0, 0, 5_000_000);
      planet.lastAccrualMs = 0;
      const simulation = new Simulation(world, catalog);
      if (mode === 'jump') simulation.advanceTo(10 * DAY_MS);
      else for (let day = 1; day <= 10; day += 1) simulation.advanceTo(day * DAY_MS);
      return simulation.hash();
    }
    expect(run('daily')).toBe(run('jump'));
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

  it('déficit énergétique + champs pleins : le terraformeur débloque la file', () => {
    const world = testWorld(1);
    const empire = world.empires[0]!;
    const planet = home(world);
    clearBuildings(planet);
    planet.fields = 11;
    planet.buildings.metalMine = 10;
    planet.buildings.naniteFactory = 1;
    planet.buildings.solarPlant = 0;
    empire.research.energyTechnology = 12;
    setResources(planet, 10_000_000_000, 10_000_000_000, 10_000_000_000);
    planet.lastAccrualMs = 0;
    const economy = computePlanetEconomy(catalog, planet, empire.research);
    expect(economy.energyRatioNum).toBeLessThan(economy.energyRatioDen);
    expect(availableFields(planet)).toBeLessThan(1);
    runOps(world, catalog, empire);
    expect(planet.buildingQueue[0]?.buildingId).toBe('terraformer');
  });

  it('refuse une colonie au-delà de la limite de l’astrophysique', () => {
    const world = testWorld(1);
    const empire = world.empires[0]!;
    const origin = home(world);
    setResources(origin, 1_000_000_000, 1_000_000_000, 1_000_000_000);
    origin.lastAccrualMs = 0;
    empire.research.astrophysics = 1;
    origin.ships.colonyShip = 2;
    const first = launchFleet(
      world,
      catalog,
      0,
      origin.id,
      { planetId: null, coord: { galaxy: 1, system: 12, position: 6 } },
      'colonize',
      { colonyShip: 1 },
    );
    sim(world).advanceTo(first.arriveAt);
    sim(world).advanceTo(first.returnAt ?? first.arriveAt);
    expect(canColonize(world, empire)).toBe(false);
    expect(() =>
      launchFleet(
        world,
        catalog,
        0,
        origin.id,
        { planetId: null, coord: { galaxy: 1, system: 13, position: 6 } },
        'colonize',
        { colonyShip: 1 },
      ),
    ).toThrow(/limite de colonies/);
  });
});
describe('laboratoire effectif et IRN (correctif #4)', () => {
  it('somme les laboratoires éligibles selon le niveau IRN', () => {
    expect(computeEffectiveLabLevel([8, 6, 4], 5, 0)).toBe(8);
    expect(computeEffectiveLabLevel([8, 6, 4], 5, 1)).toBe(14);
    expect(computeEffectiveLabLevel([8, 6, 4], 5, 2)).toBe(14);
  });

  it('ignore un laboratoire sous le minimum requis', () => {
    expect(computeEffectiveLabLevel([8, 6, 4], 8, 2)).toBe(8);
    expect(computeEffectiveLabLevel([4], 5, 2)).toBe(0);
  });
});
