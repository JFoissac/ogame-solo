import { catalog as defaultCatalog } from '@ogame/data';
import type {
  BuildingId,
  Catalog,
  DefenseId,
  Requirement,
  ResearchId,
  ShipId,
} from '@ogame/data';
import { laboratoryLevel } from '@ogame/sim';
import type { Planet, World } from '@ogame/sim';

/**
 * Graphe de l'arbre technologique, dérivé exclusivement du catalogue.
 *
 * Le module est pur : il reçoit le monde, la planète de contexte et le
 * catalogue, et ne lit ni React ni localStorage. Les 66 entités, leurs liens,
 * leurs niveaux requis et les paliers I–VII sont calculés à partir des
 * `prerequisites` réels, complétés par les seuils implicites du jeu
 * (laboratoire des recherches, chantier des vaisseaux et défenses).
 */

export type TechKind = 'building' | 'research' | 'ship' | 'defense';
export type TechStepKind = TechKind | 'moon';
export type TechState = 'owned' | 'available' | 'locked';
export type TechActionRoute = 'buildings' | 'research' | 'shipyard' | 'fleet';
export type RequirementSource = 'explicit' | 'implicit' | 'moon';

export const TIER_ROMANS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'] as const;
export const TIER_LABELS = [
  'Fondations',
  'Industrie',
  'Expansion',
  'Technologies',
  'Puissance',
  'Hégémonie',
  'Couronne',
] as const;

export const TECH_NODE_WIDTH = 196;
export const TECH_NODE_HEIGHT = 82;
export const TECH_COLUMN_GAP = 84;
export const TECH_ROW_GAP = 26;
export const TECH_PAD_X = 72;
export const TECH_TOP = 104;
export const TECH_BOARD_BOTTOM = 36;

const KIND_ORDER: Record<TechKind, number> = {
  building: 0,
  research: 1,
  ship: 2,
  defense: 3,
};

export const KIND_LABELS: Record<TechKind, string> = {
  building: 'Bâtiment',
  research: 'Recherche',
  ship: 'Vaisseau',
  defense: 'Défense',
};

export const KIND_BRANCHES: Record<TechKind, string> = {
  building: 'Structure',
  research: 'Savoir',
  ship: 'Flotte',
  defense: 'Tactique',
};

export interface TechRequirement {
  /** Clé du nœud prérequis, null pour la Lune qui n'est pas une entité. */
  nodeKey: string | null;
  kind: TechStepKind;
  id: string | null;
  name: string;
  level: number;
  current: number;
  met: boolean;
  source: RequirementSource;
  route: TechActionRoute;
  /** Unité affichée : « niveaux » pour les bâtiments/recherches. */
  unit: 'niveaux' | 'unité';
}

export interface TechNode {
  key: string;
  id: string;
  kind: TechKind;
  name: string;
  /** Rôle court des vaisseaux/défenses, effet des bâtiments/recherches. */
  description: string;
  tier: number;
  depth: number;
  /** Niveau acquis (bâtiment/recherche) ou quantité en stock (unité). */
  current: number;
  targetLevel: number;
  state: TechState;
  requirements: TechRequirement[];
  missing: TechRequirement[];
  cost: { metal: number; crystal: number; deuterium: number } | null;
}

export interface TechEdge {
  from: string;
  to: string;
  level: number;
  source: RequirementSource;
}

export interface TechGraph {
  nodes: TechNode[];
  edges: TechEdge[];
  byKey: ReadonlyMap<string, TechNode>;
  dependents: ReadonlyMap<string, TechEdge[]>;
  tiers: readonly { tier: number; roman: string; label: string; count: number }[];
}

