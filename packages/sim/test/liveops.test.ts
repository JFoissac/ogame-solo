import { describe, expect, it } from 'vitest';
import { catalog } from '@ogame/data';
import {
  accruePlanet,
  accruePlanetWithRetention,
  checkBuilding,
  computePlanetEconomy,
  hashWorld,
  modifierPctAt,
  modifierSignatureAt,
  type AdminEvent,
  type AdminGift,
  type ItemId,
  clampTuning,
  DEFAULT_GAME_TUNING,
  planetCapacity,
  tokenCap,
  type GlobalModifierKind,
  type Planet,
  type World,
  ADMIN_EVENT_MAX,
  applyAdminAction,
  applyCommand,
  businessDay,
  capitalPlanet,
  createWorld,
  DEFAULT_CONFIG,
  ensureRetention,
  productionForMinutes,
  settleRetention,
  Simulation,
  type AdminResult,
  type Coord,
  type Fleet,
} from '../src/index.ts';
import { ADMIN_EVENT_STORED_MAX } from '../src/liveops.ts';
import { generateEvent } from '../src/retention/events.ts';
import { resolveExpedition } from '../src/expeditions.ts';
import { grantItem } from '../src/retention/rewards.ts';
import { home, setResources, sim, testWorld } from './helpers.ts';

const HOUR = 3_600_000;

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

function modifier(kind: GlobalModifierKind, pct: number, startsAtMs: number, endsAtMs: number, n = 1): AdminEvent {
  return {
    id: `evt-${n}`,
    kind: 'globalModifier',
    title: kind,
    description: '',
    startsAtMs,
    endsAtMs,
    modifierKind: kind,
    modifierPct: pct,
    journal: false,
  };
}

function research(world: World, planet: Planet) {
  const empire = world.empires[planet.ownerId];
  if (empire === undefined) throw new Error('empire');
  return empire.research;
}

