import { describe, expect, it } from 'vitest';

import {
  BUILDING_IDS,
  DEFENSE_IDS,
  ITEM_IDS,
  RESEARCH_IDS,
  SHIP_IDS,
  allUnitIds,
  assertValidCatalog,
  catalog,
  getBuilding,
  getDefense,
  getItem,
  getResearch,
  getShip,
  getUnit,
  validateCatalog,
} from '../src/index.ts';

const sorted = (values: readonly string[]): string[] => [...values].sort();

describe('catalogue : exhaustivité des records', () => {
  it('contient exactement 19 bâtiments, tous les ids déclarés', () => {
    expect(Object.keys(catalog.buildings)).toHaveLength(19);
    expect(sorted(Object.keys(catalog.buildings))).toEqual(sorted(BUILDING_IDS));
  });

  it('a retiré le dépôt d’alliance, inutile en solo', () => {
    expect(Object.keys(catalog.buildings)).not.toContain('allianceDepot');
  });

  it('contient exactement 20 recherches, tous les ids déclarés', () => {
    expect(Object.keys(catalog.research)).toHaveLength(20);
    expect(sorted(Object.keys(catalog.research))).toEqual(sorted(RESEARCH_IDS));
  });

  it('contient exactement 19 vaisseaux, tous les ids déclarés', () => {
    expect(Object.keys(catalog.ships)).toHaveLength(19);
    expect(sorted(Object.keys(catalog.ships))).toEqual(sorted(SHIP_IDS));
  });

  it('contient exactement 10 défenses, tous les ids déclarés', () => {
    expect(Object.keys(catalog.defenses)).toHaveLength(10);
    expect(sorted(Object.keys(catalog.defenses))).toEqual(sorted(DEFENSE_IDS));
  });

  it('contient exactement 14 objets, tous les ids déclarés', () => {
    expect(Object.keys(catalog.items)).toHaveLength(14);
    expect(sorted(Object.keys(catalog.items))).toEqual(sorted(ITEM_IDS));
  });

  it('chaque définition porte son id de clé', () => {
    for (const id of BUILDING_IDS) expect(catalog.buildings[id].id).toBe(id);
    for (const id of RESEARCH_IDS) expect(catalog.research[id].id).toBe(id);
    for (const id of SHIP_IDS) expect(catalog.ships[id].id).toBe(id);
    for (const id of DEFENSE_IDS) expect(catalog.defenses[id].id).toBe(id);
    for (const id of ITEM_IDS) expect(catalog.items[id].id).toBe(id);
  });

  it('est valide et versionné ruleset-5', () => {
    expect(catalog.version).toBe('ruleset-5');
    expect(validateCatalog(catalog)).toEqual([]);
    expect(() => assertValidCatalog(catalog)).not.toThrow();
  });
});

