import { describe, expect, it } from 'vitest';

import { catalog, assertValidCatalog, validateCatalog } from '../src/index.ts';
import type {
  BuildingDef,
  BuildingId,
  Catalog,
  CatalogIssue,
  ResearchDef,
  ResearchId,
  ShipDef,
  ShipId,
  UnitId,
} from '../src/index.ts';

/**
 * Les helpers de ce fichier simulent un catalogue corrompu : les casts sont
 * volontaires et confinés aux tests, jamais dans le code de production.
 */
const without = <K extends string, V>(record: Readonly<Record<K, V>>, key: K): Record<K, V> =>
  Object.fromEntries(Object.entries(record).filter(([entryKey]) => entryKey !== key)) as Record<
    K,
    V
  >;

const tamperBuilding = (id: BuildingId, patch: Partial<BuildingDef>): Catalog => ({
  ...catalog,
  buildings: {
    ...catalog.buildings,
    [id]: { ...catalog.buildings[id], ...patch },
  },
});

const tamperResearch = (id: ResearchId, patch: Partial<ResearchDef>): Catalog => ({
  ...catalog,
  research: {
    ...catalog.research,
    [id]: { ...catalog.research[id], ...patch },
  },
});

const tamperShip = (id: ShipId, patch: Partial<ShipDef>): Catalog => ({
  ...catalog,
  ships: {
    ...catalog.ships,
    [id]: { ...catalog.ships[id], ...patch },
  },
});

const codes = (issues: readonly CatalogIssue[]): string[] => issues.map((issue) => issue.code);

describe('validation : catalogue sain', () => {
  it('ne signale aucun problème', () => {
    expect(validateCatalog(catalog)).toEqual([]);
  });

  it('accepte une modification légitime de valeur (le validateur ne rejette pas tout)', () => {
    const changed = tamperBuilding('metalMine', {
      cost: { metal: 61, crystal: 15, deuterium: 0 },
    });
    expect(validateCatalog(changed)).toEqual([]);
  });

  it('accepte le coût 0/0/0 du Graviton', () => {
    const issues = validateCatalog(catalog).filter(
      (issue) => issue.code === 'invalidCost' && issue.entity === 'gravitonTechnology',
    );
    expect(issues).toEqual([]);
  });
});

describe('validation : coûts et facteurs', () => {
  it('détecte un coût négatif', () => {
    const issues = validateCatalog(
      tamperBuilding('metalMine', { cost: { metal: -1, crystal: 15, deuterium: 0 } }),
    );
    expect(codes(issues)).toContain('invalidCost');
    expect(issues.find((issue) => issue.code === 'invalidCost')?.entity).toBe('metalMine');
  });

  it('détecte un coût non entier', () => {
    const issues = validateCatalog(
      tamperBuilding('metalMine', { cost: { metal: 60.5, crystal: 15, deuterium: 0 } }),
    );
    expect(codes(issues)).toContain('invalidCost');
  });

  it('détecte un coût 0/0/0 hors Graviton', () => {
    const issues = validateCatalog(
      tamperResearch('energyTechnology', {
        cost: { metal: 0, crystal: 0, deuterium: 0 },
      }),
    );
    expect(codes(issues)).toContain('invalidCost');
    expect(issues.find((issue) => issue.code === 'invalidCost')?.entity).toBe('energyTechnology');
  });

  it('détecte un facteur à numérateur nul', () => {
    const issues = validateCatalog(tamperBuilding('metalMine', { factor: [0, 2] }));
    expect(codes(issues)).toContain('invalidFactor');
  });

  it('détecte un facteur à dénominateur nul', () => {
    const issues = validateCatalog(tamperBuilding('metalMine', { factor: [2, 0] }));
    expect(codes(issues)).toContain('invalidFactor');
  });
});

describe('validation : prérequis', () => {
  it('détecte un prérequis bâtiment inconnu', () => {
    const issues = validateCatalog(
      tamperBuilding('shipyard', {
        prerequisites: [
          { kind: 'building', id: 'unknownBuilding' as unknown as BuildingId, level: 1 },
        ],
      }),
    );
    expect(codes(issues)).toContain('unknownRequirement');
    expect(issues.find((issue) => issue.code === 'unknownRequirement')?.message).toContain(
      'unknownBuilding',
    );
  });

  it('détecte un prérequis recherche inconnu', () => {
    const issues = validateCatalog(
      tamperBuilding('fusionReactor', {
        prerequisites: [
          { kind: 'research', id: 'unknownResearch' as unknown as ResearchId, level: 3 },
        ],
      }),
    );
    expect(codes(issues)).toContain('unknownRequirement');
  });

  it('détecte un niveau de prérequis à 0', () => {
    const issues = validateCatalog(
      tamperBuilding('shipyard', {
        prerequisites: [{ kind: 'building', id: 'roboticsFactory', level: 0 }],
      }),
    );
    expect(codes(issues)).toContain('invalidRequirementLevel');
  });
});