describe('LiveOps : modificateurs globaux', () => {
  it('sans événement : économie et accrual identiques avec ou sans `[]`', () => {
    const a = productiveWorld();
    const b = productiveWorld();
    const ra = research(a.world, a.planet);
    const rb = research(b.world, b.planet);
    expect(computePlanetEconomy(catalog, a.planet, ra, undefined, a.world.tuning)).toEqual(
      computePlanetEconomy(catalog, b.planet, rb, undefined, b.world.tuning, []),
    );
    const to = a.planet.lastAccrualMs + 24 * HOUR;
    accruePlanet(catalog, a.planet, ra, to, 0, a.world.tuning);
    accruePlanet(catalog, b.planet, rb, to, 0, b.world.tuning, []);
    expect(a.planet.resources).toEqual(b.planet.resources);
    expect(a.planet.accrualRemainder).toEqual(b.planet.accrualRemainder);
  });

  it('metalBoost 100 % pendant 6 h : 6 h boostées + 18 h normales ; 1×24 h = 4×6 h', () => {
    const { world, planet } = productiveWorld();
    const r = research(world, planet);
    const t0 = planet.lastAccrualMs;
    const events = [modifier('metalBoost', 100, t0 + 6 * HOUR, t0 + 12 * HOUR)];
    const normal = computePlanetEconomy(catalog, planet, r, t0, world.tuning, events).ratesMilli.metal;
    const boosted = computePlanetEconomy(catalog, planet, r, t0 + 6 * HOUR, world.tuning, events).ratesMilli.metal;
    expect(boosted).toBeGreaterThan(normal);
    accruePlanet(catalog, planet, r, t0 + 24 * HOUR, 0, world.tuning, events);
    expect(planet.resources.metal).toBe(normal * 18 + boosted * 6);

    const one = productiveWorld();
    const four = productiveWorld();
    for (const w of [one.world, four.world]) {
      w.adminEvents.push(modifier('metalBoost', 100, w.nowMs + 3 * HOUR, w.nowMs + 9 * HOUR));
    }
    sim(one.world).runFor(24 * HOUR);
    const s = sim(four.world);
    for (let i = 0; i < 4; i += 1) s.runFor(6 * HOUR);
    expect(one.planet.resources).toEqual(four.planet.resources);
    expect(hashWorld(one.world)).toBe(hashWorld(four.world));
  });

  it('energyBoost 100 % double energyProduced et améliore le ratio', () => {
    const { world, planet } = productiveWorld();
    planet.buildings.solarPlant = 5;
    const r = research(world, planet);
    const t0 = planet.lastAccrualMs;
    const base = computePlanetEconomy(catalog, planet, r, t0, world.tuning, []);
    const boosted = computePlanetEconomy(catalog, planet, r, t0, world.tuning, [
      modifier('energyBoost', 100, t0, t0 + HOUR),
    ]);
    expect(boosted.energyProduced).toBe(base.energyProduced * 2);
    expect(base.energyRatioNum / base.energyRatioDen).toBeLessThan(1);
    expect(boosted.energyRatioNum / boosted.energyRatioDen).toBeGreaterThan(
      base.energyRatioNum / base.energyRatioDen,
    );
  });

  it('cache : le segment normal ne réutilise pas le cœur boosté', () => {
    const { world, planet } = productiveWorld();
    const r = research(world, planet);
    const t0 = planet.lastAccrualMs;
    const events = [modifier('metalBoost', 50, t0, t0 + 6 * HOUR)];
    const normal = computePlanetEconomy(catalog, productiveWorld().planet, r, t0, world.tuning, []).ratesMilli.metal;
    accruePlanet(catalog, planet, r, t0 + 6 * HOUR, 0, world.tuning, events);
    const afterBoost = planet.resources.metal;
    accruePlanet(catalog, planet, r, t0 + 12 * HOUR, 0, world.tuning, events);
    expect(planet.resources.metal - afterBoost).toBe(normal * 6);
    expect(afterBoost).toBeGreaterThan(normal * 6);
  });

  it('buildSpeedBoost 25 % : durée = floor(d × 100/125)', () => {
    const { world, planet } = productiveWorld();
    setResources(planet, 1e12, 1e12, 1e12);
    accruePlanetWithRetention(world, catalog, planet, research(world, planet), world.nowMs);
    const base = checkBuilding(world, catalog, planet, 'metalMine').durationMs ?? 0;
    world.adminEvents.push(modifier('buildSpeedBoost', 25, world.nowMs, world.nowMs + HOUR));
    const boosted = checkBuilding(world, catalog, planet, 'metalMine');
    expect(base).toBeGreaterThan(0);
    expect(boosted.durationMs).toBe(Math.floor((base * 100) / 125));
  });

  it('modifierPctAt / modifierSignatureAt : somme, bornes, vide', () => {
    const events = [modifier('metalBoost', 25, 100, 200, 1), modifier('metalBoost', 10, 150, 300, 2)];
    expect(modifierPctAt(events, 'metalBoost', 99)).toBe(0);
    expect(modifierPctAt(events, 'metalBoost', 100)).toBe(25);
    expect(modifierPctAt(events, 'metalBoost', 150)).toBe(35);
    expect(modifierPctAt(events, 'metalBoost', 200)).toBe(10);
    expect(modifierPctAt(events, 'metalBoost', 300)).toBe(0);
    expect(modifierPctAt(events, 'crystalBoost', 150)).toBe(0);
    expect(modifierSignatureAt(events, 150)).toBe(
      'metalBoost:35;crystalBoost:0;deuteriumBoost:0;energyBoost:0;expeditionLootBoost:0;buildSpeedBoost:0;',
    );
    expect(modifierSignatureAt(events, 300)).toBe('');
    expect(modifierSignatureAt([], 150)).toBe('');
    expect(modifierSignatureAt(undefined, 150)).toBe('');
  });
});

type EventInput = Extract<Parameters<typeof applyAdminAction>[2], { type: 'createEvent' }>['event'];

function playerWorld(): { world: World; capital: Planet; s: Simulation } {
  const world = createWorld({ ...DEFAULT_CONFIG, seed: 42, empireCount: 10, humanEmpireId: 0 }, catalog);
  const capital = capitalPlanet(world, 0);
  capital.ships.lightFighter = 1; // garde l'empire joueur vivant (B9)
  return { world, capital, s: new Simulation(world, catalog) };
}

function boostInput(world: World, overrides: Partial<EventInput> = {}): EventInput {
  return {
    kind: 'globalModifier',
    title: 'Boost',
    description: '',
    startsAtMs: world.nowMs + HOUR,
    endsAtMs: world.nowMs + 2 * HOUR,
    modifierKind: 'metalBoost',
    modifierPct: 50,
    journal: false,
    ...overrides,
  };
}

function create(world: World, event: EventInput): AdminResult {
  return applyAdminAction(world, catalog, { type: 'createEvent', event });
}

function created(world: World, event: EventInput): AdminEvent {
  const result = create(world, event);
  if (!result.ok || result.type !== 'createEvent') throw new Error(`createEvent refusé : ${JSON.stringify(result)}`);
  return result.event;
}

function reason(result: AdminResult): string | undefined {
  return result.ok ? undefined : result.reason;
}

function freeCoord(world: World): Coord {
  for (let system = 1; system <= DEFAULT_CONFIG.galaxySystems; system += 1) {
    for (let position = 1; position <= 16; position += 1) {
      const taken = world.planets.some(
        (p) => p.coord.galaxy === 1 && p.coord.system === system && p.coord.position === position,
      );
      if (!taken) return { galaxy: 1, system, position };
    }
  }
  throw new Error('aucune coordonnée libre');
}

