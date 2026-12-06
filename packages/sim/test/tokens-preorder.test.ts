import { describe, expect, it } from 'vitest';
import { catalog } from '@ogame/data';
import {
  DEFAULT_CONFIG,
  accrueTokens,
  buildingCost,
  cancelBuildingPreorder,
  checkBuilding,
  claimOrder,
  combatTokens,
  createWorld,
  grantTokens,
  isCapitalPlanet,
  llmEnergyPerHour,
  llmTokenRatePerHour,
  maxPreorderSlots,
  migrateWorld,
  preorderQuote,
  preorderStartEstimates,
  proposePeace,
  queueBuildingPreorder,
  reconcileEmpirePreorders,
  researchCost,
  retentionOf,
  tokenCapMilli,
  type Planet,
  type World,
} from '../src/index.ts';
import { clearBuildings, home, setResources, sim } from './helpers.ts';

const HOUR = 3_600_000;
const MINUTE = 60_000;

function humanWorld(): World {
  const world = createWorld(
    { ...DEFAULT_CONFIG, empireCount: 2, galaxySystems: 120, humanEmpireId: 0 },
    catalog,
  );
  world.queue = [];
  const planet = home(world);
  clearBuildings(planet);
  planet.buildings.roboticsFactory = 1;
  planet.lastAccrualMs = 0;
  return world;
}

function colony(world: World, ownerId: number, id = 900): Planet {
  const capital = home(world, ownerId);
  const planet: Planet = {
    ...structuredClone(capital),
    id,
    ownerId,
    name: 'Colonie test',
    coord: { galaxy: 1, system: 100, position: 5 },
    isMoon: false,
    moonDiameter: null,
    buildings: { ...capital.buildings },
    buildingQueue: [],
    buildingPreorders: [],
    preorderCheckAtMs: null,
    shipyardQueue: [],
    resources: { metal: 0, crystal: 0, deuterium: 0 },
    accrualRemainder: { metal: 0, crystal: 0, deuterium: 0 },
    overflowLost: { metal: 0, crystal: 0, deuterium: 0 },
    lastAccrualMs: 0,
  };
  for (const key of Object.keys(planet.buildings) as (keyof Planet['buildings'])[]) {
    planet.buildings[key] = 0;
  }
  world.planets.push(planet);
  return planet;
}

describe('Tokens : catalogue et formules', () => {
  it('coûts exacts de Inférence IA (×2,5) et du LLM (×3)', () => {
    expect(catalog.research.aiInference.cost).toEqual({ metal: 0, crystal: 1_000, deuterium: 600 });
    expect(catalog.research.aiInference.factor).toEqual([5, 2]);
    expect(catalog.research.aiInference.laboratory).toBe(2);
    expect(catalog.buildings.llmCore.cost).toEqual({
      metal: 1_200,
      crystal: 1_500,
      deuterium: 600,
    });
    expect(catalog.buildings.llmCore.factor).toEqual([3, 1]);
    expect(researchCost(catalog, 'aiInference', 2).crystal).toBe(2_500);
    expect(buildingCost(catalog, 'llmCore', 2)).toEqual({
      metal: 3_600,
      crystal: 4_500,
      deuterium: 1_800,
    });
  });

  it('énergie et production de Tokens des niveaux 1 à 5', () => {
    expect([1, 2, 3, 4, 5].map(llmEnergyPerHour)).toEqual([52, 157, 354, 708, 1_328]);
    expect([1, 2, 3, 4, 5].map(llmTokenRatePerHour)).toEqual([7, 17, 31, 49, 74]);
  });

  it('fenêtre de contexte et slots de pré-commande', () => {
    expect(tokenCapMilli(0)).toBe(300_000);
    expect(tokenCapMilli(1)).toBe(550_000);
    expect(tokenCapMilli(4)).toBe(1_300_000);
    expect([0, 1, 3, 4, 6, 7, 9].map(maxPreorderSlots)).toEqual([1, 2, 2, 3, 3, 4, 4]);
  });
});

