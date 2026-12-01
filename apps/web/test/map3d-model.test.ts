import { describe, expect, it } from 'vitest';
import { catalog } from '@ogame/data';
import {
  captureEspionage,
  createWorld,
  DEFAULT_CONFIG,
  hashWorld,
  type Fleet,
  type World,
} from '@ogame/sim';
import {
  coordPosition,
  empireColor,
  fleetView,
  fleetVisible,
  galaxySystems,
  heatmapCaption,
  knownDefenseCount,
  powerLabel,
  planetKnowledge,
  planetPosition,
  relationLinks,
  systemCenter,
  systemHeatmap,
  systemCount,
} from '../src/map3d/model.ts';

function makeWorld(): World {
  const world = createWorld({ ...DEFAULT_CONFIG, seed: 42, empireCount: 2 }, catalog);
  world.humanEmpireId = 0;
  return world;
}

function foreignPlanet(world: World) {
  const planet = world.planets.find((item) => item.ownerId === 1 && !item.isMoon);
  if (planet === undefined) throw new Error('planète étrangère absente');
  return planet;
}

function ownPlanet(world: World) {
  const planet = world.planets.find((item) => item.ownerId === 0 && !item.isMoon);
  if (planet === undefined) throw new Error('planète joueur absente');
  return planet;
}

function observe(world: World): void {
  const target = foreignPlanet(world);
  const origin = ownPlanet(world);
  world.missionReports.push({
    id: world.nextReportId,
    at: world.nowMs,
    empireId: 0,
    fleetId: 900,
    mission: 'espionage',
    originPlanetId: origin.id,
    targetCoord: target.coord,
    outcome: 'success',
    title: 'Espionnage',
    text: '',
    resources: { metal: 0, crystal: 0, deuterium: 0 },
    shipsLost: {},
    shipsGained: {},
    espionage: captureEspionage(target, 900, world.nowMs),
  });
  world.nextReportId += 1;
}

function fleet(overrides: Partial<Fleet> = {}): Fleet {
  return {
    id: 1,
    ownerId: 0,
    originPlanetId: 1,
    targetPlanetId: null,
    targetCoord: { galaxy: 1, system: 2, position: 4 },
    mission: 'attack',
    ships: { lightFighter: 1 } as Fleet['ships'],
    cargo: { metal: 0, crystal: 0, deuterium: 0 },
    departAt: 0,
    arriveAt: 1_000,
    returnAt: null,
    status: 'outbound',
    fuelMilli: 0,
    speedPercent: 100,
    slowestSpeed: 0,
    combatId: null,
    fuelRefunded: false,
    stationedAt: null,
    ...overrides,
  };
}