function strongCapital(capital: Planet): void {
  capital.buildings.metalMine = 12;
  capital.buildings.crystalMine = 10;
  capital.buildings.deuteriumSynthesizer = 8;
  capital.buildings.solarPlant = 20;
  capital.buildings.metalStorage = 15;
  capital.buildings.crystalStorage = 15;
  capital.buildings.deuteriumTank = 15;
}

function metalRate(world: World, planet: Planet, atMs: number): number {
  return computePlanetEconomy(catalog, planet, research(world, planet), atMs, world.tuning, world.adminEvents).ratesMilli
    .metal;
}

function sumOf(resources: Record<string, number> | undefined): number {
  return Object.values(resources ?? {}).reduce((a, b) => a + b, 0);
}

describe('LiveOps : création d’événements', () => {
  it('refuse les entrées invalides avec la raison exacte', () => {
    const { world, capital } = playerWorld();
    const now = world.nowMs;
    const cases: [Partial<EventInput>, string][] = [
      [{ startsAtMs: now - 1, endsAtMs: now + HOUR }, 'date passée'],
      [{ startsAtMs: now + HOUR, endsAtMs: now + HOUR }, 'dates invalides'],
      [{ startsAtMs: now + 2 * HOUR, endsAtMs: now + HOUR }, 'dates invalides'],
      [{ title: '' }, 'titre invalide'],
      [{ title: '   ' }, 'titre invalide'],
      [{ title: 'x'.repeat(81) }, 'titre invalide'],
      [{ description: 'x'.repeat(401) }, 'description trop longue'],
      [{ kind: 'inconnu' as EventInput['kind'] }, 'type inconnu'],
      [{ modifierKind: undefined }, 'modificateur invalide'],
      [{ modifierPct: 0 }, 'modificateur invalide'],
      [{ modifierPct: 501 }, 'modificateur invalide'],
      [{ kind: 'sectorDebris', targetCoord: undefined }, 'coordonnée invalide'],
      [{ kind: 'sectorDebris', targetCoord: { galaxy: 1, system: 0, position: 5 } }, 'coordonnée invalide'],
      [{ kind: 'sectorDebris', targetCoord: { galaxy: 1, system: 5, position: 17 } }, 'coordonnée invalide'],
      [{ kind: 'sectorDebris', targetCoord: { ...capital.coord } }, 'coordonnée occupée'],
      [{ kind: 'sectorPirateNest', targetCoord: { ...capital.coord } }, 'coordonnée occupée'],
      [{ kind: 'sectorConvoy', targetCoord: freeCoord(world) }, 'type non supporté : aucun modèle de convoi'],
    ];
    for (const [overrides, expected] of cases) {
      expect(reason(create(world, boostInput(world, overrides))), expected).toBe(expected);
    }
    expect(world.adminEvents).toEqual([]);
    expect(create(world, boostInput(world, { title: 'x'.repeat(80), modifierPct: 500 })).ok).toBe(true);
    expect(create(world, boostInput(world, { description: 'x'.repeat(400), modifierPct: 1 })).ok).toBe(true);
  });

  it('identifiants evt-1, evt-2 alloués par le moteur, tableau trié par startsAtMs', () => {
    const { world } = playerWorld();
    const late = created(world, boostInput(world, { startsAtMs: world.nowMs + 5 * HOUR, endsAtMs: world.nowMs + 6 * HOUR }));
    const early = created(world, boostInput(world, { startsAtMs: world.nowMs + HOUR, endsAtMs: world.nowMs + 2 * HOUR }));
    expect(late.id).toBe('evt-1');
    expect(early.id).toBe('evt-2');
    expect(late.spawned).toBe(false);
    expect(world.adminEvents.map((e) => e.id)).toEqual(['evt-2', 'evt-1']);
    const third = created(world, { ...boostInput(world), id: 'evt-99' } as EventInput);
    expect(third.id).toBe('evt-3');
    const starts = world.adminEvents.map((e) => e.startsAtMs);
    expect(starts).toEqual([...starts].sort((a, b) => a - b));
  });

  it(`borne : ${ADMIN_EVENT_MAX} actifs, le suivant refusé ; terminés exclus et purgés`, () => {
    const { world, s } = playerWorld();
    const batch = (): void => {
      for (let i = 0; i < ADMIN_EVENT_MAX; i += 1) {
        created(world, boostInput(world, { startsAtMs: world.nowMs + HOUR + i, endsAtMs: world.nowMs + 2 * HOUR }));
      }
      expect(reason(create(world, boostInput(world)))).toBe('20 événements actifs maximum');
      s.advanceTo(world.nowMs + 3 * HOUR);
    };
    batch();
    batch();
    expect(world.adminEvents).toHaveLength(ADMIN_EVENT_STORED_MAX);
    const fresh = created(world, boostInput(world));
    expect(world.adminEvents.length).toBeLessThanOrEqual(ADMIN_EVENT_STORED_MAX);
    expect(world.adminEvents.some((e) => e.id === 'evt-1')).toBe(false);
    expect(world.adminEvents.some((e) => e.id === fresh.id)).toBe(true);
    expect(world.adminEvents.filter((e) => e.endsAtMs > world.nowMs)).toHaveLength(1);
  });

  it('cancelEvent : inconnu, à venir, en cours sans recalcul', () => {
    const { world, s } = playerWorld();
    expect(reason(applyAdminAction(world, catalog, { type: 'cancelEvent', eventId: 'evt-404' }))).toBe('événement inconnu');
    const future = created(world, boostInput(world));
    expect(applyAdminAction(world, catalog, { type: 'cancelEvent', eventId: future.id })).toEqual({
      ok: true,
      type: 'cancelEvent',
      eventId: future.id,
      wasActive: false,
    });
    expect(world.adminEvents).toEqual([]);

    const twin = playerWorld();
    const capital = capitalPlanet(world, 0);
    strongCapital(capital);
    strongCapital(twin.capital);
    const live = created(
      world,
      boostInput(world, { startsAtMs: world.nowMs, endsAtMs: world.nowMs + 10 * HOUR, modifierPct: 100 }),
    );
    s.runFor(2 * HOUR);
    twin.s.runFor(2 * HOUR);
    const boosted = capital.resources.metal;
    expect(boosted).toBeGreaterThan(twin.capital.resources.metal);
    const cancel = applyAdminAction(world, catalog, { type: 'cancelEvent', eventId: live.id });
    expect(cancel).toEqual({ ok: true, type: 'cancelEvent', eventId: live.id, wasActive: true });
    expect(capital.resources.metal).toBe(boosted);
    const twinBefore = twin.capital.resources.metal;
    s.runFor(2 * HOUR);
    twin.s.runFor(2 * HOUR);
    expect(capital.resources.metal - boosted).toBe(twin.capital.resources.metal - twinBefore);
  });
});

