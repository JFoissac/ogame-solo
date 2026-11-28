import {
  BUILDING_IDS,
  DEFENSE_IDS,
  ITEM_IDS,
  RESEARCH_IDS,
  SHIP_IDS,
  isBuildingId,
  isResearchId,
} from './ids.ts';
import type { Catalog, Cost, Rational, Requirement } from './types.ts';
import type { UnitId } from './ids.ts';

/** Codes stables des problèmes de catalogue (utilisés par les tests et le CLI). */
export type CatalogIssueCode =
  | 'missingEntry'
  | 'idMismatch'
  | 'duplicateId'
  | 'emptyName'
  | 'invalidCost'
  | 'invalidFactor'
  | 'unknownRequirement'
  | 'invalidRequirementLevel'
  | 'invalidLaboratory'
  | 'invalidShipyard'
  | 'invalidFields'
  | 'unknownRapidFireTarget'
  | 'invalidRapidFireValue'
  | 'invalidDriveUpgrade'
  | 'invalidMaxStack'
  | 'invalidRelicValue'
  | 'prerequisiteCycle';

export interface CatalogIssue {
  readonly code: CatalogIssueCode;
  readonly entity: string;
  readonly message: string;
}

const isNonNegativeInteger = (value: number): boolean => Number.isInteger(value) && value >= 0;
const isPositiveInteger = (value: number): boolean => Number.isInteger(value) && value > 0;
const isNonEmptyName = (value: string): boolean =>
  typeof value === 'string' && value.trim().length > 0;

const push = (
  issues: CatalogIssue[],
  code: CatalogIssueCode,
  entity: string,
  message: string,
): void => {
  issues.push({ code, entity, message });
};

/**
 * Vérifie la cohérence d'un record : toutes les clés attendues existent, l'id
 * porté par la définition correspond à la clé et le nom n'est pas vide.
 */
function checkEntries<Id extends string, Def extends { readonly id: Id; readonly name: string }>(
  category: string,
  ids: readonly Id[],
  record: Readonly<Record<Id, Def>>,
  issues: CatalogIssue[],
): void {
  for (const id of ids) {
    const def: Def | undefined = record[id];
    if (def === undefined) {
      push(issues, 'missingEntry', id, `${category} : entrée absente pour l'id « ${id} »`);
      continue;
    }
    if (def.id !== id) {
      push(
        issues,
        'idMismatch',
        id,
        `${category} : la clé « ${id} » porte l'id « ${String(def.id)} »`,
      );
    }
    if (!isNonEmptyName(def.name)) {
      push(issues, 'emptyName', id, `${category} : nom vide`);
    }
  }
}

function checkCost(entity: string, cost: Cost, allowFree: boolean, issues: CatalogIssue[]): void {
  const values = [cost.metal, cost.crystal, cost.deuterium];
  if (!values.every(isNonNegativeInteger)) {
    push(
      issues,
      'invalidCost',
      entity,
      `coût non entier ou négatif : ${values.map((value) => String(value)).join('/')}`,
    );
    return;
  }
  if (!allowFree && values.every((value) => value === 0)) {
    push(issues, 'invalidCost', entity, 'coût 0/0/0 interdit (seul le Graviton est gratuit)');
  }
}

function checkFactor(entity: string, factor: Rational, issues: CatalogIssue[]): void {
  const numerator = factor[0];
  const denominator = factor[1];
  if (!isPositiveInteger(numerator) || !isPositiveInteger(denominator)) {
    push(
      issues,
      'invalidFactor',
      entity,
      `facteur invalide : [${String(numerator)}, ${String(denominator)}] (num > 0 et den > 0 attendus)`,
    );
  }
}

function checkRequirements(
  entity: string,
  requirements: readonly Requirement[],
  issues: CatalogIssue[],
): void {
  for (const requirement of requirements) {
    if (requirement.kind === 'moon') continue;
    if (requirement.kind === 'building') {
      if (!isBuildingId(requirement.id)) {
        push(
          issues,
          'unknownRequirement',
          entity,
          `prérequis bâtiment inconnu : « ${String(requirement.id)} »`,
        );
        continue;
      }
    } else if (requirement.kind === 'research') {
      if (!isResearchId(requirement.id)) {
        push(
          issues,
          'unknownRequirement',
          entity,
          `prérequis recherche inconnu : « ${String(requirement.id)} »`,
        );
        continue;
      }
    } else {
      push(issues, 'unknownRequirement', entity, 'type de prérequis inconnu');
      continue;
    }
    if (!isPositiveInteger(requirement.level)) {
      push(
        issues,
        'invalidRequirementLevel',
        entity,
        `niveau de prérequis invalide : ${String(requirement.level)} (>= 1 attendu)`,
      );
    }
  }
}