describe('modèle de carte 3D (phase 7)', () => {
  it('ne dessine que les systèmes du modèle et les planètes réelles', () => {
    const world = makeWorld();
    const systems = galaxySystems(world);
    expect(systemCount()).toBe(250);
    expect(systems).toHaveLength(250);
    expect(systems[0]?.system).toBe(1);
    expect(systems[249]?.system).toBe(250);
    const inhabited = systems.filter((system) => system.inhabited);
    expect(inhabited.length).toBeGreaterThan(0);
    for (const system of inhabited) {
      expect(system.planets.length).toBeGreaterThan(0);
      for (const planet of system.planets) {
        expect(planet.coord.system).toBe(system.system);
      }
    }
  });

  it('place les systèmes et les planètes de façon déterministe', () => {
    const a = systemCenter(42);
    expect(systemCenter(42)).toEqual(a);
    const planet = foreignPlanet(makeWorld());
    expect(planetPosition(planet)).toEqual(planetPosition(planet));
    expect(coordPosition(planet.coord)).not.toEqual(systemCenter(planet.coord.system));
  });

  it('respecte le brouillard : aucune flotte, défense ni ressource avant sonde', () => {
    const world = makeWorld();
    const target = foreignPlanet(world);
    target.ships.cruiser = 3;
    target.defenses.rocketLauncher = 2;
    target.resources = { metal: 5_000_000, crystal: 4_000_000, deuterium: 3_000_000 };
    const knowledge = planetKnowledge(world, 0, target);
    expect(knowledge.kind).toBe('unknown');
    expect(knowledge.ships).toBeUndefined();
    expect(knowledge.defenses).toBeUndefined();
    expect(knowledge.resources).toBeUndefined();
    expect(knowledge.label).toBe('Jamais observée');
  });

  it('n’expose pas les défenses construites après la dernière observation', () => {
    const world = makeWorld();
    const target = foreignPlanet(world);
    target.defenses.rocketLauncher = 2;
    observe(world);
    expect(knownDefenseCount(world, 0, target)).toBe(2);

    // La planète se renforce sans nouvelle sonde : la carte doit rester sur la
    // capture datée, pas lire les défenses vivantes (D74/D81).
    target.defenses.rocketLauncher = 50;
    target.defenses.lightLaser = 10;
    expect(knownDefenseCount(world, 0, target)).toBe(2);

    const neverObserved = {
      ...target,
      id: target.id + 10_000,
      defenses: { ...target.defenses, rocketLauncher: 99 },
    };
    expect(knownDefenseCount(world, 0, neverObserved)).toBe(0);
  });

  it('affiche la vision directe pour ses propres planètes', () => {
    const world = makeWorld();
    const own = ownPlanet(world);
    const knowledge = planetKnowledge(world, 0, own);
    expect(knowledge.kind).toBe('own');
    expect(knowledge.ships).toBe(own.ships);
    expect(knowledge.resources).toBe(own.resources);
  });

  it('affiche l’observation datée après une sonde, sans lire l’intel IA', () => {
    const world = makeWorld();
    const target = foreignPlanet(world);
    target.ships.cruiser = 3;
    target.defenses.rocketLauncher = 2;
    observe(world);
    world.nowMs += 5_000;
    const knowledge = planetKnowledge(world, 0, target);
    expect(knowledge.kind).toBe('observed');
    expect(knowledge.ships?.cruiser).toBe(3);
    expect(knowledge.defenses?.rocketLauncher).toBe(2);
    expect(knowledge.ageMs).toBe(5_000);
    expect(knowledge.label).toContain('Sonde');
  });

  it('interpole une flotte sans dérive et borne un retour d’onglet', () => {
    const world = makeWorld();
    const flying = fleet();
    const start = fleetView(world, flying, 0);
    const mid = fleetView(world, flying, 500);
    const late = fleetView(world, flying, 9_999_999);
    expect(start.progress).toBe(0);
    expect(mid.progress).toBeCloseTo(0.5, 6);
    expect(late.progress).toBe(1);
    expect(fleetView(world, flying, 500)).toEqual(mid);
    expect(mid.position).not.toEqual(start.position);
  });

  it('interpole aussi le retour et laisse une flotte stationnée visible', () => {
    const world = makeWorld();
    const returning = fleet({ status: 'returning', arriveAt: 1_000, returnAt: 2_000 });
    expect(fleetView(world, returning, 1_000).progress).toBe(0);
    expect(fleetView(world, returning, 1_500).progress).toBeCloseTo(0.5, 6);
    expect(fleetView(world, returning, 5_000).progress).toBe(1);

    const stationed = fleet({ status: 'stationed', targetPlanetId: 1, returnAt: null });
    const view = fleetView(world, stationed, 999);
    expect(view.phase).toBe('stationed');
    expect(view.etaMs).toBeNull();
  });

  it('expose une heatmap de puissance et de contrôle depuis les données existantes', () => {
    const world = makeWorld();
    world.empires[0]!.lastPower = 1_000;
    world.empires[1]!.lastPower = 5_000;
    const heatmap = systemHeatmap(world);
    expect(heatmap.available).toBe(true);
    expect([...heatmap.power.values()].some((power) => power > 0)).toBe(true);
    const control = [...heatmap.control.values()].flat();
    expect(control.every((entry) => entry.planets > 0)).toBe(true);

    const empty = { ...world, planets: [] } as World;
    const missing = systemHeatmap(empty);
    expect(missing.available).toBe(false);
    expect(missing.reason).toBeTruthy();
  });

  it('affiche la heatmap en unités de jeu, sans facteur 1 000 ni jargon', () => {
    expect(powerLabel(432_000)).toBe('432');
    const caption = heatmapCaption(432_000);
    expect(caption).toContain('maximum 432');
    expect(caption).not.toContain('432 000');
    expect(caption).not.toContain('lastPower');
  });

  it('compte la puissance d’un propriétaire une seule fois par système (Q47/D81)', () => {
    const world = makeWorld();
    const base = world.planets.find((planet) => planet.ownerId === 1 && !planet.isMoon);
    if (base === undefined) throw new Error('planète étrangère absente');
    const twin = {
      ...base,
      id: base.id + 1_000,
      coord: {
        ...base.coord,
        position: base.coord.position >= 15 ? base.coord.position - 1 : base.coord.position + 1,
      },
    };
    world.planets.push(twin);
    for (const empire of world.empires) empire.lastPower = 0;
    world.empires[1]!.lastPower = 1_234;
    const node = galaxySystems(world).find((item) => item.system === base.coord.system);
    if (node === undefined) throw new Error('système absent');
    expect(node.control.find((entry) => entry.ownerId === 1)?.planets).toBeGreaterThanOrEqual(2);
    expect(node.power).toBe(1_234);
  });

  it('construit les liens de relation du joueur avec des couleurs distinctes', () => {
    const world = makeWorld();
    const relation = world.empires[0]!.relations['1'];
    if (relation === undefined) throw new Error('relation absente');
    relation.state = 'war';
    const links = relationLinks(world, 0);
    expect(links).toHaveLength(1);
    expect(links[0]?.state).toBe('war');
    expect(links[0]?.color).toBe('#ff6b6b');
    expect(empireColor(0)).not.toBe(empireColor(1));
  });

  it('la projection 3D ne modifie pas l’état ni le hash de simulation', () => {
    const world = makeWorld();
    const before = hashWorld(world);
    const systems = galaxySystems(world);
    for (const system of systems.filter((node) => node.inhabited).slice(0, 3)) {
      for (const planet of system.planets) {
        planetKnowledge(world, 0, planet);
        planetPosition(planet);
      }
    }
    for (const fleet of world.fleets) fleetView(world, fleet, world.nowMs);
    systemHeatmap(world);
    relationLinks(world, 0);
    expect(hashWorld(world)).toBe(before);
  });

  it('filtre les flottes sans masquer une attaque quand activité est active', () => {
    const attack = fleet({ mission: 'attack' });
    const transport = fleet({ mission: 'transport' });
    const off = { military: false, economic: false, relations: false, activity: false };
    expect(fleetVisible(attack, off)).toBe(false);
    expect(fleetVisible(attack, { ...off, military: true })).toBe(true);
    expect(fleetVisible(transport, { ...off, military: true })).toBe(false);
    expect(fleetVisible(transport, { ...off, economic: true })).toBe(true);
    expect(fleetVisible(transport, { ...off, activity: true })).toBe(true);
  });
});