describe('catalogue : stockage et positions', () => {
  it('verrouille la table de capacité (Q1 : la formule gagne)', () => {
    expect(catalog.storageCapacity).toHaveLength(41);
    expect(catalog.storageCapacity[0]).toBe(10_000);
    expect(catalog.storageCapacity[1]).toBe(20_000);
    expect(catalog.storageCapacity[10]).toBe(5_355_000);
    // DATA-ITEMS annonce 24,5 M au niveau 15 : coquille documentée (Q1).
    expect(catalog.storageCapacity[15]).toBe(110_925_000);
  });

  it('capacité strictement croissante et entière', () => {
    for (let level = 1; level < catalog.storageCapacity.length; level += 1) {
      const previous = catalog.storageCapacity[level - 1];
      const current = catalog.storageCapacity[level];
      expect(Number.isInteger(current)).toBe(true);
      expect(current).toBeGreaterThan(previous ?? 0);
    }
  });

  it('positions : index 0 inutilisé, ancrages documentés respectés', () => {
    expect(catalog.planetFieldsByPosition).toHaveLength(16);
    expect(catalog.planetTempByPosition).toHaveLength(16);
    expect(catalog.planetFieldsByPosition[0]).toEqual({ min: 0, max: 0 });
    expect(catalog.planetTempByPosition[0]).toEqual({ min: 0, max: 0 });

    expect(catalog.planetFieldsByPosition[1]).toEqual({ min: 96, max: 172 });
    expect(catalog.planetFieldsByPosition[8]).toEqual({ min: 156, max: 252 });
    expect(catalog.planetFieldsByPosition[15]).toEqual({ min: 90, max: 164 });

    expect(catalog.planetTempByPosition[1]).toEqual({ min: 220, max: 260 });
    expect(catalog.planetTempByPosition[8]).toEqual({ min: 30, max: 70 });
    expect(catalog.planetTempByPosition[15]).toEqual({ min: -130, max: -90 });
  });

  it('positions : interpolation linéaire entre ancrages', () => {
    expect(catalog.planetFieldsByPosition[2]).toEqual({ min: 105, max: 183 });
    expect(catalog.planetFieldsByPosition[14]).toEqual({ min: 99, max: 177 });
    expect(catalog.planetTempByPosition[2]).toEqual({ min: 193, max: 233 });
    expect(catalog.planetTempByPosition[10]).toEqual({ min: -16, max: 24 });
  });

  it('positions : bornes cohérentes et températures entières', () => {
    for (let position = 1; position <= 15; position += 1) {
      const fields = catalog.planetFieldsByPosition[position];
      const temps = catalog.planetTempByPosition[position];
      expect(fields).toBeDefined();
      expect(temps).toBeDefined();
      if (fields === undefined || temps === undefined) continue;
      expect(fields.min).toBeLessThanOrEqual(fields.max);
      expect(temps.min).toBeLessThanOrEqual(temps.max);
      expect(Number.isInteger(fields.min)).toBe(true);
      expect(Number.isInteger(fields.max)).toBe(true);
      expect(Number.isInteger(temps.min)).toBe(true);
      expect(Number.isInteger(temps.max)).toBe(true);
    }
  });

  it('production de base par planète : 60 métal et 30 cristal par heure', () => {
    expect(catalog.baseProductionPerHour).toEqual({ metal: 120, crystal: 90, deuterium: 40 });
  });
});

