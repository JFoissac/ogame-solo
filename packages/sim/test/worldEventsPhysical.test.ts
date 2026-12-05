import { describe, expect, it } from 'vitest';
import { catalog } from '@ogame/data';
import {
  capitalPlanet,
  createWorld,
  DEFAULT_CONFIG,
  DESTRUCTIBLE_BUILDINGS,
  fleetInvariantViolations,
  hashWorld,
  resolveWorldEventChoice,
  Simulation,
  spawnWorldEventOfKind,
} from '../src/index.ts';
import { findDebrisField } from '../src/flight/debris.ts';
import { launchFleet } from '../src/flight/launch.ts';
import { lastReportForFleet } from '../src/flight/reports.ts';
import type { Planet, World, WorldEvent, WorldEventKind } from '../src/types.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

function human(seed = 42): { world: World; sim: Simulation } {
  const world = createWorld({ ...DEFAULT_CONFIG, seed, empireCount: 6, humanEmpireId: 0 }, catalog);
  return { world, sim: new Simulation(world, catalog) };
}

function spawn(world: World, kind: WorldEventKind): WorldEvent {
  const event = spawnWorldEventOfKind(world, catalog, kind);
  if (event === null || event.kind !== kind) throw new Error(`${kind} non créé`);
  return event;
}

function expectSound(world: World): void {
  expect(fleetInvariantViolations(world)).toEqual([]);
  for (const planet of world.planets) {
    for (const level of Object.values(planet.buildings)) expect(level).toBeGreaterThanOrEqual(0);
    for (const levels of Object.values(planet.buildingsExtra ?? {})) for (const level of levels) expect(level).toBeGreaterThanOrEqual(0);
    for (const count of Object.values(planet.ships)) expect(count).toBeGreaterThanOrEqual(0);
  }
}

const aiPlanet = (world: World): Planet => {
  const planet = world.planets.find((item) => item.ownerId !== 0 && !item.isMoon);
  if (planet === undefined) throw new Error('aucune planète IA');
  return planet;
};