describe('LiveOps : modificateurs sur un monde joueur', () => {
  it('metalBoost 100 % de +2 h à +8 h : 2 h + 6 h boostées + 16 h ; 1×24 h = 4×6 h (hash)', () => {
    const { world, capital, s } = playerWorld();
    strongCapital(capital);
    s.advanceTo(world.nowMs);
    const t0 = world.nowMs;
    const start = capital.resources.metal;
    created(world, boostInput(world, { startsAtMs: t0 + 2 * HOUR, endsAtMs: t0 + 8 * HOUR, modifierPct: 100 }));
    const normal = metalRate(world, capital, t0);
    const boosted = metalRate(world, capital, t0 + 2 * HOUR);
    expect(boosted).toBeGreaterThan(normal);
    s.runFor(24 * HOUR);
    expect(capital.resources.metal - start).toBe(normal * 2 + boosted * 6 + normal * 16);

    const one = playerWorld();
    const four = playerWorld();
    for (const w of [one, four]) {
      strongCapital(w.capital);
      created(
        w.world,
        boostInput(w.world, { startsAtMs: w.world.nowMs + 2 * HOUR, endsAtMs: w.world.nowMs + 8 * HOUR, modifierPct: 100 }),
      );
    }
    one.s.runFor(24 * HOUR);
    for (let i = 0; i < 4; i += 1) four.s.runFor(6 * HOUR);
    expect(one.capital.resources).toEqual(four.capital.resources);
    expect(hashWorld(one.world)).toBe(hashWorld(four.world));
  });

  it('energyBoost 100 % : energyProduced doublé au plancher près, ratio meilleur', () => {
    const { world, capital } = playerWorld();
    strongCapital(capital);
    capital.buildings.solarPlant = 5;
    const r = research(world, capital);
    const at = world.nowMs + HOUR;
    const base = computePlanetEconomy(catalog, capital, r, at, world.tuning, world.adminEvents);
    created(world, boostInput(world, { modifierKind: 'energyBoost', modifierPct: 100 }));
    const boosted = computePlanetEconomy(catalog, capital, r, at, world.tuning, world.adminEvents);
    expect(boosted.energyProduced).toBeGreaterThanOrEqual(base.energyProduced * 2 - 1);
    expect(boosted.energyProduced).toBeLessThanOrEqual(base.energyProduced * 2);
    expect(boosted.energyRatioNum / boosted.energyRatioDen).toBeGreaterThan(base.energyRatioNum / base.energyRatioDen);
  });

  it('buildSpeedBoost 25 % : durée = floor(durée sans boost × 100/125)', () => {
    const plain = playerWorld();
    const boosted = playerWorld();
    setResources(plain.capital, 1e12, 1e12, 1e12);
    setResources(boosted.capital, 1e12, 1e12, 1e12);
    created(
      boosted.world,
      boostInput(boosted.world, {
        startsAtMs: boosted.world.nowMs,
        endsAtMs: boosted.world.nowMs + HOUR,
        modifierKind: 'buildSpeedBoost',
        modifierPct: 25,
      }),
    );
    const base = checkBuilding(plain.world, catalog, plain.capital, 'metalMine').durationMs ?? 0;
    expect(base).toBeGreaterThan(0);
    expect(checkBuilding(boosted.world, catalog, boosted.capital, 'metalMine').durationMs).toBe(
      Math.floor((base * 100) / 125),
    );
  });

  it('cache : le segment normal après un segment boosté suit le taux sans boost', () => {
    const { world, capital, s } = playerWorld();
    const twin = playerWorld();
    strongCapital(capital);
    strongCapital(twin.capital);
    created(world, boostInput(world, { startsAtMs: world.nowMs, endsAtMs: world.nowMs + 6 * HOUR, modifierPct: 100 }));
    s.runFor(6 * HOUR);
    twin.s.runFor(6 * HOUR);
    expect(capital.resources.metal).toBeGreaterThan(twin.capital.resources.metal);
    const afterBoost = capital.resources.metal;
    const twinAfter = twin.capital.resources.metal;
    const normal = metalRate(world, capital, world.nowMs);
    expect(normal).toBe(metalRate(twin.world, twin.capital, twin.world.nowMs));
    s.runFor(6 * HOUR);
    twin.s.runFor(6 * HOUR);
    expect(capital.resources.metal - afterBoost).toBe(twin.capital.resources.metal - twinAfter);
    expect(capital.resources.metal - afterBoost).toBe(normal * 6);
  });

  it('expeditionLootBoost 100 % : le butin ressources double', () => {
    const plain = playerWorld();
    const boosted = playerWorld();
    created(
      boosted.world,
      boostInput(boosted.world, {
        startsAtMs: boosted.world.nowMs,
        endsAtMs: boosted.world.nowMs + HOUR,
        modifierKind: 'expeditionLootBoost',
        modifierPct: 100,
      }),
    );
    const fleetFor = (w: World, capital: Planet, id: number): Fleet => {
      const ships = Object.fromEntries(Object.keys(capital.ships).map((k) => [k, 0])) as Fleet['ships'];
      ships.largeCargo = 100_000;
      return {
        id,
        ownerId: 0,
        originPlanetId: capital.id,
        targetPlanetId: null,
        targetCoord: { galaxy: 1, system: capital.coord.system, position: 16 },
        mission: 'expedition',
        ships,
        cargo: { metal: 0, crystal: 0, deuterium: 0 },
        departAt: w.nowMs,
        arriveAt: w.nowMs,
        returnAt: null,
        status: 'outbound',
        fuelMilli: 0,
        speedPercent: 100,
        slowestSpeed: 1,
        combatId: null,
        fuelRefunded: false,
        stationedAt: null,
      };
    };
    const empireOf = (w: World) => {
      const e = w.empires[0];
      if (e === undefined) throw new Error('empire');
      return e;
    };
    let fleetId = 0;
    let base = 0;
    for (let id = 1; id <= 500 && fleetId === 0; id += 1) {
      const result = resolveExpedition(catalog, plain.world, fleetFor(plain.world, plain.capital, id), empireOf(plain.world));
      if (result.kind === 'resources') {
        fleetId = id;
        base = sumOf(result.resources);
      }
    }
    expect(fleetId).toBeGreaterThan(0);
    expect(base).toBeGreaterThan(0);
    const result = resolveExpedition(
      catalog,
      boosted.world,
      fleetFor(boosted.world, boosted.capital, fleetId),
      empireOf(boosted.world),
    );
    expect(result.kind).toBe('resources');
    expect(sumOf(result.resources)).toBe(base * 2);
  });
});

