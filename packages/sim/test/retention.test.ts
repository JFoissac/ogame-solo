import { describe, expect, it } from 'vitest';
import { catalog } from '@ogame/data';
import {
  ACHIEVEMENTS,
  DAY_MS,
  DEFAULT_CONFIG,
  ORDER_LABELS,
  Simulation,
  achievementMet,
  achievementMetrics,
  businessDay,
  claimDailyGift,
  claimEvent,
  claimOrder,
  claimReturnPack,
  chooseDecree,
  createWorld,
  grantItem,
  grantReward,
  hashWorld,
  launchFleet,
  migrateWorld,
  orderProgress,
  planetCapacity,
  productionForMinutes,
  raidPirateNest,
  replaceOrders,
  retentionOf,
  returnReport,
  settleRetention,
  type World,
} from '../src/index.ts';
import { generateEvent } from '../src/retention/events.ts';

function world(): World {
  const value = createWorld(
    { ...DEFAULT_CONFIG, seed: 42, empireCount: 10, humanEmpireId: 0 },
    catalog,
  );
  value.queue = [];
  return value;
}

function advance(worldValue: World, toMs: number): void {
  new Simulation(worldValue, catalog).advanceTo(toMs);
}

function state(value: World) {
  const retention = retentionOf(value);
  if (retention === null) throw new Error('rétention absente');
  return retention;
}

