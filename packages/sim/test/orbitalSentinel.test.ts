import { describe, expect, it } from 'vitest';
import {
  catalog,
  DEFENSE_IDS,
  RESEARCH_IDS,
  type DefenseId,
  type ShipId,
} from '@ogame/data';
import { migrateWorld } from '../src/migrate.ts';
import { checkUnit, enqueueUnit } from '../src/rules.ts';
import { resolveCombat } from '../src/combat.ts';
import { createWorld, DEFAULT_CONFIG } from '../src/state.ts';
import { createRng } from '../src/rng.ts';
import type { DefenseCounts, ResearchLevels, ShipCounts } from '../src/types.ts';
import { clearBuildings, home, setResources, testWorld } from './helpers.ts';

function ships(counts: Partial<Record<ShipId, number>> = {}): ShipCounts {
  const out = {} as ShipCounts;
  for (const id of catalog.ships ? Object.keys(catalog.ships) : []) out[id as ShipId] = 0;
  for (const [id, value] of Object.entries(counts)) out[id as ShipId] = value ?? 0;
  return out;
}

function defenses(counts: Partial<Record<DefenseId, number>> = {}): DefenseCounts {
  const out = {} as DefenseCounts;
  for (const id of DEFENSE_IDS) out[id] = counts[id] ?? 0;
  return out;
}

function research(levels: Partial<ResearchLevels> = {}): ResearchLevels {
  const out = {} as ResearchLevels;
  for (const id of RESEARCH_IDS) out[id] = levels[id] ?? 0;
  return out;
}

describe('Sentinelle Orbitale Cinétique — catalogue', () => {
  it('déclare les deux technologies endgame avec leurs prérequis', () => {
    const ballistics = catalog.research.orbitalBallistics;
    expect(ballistics.laboratory).toBe(10);
    expect(ballistics.cost).toEqual({ metal: 400_000, crystal: 300_000, deuterium: 200_000 });
    expect(ballistics.factor).toEqual([2, 1]);
    expect(ballistics.prerequisites).toEqual(
      expect.arrayContaining([
        { kind: 'research', id: 'weaponsTechnology', level: 10 },
        { kind: 'research', id: 'computerTechnology', level: 8 },
        { kind: 'research', id: 'espionageTechnology', level: 8 },
      ]),
    );

    const kinetics = catalog.research.hypervelocityKinetics;
    expect(kinetics.laboratory).toBe(12);
    expect(kinetics.cost).toEqual({ metal: 1_000_000, crystal: 1_200_000, deuterium: 800_000 });
    expect(kinetics.factor).toEqual([2, 1]);
    expect(kinetics.prerequisites).toEqual(
      expect.arrayContaining([
        { kind: 'research', id: 'orbitalBallistics', level: 4 },
        { kind: 'research', id: 'plasmaTechnology', level: 7 },
        { kind: 'research', id: 'hyperspaceTechnology', level: 6 },
        { kind: 'research', id: 'energyTechnology', level: 10 },
      ]),
    );
  });

  it('déclare la Sentinelle comme défense stationnaire plafonnée à 3', () => {
    const sentinel = catalog.defenses.orbitalSentinel;
    expect(sentinel.cost).toEqual({ metal: 8_000_000, crystal: 6_000_000, deuterium: 3_000_000 });
    expect(sentinel.structure).toBe(14_000_000);
    expect(sentinel.shield).toBe(35_000);
    expect(sentinel.attack).toBe(120_000);
    expect(sentinel.shipyard).toBe(12);
    expect(sentinel.maxPerPlanet).toBe(3);
    expect(sentinel.prerequisites).toEqual(
      expect.arrayContaining([
        { kind: 'building', id: 'shipyard', level: 12 },
        { kind: 'building', id: 'naniteFactory', level: 2 },
        { kind: 'building', id: 'missileSilo', level: 6 },
        { kind: 'research', id: 'weaponsTechnology', level: 12 },
        { kind: 'research', id: 'shieldingTechnology', level: 10 },
        { kind: 'research', id: 'armourTechnology', level: 12 },
        { kind: 'research', id: 'computerTechnology', level: 10 },
        { kind: 'research', id: 'plasmaTechnology', level: 7 },
        { kind: 'research', id: 'hyperspaceTechnology', level: 6 },
        { kind: 'research', id: 'orbitalBallistics', level: 5 },
        { kind: 'research', id: 'hypervelocityKinetics', level: 3 },
      ]),
    );
    expect(sentinel.rapidFire).toEqual({
      espionageProbe: 250,
      solarSatellite: 250,
      lightFighter: 40,
      heavyFighter: 25,
      cruiser: 15,
      battleship: 8,
      battlecruiser: 8,
      bomber: 5,
      destroyer: 5,
    });
    expect('orbitalSentinel' in catalog.ships.deathstar.rapidFire).toBe(false);
  });
});