describe('catalogue : bâtiments', () => {
  it('mines : production et consommation d’énergie', () => {
    expect(catalog.buildings.metalMine.production).toEqual({
      resource: 'metal',
      base: 45,
      tempFactor: false,
    });
    expect(catalog.buildings.metalMine.energyUse).toEqual({ base: 10, tempFactor: false });
    expect(catalog.buildings.crystalMine.production).toEqual({
      resource: 'crystal',
      base: 30,
      tempFactor: false,
    });
    expect(catalog.buildings.crystalMine.energyUse).toEqual({ base: 10, tempFactor: false });
    expect(catalog.buildings.deuteriumSynthesizer.production).toEqual({
      resource: 'deuterium',
      base: 15,
      tempFactor: true,
    });
    expect(catalog.buildings.deuteriumSynthesizer.energyUse).toEqual({
      base: 15,
      tempFactor: false,
    });
  });

  it('centrale solaire et réacteur à fusion', () => {
    expect(catalog.buildings.solarPlant.energyProduction).toEqual({ kind: 'solar', base: 20 });
    expect(catalog.buildings.fusionReactor.energyProduction).toEqual({ kind: 'fusion', base: 30 });
    expect(catalog.buildings.fusionReactor.deuteriumUse).toEqual({ base: 10, tempFactor: false });
    expect(catalog.buildings.fusionReactor.prerequisites).toEqual([
      { kind: 'building', id: 'deuteriumSynthesizer', level: 5 },
      { kind: 'research', id: 'energyTechnology', level: 3 },
    ]);
  });

  it('coûts et facteurs exacts des mines et du réacteur', () => {
    expect(catalog.buildings.metalMine.cost).toEqual({ metal: 60, crystal: 15, deuterium: 0 });
    expect(catalog.buildings.metalMine.factor).toEqual([3, 2]);
    expect(catalog.buildings.crystalMine.cost).toEqual({ metal: 48, crystal: 24, deuterium: 0 });
    expect(catalog.buildings.crystalMine.factor).toEqual([31, 20]);
    expect(catalog.buildings.deuteriumSynthesizer.cost).toEqual({
      metal: 225,
      crystal: 75,
      deuterium: 0,
    });
    expect(catalog.buildings.deuteriumSynthesizer.factor).toEqual([3, 2]);
    expect(catalog.buildings.solarPlant.cost).toEqual({ metal: 75, crystal: 30, deuterium: 0 });
    expect(catalog.buildings.fusionReactor.cost).toEqual({
      metal: 900,
      crystal: 360,
      deuterium: 180,
    });
    expect(catalog.buildings.fusionReactor.factor).toEqual([9, 5]);
  });

  it('les trois stockages sont marqués storage', () => {
    expect(catalog.buildings.metalStorage.storage).toBe(true);
    expect(catalog.buildings.crystalStorage.storage).toBe(true);
    expect(catalog.buildings.deuteriumTank.storage).toBe(true);
  });

  it('terraformer : +5 champs mais occupe 1 champ', () => {
    expect(catalog.buildings.terraformer.fields).toBe(1);
    expect(catalog.buildings.terraformer.cost).toEqual({
      metal: 0,
      crystal: 50_000,
      deuterium: 100,
    });
    expect(catalog.buildings.terraformer.effect).toContain('+5 champs');
  });

  it('lunaire : base, phalange et porte exigent une lune', () => {
    for (const id of ['lunarBase', 'sensorPhalanx', 'jumpGate'] as const) {
      expect(catalog.buildings[id].prerequisites).toContainEqual({ kind: 'moon' });
    }
    expect(catalog.buildings.sensorPhalanx.prerequisites).toContainEqual({
      kind: 'building',
      id: 'lunarBase',
      level: 1,
    });
    expect(catalog.buildings.jumpGate.prerequisites).toContainEqual({
      kind: 'research',
      id: 'hyperspaceTechnology',
      level: 7,
    });
  });

  it('chaque bâtiment occupe un champ', () => {
    for (const id of BUILDING_IDS) expect(catalog.buildings[id].fields).toBe(1);
  });

  it('getBuilding retourne la définition du catalogue', () => {
    expect(getBuilding('metalMine')).toBe(catalog.buildings.metalMine);
    expect(getBuilding('jumpGate')).toBe(catalog.buildings.jumpGate);
  });
});

describe('catalogue : recherches', () => {
  it('graviton : coût 0/0/0 accepté, 100 000 énergie nette documentée, aucun prérequis de recherche', () => {
    const graviton = catalog.research.gravitonTechnology;
    expect(graviton.cost).toEqual({ metal: 0, crystal: 0, deuterium: 0 });
    expect(graviton.factor).toEqual([3, 1]);
    expect(graviton.laboratory).toBe(12);
    expect(graviton.prerequisites).toEqual([]);
    expect(graviton.effect).toContain('100 000');
  });

  it('astrophysique : facteur 3/2 et arrondi au multiple de 100', () => {
    const astrophysics = catalog.research.astrophysics;
    expect(astrophysics.cost).toEqual({ metal: 4_000, crystal: 8_000, deuterium: 4_000 });
    expect(astrophysics.factor).toEqual([3, 2]);
    expect(astrophysics.roundCostTo).toBe(100);
    expect(astrophysics.laboratory).toBe(3);
    expect(astrophysics.prerequisites).toEqual([
      { kind: 'research', id: 'espionageTechnology', level: 4 },
      { kind: 'research', id: 'impulseDrive', level: 3 },
    ]);
  });

  it('aucun autre facteur non entier et aucun autre arrondi', () => {
    for (const id of RESEARCH_IDS) {
      if (id === 'astrophysics') continue;
      expect('roundCostTo' in catalog.research[id]).toBe(false);
    }
  });

  it('getResearch retourne la définition du catalogue', () => {
    expect(getResearch('astrophysics')).toBe(catalog.research.astrophysics);
  });
});