describe('Tokens : accumulation passive', () => {
  it('24 h en un saut = 24 sauts de 1 h (additivité du reste)', () => {
    const jump = humanWorld();
    const homeJump = home(jump);
    homeJump.buildings.llmCore = 1;
    jump.empires[0]!.research.aiInference = 3;
    jump.empires[0]!.tokens = 0;
    const split = humanWorld();
    const homeSplit = home(split);
    homeSplit.buildings.llmCore = 1;
    split.empires[0]!.research.aiInference = 3;
    split.empires[0]!.tokens = 0;
    sim(jump).advanceTo(24 * HOUR);
    for (let hour = 1; hour <= 24; hour += 1) sim(split).advanceTo(hour * HOUR);
    expect(homeJump.ownerId).toBe(0);
    expect(home(jump).ownerId).toBe(0);
    expect(jump.empires[0]?.tokens).toBe(split.empires[0]?.tokens);
    expect(jump.empires[0]?.tokens).toBe(7 * 24 * 1_000);
  });

  it('rendement énergétique en déficit et plafond de fenêtre', () => {
    const world = humanWorld();
    const planet = home(world);
    planet.buildings.llmCore = 1;
    // Consommation de mine très supérieure aux 80 E du réacteur colonial.
    planet.buildings.metalMine = 20;
    world.empires[0]!.tokens = 0;
    sim(world).advanceTo(HOUR);
    const empire = world.empires[0]!;
    expect(empire.tokens).toBeGreaterThan(0);
    expect(empire.tokens).toBeLessThan(7_000);
    // Plafond à 300 Tokens sans Inférence IA.
    empire.tokens = 299_000;
    sim(world).advanceTo(24 * HOUR);
    expect(empire.tokens).toBe(300_000);
  });

  it('accrueTokens est réservé à la capitale du joueur', () => {
    const world = humanWorld();
    const planet = home(world);
    planet.buildings.llmCore = 1;
    world.empires[0]!.tokens = 0;
    const other = colony(world, 0);
    other.buildings.llmCore = 5;
    accrueTokens(world, catalog, planet, world.empires[0]!.research, HOUR);
    expect(world.empires[0]!.tokens).toBe(7_000);
    accrueTokens(world, catalog, other, world.empires[0]!.research, HOUR);
    expect(world.empires[0]!.tokens).toBe(7_000);
    expect(isCapitalPlanet(world, other)).toBe(false);
    expect(grantTokens(world, world.empires[1]!, 100)).toBe(0);
    expect(world.empires[1]!.tokens).toBe(0);
  });
});

