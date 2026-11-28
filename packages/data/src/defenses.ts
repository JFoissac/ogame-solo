import type { DefenseId } from './ids.ts';
import type { DefenseDef } from './types.ts';

/**
 * Les 8 défenses planétaires.
 *
 * Coûts et statistiques : `docs/DATA-ITEMS.md` §5.
 * Prérequis et niveau de chantier : `docs/MECANIQUES-OGAME.md` §6.
 *
 * Aucune défense n'a de tir rapide (la table §7.3 ne liste que des attaquants
 * vaisseaux) : `rapidFire` est vide pour toutes.
 */
export const defenses = {
  rocketLauncher: {
    id: 'rocketLauncher',
    name: 'Lance-missiles',
    role: 'Écran',
    cost: { metal: 2_000, crystal: 0, deuterium: 0 },
    structure: 2_000,
    shield: 20,
    attack: 80,
    shipyard: 1,
    prerequisites: [
      { kind: 'building', id: 'shipyard', level: 1 },
      { kind: 'building', id: 'roboticsFactory', level: 2 },
    ],
    rapidFire: {},
  },
  lightLaser: {
    id: 'lightLaser',
    name: 'Laser léger',
    role: 'Anti-chasseur',
    cost: { metal: 1_500, crystal: 500, deuterium: 0 },
    structure: 2_000,
    shield: 25,
    attack: 100,
    shipyard: 2,
    prerequisites: [
      { kind: 'building', id: 'shipyard', level: 2 },
      { kind: 'research', id: 'energyTechnology', level: 2 },
      { kind: 'research', id: 'laserTechnology', level: 3 },
    ],
    rapidFire: {},
  },
  heavyLaser: {
    id: 'heavyLaser',
    name: 'Laser lourd',
    role: 'Polyvalent',
    cost: { metal: 6_000, crystal: 2_000, deuterium: 0 },
    structure: 8_000,
    shield: 100,
    attack: 250,
    shipyard: 4,
    prerequisites: [
      { kind: 'building', id: 'shipyard', level: 4 },
      { kind: 'research', id: 'energyTechnology', level: 3 },
      { kind: 'research', id: 'laserTechnology', level: 6 },
    ],
    rapidFire: {},
  },
  ionCannon: {
    id: 'ionCannon',
    name: 'Canon ionique',
    role: 'Bouclier',
    cost: { metal: 5_000, crystal: 3_000, deuterium: 0 },
    structure: 8_000,
    shield: 500,
    attack: 150,
    shipyard: 4,
    prerequisites: [
      { kind: 'building', id: 'shipyard', level: 4 },
      { kind: 'research', id: 'energyTechnology', level: 4 },
      { kind: 'research', id: 'laserTechnology', level: 5 },
      { kind: 'research', id: 'ionTechnology', level: 4 },
    ],
    rapidFire: {},
  },
  gaussCannon: {
    id: 'gaussCannon',
    name: 'Canon Gauss',
    role: 'Anti-lourd',
    cost: { metal: 20_000, crystal: 15_000, deuterium: 2_000 },
    structure: 35_000,
    shield: 200,
    attack: 1_100,
    shipyard: 6,
    prerequisites: [
      { kind: 'building', id: 'shipyard', level: 6 },
      { kind: 'research', id: 'energyTechnology', level: 6 },
      { kind: 'research', id: 'weaponsTechnology', level: 3 },
      { kind: 'research', id: 'shieldingTechnology', level: 1 },
    ],
    rapidFire: {},
  },
  plasmaTurret: {
    id: 'plasmaTurret',
    name: 'Tourelle plasma',
    role: 'Anti-capitale',
    cost: { metal: 50_000, crystal: 50_000, deuterium: 30_000 },
    structure: 100_000,
    shield: 300,
    attack: 3_000,
    shipyard: 8,
    prerequisites: [
      { kind: 'building', id: 'shipyard', level: 8 },
      { kind: 'research', id: 'energyTechnology', level: 8 },
      { kind: 'research', id: 'laserTechnology', level: 10 },
      { kind: 'research', id: 'ionTechnology', level: 5 },
      { kind: 'research', id: 'plasmaTechnology', level: 7 },
    ],
    rapidFire: {},
  },
  smallShieldDome: {
    id: 'smallShieldDome',
    name: 'Petit dôme de protection',
    role: 'Absorbe',
    cost: { metal: 10_000, crystal: 10_000, deuterium: 0 },
    structure: 20_000,
    shield: 2_000,
    attack: 1,
    shipyard: 1,
    prerequisites: [
      { kind: 'building', id: 'shipyard', level: 1 },
      { kind: 'research', id: 'shieldingTechnology', level: 2 },
    ],
    rapidFire: {},
  },
  largeShieldDome: {
    id: 'largeShieldDome',
    name: 'Grand dôme de protection',
    role: 'Absorbe',
    cost: { metal: 50_000, crystal: 50_000, deuterium: 0 },
    structure: 100_000,
    shield: 10_000,
    attack: 1,
    shipyard: 6,
    prerequisites: [
      { kind: 'building', id: 'shipyard', level: 6 },
      { kind: 'research', id: 'shieldingTechnology', level: 6 },
    ],
    rapidFire: {},
  },
} satisfies Record<DefenseId, DefenseDef>;

export type DefenseCatalog = typeof defenses;