describe('Sentinelle — plafond par planète', () => {
  function unlockedPlanet() {
    const world = testWorld(1);
    const planet = home(world);
    clearBuildings(planet);
    planet.buildings.shipyard = 12;
    planet.buildings.naniteFactory = 2;
    planet.buildings.missileSilo = 6;
    const empire = world.empires[0]!;
    for (const id of RESEARCH_IDS) empire.research[id] = 0;
    empire.research.weaponsTechnology = 12;
    empire.research.shieldingTechnology = 10;
    empire.research.armourTechnology = 12;
    empire.research.computerTechnology = 10;
    empire.research.plasmaTechnology = 7;
    empire.research.hyperspaceTechnology = 6;
    empire.research.orbitalBallistics = 5;
    empire.research.hypervelocityKinetics = 3;
    setResources(planet, 50_000_000_000, 50_000_000_000, 50_000_000_000);
    planet.lastAccrualMs = 0;
    return { world, planet };
  }

  it('accepte 3 unités puis refuse la quatrième en comptant la file', () => {
    const { world, planet } = unlockedPlanet();
    expect(checkUnit(world, catalog, planet, 'orbitalSentinel', 3).ok).toBe(true);
    enqueueUnit(world, catalog, planet, 'orbitalSentinel', 2);
    // 2 en file : une troisième passe encore, une quatrième est refusée.
    expect(checkUnit(world, catalog, planet, 'orbitalSentinel', 1).ok).toBe(true);
    const refused = checkUnit(world, catalog, planet, 'orbitalSentinel', 2);
    expect(refused.ok).toBe(false);
    expect(refused.reason).toContain('3 maximum par planète');
    enqueueUnit(world, catalog, planet, 'orbitalSentinel', 1);
    expect(() => enqueueUnit(world, catalog, planet, 'orbitalSentinel', 1)).toThrow(/maximum/);
  });

  it('refuse la Sentinelle sans ses technologies dédiées', () => {
    const { world, planet } = unlockedPlanet();
    world.empires[0]!.research.orbitalBallistics = 4;
    const refused = checkUnit(world, catalog, planet, 'orbitalSentinel', 1);
    expect(refused.ok).toBe(false);
    expect(refused.reason).toContain('orbitalBallistics');
  });
});

describe('Sentinelle — migration et combat', () => {
  it('migre une sauvegarde v11 en v12 sans perte et de façon idempotente', () => {
    const world = createWorld(
      { ...DEFAULT_CONFIG, seed: 5, empireCount: 2, humanEmpireId: 0 },
      catalog,
    );
    const raw = JSON.parse(JSON.stringify(world)) as Record<string, unknown>;
    raw['saveVersion'] = 11;
    raw['catalogVersion'] = 'ruleset-3';
    const legacy = raw as { empires: { research: Record<string, number> }[]; planets: { defenses: Record<string, number>; id: number }[] };
    for (const empire of legacy.empires) {
      delete empire.research['orbitalBallistics'];
      delete empire.research['hypervelocityKinetics'];
    }
    for (const planet of legacy.planets) delete planet.defenses['orbitalSentinel'];

    const migrated = migrateWorld(raw);
    expect(migrated.world.saveVersion).toBe(12);
    expect(migrated.world.catalogVersion).toBe(catalog.version);
    for (const empire of migrated.world.empires) {
      expect(empire.research.orbitalBallistics).toBe(0);
      expect(empire.research.hypervelocityKinetics).toBe(0);
    }
    for (const planet of migrated.world.planets) {
      expect(planet.defenses.orbitalSentinel).toBe(0);
    }
    expect(migrated.world.planets.map((p) => p.id)).toEqual(world.planets.map((p) => p.id));

    const again = migrateWorld(JSON.parse(JSON.stringify(migrated.world)));
    expect(again.warnings.filter((w) => w.includes('v12'))).toHaveLength(0);
    expect(again.world.saveVersion).toBe(12);
  });

  it('tire en rafale sur les sondes et ne laisse aucun débris de défense', () => {
    const result = resolveCombat(
      catalog,
      { ships: ships({ lightFighter: 40 }), research: research() },
      {
        ships: ships(),
        defenses: defenses({ orbitalSentinel: 3 }),
        research: research(),
      },
      createRng(11),
    );
    expect(result.winner).toBe('defender');
    expect(result.attackerShipsLost.lightFighter).toBe(40);
    expect(result.defenderDefensesLost.orbitalSentinel).toBe(0);
    // Débris uniquement issus des chasseurs perdus (30 % de leur coût) :
    // les défenses détruites ne comptent jamais.
    const lf = catalog.ships.lightFighter.cost;
    expect(result.debris.metal).toBe(Math.floor((lf.metal * 3) / 10) * 40);
    expect(result.debris.crystal).toBe(Math.floor((lf.crystal * 3) / 10) * 40);
  });

  it('reconstruit environ 70 % des Sentinelles détruites', () => {
    let destroyed = 0;
    let rebuilt = 0;
    for (let i = 0; i < 60; i += 1) {
      const result = resolveCombat(
        catalog,
        { ships: ships({ deathstar: 120 }), research: research() },
        {
          ships: ships(),
          defenses: defenses({ orbitalSentinel: 20 }),
          research: research(),
        },
        createRng(1_000 + i),
      );
      destroyed += result.defenderDefensesLost.orbitalSentinel;
      rebuilt += result.defensesRebuilt.orbitalSentinel;
    }
    expect(destroyed).toBeGreaterThan(100);
    const ratio = rebuilt / (destroyed + rebuilt);
    expect(ratio).toBeGreaterThan(0.62);
    expect(ratio).toBeLessThan(0.78);
  });

  it('l’Étoile de la mort n’a pas de tir rapide contre la Sentinelle', () => {
    expect('orbitalSentinel' in catalog.ships.deathstar.rapidFire).toBe(false);
    const result = resolveCombat(
      catalog,
      { ships: ships({ deathstar: 120 }), research: research() },
      {
        ships: ships(),
        defenses: defenses({ orbitalSentinel: 3 }),
        research: research(),
      },
      createRng(77),
    );
    const destroyed =
      result.defenderDefensesLost.orbitalSentinel + result.defensesRebuilt.orbitalSentinel;
    expect(destroyed).toBeGreaterThan(0);
  });
});