describe('rétention — socle persistant', () => {
  it('jour métier à 04:00, sans Date.now', () => {
    expect(businessDay(0)).toBe(0);
    expect(businessDay(3 * 3_600_000 + 59 * 60_000)).toBe(0);
    expect(businessDay(4 * 3_600_000)).toBe(1);
    expect(businessDay(DAY_MS)).toBe(1);
    expect(businessDay(DAY_MS + 4 * 3_600_000)).toBe(2);
    expect(businessDay(2 * DAY_MS - 1)).toBe(2);
  });

  it('monde neuf : version 7 et rétention initialisée sans cadeau', () => {
    const value = world();
    expect(value.saveVersion).toBe(18);
    const retention = state(value);
    expect(retention.day).toBe(0);
    expect(retention.lastClaimedDay).toBeNull();
    expect(retention.calendar).toHaveLength(28);
    expect(retention.calendar.every((flag) => flag === false)).toBe(true);
    expect(retention.streak).toBe(0);
  });

  it('migration v6 → v7 : aucun cadeau ni pack rétroactif, partie intacte', () => {
    const before = world();
    advance(before, 5 * DAY_MS + 3_600_000);
    const planetIds = before.planets.map((planet) => planet.id);
    const beforeResources = JSON.stringify(before.planets.map((planet) => planet.resources));
    const raw = JSON.parse(JSON.stringify(before)) as World;
    raw.saveVersion = 6;
    delete (raw as Partial<World>).retention;
    const migrated = migrateWorld(raw);
    expect(migrated.world.saveVersion).toBe(18);
    expect(migrated.world.planets.map((planet) => planet.id)).toEqual(planetIds);
    expect(JSON.stringify(migrated.world.planets.map((planet) => planet.resources))).toBe(
      beforeResources,
    );
    const retention = state(migrated.world);
    expect(retention.lastClaimedDay).toBeNull();
    expect(retention.calendar.every((flag) => flag === false)).toBe(true);
    expect(retention.packAnchorDay).toBe(businessDay(migrated.world.nowMs));
    expect(retention.totalClaims).toBe(0);
    expect(migrated.warnings.some((warning) => warning.includes('v7'))).toBe(true);
  });

  it('migration est stable et hash déterministe', () => {
    const raw = JSON.parse(JSON.stringify(world())) as World;
    raw.saveVersion = 6;
    delete (raw as Partial<World>).retention;
    const first = migrateWorld(raw).world;
    const second = migrateWorld(JSON.parse(JSON.stringify(first))).world;
    expect(hashWorld(second)).toBe(hashWorld(first));
  });

  it('une réclamation par jour : rejeu refusé sans double récompense', () => {
    const value = world();
    const planet = value.planets.find((item) => item.ownerId === 0);
    if (planet === undefined) throw new Error('capitale absente');
    const before = { ...planet.resources };
    claimDailyGift(value, catalog, 0, 0);
    const afterFirst = { ...planet.resources };
    expect(afterFirst.metal).toBeGreaterThan(before.metal);
    expect(() => claimDailyGift(value, catalog, 0, 0)).toThrow(/déjà/);
    expect(planet.resources).toEqual(afterFirst);
    expect(state(value).totalClaims).toBe(1);
  });

  it('série, palier et sceau : un jour manqué couvert par un sceau', () => {
    const value = world();
    for (let day = 0; day <= 7; day += 1) {
      advance(value, day * DAY_MS + 4 * 3_600_000);
      const result = claimDailyGift(value, catalog, 0, value.nowMs);
      expect(result.streak).toBe(day + 1);
      if (day === 6) expect(result.milestone?.itemId).toBe('continuitySeal');
    }
    const retention = state(value);
    expect(retention.seals).toBe(1);
    expect(retention.bestStreak).toBe(8);
    // Jour 8 manqué : le sceau protège et la série continue au jour 9.
    advance(value, 9 * DAY_MS + 4 * 3_600_000);
    const result = claimDailyGift(value, catalog, 0, value.nowMs);
    expect(result.streak).toBe(10);
    expect(retention.seals).toBe(0);
  });

  it('série tombée mais calendrier intact : pas de double punition', () => {
    const value = world();
    claimDailyGift(value, catalog, 0, 4 * 3_600_000);
    advance(value, 4 * DAY_MS + 4 * 3_600_000);
    const beforeCalendar = [...state(value).calendar];
    expect(beforeCalendar.filter(Boolean).length).toBe(1);
    const result = claimDailyGift(value, catalog, 0, value.nowMs);
    expect(result.streak).toBe(1);
    const afterCalendar = state(value).calendar;
    expect(afterCalendar[1]).toBe(true);
    expect(afterCalendar[5]).toBe(true);
  });

  it('décret : un seul actif, expiration propre après 24 h', () => {
    const value = world();
    chooseDecree(value, 'production', 0);
    expect(state(value).decree?.buff).toBe('production');
    expect(() => chooseDecree(value, 'research', 0)).toThrow(/déjà actif/);
    advance(value, DAY_MS);
    expect(state(value).decree?.expiresAt).toBe(DAY_MS);
    advance(value, DAY_MS + 1);
    chooseDecree(value, 'fuel', DAY_MS + 1);
    expect(state(value).decree?.buff).toBe('fuel');
  });

  it('ordres : progression branchée sur les statistiques et réclamation unique', () => {
    const value = world();
    settleRetention(value, catalog, 0);
    const retention = state(value);
    retention.orders = [
      {
        id: 'test:buildShip',
        kind: 'buildShip',
        target: 1,
        reward: { fragments: 2 },
        claimed: false,
      },
    ];
    retention.orderBaseline = { buildShip: 0 };
    const empire = value.empires[0];
    if (empire === undefined) throw new Error('empire absent');
    empire.stats.shipsBuilt = 1;
    expect(orderProgress(value, retention)[0]?.done).toBe(true);
    claimOrder(value, catalog, 'test:buildShip', 0);
    expect(retention.orders[0]?.claimed).toBe(true);
    expect(retention.items.blueprintFragment).toBe(2);
    expect(() => claimOrder(value, catalog, 'test:buildShip', 0)).toThrow(/déjà/);
  });

  it('remplacement des ordres : une seule fois par jour', () => {
    const value = world();
    settleRetention(value, catalog, 0);
    const first = state(value).orders.map((order) => order.id).join('|');
    replaceOrders(value, 0);
    const second = state(value).orders.map((order) => order.id).join('|');
    expect(second).not.toBe(first);
    expect(() => replaceOrders(value, 0)).toThrow(/déjà/);
  });

  it('objets : plafond de pile, doublons convertis en reliques', () => {
    const value = world();
    const retention = state(value);
    grantItem(retention, 'fuelCell', 7);
    expect(retention.items.fuelCell).toBe(5);
    expect(retention.relics).toBe(2);
    grantItem(retention, 'blueprintFragment', 10);
    expect(retention.items.blueprintFragment).toBe(0);
    expect(retention.blueprints).toHaveLength(1);
  });

  it('packs de retour : paliers, protection et idempotence', () => {
    const value = world();
    const retention = state(value);
    retention.packAnchorDay = 0;
    retention.lastActiveAt = 0;
    advance(value, 8 * DAY_MS);
    const report = returnReport(value, catalog, value.nowMs);
    expect(report.daysAbsent).toBe(8);
    expect(report.tier).toBe('medium');
    expect(report.packAvailable).toBe(true);
    expect(report.protectionHours).toBe(72);
    claimReturnPack(value, catalog, value.nowMs);
    expect(state(value).protectionUntil).toBeGreaterThan(value.nowMs);
    expect(() => claimReturnPack(value, catalog, value.nowMs)).toThrow(/Aucun pack/);
    const after = returnReport(value, catalog, value.nowMs);
    expect(after.packAvailable).toBe(false);
  });

  it('absence longue : bâtiments et recherches intacts', () => {
    const value = world();
    const planet = value.planets.find((item) => item.ownerId === 0);
    if (planet === undefined) throw new Error('capitale absente');
    planet.buildings.metalMine = 12;
    value.empires[0]!.research.energyTechnology = 4;
    advance(value, 40 * DAY_MS);
    expect(planet.buildings.metalMine).toBe(12);
    expect(value.empires[0]!.research.energyTechnology).toBe(4);
    expect(state(value).packAnchorDay).toBe(0);
  });

  it('événements déterministes par graine et par jour', () => {
    const a = world();
    const b = world();
    advance(a, 3 * DAY_MS + 5 * 3_600_000);
    advance(b, 3 * DAY_MS + 5 * 3_600_000);
    expect(state(a).event).toEqual(state(b).event);
    expect(state(a).sector).toEqual(state(b).sector);
  });

  it('nid pirate : raid déterministe via le moteur de combat', () => {
    const value = world();
    advance(value, 4 * 3_600_000);
    const retention = state(value);
    retention.event = {
      day: businessDay(value.nowMs),
      kind: 'pirateNest',
      title: 'Nid pirate',
      text: 'test',
      rewardClaimed: false,
      nest: {
        coord: { galaxy: 1, system: 2, position: 10 },
        ships: { lightFighter: 1 },
        loot: { metal: 10_000, crystal: 5_000, deuterium: 0 },
        defeated: false,
      },
    };
    const planet = value.planets.find((item) => item.ownerId === 0);
    if (planet === undefined) throw new Error('capitale absente');
    planet.ships.cruiser = 20;
    const before = planet.resources.metal;
    const result = raidPirateNest(value, catalog, planet.id, value.nowMs);
    expect(result.winner).toBe('attacker');
    expect(planet.resources.metal).toBeGreaterThan(before);
    expect(retention.event.nest?.defeated).toBe(true);
    expect(retention.items.mercenaryContract).toBe(1);
    expect(() => raidPirateNest(value, catalog, planet.id, value.nowMs)).toThrow(/déjà détruit/);
  });

  it('chaque succès a un seuil de déverrouillage testé', () => {
    expect(ACHIEVEMENTS).toHaveLength(55);
    for (const achievement of ACHIEVEMENTS) {
      const low: Record<string, number> = { [achievement.metric]: achievement.threshold - 1 };
      const high: Record<string, number> = { [achievement.metric]: achievement.threshold };
      expect(achievementMet(achievement, low)).toBe(false);
      expect(achievementMet(achievement, high)).toBe(true);
    }
    const metrics = achievementMetrics(world(), state(world()));
    expect(metrics.buildings).toBeGreaterThan(0);
  });

  it('30 jours scriptés : rituel, série et récompenses sous le seuil économique', () => {
    const value = world();
    const planet = value.planets.find((item) => item.ownerId === 0);
    if (planet === undefined) throw new Error('capitale absente');
    const hourProduction = productionForMinutes(catalog, planet, value.empires[0]!.research, 60);
    const baseline =
      (hourProduction.metal + hourProduction.crystal + hourProduction.deuterium) * 24 * 30;
    for (let day = 0; day < 30; day += 1) {
      advance(value, day * DAY_MS + 4 * 3_600_000 + 60_000);
      if (day === 10) continue; // jour manqué : la série doit rester lisible
      const retention = state(value);
      if (retention.lastClaimedDay !== businessDay(value.nowMs)) {
        claimDailyGift(value, catalog, 0, value.nowMs);
      }
      if (retention.decree === null || retention.decree.expiresAt <= value.nowMs) {
        chooseDecree(value, 'production', value.nowMs);
      }
      if (retention.event !== null && !retention.event.rewardClaimed && retention.event.kind !== 'quiet' && retention.event.kind !== 'pirateNest') {
        claimEvent(value, catalog, value.nowMs);
      }
    }
    const retention = state(value);
    expect(retention.bestStreak).toBeGreaterThanOrEqual(7);
    expect(retention.totalClaims).toBeGreaterThanOrEqual(20);
    expect(retention.totalResourcesClaimed).toBeLessThan(baseline * 0.1);
    expect(retention.calendar.filter(Boolean).length).toBeGreaterThanOrEqual(25);
  });
});