describe('validation : cycles de prérequis', () => {
  it('détecte un cycle entre deux bâtiments', () => {
    const cyclic = tamperBuilding('metalMine', {
      prerequisites: [{ kind: 'building', id: 'crystalMine', level: 1 }],
    });
    const withCycle: Catalog = {
      ...cyclic,
      buildings: {
        ...cyclic.buildings,
        crystalMine: {
          ...cyclic.buildings.crystalMine,
          prerequisites: [{ kind: 'building', id: 'metalMine', level: 1 }],
        },
      },
    };
    const issues = validateCatalog(withCycle);
    const cycle = issues.find((issue) => issue.code === 'prerequisiteCycle');
    expect(cycle).toBeDefined();
    expect(cycle?.message).toContain('metalMine');
    expect(cycle?.message).toContain('crystalMine');
  });

  it('détecte un cycle entre deux recherches', () => {
    const cyclic = tamperResearch('energyTechnology', {
      prerequisites: [{ kind: 'research', id: 'laserTechnology', level: 1 }],
    });
    const issues = validateCatalog(cyclic);
    expect(codes(issues)).toContain('prerequisiteCycle');
  });

  it('détecte une auto-référence', () => {
    const issues = validateCatalog(
      tamperResearch('laserTechnology', {
        prerequisites: [{ kind: 'research', id: 'laserTechnology', level: 1 }],
      }),
    );
    const cycle = issues.find((issue) => issue.code === 'prerequisiteCycle');
    expect(cycle).toBeDefined();
    expect(cycle?.message).toContain('laserTechnology → laserTechnology');
  });

  it('accepte le graphe réel bâtiments/recherches (acyclique)', () => {
    const issues = validateCatalog(catalog).filter((issue) => issue.code === 'prerequisiteCycle');
    expect(issues).toEqual([]);
  });
});

describe('validation : chantier, laboratoire, champs', () => {
  it('détecte un niveau de chantier négatif', () => {
    const issues = validateCatalog(tamperShip('cruiser', { shipyard: -1 }));
    expect(codes(issues)).toContain('invalidShipyard');
  });

  it('détecte un niveau de laboratoire négatif', () => {
    const issues = validateCatalog(tamperResearch('astrophysics', { laboratory: -1 }));
    expect(codes(issues)).toContain('invalidLaboratory');
  });

  it('détecte un nombre de champs négatif', () => {
    const issues = validateCatalog(tamperBuilding('metalMine', { fields: -1 }));
    expect(codes(issues)).toContain('invalidFields');
  });
});

describe('validation : tirs rapides', () => {
  it('détecte une cible inconnue', () => {
    const issues = validateCatalog(
      tamperShip('cruiser', {
        rapidFire: {
          ...catalog.ships.cruiser.rapidFire,
          ghostShip: 5,
        } as Partial<Record<UnitId, number>>,
      }),
    );
    expect(codes(issues)).toContain('unknownRapidFireTarget');
    expect(issues.find((issue) => issue.code === 'unknownRapidFireTarget')?.message).toContain(
      'ghostShip',
    );
  });

  it('détecte une valeur <= 1', () => {
    const issues = validateCatalog(
      tamperShip('cruiser', {
        rapidFire: { ...catalog.ships.cruiser.rapidFire, lightFighter: 1 },
      }),
    );
    expect(codes(issues)).toContain('invalidRapidFireValue');
  });
});

describe('validation : variantes de moteur', () => {
  it('détecte un minLevel à 0', () => {
    const issues = validateCatalog(
      tamperShip('smallCargo', {
        upgrades: [{ drive: 'impulse', minLevel: 0, speed: 10_000, fuel: 20 }],
      }),
    );
    expect(codes(issues)).toContain('invalidDriveUpgrade');
  });

  it('détecte une vitesse de variante nulle', () => {
    const issues = validateCatalog(
      tamperShip('smallCargo', {
        upgrades: [{ drive: 'impulse', minLevel: 5, speed: 0 }],
      }),
    );
    expect(codes(issues)).toContain('invalidDriveUpgrade');
  });
});

describe('validation : ids et exhaustivité', () => {
  it('détecte une entrée manquante', () => {
    const issues = validateCatalog({
      ...catalog,
      buildings: without<BuildingId, BuildingDef>(catalog.buildings, 'metalMine'),
    });
    expect(codes(issues)).toContain('missingEntry');
    expect(issues.find((issue) => issue.code === 'missingEntry')?.entity).toBe('metalMine');
  });

  it('détecte un id incohérent avec sa clé', () => {
    const issues = validateCatalog(tamperBuilding('metalMine', { id: 'crystalMine' }));
    expect(codes(issues)).toContain('idMismatch');
  });

  it('détecte un id dupliqué entre deux catégories', () => {
    const issues = validateCatalog(
      tamperResearch('energyTechnology', { id: 'metalMine' as unknown as ResearchId }),
    );
    expect(codes(issues)).toContain('duplicateId');
  });

  it('détecte un nom vide', () => {
    const issues = validateCatalog(tamperBuilding('metalMine', { name: '   ' }));
    expect(codes(issues)).toContain('emptyName');
  });
});

describe('validation : assertValidCatalog', () => {
  it('ne lève rien sur le catalogue réel', () => {
    expect(() => assertValidCatalog(catalog)).not.toThrow();
  });

  it('lève une erreur qui liste tous les problèmes', () => {
    const broken = tamperBuilding('metalMine', {
      cost: { metal: -1, crystal: 15, deuterium: 0 },
      prerequisites: [{ kind: 'building', id: 'nowhere' as unknown as BuildingId, level: 1 }],
    });
    expect(validateCatalog(broken)).toHaveLength(2);
    let message = '';
    try {
      assertValidCatalog(broken);
    } catch (error: unknown) {
      expect(error).toBeInstanceOf(Error);
      message = error instanceof Error ? error.message : '';
    }
    expect(message).toContain('2 problème(s)');
    expect(message).toContain('[invalidCost]');
    expect(message).toContain('[unknownRequirement]');
  });
});