describe('événements de monde physiques', () => {
  it.each(['wreck', 'meteorShower'] as const)('%s : débris au site, miroir exact, aucun crédit capitale', (kind) => {
    const { world } = human();
    const capital = capitalPlanet(world, 0);
    const before = { ...capital.resources };
    const event = spawn(world, kind);
    const field = findDebrisField(world, event.site);
    expect(field).toBeDefined();
    expect((field?.metal ?? 0) + (field?.crystal ?? 0)).toBeGreaterThan(0);
    expect(event.debris).toEqual({ metal: field?.metal, crystal: field?.crystal });
    resolveWorldEventChoice(world, catalog, event.id, kind === 'wreck' ? 'recover' : 'harvest');
    expect(capital.resources).toEqual(before);
  });

  it('recyclage réel : une mission recycle sur le site rapporte du butin et vide le champ', () => {
    const { world, sim } = human();
    const capital = capitalPlanet(world, 0);
    const event = spawn(world, 'wreck');
    const before = event.debris?.metal ?? 0;
    capital.ships.recycler = 20;
    capital.resources.deuterium = 1_000_000_000;
    const fleet = launchFleet(world, catalog, 0, capital.id, { planetId: null, coord: event.site }, 'recycle', { recycler: 20 });
    sim.advanceTo(fleet.arriveAt + 1);
    const report = lastReportForFleet(world, fleet.id);
    expect((report?.resources.metal ?? 0) + (report?.resources.crystal ?? 0)).toBeGreaterThan(0);
    expect(findDebrisField(world, event.site)?.metal ?? 0).toBeLessThan(before);
    expectSound(world);
  });

  it('solarStorm : vaisseaux au sol détruits, bon exemplaire endommagé, débris au site, file intacte', () => {
    let checked = false;
    for (let seed = 1; seed <= 30 && !checked; seed += 1) {
      const { world } = human(seed);
      const capital = capitalPlanet(world, 0);
      for (const id of DESTRUCTIBLE_BUILDINGS) capital.buildings[id] = 1;
      capital.buildings.metalMine = 5;
      capital.buildingsExtra = { metalMine: [3, 7, 1] };
      capital.ships.lightFighter = 10;
      capital.ships.cruiser = 5;
      const queued = capital.buildingQueue.length;
      const reports = world.missionReports.length;
      const event = spawn(world, 'solarStorm');
      expect(capital.ships.lightFighter).toBe(8);
      expect(capital.ships.cruiser).toBe(4);
      expect(event.damage?.ships).toEqual({ lightFighter: 2, cruiser: 1 });
      expect(event.site).toEqual(capital.coord);
      const field = findDebrisField(world, capital.coord);
      expect(event.debris).toEqual({ metal: field?.metal, crystal: field?.crystal });
      expect(capital.buildingQueue).toHaveLength(queued);
      expect(world.missionReports.length).toBe(reports + 1);
      expectSound(world);
      if (event.damage?.building !== undefined) {
        expect(event.damage.building).toEqual({ id: 'metalMine', exemplar: 3, fromLevel: 7, toLevel: 6 });
        expect(capital.buildingsExtra.metalMine).toEqual([3, 6, 1]);
        expect(capital.buildings.metalMine).toBe(5);
        checked = true;
      }
    }
    expect(checked).toBe(true);
  });

  it('solarStorm secure : la moitié des débris revient à la planète touchée, retirée du champ', () => {
    const { world } = human();
    const capital = capitalPlanet(world, 0);
    capital.ships.battleship = 50;
    capital.resources = { metal: 1_000_000_000, crystal: 1_000_000_000, deuterium: 0 };
    capital.buildings.metalStorage = 20;
    capital.buildings.crystalStorage = 20;
    capital.resources = { metal: 1_000_000, crystal: 1_000_000, deuterium: 0 };
    const event = spawn(world, 'solarStorm');
    const field = findDebrisField(world, capital.coord);
    const metal = field?.metal ?? 0;
    const result = resolveWorldEventChoice(world, catalog, event.id, 'secure');
    expect(result.credited.metal).toBe(Math.floor(metal / 2) * 1000);
    expect(findDebrisField(world, capital.coord)?.metal).toBe(metal - Math.floor(metal / 2));
  });

  it('warpRift : flotte en vol entamée, cargaison moitié débris moitié perdue', () => {
    const { world } = human();
    const capital = capitalPlanet(world, 0);
    const target = aiPlanet(world);
    capital.ships.smallCargo = 10;
    capital.resources = { metal: 20_000_000, crystal: 20_000_000, deuterium: 1_000_000_000 };
    const fleet = launchFleet(world, catalog, 0, capital.id, { planetId: target.id, coord: target.coord }, 'transport', { smallCargo: 10 }, {
      metal: 10_000_000,
      crystal: 5_000_000,
      deuterium: 0,
    });
    const before = { ...(findDebrisField(world, target.coord) ?? { metal: 0, crystal: 0 }) };
    const event = spawn(world, 'warpRift');
    expect(event.damage?.fleetId).toBe(fleet.id);
    expect(fleet.ships.smallCargo).toBe(4);
    expect(fleet.cargo.metal).toBe(4_000_000);
    expect(fleet.cargo.crystal).toBe(2_000_000);
    const field = findDebrisField(world, target.coord);
    expect((field?.metal ?? 0) - before.metal).toBe(3000);
    expect((field?.crystal ?? 0) - before.crystal).toBe(1500);
    expect(event.site).toEqual(target.coord);
    expectSound(world);
    expect(() => resolveWorldEventChoice(world, catalog, event.id, 'secure')).toThrow('site inaccessible');
  });

  it('warpRift : flotte anéantie retirée avec son fleetArrive', () => {
    const { world } = human();
    const capital = capitalPlanet(world, 0);
    const target = aiPlanet(world);
    capital.ships.smallCargo = 1;
    capital.resources.deuterium = 1_000_000_000;
    const fleet = launchFleet(world, catalog, 0, capital.id, { planetId: target.id, coord: target.coord }, 'transport', { smallCargo: 1 });
    const queued = world.queue.length;
    spawn(world, 'warpRift');
    expect(world.fleets.some((item) => item.id === fleet.id)).toBe(false);
    expect(world.queue.some((item) => item.kind === 'fleetArrive' && item.fleetId === fleet.id)).toBe(false);
    expect(world.queue.length).toBeLessThan(queued + 3);
    expectSound(world);
  });

  it('types sans cible : jamais créés seuls (pas de flotte, de raid ni de combat)', () => {
    const { world } = human();
    for (const planet of world.planets) if (planet.ownerId !== 0) planet.ships.lightFighter = 0;
    expect(spawnWorldEventOfKind(world, catalog, 'warpRift')).toBeNull();
    expect(spawnWorldEventOfKind(world, catalog, 'warSalvage')).toBeNull();
  });

  it('confederationRaid puis warSalvage : vraie attaque, vrai combat, salvage pointe le champ sans en ajouter', () => {
    const { world, sim } = human();
    const capital = capitalPlanet(world, 0);
    capital.defenses.rocketLauncher = 40;
    for (const planet of world.planets) {
      if (planet.ownerId === 0) continue;
      for (const id of Object.keys(planet.ships) as (keyof typeof planet.ships)[]) planet.ships[id] = 0;
    }
    const raider = aiPlanet(world);
    raider.ships.lightFighter = 60;
    raider.resources.deuterium = 1_000_000_000;
    const raid = spawn(world, 'confederationRaid');
    const fleet = world.fleets.find((item) => item.id === raid.damage?.fleetId);
    expect(fleet?.mission).toBe('attack');
    expect(fleet?.ownerId).toBe(raider.ownerId);
    expect(fleet?.targetPlanetId).toBe(capital.id);
    expect(raid.site).toEqual(capital.coord);
    resolveWorldEventChoice(world, catalog, raid.id, 'brace');
    sim.advanceTo((fleet?.arriveAt ?? 0) + 1);
    const combat = world.combats.find((item) => item.attackerId === raider.ownerId && item.planetId === capital.id);
    expect(combat).toBeDefined();
    expectSound(world);
    const fields = JSON.stringify(world.debrisFields);
    const salvage = spawn(world, 'warSalvage');
    expect(JSON.stringify(world.debrisFields)).toBe(fields);
    const field = findDebrisField(world, salvage.site);
    expect(salvage.site).toEqual(capital.coord);
    expect(salvage.debris).toEqual({ metal: field?.metal, crystal: field?.crystal });
    expect(salvage.damage?.combatId).toBe(combat?.id);
  });

  it('expiration : les débris survivent, défaut appliqué une seule fois', () => {
    const { world, sim } = human();
    const event = spawn(world, 'wreck');
    const field = { ...findDebrisField(world, event.site) };
    sim.advanceTo(event.expiresAtMs);
    expect(event.expired).toBe(true);
    expect(event.resolvedOptionId).toBe('leave');
    expect(findDebrisField(world, event.site)).toEqual(field);
  });

  it('isDefault choisissable : escorter le convoi dépose des débris au site', () => {
    const { world } = human();
    const event = spawn(world, 'convoy');
    const result = resolveWorldEventChoice(world, catalog, event.id, 'escort');
    expect(result.optionId).toBe('escort');
    expect(event.expired).toBe(false);
    expect(findDebrisField(world, event.site)?.metal).toBe(event.options[0]?.gain?.metal);
  });

  it('déterminisme : même graine et même découpage → mêmes effets physiques', () => {
    const a = human(7);
    const b = human(7);
    a.sim.runFor(40 * DAY);
    for (let day = 0; day < 40; day += 1) b.sim.runFor(DAY);
    expect(a.world.worldEvents).toEqual(b.world.worldEvents);
    const sorted = (world: World): string[] => world.debrisFields.map((field) => JSON.stringify(field)).sort();
    expect(sorted(a.world)).toEqual(sorted(b.world));
    expect(hashWorld(a.world)).toBe(hashWorld(b.world));
    expect(a.world.worldEvents.every((event) => event.site !== undefined)).toBe(true);
  });
});