describe('revue indépendante S10 — régressions', () => {
  it('décret production : le résultat ne dépend pas du découpage des appels', () => {
    const hour = 3_600_000;
    function run(steps: number[]): { metal: number; crystal: number; deuterium: number; hash: string } {
      const value = world();
      chooseDecree(value, 'production', 0);
      const sim = new Simulation(value, catalog);
      for (const step of steps) sim.advanceTo(step);
      const planet = value.planets.find((item) => item.ownerId === 0);
      if (planet === undefined) throw new Error('capitale absente');
      return {
        metal: planet.resources.metal,
        crystal: planet.resources.crystal,
        deuterium: planet.resources.deuterium,
        hash: hashWorld(value),
      };
    }
    const hourly = run(Array.from({ length: 24 }, (_, index) => (index + 1) * hour));
    const jump = run([24 * hour]);
    const halves = run([12 * hour, 24 * hour]);
    expect(hourly).toEqual(jump);
    expect(halves).toEqual(jump);
  });

  it('sceau mensuel après le jour 14 (D86)', () => {
    const value = world();
    const retention = state(value);
    retention.streak = 20;
    retention.bestStreak = 20;
    retention.lastClaimedDay = 43;
    retention.lastActiveDay = 43;
    retention.packAnchorDay = 43;
    retention.lastSealDay = 14;
    retention.seals = 0;
    retention.items.continuitySeal = 0;
    const now = 43 * DAY_MS + 5 * 3_600_000;
    expect(businessDay(now)).toBe(44);
    claimDailyGift(value, catalog, 0, now);
    expect(retention.seals).toBe(1);
    expect(retention.lastSealDay).toBe(44);
  });

  it('fragments : 8 + 5 donnent un blueprint et gardent 3 fragments', () => {
    const retention = state(world());
    grantItem(retention, 'blueprintFragment', 8);
    expect(retention.items.blueprintFragment).toBe(8);
    grantItem(retention, 'blueprintFragment', 5);
    expect(retention.blueprints).toHaveLength(1);
    expect(retention.items.blueprintFragment).toBe(3);
    expect(retention.relics).toBe(0);
  });

  it('tempête de débris : le champ tombe sur une position recyclable (1..15)', () => {
    const value = world();
    const sim = new Simulation(value, catalog);
    let field: World['debrisFields'][number] | undefined;
    for (let day = 1; day <= 40 && field === undefined; day += 1) {
      sim.advanceTo(day * DAY_MS + 5 * 3_600_000);
      const retention = state(value);
      if (retention.event?.kind !== 'debrisStorm') continue;
      const sector = retention.sector;
      if (sector === null) continue;
      field = value.debrisFields.find(
        (item) => item.galaxy === sector.coord.galaxy && item.system === sector.coord.system,
      );
    }
    expect(field).toBeDefined();
    expect(field?.position).toBeGreaterThanOrEqual(1);
    expect(field?.position).toBeLessThanOrEqual(15);
    const planet = value.planets.find((item) => item.ownerId === 0);
    if (planet === undefined || field === undefined) throw new Error('capitale ou champ absent');
    planet.ships.recycler = 1;
    planet.resources.deuterium = 5_000_000;
    expect(() =>
      launchFleet(
        value,
        catalog,
        0,
        planet.id,
        { planetId: null, coord: { galaxy: field.galaxy, system: field.system, position: field.position } },
        'recycle',
        { recycler: 1 },
      ),
    ).not.toThrow();
  });

  it('tempête de débris : dépôt additif même si un champ existe déjà', () => {
    const value = world();
    const sim = new Simulation(value, catalog);
    sim.advanceTo(9 * DAY_MS + 5 * 3_600_000);
    const retention = retentionOf(value);
    if (retention === null) throw new Error('rétention absente');
    const day = retention.day;
    generateEvent(value, catalog, retention, day, 'debrisStorm');
    const sector = retention.sector;
    if (sector === null) throw new Error('secteur absent');
    const field = value.debrisFields.find(
      (item) =>
        item.galaxy === sector.coord.galaxy &&
        item.system === sector.coord.system &&
        item.position === 8,
    );
    if (field === undefined) throw new Error('champ de tempête absent');
    const afterFirst = { metal: field.metal, crystal: field.crystal };
    generateEvent(value, catalog, retention, day, 'debrisStorm');
    expect(field.metal).toBe(afterFirst.metal + 2_000 + (day % 7) * 500);
    expect(field.crystal).toBe(afterFirst.crystal + 1_000 + (day % 5) * 300);
  });

  it('pack de retour : le palier ne grimpe pas pendant une activité quotidienne', () => {
    const value = world();
    const sim = new Simulation(value, catalog);
    const at = (businessDayNumber: number): number =>
      (businessDayNumber - 1) * DAY_MS + 5 * 3_600_000;
    for (let day = 1; day <= 3; day += 1) {
      sim.advanceTo(at(day));
      claimDailyGift(value, catalog, 0, value.nowMs);
    }
    // Absence des jours 4 à 6, retour au jour 7 puis jeu quotidien jusqu'au 13.
    for (let day = 7; day <= 13; day += 1) {
      sim.advanceTo(at(day));
      claimDailyGift(value, catalog, 0, value.nowMs);
    }
    const report = returnReport(value, catalog, value.nowMs);
    expect(report.tier).toBe('short');
    expect(report.daysAbsent).toBe(4);
    expect(report.protectionHours).toBe(48);
    expect(report.packAvailable).toBe(true);
    claimReturnPack(value, catalog, value.nowMs);
    expect(state(value).protectionUntil).toBe(value.nowMs + 48 * 3_600_000);
    expect(returnReport(value, catalog, value.nowMs).packAvailable).toBe(false);
  });

  it('jour métier indépendant du fuseau et de l’heure d’été', () => {
    const instants = [0, 4 * 3_600_000, DAY_MS, DAY_MS + 4 * 3_600_000];
    const saved = process.env.TZ;
    try {
      process.env.TZ = 'Pacific/Kiritimati';
      const east = instants.map((instant) => businessDay(instant));
      process.env.TZ = 'America/New_York';
      const west = instants.map((instant) => businessDay(instant));
      expect(east).toEqual(west);
    } finally {
      if (saved === undefined) delete process.env.TZ;
      else process.env.TZ = saved;
    }
  });

  it('chronique alimentée par le journal structuré, sans LLM', () => {
    const value = world();
    value.journal.push({ at: 5_000, kind: 'war', text: 'Guerre déclarée.' });
    settleRetention(value, catalog, 5_000);
    expect(state(value).chronicle.some((entry) => entry.text === 'Guerre déclarée.')).toBe(true);
  });
});