describe('Pré-commande : devis, démarrage et Tokens', () => {
  it('le devis applique le boost buildSpeedBoost actif', () => {
    const world = humanWorld();
    const planet = home(world);
    const base = preorderQuote(world, catalog, planet, 'metalMine');
    world.adminEvents.push({
      id: 'evt-1',
      kind: 'globalModifier',
      title: 'Boost',
      description: '',
      startsAtMs: world.nowMs,
      endsAtMs: world.nowMs + HOUR,
      modifierKind: 'buildSpeedBoost',
      modifierPct: 25,
      journal: false,
    });
    const boosted = preorderQuote(world, catalog, planet, 'metalMine');
    expect(base.ok && boosted.ok).toBe(true);
    if (!base.ok || !boosted.ok) return;
    expect(boosted.durationMs).toBe(Math.floor((base.durationMs * 100) / 125));
  });

  it('ressources manquantes : rien n’est débité à la mise en file, démarrage exact', () => {
    const world = humanWorld();
    const planet = home(world);
    planet.buildings.metalMine = 0;
    setResources(planet, 0, 0, 0);
    planet.accrualRemainder = { metal: 0, crystal: 0, deuterium: 0 };
    const quote = preorderQuote(world, catalog, planet, 'metalMine');
    expect(quote.ok).toBe(true);
    if (!quote.ok) return;
    expect(quote.tokensCost).toBe(30);
    expect(quote.startAtMs).toBe(30 * MINUTE);
    const before = { ...planet.resources };
    const entry = queueBuildingPreorder(world, catalog, planet, 'metalMine');
    expect(world.empires[0]!.tokens).toBe(180_000 - 30_000);
    expect(planet.resources).toEqual(before);
    expect(planet.buildingPreorders).toHaveLength(1);
    expect(entry.targetLevel).toBe(1);
    expect(planet.preorderCheckAtMs).toBe(quote.startAtMs);
    sim(world).advanceTo(quote.startAtMs);
    expect(planet.buildingQueue).toHaveLength(1);
    expect(planet.buildingPreorders).toHaveLength(0);
    expect(planet.buildingQueue[0]?.startedAt).toBe(30 * MINUTE);
    // Métal exactement consommé, cristal restant après le débit.
    expect(planet.resources.metal).toBe(0);
    expect(planet.resources.crystal).toBe(30_000);
    expect(world.empires[0]!.tokens).toBe(150_000);
    sim(world).advanceTo(quote.startAtMs + 120_000);
    expect(planet.buildings.metalMine).toBe(1);
  });

  it('un raid avant l’ETA ne refacture aucun Token et décale le démarrage', () => {
    const world = humanWorld();
    const planet = home(world);
    setResources(planet, 30_000, 30_000, 0);
    const entry = queueBuildingPreorder(world, catalog, planet, 'metalMine');
    expect(entry.tokensPaid).toBe(15_000);
    sim(world).advanceTo(10 * MINUTE);
    planet.resources.metal = 0;
    sim(world).advanceTo(20 * MINUTE);
    expect(planet.buildingQueue).toHaveLength(0);
    expect(world.empires[0]!.tokens).toBe(165_000);
    sim(world).advanceTo(60 * MINUTE);
    expect(planet.buildings.metalMine).toBe(1);
    expect(world.empires[0]!.tokens).toBe(165_000);
  });

  it('une livraison de ressources démarre la tête sans attendre l’ETA', () => {
    const world = humanWorld();
    const planet = home(world);
    setResources(planet, 0, 0, 0);
    queueBuildingPreorder(world, catalog, planet, 'metalMine');
    expect(planet.buildingQueue).toHaveLength(0);
    setResources(planet, 1_000_000, 1_000_000, 0);
    reconcileEmpirePreorders(world, catalog, 0);
    expect(planet.buildingQueue).toHaveLength(1);
    expect(planet.buildingQueue[0]?.startedAt).toBe(world.nowMs);
    expect(planet.buildingPreorders).toHaveLength(0);
  });

  it('devis : démarrage pris en compte quand la file payée est occupée', () => {
    const world = humanWorld();
    const planet = home(world);
    setResources(planet, 1_000_000, 1_000_000, 0);
    queueBuildingPreorder(world, catalog, planet, 'metalMine');
    // La première pré-commande démarre immédiatement, la file payée la bloque.
    expect(planet.buildingQueue).toHaveLength(1);
    const queueEnd = planet.buildingQueue[0]?.finishAt ?? 0;
    const quote = preorderQuote(world, catalog, planet, 'crystalMine');
    expect(quote.ok).toBe(true);
    if (!quote.ok) return;
    expect(quote.queueFreeAtMs).toBe(queueEnd);
    expect(quote.tokensCost).toBeGreaterThanOrEqual(1);
    queueBuildingPreorder(world, catalog, planet, 'crystalMine');
    const estimates = preorderStartEstimates(world, catalog, planet);
    expect(estimates).toHaveLength(1);
    expect(estimates[0]).toBeGreaterThanOrEqual(queueEnd);
  });

  it('refus propres : file pleine, stockage, production, Tokens, capitale', () => {
    const world = humanWorld();
    const planet = home(world);
    setResources(planet, 0, 0, 0);
    // File pleine à 1 slot sans Inférence IA.
    queueBuildingPreorder(world, catalog, planet, 'metalMine');
    const full = preorderQuote(world, catalog, planet, 'crystalMine');
    expect(full.ok).toBe(false);
    if (!full.ok) expect(full.code).toBe('PREORDER_QUEUE_FULL');
    // Stockage insuffisant.
    world.empires[0]!.research.aiInference = 4;
    planet.buildingPreorders = [];
    planet.buildings.metalMine = 24;
    const storage = preorderQuote(world, catalog, planet, 'metalMine');
    expect(storage.ok).toBe(false);
    if (!storage.ok) expect(storage.code).toBe('STORAGE_TOO_SMALL');
    // Production insuffisante (deutérium négatif par fusion surdimensionnée).
    planet.buildings.metalMine = 0;
    planet.buildingPreorders = [];
    world.empires[0]!.research.aiInference = 1;
    planet.buildings.fusionReactor = 20;
    setResources(planet, 0, 0, 1);
    planet.accrualRemainder = { metal: 0, crystal: 0, deuterium: 0 };
    const production = preorderQuote(world, catalog, planet, 'llmCore');
    expect(production.ok).toBe(false);
    if (!production.ok) expect(production.code).toBe('INSUFFICIENT_PRODUCTION');
    // Tokens insuffisants.
    planet.buildings.fusionReactor = 0;
    world.empires[0]!.tokens = 0;
    const tokens = preorderQuote(world, catalog, planet, 'metalMine');
    expect(tokens.ok).toBe(false);
    if (!tokens.ok) expect(tokens.code).toBe('INSUFFICIENT_TOKENS');
    // LLM hors capitale.
    world.empires[0]!.tokens = 180_000;
    const other = colony(world, 0, 950);
    const capitalOnly = preorderQuote(world, catalog, other, 'llmCore');
    expect(capitalOnly.ok).toBe(false);
    if (!capitalOnly.ok) expect(capitalOnly.code).toBe('CAPITAL_ONLY');
    other.buildings.researchLab = 2;
    setResources(other, 10_000_000, 10_000_000, 10_000_000);
    const direct = checkBuilding(world, catalog, other, 'llmCore');
    expect(direct.ok).toBe(false);
    expect(direct.reason).toContain('capitale');
  });

  it('annulation : 50 % des Tokens, cascade du même bâtiment, aucune ressource touchée', () => {
    const world = humanWorld();
    const planet = home(world);
    setResources(planet, 0, 0, 0);
    world.empires[0]!.research.aiInference = 1;
    const first = queueBuildingPreorder(world, catalog, planet, 'metalMine');
    const second = queueBuildingPreorder(world, catalog, planet, 'metalMine');
    expect(second.targetLevel).toBe(2);
    const before = { ...planet.resources };
    const paid = first.tokensPaid + second.tokensPaid;
    cancelBuildingPreorder(world, catalog, planet, first.id);
    expect(planet.buildingPreorders).toHaveLength(0);
    expect(planet.resources).toEqual(before);
    expect(world.empires[0]!.tokens).toBe(180_000 - paid + Math.floor(paid / 2));
  });
});