function checkRapidFire(
  entity: string,
  rapidFire: Partial<Record<UnitId, number>>,
  unitIds: ReadonlySet<string>,
  issues: CatalogIssue[],
): void {
  for (const [target, value] of Object.entries(rapidFire)) {
    if (!unitIds.has(target)) {
      push(
        issues,
        'unknownRapidFireTarget',
        entity,
        `cible de tir rapide inconnue : « ${target} »`,
      );
    }
    if (value === undefined || !Number.isInteger(value) || value <= 1) {
      push(
        issues,
        'invalidRapidFireValue',
        entity,
        `tir rapide vers « ${target} » invalide : ${String(value)} (> 1 attendu)`,
      );
    }
  }
}

const DRIVE_KINDS: readonly string[] = ['combustion', 'impulse', 'hyperspace'];

/**
 * Valide un catalogue complet et retourne la liste de tous les problèmes
 * trouvés. Aucune exception n'est levée : la liste est exhaustive.
 */
export function validateCatalog(catalog: Catalog): CatalogIssue[] {
  const issues: CatalogIssue[] = [];

  checkEntries('bâtiment', BUILDING_IDS, catalog.buildings, issues);
  checkEntries('recherche', RESEARCH_IDS, catalog.research, issues);
  checkEntries('vaisseau', SHIP_IDS, catalog.ships, issues);
  checkEntries('défense', DEFENSE_IDS, catalog.defenses, issues);
  checkEntries('objet', ITEM_IDS, catalog.items, issues);

  // Unicité globale : un id ne peut désigner qu'une seule entité.
  const seen = new Map<string, string>();
  const register = (category: string, id: string): void => {
    const previous = seen.get(id);
    if (previous !== undefined) {
      push(issues, 'duplicateId', id, `id présent dans « ${previous} » et « ${category} »`);
      return;
    }
    seen.set(id, category);
  };
  for (const id of BUILDING_IDS) register('building', catalog.buildings[id]?.id ?? id);
  for (const id of RESEARCH_IDS) register('research', catalog.research[id]?.id ?? id);
  for (const id of SHIP_IDS) register('ship', catalog.ships[id]?.id ?? id);
  for (const id of DEFENSE_IDS) register('defense', catalog.defenses[id]?.id ?? id);
  for (const id of ITEM_IDS) register('item', catalog.items[id]?.id ?? id);

  for (const id of BUILDING_IDS) {
    const def = catalog.buildings[id];
    if (def === undefined) continue;
    checkCost(id, def.cost, false, issues);
    checkFactor(id, def.factor, issues);
    checkRequirements(id, def.prerequisites, issues);
    if (!isNonNegativeInteger(def.fields)) {
      push(issues, 'invalidFields', id, `champs invalides : ${String(def.fields)}`);
    }
  }

  for (const id of RESEARCH_IDS) {
    const def = catalog.research[id];
    if (def === undefined) continue;
    // Le Graviton ne coûte aucune ressource : seule exception admise.
    checkCost(id, def.cost, id === 'gravitonTechnology', issues);
    checkFactor(id, def.factor, issues);
    checkRequirements(id, def.prerequisites, issues);
    if (!isNonNegativeInteger(def.laboratory)) {
      push(
        issues,
        'invalidLaboratory',
        id,
        `niveau de laboratoire invalide : ${String(def.laboratory)}`,
      );
    }
  }

  const unitIds: ReadonlySet<string> = new Set<string>([...SHIP_IDS, ...DEFENSE_IDS]);

  for (const id of SHIP_IDS) {
    const def = catalog.ships[id];
    if (def === undefined) continue;
    checkCost(id, def.cost, false, issues);
    checkRequirements(id, def.prerequisites, issues);
    checkRapidFire(id, def.rapidFire, unitIds, issues);
    if (!isNonNegativeInteger(def.shipyard)) {
      push(issues, 'invalidShipyard', id, `niveau de chantier invalide : ${String(def.shipyard)}`);
    }
    for (const upgrade of def.upgrades ?? []) {
      const reasons: string[] = [];
      if (!DRIVE_KINDS.includes(upgrade.drive))
        reasons.push(`moteur inconnu « ${String(upgrade.drive)} »`);
      if (!isPositiveInteger(upgrade.minLevel))
        reasons.push(`minLevel ${String(upgrade.minLevel)} < 1`);
      if (!isPositiveInteger(upgrade.speed)) reasons.push(`vitesse ${String(upgrade.speed)} <= 0`);
      if (upgrade.fuel !== undefined && !isNonNegativeInteger(upgrade.fuel)) {
        reasons.push(`carburant ${String(upgrade.fuel)} invalide`);
      }
      if (reasons.length > 0) {
        push(
          issues,
          'invalidDriveUpgrade',
          id,
          `variante de moteur invalide : ${reasons.join(', ')}`,
        );
      }
    }
  }

  for (const id of DEFENSE_IDS) {
    const def = catalog.defenses[id];
    if (def === undefined) continue;
    checkCost(id, def.cost, false, issues);
    checkRequirements(id, def.prerequisites, issues);
    checkRapidFire(id, def.rapidFire ?? {}, unitIds, issues);
    if (!isNonNegativeInteger(def.shipyard)) {
      push(issues, 'invalidShipyard', id, `niveau de chantier invalide : ${String(def.shipyard)}`);
    }
  }

  for (const id of ITEM_IDS) {
    const def = catalog.items[id];
    if (def === undefined) continue;
    if (!isPositiveInteger(def.maxStack)) {
      push(issues, 'invalidMaxStack', id, `taille de pile invalide : ${String(def.maxStack)}`);
    }
    if (def.relicValue !== null && !isNonNegativeInteger(def.relicValue)) {
      push(
        issues,
        'invalidRelicValue',
        id,
        `valeur de reliques invalide : ${String(def.relicValue)}`,
      );
    }
  }

  // Graphe de prérequis : bâtiments et recherches d'abord, puis unités
  // (vaisseaux et défenses), dont les arêtes pointent vers bâtiments/recherches.
  const graph = new Map<string, string[]>();
  const addNode = (id: string): void => {
    if (!graph.has(id)) graph.set(id, []);
  };
  for (const id of BUILDING_IDS) addNode(id);
  for (const id of RESEARCH_IDS) addNode(id);
  for (const id of SHIP_IDS) addNode(id);
  for (const id of DEFENSE_IDS) addNode(id);

  const addEdges = (id: string, requirements: readonly Requirement[]): void => {
    const edges = graph.get(id);
    if (edges === undefined) return;
    for (const requirement of requirements) {
      if (requirement.kind === 'moon') continue;
      const target: string = requirement.id;
      if (graph.has(target)) edges.push(target);
    }
  };

  for (const id of BUILDING_IDS) {
    const def = catalog.buildings[id];
    if (def !== undefined) addEdges(id, def.prerequisites);
  }
  for (const id of RESEARCH_IDS) {
    const def = catalog.research[id];
    if (def !== undefined) addEdges(id, def.prerequisites);
  }
  for (const id of SHIP_IDS) {
    const def = catalog.ships[id];
    if (def !== undefined) addEdges(id, def.prerequisites);
  }
  for (const id of DEFENSE_IDS) {
    const def = catalog.defenses[id];
    if (def !== undefined) addEdges(id, def.prerequisites);
  }

  detectCycles(graph, issues);

  return issues;
}