export interface TechLayoutItem {
  key: string;
  tier: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TechLayout {
  width: number;
  height: number;
  items: readonly TechLayoutItem[];
  byKey: ReadonlyMap<string, TechLayoutItem>;
  columns: readonly { tier: number; roman: string; label: string; x: number; width: number }[];
}

export interface TechPlanStep {
  key: string;
  kind: TechStepKind;
  id: string | null;
  name: string;
  current: number;
  required: number;
  gap: number;
  route: TechActionRoute;
  unit: 'niveaux' | 'unité';
}

export function nodeKey(kind: TechKind, id: string): string {
  return `${kind}:${id}`;
}

type MutableRequirement = Omit<TechRequirement, 'met'> & { met?: boolean };

function explicitRequirement(
  req: Exclude<Requirement, { kind: 'moon' }>,
  planet: Planet,
  research: Record<string, number>,
  catalog: Catalog,
): MutableRequirement | null {
  if (req.kind === 'building') {
    const def = catalog.buildings[req.id];
    if (def === undefined) return null;
    return {
      nodeKey: nodeKey('building', req.id),
      kind: 'building',
      id: req.id,
      name: def.name,
      level: req.level,
      current: planet.buildings[req.id] ?? 0,
      source: 'explicit',
      route: 'buildings',
      unit: 'niveaux',
    };
  }
  if (req.kind === 'research') {
    const def = catalog.research[req.id];
    if (def === undefined) return null;
    const current = research[req.id] ?? 0;
    return {
      nodeKey: nodeKey('research', req.id),
      kind: 'research',
      id: req.id,
      name: def.name,
      level: req.level,
      current,
      source: 'explicit',
      route: 'research',
      unit: 'niveaux',
    };
  }
  return null;
}

function implicitRequirement(
  id: string,
  name: string,
  level: number,
  current: number,
  route: TechActionRoute,
  kind: TechKind,
): MutableRequirement {
  return {
    nodeKey: nodeKey(kind, id),
    kind,
    id,
    name,
    level,
    current,
    source: 'implicit',
    route,
    unit: 'niveaux',
  };
}

function moonRequirement(planet: Planet): MutableRequirement {
  return {
    nodeKey: null,
    kind: 'moon',
    id: null,
    name: 'Lune',
    level: 1,
    current: planet.isMoon ? 1 : 0,
    source: 'moon',
    route: 'fleet',
    unit: 'unité',
  };
}

function dedupeRequirements(requirements: MutableRequirement[]): MutableRequirement[] {
  const merged = new Map<string, MutableRequirement>();
  for (const requirement of requirements) {
    const key = requirement.nodeKey ?? `moon:${requirement.name}`;
    const previous = merged.get(key);
    if (previous === undefined || requirement.level > previous.level) {
      merged.set(key, requirement);
    }
  }
  return [...merged.values()];
}

function buildNode(
  kind: TechKind,
  id: string,
  name: string,
  description: string,
  cost: { metal: number; crystal: number; deuterium: number } | null,
  current: number,
  requirements: MutableRequirement[],
): TechNode {
  const withStatus = dedupeRequirements(requirements).map((requirement) => ({
    ...requirement,
    met: requirement.met ?? requirement.current >= requirement.level,
  }));
  const missing = withStatus.filter((requirement) => !requirement.met);
  const state: TechState =
    missing.length > 0 ? 'locked' : current > 0 ? 'owned' : 'available';
  return {
    key: nodeKey(kind, id),
    id,
    kind,
    name,
    description,
    tier: 1,
    depth: 1,
    current,
    targetLevel: kind === 'building' || kind === 'research' ? current + 1 : 1,
    state,
    requirements: withStatus,
    missing,
    cost,
  };
}

function depthOf(key: string, byKey: ReadonlyMap<string, TechNode>, memo: Map<string, number>, visiting: Set<string>): number {
  const cached = memo.get(key);
  if (cached !== undefined) return cached;
  if (visiting.has(key)) {
    throw new Error(`Arbre technologique cyclique autour de ${key}`);
  }
  const node = byKey.get(key);
  if (node === undefined) return 1;
  visiting.add(key);
  let depth = 1;
  for (const requirement of node.requirements) {
    if (requirement.nodeKey === null) continue;
    if (!byKey.has(requirement.nodeKey)) continue;
    depth = Math.max(depth, depthOf(requirement.nodeKey, byKey, memo, visiting) + 1);
  }
  visiting.delete(key);
  memo.set(key, depth);
  return depth;
}

function isEndgame(node: TechNode, dependents: ReadonlyMap<string, TechEdge[]>): boolean {
  if ((dependents.get(node.key) ?? []).length > 0) return false;
  if (node.kind === 'ship') {
    const shipyard = node.requirements.find(
      (requirement) => requirement.kind === 'building' && requirement.id === 'shipyard',
    );
    if (shipyard !== undefined && shipyard.level >= 10) return true;
  }
  if (node.kind === 'building' && node.id === 'jumpGate') return true;
  return false;
}

export function buildTechGraph(
  world: World,
  playerEmpireId: number,
  selectedPlanetId: number,
  catalog: Catalog = defaultCatalog,
): TechGraph {
  const empire = world.empires[playerEmpireId];
  const planet =
    world.planets.find((item) => item.id === selectedPlanetId) ??
    world.planets.find((item) => item.ownerId === playerEmpireId);
  if (empire === undefined || planet === undefined) {
    return {
      nodes: [],
      edges: [],
      byKey: new Map(),
      dependents: new Map(),
      tiers: TIER_ROMANS.map((roman, index) => ({
        tier: index + 1,
        roman,
        label: TIER_LABELS[index] ?? '',
        count: 0,
      })),
    };
  }

  const research = empire.research as Record<string, number>;
  const labLevels = world.planets
    .filter((item) => item.ownerId === playerEmpireId)
    .map((item) => item.buildings.researchLab);
  const bestLab = Math.max(0, ...labLevels);
  const nodes: TechNode[] = [];

  for (const id of Object.keys(catalog.buildings) as BuildingId[]) {
    const def = catalog.buildings[id];
    const requirements = def.prerequisites
      .map((requirement) =>
        requirement.kind === 'moon'
          ? moonRequirement(planet)
          : explicitRequirement(requirement, planet, research, catalog),
      )
      .filter((requirement): requirement is MutableRequirement => requirement !== null);
    nodes.push(
      buildNode(
        'building',
        id,
        def.name,
        def.effect,
        def.cost,
        planet.buildings[id] ?? 0,
        requirements,
      ),
    );
  }

  for (const id of Object.keys(catalog.research) as ResearchId[]) {
    const def = catalog.research[id];
    const requirements = def.prerequisites
      .map((requirement) =>
        requirement.kind === 'moon'
          ? moonRequirement(planet)
          : explicitRequirement(requirement, planet, research, catalog),
      )
      .filter((requirement): requirement is MutableRequirement => requirement !== null);
    const labCurrent = laboratoryLevel(world, playerEmpireId, def.laboratory);
    requirements.push({
      ...implicitRequirement(
        'researchLab',
        catalog.buildings.researchLab.name,
        def.laboratory,
        bestLab,
        'buildings',
        'building',
      ),
      met: labCurrent >= def.laboratory,
    });
    nodes.push(
      buildNode(
        'research',
        id,
        def.name,
        def.effect,
        def.cost,
        research[id] ?? 0,
        requirements,
      ),
    );
  }

  for (const id of Object.keys(catalog.ships) as ShipId[]) {
    const def = catalog.ships[id];
    const requirements = def.prerequisites
      .map((requirement) =>
        requirement.kind === 'moon'
          ? moonRequirement(planet)
          : explicitRequirement(requirement, planet, research, catalog),
      )
      .filter((requirement): requirement is MutableRequirement => requirement !== null);
    requirements.push(
      implicitRequirement(
        'shipyard',
        catalog.buildings.shipyard.name,
        def.shipyard,
        planet.buildings.shipyard,
        'buildings',
        'building',
      ),
    );
    nodes.push(
      buildNode('ship', id, def.name, def.role, def.cost, planet.ships[id] ?? 0, requirements),
    );
  }

  for (const id of Object.keys(catalog.defenses) as DefenseId[]) {
    const def = catalog.defenses[id];
    const requirements = def.prerequisites
      .map((requirement) =>
        requirement.kind === 'moon'
          ? moonRequirement(planet)
          : explicitRequirement(requirement, planet, research, catalog),
      )
      .filter((requirement): requirement is MutableRequirement => requirement !== null);
    requirements.push(
      implicitRequirement(
        'shipyard',
        catalog.buildings.shipyard.name,
        def.shipyard,
        planet.buildings.shipyard,
        'buildings',
        'building',
      ),
    );
    nodes.push(
      buildNode('defense', id, def.name, def.role, def.cost, planet.defenses[id] ?? 0, requirements),
    );
  }

  const byKey = new Map(nodes.map((node) => [node.key, node]));
  const edgeMap = new Map<string, TechEdge>();
  for (const node of nodes) {
    for (const requirement of node.requirements) {
      if (requirement.nodeKey === null || !byKey.has(requirement.nodeKey)) continue;
      const key = `${requirement.nodeKey}|${node.key}`;
      const previous = edgeMap.get(key);
      if (previous === undefined || requirement.level > previous.level) {
        edgeMap.set(key, {
          from: requirement.nodeKey,
          to: node.key,
          level: requirement.level,
          source: requirement.source,
        });
      }
    }
  }
  const edges: TechEdge[] = [...edgeMap.values()];

  const dependents = new Map<string, TechEdge[]>();
  for (const edge of edges) {
    const list = dependents.get(edge.from);
    if (list === undefined) dependents.set(edge.from, [edge]);
    else list.push(edge);
  }

  const memo = new Map<string, number>();
  for (const node of nodes) {
    node.depth = depthOf(node.key, byKey, memo, new Set());
  }

  const promoted = new Set<string>();
  for (const node of nodes) {
    if (isEndgame(node, dependents)) promoted.add(node.key);
  }
  for (const node of nodes) {
    node.tier = promoted.has(node.key) ? 7 : Math.min(6, node.depth);
  }

  // Invariant de lecture gauche → droite : un prérequis ne doit jamais être
  // placé après son déblocage. Une promotion tardive qui casserait l'ordre est
  // annulée silencieusement (aucun cas actuel, garde-fou pour le catalogue).
  for (const edge of edges) {
    const from = byKey.get(edge.from);
    const to = byKey.get(edge.to);
    if (from !== undefined && to !== undefined && from.tier > to.tier) {
      to.tier = Math.min(6, from.tier);
      promoted.delete(to.key);
    }
  }

  const tiers = TIER_ROMANS.map((roman, index) => ({
    tier: index + 1,
    roman,
    label: TIER_LABELS[index] ?? '',
    count: nodes.filter((node) => node.tier === index + 1).length,
  }));

  return { nodes, edges, byKey, dependents, tiers };
}

export function layoutTechGraph(graph: TechGraph): TechLayout {
  const columns = TIER_ROMANS.map((roman, index) => ({
    tier: index + 1,
    roman,
    label: TIER_LABELS[index] ?? '',
    x: TECH_PAD_X + index * (TECH_NODE_WIDTH + TECH_COLUMN_GAP),
    width: TECH_NODE_WIDTH,
  }));
  const ordered = [...graph.nodes].sort((left, right) => {
    if (left.tier !== right.tier) return left.tier - right.tier;
    if (left.kind !== right.kind) return KIND_ORDER[left.kind] - KIND_ORDER[right.kind];
    return left.name.localeCompare(right.name, 'fr');
  });
  const rowByTier = new Map<number, number>();
  const items: TechLayoutItem[] = ordered.map((node) => {
    const row = rowByTier.get(node.tier) ?? 0;
    rowByTier.set(node.tier, row + 1);
    return {
      key: node.key,
      tier: node.tier,
      x: TECH_PAD_X + (node.tier - 1) * (TECH_NODE_WIDTH + TECH_COLUMN_GAP),
      y: TECH_TOP + row * (TECH_NODE_HEIGHT + TECH_ROW_GAP),
      width: TECH_NODE_WIDTH,
      height: TECH_NODE_HEIGHT,
    };
  });
  const rows = Math.max(1, ...rowByTier.values());
  return {
    width: TECH_PAD_X * 2 + 7 * TECH_NODE_WIDTH + 6 * TECH_COLUMN_GAP,
    height: TECH_TOP + rows * (TECH_NODE_HEIGHT + TECH_ROW_GAP) + TECH_BOARD_BOTTOM,
    items,
    byKey: new Map(items.map((item) => [item.key, item])),
    columns,
  };
}

export function ancestorsOf(graph: TechGraph, key: string): ReadonlySet<string> {
  const found = new Set<string>([key]);
  const pending = [key];
  while (pending.length > 0) {
    const current = pending.pop();
    if (current === undefined) continue;
    const node = graph.byKey.get(current);
    if (node === undefined) continue;
    for (const requirement of node.requirements) {
      if (requirement.nodeKey === null || found.has(requirement.nodeKey)) continue;
      found.add(requirement.nodeKey);
      pending.push(requirement.nodeKey);
    }
  }
  return found;
}

export function descendantsOf(graph: TechGraph, key: string): ReadonlySet<string> {
  const found = new Set<string>([key]);
  const pending = [key];
  while (pending.length > 0) {
    const current = pending.pop();
    if (current === undefined) continue;
    for (const edge of graph.dependents.get(current) ?? []) {
      if (found.has(edge.to)) continue;
      found.add(edge.to);
      pending.push(edge.to);
    }
  }
  return found;
}

/**
 * Plan de déblocage : prérequis directs et transitifs encore manquants, avec
 * le niveau maximum exigé par un chemin, dans l'ordre où les construire.
 */
export function unlockingPlan(graph: TechGraph, key: string): TechPlanStep[] {
  const target = graph.byKey.get(key);
  if (target === undefined) return [];
  const missing = new Map<
    string,
    { kind: TechStepKind; id: string | null; name: string; current: number; required: number; route: TechActionRoute; unit: 'niveaux' | 'unité' }
  >();

  const visit = (nodeKeyValue: string, seen: Set<string>): void => {
    if (seen.has(nodeKeyValue)) return;
    seen.add(nodeKeyValue);
    const node = graph.byKey.get(nodeKeyValue);
    if (node === undefined) return;
    for (const requirement of node.requirements) {
      if (requirement.nodeKey === null) {
        if (!requirement.met) {
          missing.set('moon:lune', {
            kind: 'moon',
            id: null,
            name: requirement.name,
            current: requirement.current,
            required: requirement.level,
            route: requirement.route,
            unit: requirement.unit,
          });
        }
        continue;
      }
      if (requirement.met) continue;
      const previous = missing.get(requirement.nodeKey);
      if (previous === undefined || requirement.level > previous.required) {
        missing.set(requirement.nodeKey, {
          kind: requirement.kind,
          id: requirement.id,
          name: requirement.name,
          current: requirement.current,
          required: requirement.level,
          route: requirement.route,
          unit: requirement.unit,
        });
      }
      visit(requirement.nodeKey, seen);
    }
  };

  visit(key, new Set());

  const steps: TechPlanStep[] = [...missing.entries()].map(([stepKey, step]) => ({
    key: stepKey,
    ...step,
    gap: Math.max(0, step.required - step.current),
  }));

  const depthOfStep = (step: TechPlanStep): number =>
    step.key === 'moon:lune' ? 99 : (graph.byKey.get(step.key)?.depth ?? 99);
  const tierOf = (step: TechPlanStep): number =>
    step.key === 'moon:lune' ? 99 : (graph.byKey.get(step.key)?.tier ?? 99);
  const kindOf = (step: TechPlanStep): number =>
    step.kind === 'moon' ? 4 : KIND_ORDER[step.kind];
  steps.sort((left, right) => {
    if (depthOfStep(left) !== depthOfStep(right)) return depthOfStep(left) - depthOfStep(right);
    if (tierOf(left) !== tierOf(right)) return tierOf(left) - tierOf(right);
    if (kindOf(left) !== kindOf(right)) return kindOf(left) - kindOf(right);
    return left.name.localeCompare(right.name, 'fr');
  });
  return steps;
}

export interface TechGoalProgress {
  node: TechNode;
  done: number;
  total: number;
  nextStep: TechPlanStep | null;
  nextRoute: TechActionRoute;
}

/**
 * Progression vers un objectif épinglé : compte l'ensemble des prérequis
 * directs et transitifs (acquis et manquants) pour garder un total stable.
 */
export function goalProgress(graph: TechGraph, key: string): TechGoalProgress | null {
  const target = graph.byKey.get(key);
  if (target === undefined) return null;

  const collected = new Map<string, { required: number; met: boolean }>();
  const seen = new Set<string>();

  const collect = (currentKey: string): void => {
    if (seen.has(currentKey)) return;
    seen.add(currentKey);
    const current = graph.byKey.get(currentKey);
    if (current === undefined) return;
    for (const requirement of current.requirements) {
      const reqKey = requirement.nodeKey ?? 'moon:lune';
      const previous = collected.get(reqKey);
      if (previous === undefined || requirement.level > previous.required) {
        collected.set(reqKey, { required: requirement.level, met: requirement.met });
      }
      if (requirement.nodeKey !== null) collect(requirement.nodeKey);
    }
  };

  collect(key);

  const plan = unlockingPlan(graph, key);
  let done: number;
  let total: number;
  if (collected.size === 0) {
    total = 1;
    done = target.current > 0 ? 1 : 0;
  } else {
    total = collected.size;
    done = [...collected.values()].filter((entry) => entry.met).length;
  }

  const nextStep = plan[0] ?? null;
  const targetRoute: TechActionRoute =
    target.kind === 'building'
      ? 'buildings'
      : target.kind === 'research'
        ? 'research'
        : 'shipyard';

  return {
    node: target,
    done,
    total,
    nextStep,
    nextRoute: nextStep?.route ?? targetRoute,
  };
}

/** Normalisation pour la recherche : insensible aux accents et à la casse. */
export function normalizeSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();
}

export function searchTechNodes(nodes: readonly TechNode[], query: string): TechNode[] {
  const needle = normalizeSearch(query);
  if (needle.length === 0) return [];
  return nodes
    .filter((node) => normalizeSearch(`${node.name} ${node.id}`).includes(needle))
    .slice(0, 8);
}