describe('F8 — totalResourcesClaimed après plafonnement', () => {
  it('ne compte que les ressources réellement créditées', () => {
    const value = world();
    const planet = value.planets.find((item) => item.ownerId === 0);
    if (planet === undefined) throw new Error('capitale absente');
    const caps = planetCapacity(catalog, planet);
    const retention = retentionOf(value);
    if (retention === null) throw new Error('rétention absente');
    retention.totalResourcesClaimed = 0;

    planet.resources = {
      metal: caps.metal,
      crystal: caps.crystal,
      deuterium: caps.deuterium,
    };
    grantReward(value, catalog, retention, planet, { metal: 1_000_000, crystal: 0, deuterium: 0 });
    expect(retention.totalResourcesClaimed).toBe(0);

    planet.resources.metal = caps.metal - 500;
    grantReward(value, catalog, retention, planet, { metal: 1_000, crystal: 0, deuterium: 0 });
    expect(retention.totalResourcesClaimed).toBe(500);
  });
});

describe('F9 — libellés d’ordres alignés sur la condition réelle', () => {
  it('nomme la fin de recherche et le rapport de mission, pas le départ', () => {
    expect(ORDER_LABELS.launchResearch).toBe('Terminer une recherche');
    expect(ORDER_LABELS.launchFleet).toBe('Obtenir un rapport de mission');
    expect(ORDER_LABELS.expedition).toBe('Ramener une expédition');
  });
});