describe('LiveOps : spawns', () => {
  it('sectorDebris : 2 h de production, matérialisé une seule fois, une entrée de journal', () => {
    const { world, capital, s } = playerWorld();
    const coord = freeCoord(world);
    const loot = productionForMinutes(catalog, capital, research(world, capital), 120, world.tuning);
    const event = created(world, {
      ...boostInput(world, { startsAtMs: world.nowMs + HOUR, endsAtMs: world.nowMs + 5 * HOUR }),
      kind: 'sectorDebris',
      title: 'Épave admin',
      targetCoord: coord,
      journal: true,
    });
    expect(event.debris).toEqual({ metal: loot.metal, crystal: loot.crystal });
    const before = structuredClone(world.debrisFields);
    s.advanceTo(world.nowMs + 2 * HOUR);
    const once = structuredClone(world.debrisFields);
    expect(once).not.toEqual(before);
    const here = once.filter((f) => f.galaxy === coord.galaxy && f.system === coord.system && f.position === coord.position);
    expect(here).toHaveLength(1);
    s.advanceTo(world.nowMs + HOUR);
    expect(world.debrisFields).toEqual(once);
    expect(event.spawned).toBe(true);
    expect(world.journal.filter((j) => j.text === 'Épave admin')).toHaveLength(1);
  });

  it('sectorPirateNest : composition, butin 2 h, raid unique, refusé après la fin', () => {
    const setup = () => {
      const p = playerWorld();
      strongCapital(p.capital);
      const loot = productionForMinutes(catalog, p.capital, research(p.world, p.capital), 120, p.world.tuning);
      const event = created(p.world, {
        ...boostInput(p.world, { startsAtMs: p.world.nowMs + HOUR, endsAtMs: p.world.nowMs + 5 * HOUR }),
        kind: 'sectorPirateNest',
        title: 'Nid admin',
        targetCoord: freeCoord(p.world),
      });
      // Flotte ajoutée après la création : le nid est calibré sur la puissance de la capitale.
      p.capital.ships.battleship = 2_000;
      p.s.advanceTo(p.world.nowMs + 2 * HOUR);
      const state = ensureRetention(p.world);
      if (state === null) throw new Error('rétention');
      settleRetention(p.world, catalog, p.world.nowMs);
      state.event = generateEvent(p.world, catalog, state, businessDay(p.world.nowMs), 'quiet');
      return { ...p, loot, event };
    };
    const raid = (w: World, planetId: number) => applyCommand(w, catalog, 0, { type: 'raidPirateNest', planetId });

    const { world, capital, loot, event } = setup();
    expect(event.nest?.loot).toEqual(loot);
    expect(Object.values(event.nest?.ships ?? {}).some((n) => n > 0)).toBe(true);
    expect(event.spawned).toBe(true);
    const before = { ...capital.resources };
    expect(raid(world, capital.id).ok).toBe(true);
    expect(event.nest?.defeated).toBe(true);
    expect(capital.resources.metal - before.metal).toBe(loot.metal);
    expect(capital.resources.crystal - before.crystal).toBe(loot.crystal);
    expect(capital.resources.deuterium - before.deuterium).toBe(loot.deuterium);
    // Jour 'quiet' (pas de nid du jour) et nid admin vaincu exclu de la recherche : aucun nid trouvé.
    const second = raid(world, capital.id);
    expect(second.ok ? '' : second.message).toBe('Aucun nid pirate aujourd’hui');

    const late = setup();
    late.s.advanceTo(late.event.endsAtMs);
    const after = raid(late.world, late.capital.id);
    expect(after.ok ? '' : after.message).toBe('Aucun nid pirate aujourd’hui');
    expect(late.event.nest?.defeated).toBe(false);
  });

  it('sans événement : monde vierge et monde à événement annulé identiques (ressources et hash)', () => {
    const a = playerWorld();
    const b = playerWorld();
    const id = created(b.world, boostInput(b.world)).id;
    applyAdminAction(b.world, catalog, { type: 'cancelEvent', eventId: id });
    expect(b.world.adminEvents).toEqual([]);
    a.s.runFor(24 * HOUR);
    b.s.runFor(24 * HOUR);
    expect(a.capital.resources).toEqual(b.capital.resources);
    expect(hashWorld(a.world)).toBe(hashWorld(b.world));
  });
});

