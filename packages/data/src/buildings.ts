import type { BuildingId } from './ids.ts';
import type { BuildingDef } from './types.ts';

/**
 * Les 17 bâtiments planétaires et lunaires.
 *
 * Source : `docs/DATA-ITEMS.md` §2 (coûts, facteurs) et
 * `docs/MECANIQUES-OGAME.md` §3 (prérequis). `DATA-ITEMS.md` fait foi pour les
 * coûts (D14) ; les prérequis viennent du dossier mécanique.
 *
 * `fields` vaut 1 pour tous : chaque niveau occupe un champ. Le Terraformer
 * ajoute 5 champs mais en occupe 1 (l'effet est décrit dans `effect`) ; la Base
 * lunaire ajoute 3 champs et en occupe 1.
 */
export const buildings = {
  metalMine: {
    id: 'metalMine',
    name: 'Mine de métal',
    cost: { metal: 60, crystal: 15, deuterium: 0 },
    factor: [3, 2],
    prerequisites: [],
    fields: 1,
    production: { resource: 'metal', base: 45, tempFactor: false },
    energyUse: { base: 10, tempFactor: false },
    effect: '+45·L·1,1^L métal/h',
  },
  crystalMine: {
    id: 'crystalMine',
    name: 'Mine de cristal',
    cost: { metal: 48, crystal: 24, deuterium: 0 },
    factor: [31, 20],
    prerequisites: [],
    fields: 1,
    production: { resource: 'crystal', base: 30, tempFactor: false },
    energyUse: { base: 10, tempFactor: false },
    effect: '+30·L·1,1^L cristal/h',
  },
  deuteriumSynthesizer: {
    id: 'deuteriumSynthesizer',
    name: 'Synthétiseur de deutérium',
    cost: { metal: 225, crystal: 75, deuterium: 0 },
    factor: [3, 2],
    prerequisites: [],
    fields: 1,
    production: { resource: 'deuterium', base: 15, tempFactor: true },
    // La consommation d'énergie ne dépend pas de la température (MECANIQUES §2.3).
    // Base abaissée de 20 à 15 E pour que le synthé ne crée pas un déficit
    // structurel dès les premiers niveaux.
    energyUse: { base: 15, tempFactor: false },
    effect: '+15·L·1,1^L·(1,44−0,004·Tmax) deut/h',
  },
  solarPlant: {
    id: 'solarPlant',
    name: 'Centrale solaire',
    cost: { metal: 75, crystal: 30, deuterium: 0 },
    factor: [3, 2],
    prerequisites: [],
    fields: 1,
    energyProduction: { kind: 'solar', base: 20 },
    effect: '+20·L·1,1^L énergie',
  },
  fusionReactor: {
    id: 'fusionReactor',
    name: 'Réacteur à fusion',
    cost: { metal: 900, crystal: 360, deuterium: 180 },
    factor: [9, 5],
    prerequisites: [
      { kind: 'building', id: 'deuteriumSynthesizer', level: 5 },
      { kind: 'research', id: 'energyTechnology', level: 3 },
    ],
    fields: 1,
    // La production dépend du niveau de la technologie Énergie.
    energyProduction: { kind: 'fusion', base: 30 },
    deuteriumUse: { base: 10, tempFactor: false },
    effect: '+30·L·(1,05+0,01·Énergie)^L énergie, consomme 10·L·1,1^L deut/h',
  },
  metalStorage: {
    id: 'metalStorage',
    name: 'Stockage de métal',
    cost: { metal: 1000, crystal: 0, deuterium: 0 },
    factor: [2, 1],
    prerequisites: [],
    fields: 1,
    storage: true,
    effect: 'Capacité de stockage du métal',
  },
  crystalStorage: {
    id: 'crystalStorage',
    name: 'Stockage de cristal',
    cost: { metal: 1000, crystal: 500, deuterium: 0 },
    factor: [2, 1],
    prerequisites: [],
    fields: 1,
    storage: true,
    effect: 'Capacité de stockage du cristal',
  },
  deuteriumTank: {
    id: 'deuteriumTank',
    name: 'Tank de deutérium',
    cost: { metal: 1000, crystal: 1000, deuterium: 0 },
    factor: [2, 1],
    prerequisites: [],
    fields: 1,
    storage: true,
    effect: 'Capacité de stockage du deutérium',
  },
  roboticsFactory: {
    id: 'roboticsFactory',
    name: 'Usine robotique',
    cost: { metal: 400, crystal: 120, deuterium: 200 },
    factor: [2, 1],
    prerequisites: [],
    fields: 1,
    effect: 'Temps de construction des bâtiments / (1+R)',
  },
  shipyard: {
    id: 'shipyard',
    name: 'Chantier spatial',
    cost: { metal: 400, crystal: 200, deuterium: 100 },
    factor: [2, 1],
    prerequisites: [{ kind: 'building', id: 'roboticsFactory', level: 2 }],
    fields: 1,
    effect: 'Temps de construction des vaisseaux et défenses / (1+S)',
  },
  researchLab: {
    id: 'researchLab',
    name: 'Laboratoire de recherche',
    cost: { metal: 200, crystal: 400, deuterium: 200 },
    factor: [2, 1],
    prerequisites: [],
    fields: 1,
    effect: 'Temps de recherche / (1+L)',
  },
  naniteFactory: {
    id: 'naniteFactory',
    name: 'Usine de nanites',
    cost: { metal: 1_000_000, crystal: 500_000, deuterium: 100_000 },
    factor: [2, 1],
    prerequisites: [
      { kind: 'building', id: 'roboticsFactory', level: 10 },
      { kind: 'research', id: 'computerTechnology', level: 10 },
    ],
    fields: 1,
    effect: 'Temps de construction et de chantier / 2^N',
  },
  terraformer: {
    id: 'terraformer',
    name: 'Terraformeur',
    cost: { metal: 0, crystal: 50_000, deuterium: 100 },
    factor: [2, 1],
    prerequisites: [
      { kind: 'building', id: 'naniteFactory', level: 1 },
      { kind: 'research', id: 'energyTechnology', level: 12 },
    ],
    fields: 1,
    effect: '+5 champs par niveau, en occupe 1',
  },
  missileSilo: {
    id: 'missileSilo',
    name: 'Silo à missiles',
    cost: { metal: 20_000, crystal: 20_000, deuterium: 1_000 },
    factor: [2, 1],
    prerequisites: [{ kind: 'building', id: 'shipyard', level: 1 }],
    fields: 1,
    effect: 'Stocke les missiles interplanétaires et anti-balistiques',
  },
  lunarBase: {
    id: 'lunarBase',
    name: 'Base lunaire',
    cost: { metal: 20_000, crystal: 40_000, deuterium: 20_000 },
    factor: [2, 1],
    prerequisites: [{ kind: 'moon' }],
    fields: 1,
    effect: '+3 champs par niveau, en occupe 1',
  },
  sensorPhalanx: {
    id: 'sensorPhalanx',
    name: 'Phalange de capteurs',
    cost: { metal: 20_000, crystal: 40_000, deuterium: 20_000 },
    factor: [2, 1],
    prerequisites: [{ kind: 'moon' }, { kind: 'building', id: 'lunarBase', level: 1 }],
    fields: 1,
    effect: 'Portée L²−1 systèmes',
  },
  jumpGate: {
    id: 'jumpGate',
    name: 'Porte spatiale',
    cost: { metal: 2_000_000, crystal: 4_000_000, deuterium: 2_000_000 },
    factor: [2, 1],
    prerequisites: [
      { kind: 'moon' },
      { kind: 'building', id: 'lunarBase', level: 1 },
      { kind: 'research', id: 'hyperspaceTechnology', level: 7 },
    ],
    fields: 1,
    effect: 'Saut instantané entre lunes, recharge 1 h',
  },
  llmCore: {
    id: 'llmCore',
    name: 'Large Language Model',
    cost: { metal: 1_200, crystal: 1_500, deuterium: 600 },
    factor: [3, 1],
    prerequisites: [{ kind: 'research', id: 'aiInference', level: 1 }],
    fields: 1,
    // Consommation d'énergie et production de Tokens hors barème générique :
    // voir llmEnergyPerHour / llmTokenRatePerHour (formulas.ts).
    effect: '+6·L·1,2^L Tokens/h, −35·L·1,5^L énergie',
  },
  diplomaticOutpost: {
    id: 'diplomaticOutpost',
    name: 'Comptoir diplomatique',
    cost: { metal: 8_000_000, crystal: 6_000_000, deuterium: 4_000_000 },
    factor: [2, 1],
    prerequisites: [{ kind: 'research', id: 'artificialDiplomacy', level: 1 }],
    fields: 1,
    effect:
      'Ouvre la Diplomatie. Niveau 1 suffit ; temps de construction fixe : 80 h.',
  },
} satisfies Record<BuildingId, BuildingDef>;

export type BuildingCatalog = typeof buildings;