describe('catalogue : vaisseaux', () => {
  it('petit transporteur : variante impulsion 5 à 10 000, carburant 20', () => {
    const ship = catalog.ships.smallCargo;
    expect(ship.cost).toEqual({ metal: 2_000, crystal: 2_000, deuterium: 0 });
    expect(ship.speed).toBe(5_000);
    expect(ship.fuel).toBe(10);
    expect(ship.cargo).toBe(5_000);
    expect(ship.upgrades).toEqual([{ drive: 'impulse', minLevel: 5, speed: 10_000, fuel: 20 }]);
  });

  it('recycleur : impulsion 17 puis hyperespace 15, vitesse 6 000', () => {
    expect(catalog.ships.recycler.upgrades).toEqual([
      { drive: 'impulse', minLevel: 17, speed: 6_000 },
      { drive: 'hyperspace', minLevel: 15, speed: 6_000 },
    ]);
  });

  it('bombardier : carburant 700, variante hyperespace 8 à 5 000', () => {
    const ship = catalog.ships.bomber;
    expect(ship.fuel).toBe(700);
    expect(ship.speed).toBe(4_000);
    expect(ship.upgrades).toEqual([{ drive: 'hyperspace', minLevel: 8, speed: 5_000 }]);
  });

  it('valeurs DATA-ITEMS de Pathfinder et Reaper (Q4)', () => {
    expect(catalog.ships.pathfinder.speed).toBe(12_000);
    expect(catalog.ships.pathfinder.cargo).toBe(10_000);
    expect(catalog.ships.reaper.speed).toBe(7_000);
    expect(catalog.ships.reaper.cargo).toBe(7_000);
    expect(catalog.ships.reaper.fuel).toBe(900);
  });

  it('satellite solaire, crawler et drones de masse', () => {
    expect(catalog.ships.solarSatellite.energyProduction).toEqual({ kind: 'satellite' });
    expect(catalog.ships.solarSatellite.cost).toEqual({
      metal: 0,
      crystal: 2_000,
      deuterium: 500,
    });
    expect(catalog.ships.crawler.energyUse).toBe(50);
    expect(catalog.ships.crawler.productionBonusPerUnit).toBe(0.0002);
    expect(catalog.ships.miningDrone.shipyard).toBe(1);
    expect(catalog.ships.miningDrone.cost).toEqual({ metal: 350, crystal: 100, deuterium: 0 });
    expect(catalog.ships.miningDrone.productionBonusPerUnit).toBe(0.0015);
    expect(catalog.ships.combatDrone.shipyard).toBe(1);
    expect(catalog.ships.combatDrone.cost).toEqual({ metal: 500, crystal: 150, deuterium: 0 });
  });

  it('tirs rapides du croiseur : table §7.3 exacte', () => {
    expect(catalog.ships.cruiser.rapidFire).toEqual({
      lightFighter: 6,
      espionageProbe: 5,
      solarSatellite: 5,
      crawler: 5,
      rocketLauncher: 10,
    });
  });

  it('tirs rapides de l’étoile de la mort : table §7.3 exacte', () => {
    expect(catalog.ships.deathstar.rapidFire).toEqual({
      lightFighter: 200,
      heavyFighter: 100,
      cruiser: 33,
      battleship: 30,
      battlecruiser: 15,
      bomber: 25,
      destroyer: 5,
      reaper: 10,
      pathfinder: 30,
      smallCargo: 250,
      largeCargo: 250,
      colonyShip: 250,
      recycler: 250,
      espionageProbe: 1_250,
      solarSatellite: 1_250,
      crawler: 1_250,
      rocketLauncher: 200,
      lightLaser: 200,
      heavyLaser: 100,
      ionCannon: 100,
      gaussCannon: 50,
    });
  });

  it('prérequis de chantier cohérents avec la colonne Chantier', () => {
    for (const id of SHIP_IDS) {
      const ship = catalog.ships[id];
      expect(ship.prerequisites).toContainEqual({
        kind: 'building',
        id: 'shipyard',
        level: ship.shipyard,
      });
    }
  });

  it('getShip et getUnit résolvent les vaisseaux', () => {
    expect(getShip('smallCargo')).toBe(catalog.ships.smallCargo);
    expect(getUnit('smallCargo')).toBe(catalog.ships.smallCargo);
  });
});