type GiftInput = Extract<Parameters<typeof applyAdminAction>[2], { type: 'sendGift' }>['gift'];
type GiftPayload = GiftInput['payload'];

function gift(payload: GiftPayload, overrides: Partial<GiftInput> = {}): GiftInput {
  return { title: 'Colis', message: '', payload, ...overrides };
}

function send(world: World, input: GiftInput): AdminResult {
  return applyAdminAction(world, catalog, { type: 'sendGift', gift: input });
}

function sent(world: World, input: GiftInput): AdminGift {
  const result = send(world, input);
  if (!result.ok || result.type !== 'sendGift') throw new Error(`sendGift refusé : ${JSON.stringify(result)}`);
  return result.gift;
}

function retention(world: World) {
  const state = ensureRetention(world);
  if (state === null) throw new Error('rétention');
  return state;
}

function claim(world: World, giftId: string) {
  return applyCommand(world, catalog, 0, { type: 'claimAdminGift', giftId });
}

/** Accrue la capitale à `nowMs` pour que l'accrual interne de l'ouverture soit neutre. */
function settled(world: World, capital: Planet): void {
  accruePlanetWithRetention(world, catalog, capital, research(world, capital), world.nowMs);
}

describe('LiveOps : sendGift', () => {
  it('refuse les entrées invalides avec la raison exacte', () => {
    const { world } = playerWorld();
    const ok: GiftPayload = { tokens: 1 };
    const cases: [GiftInput, string][] = [
      [gift(ok, { title: '' }), 'titre invalide'],
      [gift(ok, { title: 'x'.repeat(81) }), 'titre invalide'],
      [gift(ok, { message: 'x'.repeat(401) }), 'message trop long'],
      [gift({}), 'cadeau vide'],
      [gift({ resources: { metal: -1 } }), 'ressources invalides'],
      [gift({ resources: { crystal: 1_000_000_001 } }), 'ressources invalides'],
      [gift({ hoursOfProduction: 0 }), 'heures de production invalides'],
      [gift({ hoursOfProduction: 169 }), 'heures de production invalides'],
      [gift({ tokens: 0 }), 'tokens invalides'],
      [gift({ tokens: 1_000_001 }), 'tokens invalides'],
      [gift({ items: Array.from({ length: 21 }, () => ({ itemId: 'fuelCell', count: 1 })) }), 'trop d’objets'],
      [gift({ items: [{ itemId: 'objetBidon' as ItemId, count: 1 }] }), 'objet inconnu'],
      [gift({ items: [{ itemId: 'fuelCell', count: 0 }] }), 'quantité invalide'],
      [gift({ relics: 1001 }), 'reliques invalides'],
      [gift({ fragments: 10_001 }), 'fragments invalides'],
    ];
    for (const [input, expected] of cases) {
      expect(reason(send(world, input)), expected).toBe(expected);
    }
    expect(retention(world).adminGifts).toEqual([]);
  });

  it('cadeau valide : gift-1 puis gift-2, horodaté, non crédité à la création', () => {
    const { world, capital } = playerWorld();
    const state = retention(world);
    const resources = { ...capital.resources };
    const items = { ...state.items };
    const relics = state.relics;
    const tokens = world.empires[0]!.tokens;
    const first = sent(
      world,
      gift({ resources: { metal: 1_000 }, tokens: 5, items: [{ itemId: 'fuelCell', count: 1 }], relics: 3 }),
    );
    expect(first.id).toBe('gift-1');
    expect(first.createdAtMs).toBe(world.nowMs);
    expect(first.claimedAtMs).toBeNull();
    expect(sent(world, gift({ tokens: 1 })).id).toBe('gift-2');
    expect(capital.resources).toEqual(resources);
    expect(state.items).toEqual(items);
    expect(state.relics).toBe(relics);
    expect(world.empires[0]!.tokens).toBe(tokens);
  });

  it('20 cadeaux non réclamés maximum ; un cadeau réclamé libère une place', () => {
    const { world } = playerWorld();
    const ids = Array.from({ length: 20 }, () => sent(world, gift({ tokens: 1 })).id);
    expect(reason(send(world, gift({ tokens: 1 })))).toBe('20 cadeaux non réclamés maximum');
    expect(claim(world, ids[0]!).ok).toBe(true);
    expect(retention(world).adminGifts.find((g) => g.id === ids[0])?.claimedAtMs).not.toBeNull();
    expect(send(world, gift({ tokens: 1 })).ok).toBe(true);
  });
});

