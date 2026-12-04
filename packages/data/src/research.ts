import type { ResearchId } from './ids.ts';
import type { ResearchDef } from './types.ts';

/**
 * Les 16 technologies.
 *
 * Source : `docs/DATA-ITEMS.md` §3 (coûts, facteurs, niveau de labo) et
 * `docs/MECANIQUES-OGAME.md` §4 (prérequis).
 *
 * Cas particuliers :
 * - `astrophysics` : facteur 3/2 et coûts arrondis au multiple de 100.
 * - `gravitonTechnology` : coût 0/0/0 assumé (aucune ressource), mais il exige
 *   100 000 énergie nette. Cette exigence n'est pas un `Requirement` du
 *   modèle (elle ne dépend pas d'un id) : elle est documentée dans `effect` et
 *   devra être vérifiée par le moteur au moment de lancer la recherche.
 */
export const research = {
  energyTechnology: {
    id: 'energyTechnology',
    name: 'Technologie Énergie',
    cost: { metal: 0, crystal: 800, deuterium: 400 },
    factor: [2, 1],
    laboratory: 1,
    prerequisites: [],
    effect: 'Bonus de production du réacteur à fusion',
  },
  laserTechnology: {
    id: 'laserTechnology',
    name: 'Technologie Laser',
    cost: { metal: 200, crystal: 100, deuterium: 0 },
    factor: [2, 1],
    laboratory: 1,
    prerequisites: [{ kind: 'research', id: 'energyTechnology', level: 2 }],
    effect: 'Déblocages (défenses laser, croiseur de bataille)',
  },
  ionTechnology: {
    id: 'ionTechnology',
    name: 'Technologie Ion',
    cost: { metal: 1_000, crystal: 300, deuterium: 100 },
    factor: [2, 1],
    laboratory: 4,
    prerequisites: [
      { kind: 'research', id: 'laserTechnology', level: 5 },
      { kind: 'research', id: 'energyTechnology', level: 4 },
    ],
    effect: 'Déconstruction −4 % par niveau',
  },
  hyperspaceTechnology: {
    id: 'hyperspaceTechnology',
    name: 'Technologie Hyperespace',
    cost: { metal: 0, crystal: 4_000, deuterium: 2_000 },
    factor: [2, 1],
    laboratory: 7,
    prerequisites: [
      { kind: 'research', id: 'energyTechnology', level: 5 },
      { kind: 'research', id: 'shieldingTechnology', level: 5 },
    ],
    effect: '+5 % de capacité de soute par niveau (selon version)',
  },
  plasmaTechnology: {
    id: 'plasmaTechnology',
    name: 'Technologie Plasma',
    cost: { metal: 2_000, crystal: 4_000, deuterium: 1_000 },
    factor: [2, 1],
    laboratory: 4,
    prerequisites: [
      { kind: 'research', id: 'energyTechnology', level: 8 },
      { kind: 'research', id: 'laserTechnology', level: 10 },
      { kind: 'research', id: 'ionTechnology', level: 5 },
    ],
    effect: '+1 % métal, +0,66 % cristal, +0,33 % deutérium par niveau',
  },
  combustionDrive: {
    id: 'combustionDrive',
    name: 'Moteur à combustion',
    cost: { metal: 400, crystal: 0, deuterium: 600 },
    factor: [2, 1],
    laboratory: 1,
    prerequisites: [{ kind: 'research', id: 'energyTechnology', level: 1 }],
    effect: '+10 % de vitesse des vaisseaux à moteur combustion par niveau',
  },
  impulseDrive: {
    id: 'impulseDrive',
    name: 'Moteur à impulsion',
    cost: { metal: 2_000, crystal: 4_000, deuterium: 600 },
    factor: [2, 1],
    laboratory: 2,
    prerequisites: [{ kind: 'research', id: 'energyTechnology', level: 1 }],
    effect: '+20 % de vitesse des vaisseaux à moteur impulsion par niveau',
  },
  hyperspaceDrive: {
    id: 'hyperspaceDrive',
    name: 'Moteur hyperespace',
    cost: { metal: 10_000, crystal: 20_000, deuterium: 6_000 },
    factor: [2, 1],
    laboratory: 7,
    prerequisites: [{ kind: 'research', id: 'hyperspaceTechnology', level: 3 }],
    effect: '+30 % de vitesse des vaisseaux à moteur hyperespace par niveau',
  },
  espionageTechnology: {
    id: 'espionageTechnology',
    name: "Technologie d'espionnage",
    cost: { metal: 200, crystal: 1_000, deuterium: 200 },
    factor: [2, 1],
    laboratory: 3,
    prerequisites: [],
    effect: "Rapports d'espionnage plus précis",
  },
  computerTechnology: {
    id: 'computerTechnology',
    name: 'Technologie Ordinateur',
    cost: { metal: 0, crystal: 400, deuterium: 600 },
    factor: [2, 1],
    laboratory: 1,
    prerequisites: [],
    effect: '+1 slot de flotte par niveau',
  },
  astrophysics: {
    id: 'astrophysics',
    name: 'Astrophysique',
    cost: { metal: 4_000, crystal: 8_000, deuterium: 4_000 },
    factor: [3, 2],
    laboratory: 3,
    prerequisites: [
      { kind: 'research', id: 'espionageTechnology', level: 4 },
      { kind: 'research', id: 'impulseDrive', level: 3 },
    ],
    roundCostTo: 100,
    effect: 'Colonies et expéditions',
  },
  intergalacticResearchNetwork: {
    id: 'intergalacticResearchNetwork',
    name: 'Réseau de recherche intergalactique',
    cost: { metal: 240_000, crystal: 400_000, deuterium: 160_000 },
    factor: [2, 1],
    laboratory: 10,
    prerequisites: [
      { kind: 'research', id: 'computerTechnology', level: 8 },
      { kind: 'research', id: 'hyperspaceTechnology', level: 8 },
    ],
    effect: 'Relie les laboratoires des colonies',
  },
  gravitonTechnology: {
    id: 'gravitonTechnology',
    name: 'Technologie Graviton',
    // Coût 0/0/0 assumé : la technologie se paie en énergie (100 000 nette requise).
    cost: { metal: 0, crystal: 0, deuterium: 0 },
    factor: [3, 1],
    laboratory: 12,
    prerequisites: [],
    effect: '100 000 énergie nette requise ; débloque l’Étoile de la mort',
  },
  weaponsTechnology: {
    id: 'weaponsTechnology',
    name: 'Technologie Armes',
    cost: { metal: 800, crystal: 200, deuterium: 0 },
    factor: [2, 1],
    laboratory: 4,
    prerequisites: [],
    effect: '+10 % d’attaque par niveau',
  },
  shieldingTechnology: {
    id: 'shieldingTechnology',
    name: 'Technologie Bouclier',
    cost: { metal: 200, crystal: 600, deuterium: 0 },
    factor: [2, 1],
    laboratory: 6,
    prerequisites: [{ kind: 'research', id: 'energyTechnology', level: 3 }],
    effect: '+10 % de bouclier par niveau',
  },
  armourTechnology: {
    id: 'armourTechnology',
    name: 'Technologie Blindage',
    cost: { metal: 1_000, crystal: 0, deuterium: 0 },
    factor: [2, 1],
    laboratory: 2,
    prerequisites: [],
    effect: '+10 % de coque par niveau',
  },
  aiInference: {
    id: 'aiInference',
    name: 'Inférence IA',
    cost: { metal: 0, crystal: 1_000, deuterium: 600 },
    factor: [5, 2],
    laboratory: 2,
    prerequisites: [
      { kind: 'building', id: 'researchLab', level: 2 },
      { kind: 'research', id: 'computerTechnology', level: 2 },
    ],
    effect:
      'Débloque le Large Language Model, +250 Tokens de fenêtre de contexte et +1 slot de pré-commande (niv. 1, 4, 7)',
  },
  orbitalBallistics: {
    id: 'orbitalBallistics',
    name: 'Balistique Orbitale',
    cost: { metal: 400_000, crystal: 300_000, deuterium: 200_000 },
    factor: [2, 1],
    laboratory: 10,
    prerequisites: [
      { kind: 'research', id: 'weaponsTechnology', level: 10 },
      { kind: 'research', id: 'computerTechnology', level: 8 },
      { kind: 'research', id: 'espionageTechnology', level: 8 },
    ],
    effect: 'Guidage orbital : verrou de la Sentinelle Orbitale Cinétique (niv. 5).',
  },
  hypervelocityKinetics: {
    id: 'hypervelocityKinetics',
    name: 'Propulsion Cinétique Hypervéloce',
    cost: { metal: 1_000_000, crystal: 1_200_000, deuterium: 800_000 },
    factor: [2, 1],
    laboratory: 12,
    prerequisites: [
      { kind: 'research', id: 'orbitalBallistics', level: 4 },
      { kind: 'research', id: 'plasmaTechnology', level: 7 },
      { kind: 'research', id: 'hyperspaceTechnology', level: 6 },
      { kind: 'research', id: 'energyTechnology', level: 10 },
    ],
    effect:
      'Verrou technologique ultime : débloque la Sentinelle Orbitale Cinétique au niveau 3.',
  },
  artificialDiplomacy: {
    id: 'artificialDiplomacy',
    name: 'Diplomatie artificielle',
    cost: { metal: 4_000_000, crystal: 4_000_000, deuterium: 2_000_000 },
    factor: [2, 1],
    laboratory: 10,
    prerequisites: [
      { kind: 'research', id: 'aiInference', level: 4 },
      { kind: 'building', id: 'llmCore', level: 3 },
    ],
    effect:
      'Débloque le Comptoir diplomatique (après 10 jours d’empire). Temps de recherche fixe : 48 h.',
  },
} satisfies Record<ResearchId, ResearchDef>;

export type ResearchCatalog = typeof research;