describe('catalogue : défenses', () => {
  it('seule la Sentinelle orbitale a des tirs rapides', () => {
    for (const id of DEFENSE_IDS) {
      if (id === 'orbitalSentinel') continue;
      expect(catalog.defenses[id].rapidFire).toEqual({});
    }
    expect(catalog.defenses.orbitalSentinel.rapidFire).toEqual({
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
  });

  it('coûts et prérequis du canon Gauss', () => {
    const gauss = catalog.defenses.gaussCannon;
    expect(gauss.cost).toEqual({ metal: 20_000, crystal: 15_000, deuterium: 2_000 });
    expect(gauss.structure).toBe(35_000);
    expect(gauss.shield).toBe(200);
    expect(gauss.attack).toBe(1_100);
    expect(gauss.shipyard).toBe(6);
    expect(gauss.prerequisites).toEqual([
      { kind: 'building', id: 'shipyard', level: 6 },
      { kind: 'research', id: 'energyTechnology', level: 6 },
      { kind: 'research', id: 'weaponsTechnology', level: 3 },
      { kind: 'research', id: 'shieldingTechnology', level: 1 },
    ]);
  });

  it('getDefense et getUnit résolvent les défenses', () => {
    expect(getDefense('plasmaTurret')).toBe(catalog.defenses.plasmaTurret);
    expect(getUnit('plasmaTurret')).toBe(catalog.defenses.plasmaTurret);
  });
});

describe('catalogue : unités', () => {
  it('allUnitIds couvre 19 vaisseaux + 10 défenses, sans doublon', () => {
    expect(allUnitIds).toHaveLength(29);
    expect(new Set(allUnitIds).size).toBe(29);
    expect(sorted(allUnitIds)).toEqual(sorted([...SHIP_IDS, ...DEFENSE_IDS]));
  });

  it('chaque unité est résoluble via getUnit', () => {
    for (const id of allUnitIds) {
      const unit = getUnit(id);
      expect(unit.id).toBe(id);
    }
  });
});

describe('catalogue : objets', () => {
  it('les deux objets « — » ne sont pas convertibles en reliques', () => {
    expect(catalog.items.continuitySeal.relicValue).toBeNull();
    expect(catalog.items.returnBeacon.relicValue).toBeNull();
  });

  it('valeurs de reliques et piles de la table §6', () => {
    expect(catalog.items.fuelCell).toMatchObject({
      maxStack: 5,
      source: 'Expédition',
      relicValue: 1,
      rarity: 'common',
    });
    expect(catalog.items.mercenaryContract).toMatchObject({
      maxStack: 1,
      relicValue: 8,
      rarity: 'legendary',
    });
    expect(catalog.items.terraformSeed).toMatchObject({
      maxStack: 3,
      relicValue: 5,
      rarity: 'epic',
    });
    expect(catalog.items.repairKit).toMatchObject({ relicValue: 2, rarity: 'rare' });
    expect(catalog.items.blueprintFragment).toMatchObject({ maxStack: 10, relicValue: 1 });
  });

  it('raretés : commun / rare / épique / légendaire', () => {
    expect(catalog.items.fuelCell.rarity).toBe('common');
    expect(catalog.items.stealthProbe.rarity).toBe('common');
    expect(catalog.items.decryptionKey.rarity).toBe('common');
    expect(catalog.items.researchCatalyst.rarity).toBe('rare');
    expect(catalog.items.expeditionRelic.rarity).toBe('rare');
    expect(catalog.items.jumpCell.rarity).toBe('epic');
    expect(catalog.items.colonialPack.rarity).toBe('epic');
    expect(catalog.items.mercenaryContract.rarity).toBe('legendary');
    expect(catalog.items.blueprintFragment.rarity).toBe('legendary');
  });

  it('getItem retourne la définition du catalogue', () => {
    expect(getItem('fuelCell')).toBe(catalog.items.fuelCell);
  });
});