describe('LiveOps : claimAdminGift', () => {
  it('crédite chaque poste : ressources plafonnées, tokens, objet, reliques, fragments, chronique', () => {
    const { world, capital } = playerWorld();
    strongCapital(capital);
    settled(world, capital);
    const state = retention(world);
    const empire = world.empires[0]!;
    const payload: GiftPayload = {
      resources: { metal: 2_000, crystal: 1_000, deuterium: 500 },
      hoursOfProduction: 2,
      tokens: 50,
      items: [{ itemId: 'fuelCell', count: 2 }],
      relics: 4,
      fragments: 3,
    };
    const { id } = sent(world, gift(payload));
    const before = { ...capital.resources };
    const produced = productionForMinutes(catalog, capital, empire.research, 120, world.tuning, world.adminEvents);
    const cap = planetCapacity(catalog, capital);
    const expectedState = structuredClone(state);
    grantItem(expectedState, 'fuelCell', 2);
    grantItem(expectedState, 'blueprintFragment', 3);
    const tokensBefore = empire.tokens;
    const claims = state.totalClaims;
    const chronicle = state.chronicle.length;

    expect(claim(world, id).ok).toBe(true);
    for (const key of ['metal', 'crystal', 'deuterium'] as const) {
      const units = (payload.resources?.[key] ?? 0) * 1_000;
      expect(capital.resources[key], key).toBe(Math.min(cap[key], before[key] + units + produced[key]));
    }
    expect(empire.tokens).toBe(Math.min(tokenCap(empire), tokensBefore + 50_000));
    expect(empire.tokens).toBeGreaterThan(tokensBefore);
    expect(state.items).toEqual(expectedState.items);
    expect(state.relics).toBe(expectedState.relics + 4);
    expect(state.adminGifts.find((g) => g.id === id)?.claimedAtMs).toBe(world.nowMs);
    expect(state.totalClaims).toBe(claims + 1);
    expect(state.chronicle.length).toBe(Math.min(100, chronicle + 1));
    expect(state.chronicle.at(-1)).toEqual({ at: world.nowMs, kind: 'gift', text: 'Colis spécial ouvert : Colis' });
  });

  it('double ouverture : RETENTION, rien n’est ajouté', () => {
    const { world } = playerWorld();
    const { id } = sent(world, gift({ resources: { metal: 100 }, tokens: 5, relics: 1 }));
    expect(claim(world, id).ok).toBe(true);
    const snapshot = JSON.stringify(world);
    const second = claim(world, id);
    expect(second.ok).toBe(false);
    expect(second.ok ? '' : second.code).toBe('RETENTION');
    expect(JSON.stringify(world)).toBe(snapshot);
  });

  it('cadeau inconnu : RETENTION', () => {
    const { world } = playerWorld();
    const result = claim(world, 'gift-404');
    expect(result.ok).toBe(false);
    expect(result.ok ? '' : result.code).toBe('RETENTION');
  });

  it('objet inconnu injecté : échec, rien n’est crédité', () => {
    const { world, capital } = playerWorld();
    const state = retention(world);
    state.adminGifts.push({
      id: 'gift-1',
      title: 'Piégé',
      message: '',
      createdAtMs: world.nowMs,
      claimedAtMs: null,
      payload: {
        resources: { metal: 1_000 },
        tokens: 10,
        relics: 5,
        items: [{ itemId: 'objetBidon' as ItemId, count: 1 }],
      },
    });
    settled(world, capital);
    const snapshot = JSON.stringify(world);
    expect(claim(world, 'gift-1').ok).toBe(false);
    expect(JSON.stringify(world)).toBe(snapshot);
    expect(state.adminGifts[0]?.claimedAtMs).toBeNull();
  });

  it('stockage plein : delta 0, ouverture réussie', () => {
    const { world, capital } = playerWorld();
    settled(world, capital);
    capital.resources = { ...planetCapacity(catalog, capital) };
    const before = { ...capital.resources };
    const { id } = sent(world, gift({ resources: { metal: 50_000, crystal: 50_000, deuterium: 50_000 } }));
    expect(claim(world, id).ok).toBe(true);
    expect(capital.resources).toEqual(before);
    expect(retention(world).adminGifts.find((g) => g.id === id)?.claimedAtMs).toBe(world.nowMs);
  });

  it('hoursOfProduction suit economyPct (part « mines » doublée)', () => {
    const delta = (economyPct: number) => {
      const { world, capital } = playerWorld();
      strongCapital(capital);
      if (economyPct !== 100) {
        expect(applyAdminAction(world, catalog, { type: 'updateTuning', patch: { economyPct } }).ok).toBe(true);
      }
      expect(world.tuning).toEqual(clampTuning({ economyPct }, DEFAULT_GAME_TUNING));
      settled(world, capital);
      setResources(capital, 0, 0, 0);
      const { id } = sent(world, gift({ hoursOfProduction: 1 }));
      expect(claim(world, id).ok).toBe(true);
      return { ...capital.resources };
    };
    const base = delta(100);
    const doubled = delta(200);
    for (const key of ['metal', 'crystal', 'deuterium'] as const) {
      const flat = catalog.baseProductionPerHour[key] * 1_000;
      expect(base[key] - flat, key).toBeGreaterThan(0);
      expect(Math.abs(doubled[key] - flat - (base[key] - flat) * 2), key).toBeLessThanOrEqual(2);
    }
  });

  it('pas d’expiration (choix assumé : aucun champ d’expiration) : réclamable après 200 jours', () => {
    const { world, s } = playerWorld();
    world.planets.find((p) => p.ownerId === 0)!.ships.lightFighter = 100_000;
    const { id } = sent(world, gift({ tokens: 1 }));
    s.runFor(200 * 24 * HOUR);
    expect(claim(world, id).ok).toBe(true);
    expect(retention(world).adminGifts.find((g) => g.id === id)?.claimedAtMs).toBe(world.nowMs);
  });
});