/**
 * Détection de cycles par DFS trois couleurs. Chaque cycle trouvé produit une
 * issue `prerequisiteCycle` avec le chemin complet, sans doublon.
 */
function detectCycles(graph: ReadonlyMap<string, readonly string[]>, issues: CatalogIssue[]): void {
  const state = new Map<string, 1 | 2>();
  const stack: string[] = [];
  const reported = new Set<string>();

  const visit = (node: string): void => {
    const status = state.get(node);
    if (status === 2) return;
    if (status === 1) {
      const start = stack.indexOf(node);
      const cycle = start >= 0 ? [...stack.slice(start), node] : [node];
      const key = [...new Set(cycle)].sort().join('|');
      if (!reported.has(key)) {
        reported.add(key);
        push(issues, 'prerequisiteCycle', node, `cycle de prérequis : ${cycle.join(' → ')}`);
      }
      return;
    }
    state.set(node, 1);
    stack.push(node);
    for (const target of graph.get(node) ?? []) visit(target);
    stack.pop();
    state.set(node, 2);
  };

  for (const node of graph.keys()) visit(node);
}

/**
 * Lève une erreur listant tous les problèmes si le catalogue est invalide.
 * Le message contient chaque issue sur sa propre ligne.
 */
export function assertValidCatalog(catalog: Catalog): void {
  const issues = validateCatalog(catalog);
  if (issues.length === 0) return;
  const details = issues
    .map((issue) => `- [${issue.code}] ${issue.entity} : ${issue.message}`)
    .join('\n');
  throw new Error(`Catalogue invalide (${issues.length} problème(s)) :\n${details}`);
}