describe('Tokens : sources actives', () => {
  it('combat gagné : barème borné et structure détruite', () => {
    expect(combatTokens(0)).toBe(15);
    expect(combatTokens(16_000)).toBe(15);
    expect(combatTokens(80_000)).toBe(20);
    expect(combatTokens(10_000_000)).toBe(600);
  });

  it('ordre du jour : 15 Tokens + 10 par colonie', () => {
    const world = humanWorld();
    colony(world, 0, 901);
    const state = retentionOf(world);
    if (state === null) throw new Error('rétention absente');
    state.ordersDay = 0;
    state.orders = [
      { id: 'test', kind: 'buildShip', target: 0, reward: { metal: 1_000 }, claimed: false },
    ];
    const before = world.empires[0]!.tokens;
    claimOrder(world, catalog, 'test');
    expect(world.empires[0]!.tokens).toBe(before + 25_000);
  });

  it('paix signée : +50 Tokens', () => {
    const world = humanWorld();
    const player = world.empires[0]!;
    const ai = world.empires[1]!;
    player.lastPower = 10_000;
    ai.lastPower = 1;
    player.relations[String(ai.id)]!.state = 'war';
    ai.relations[String(player.id)]!.state = 'war';
    // Un vaisseau évite la capitulation : on teste bien la signature de paix.
    home(world, ai.id).ships.lightFighter = 1;
    const before = player.tokens;
    proposePeace(world, player.id, ai.id);
    expect(player.relations[String(ai.id)]?.state).toBe('peace');
    expect(player.tokens).toBe(before + 50_000);
  });
});

describe('Migration v11', () => {
  it('une sauvegarde v8 reçoit 180 Tokens au joueur et des files vides', () => {
    const world = humanWorld();
    const raw = JSON.parse(JSON.stringify(world)) as World;
    raw.saveVersion = 8;
    for (const empire of raw.empires) {
      delete (empire as Partial<typeof empire>).tokens;
      delete (empire as Partial<typeof empire>).tokenRemainder;
      delete (empire as Partial<typeof empire>).tokenAccrualAtMs;
      delete (empire.research as Partial<typeof empire.research>).aiInference;
    }
    for (const planet of raw.planets) {
      delete (planet as Partial<typeof planet>).buildingPreorders;
      delete (planet as Partial<typeof planet>).preorderCheckAtMs;
      delete (planet.buildings as Partial<typeof planet.buildings>).llmCore;
    }
    const migrated = migrateWorld(raw).world;
    expect(migrated.saveVersion).toBe(19);
    expect(migrated.empires[0]?.tokens).toBe(180_000);
    expect(migrated.empires[1]?.tokens).toBe(0);
    for (const planet of migrated.planets) {
      expect(planet.buildingPreorders).toEqual([]);
      expect(planet.buildings.llmCore).toBe(0);
    }
    expect(migrated.nextPreorderId).toBe(1);
    expect(migrated.empires[0]?.research.aiInference).toBe(0);
  });
});
