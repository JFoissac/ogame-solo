import { describe, expect, it } from 'vitest';
import { LocalGameSession } from '../src/session/localSession.ts';
import { MemorySaveStore } from '../src/session/save.ts';
import {
  buildTechGraph,
  goalProgress,
  layoutTechGraph,
  nodeKey,
  searchTechNodes,
  TIER_ROMANS,
  unlockingPlan,
} from '../src/techTree.ts';
import type { GameView } from '../src/session/types.ts';

const WALL = 1_700_000_000_000;

async function freshView(): Promise<GameView> {
  const session = new LocalGameSession({
    store: new MemorySaveStore(),
    now: () => WALL,
    autosave: false,
  });
  await session.newGame({ seed: 42, empireId: 0 });
  return session.getView();
}

function graphOf(view: GameView) {
  return buildTechGraph(view.world, view.playerEmpireId, view.selectedPlanetId);
}

describe('arbre technologique', () => {
  it('dérive exactement les 68 entités du catalogue, sans doublon', async () => {
    const view = await freshView();
    const graph = graphOf(view);
    expect(graph.nodes).toHaveLength(68);
    expect(new Set(graph.nodes.map((node) => node.key)).size).toBe(68);
    expect(graph.nodes.filter((node) => node.kind === 'building')).toHaveLength(19);
    expect(graph.nodes.filter((node) => node.kind === 'research')).toHaveLength(20);
    expect(graph.nodes.filter((node) => node.kind === 'ship')).toHaveLength(19);
    expect(graph.nodes.filter((node) => node.kind === 'defense')).toHaveLength(10);
    expect(graph.byKey.has(nodeKey('building', 'llmCore'))).toBe(true);
    expect(graph.byKey.has(nodeKey('research', 'aiInference'))).toBe(true);
    expect(graph.edges.length).toBeGreaterThan(60);
  });

  it('ne contient aucun cycle et garde les prérequis à gauche du déblocage', async () => {
    const view = await freshView();
    const graph = graphOf(view);
    for (const edge of graph.edges) {
      const from = graph.byKey.get(edge.from);
      const to = graph.byKey.get(edge.to);
      expect(from).toBeDefined();
      expect(to).toBeDefined();
      if (from === undefined || to === undefined) continue;
      expect(to.depth, `${edge.from} -> ${edge.to}`).toBeGreaterThan(from.depth);
      expect(from.tier, `${edge.from} -> ${edge.to}`).toBeLessThanOrEqual(to.tier);
    }
    for (const tier of TIER_ROMANS) expect(tier).toBeTruthy();
    expect(graph.tiers.map((tier) => tier.count).every((count) => count > 0)).toBe(true);
    expect(graph.tiers).toHaveLength(7);
    expect(graph.byKey.get(nodeKey('building', 'jumpGate'))?.tier).toBe(7);
    expect(graph.byKey.get(nodeKey('ship', 'deathstar'))?.tier).toBe(7);
    expect(graph.byKey.get(nodeKey('ship', 'reaper'))?.tier).toBe(7);
  });

  it('calcule les prérequis directs et transitifs manquants, dans l’ordre', async () => {
    const view = await freshView();
    const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
    const empire = view.world.empires[view.playerEmpireId];
    expect(planet).toBeDefined();
    expect(empire).toBeDefined();
    if (planet === undefined || empire === undefined) return;

    const graph = graphOf(view);
    const llmCore = graph.byKey.get(nodeKey('building', 'llmCore'));
    expect(llmCore?.state).toBe('locked');

    const plan = unlockingPlan(graph, nodeKey('building', 'llmCore'));
    const names = plan.map((step) => step.name);
    expect(names).toContain('Laboratoire de recherche');
    expect(names).toContain('Technologie Ordinateur');
    expect(names).toContain('Inférence IA');
    expect(names.indexOf('Technologie Ordinateur')).toBeLessThan(names.indexOf('Inférence IA'));

    // Laboratoire 2 et Ordinateur 2 : il ne reste que l'Inférence IA à chercher.
    planet.buildings.researchLab = 2;
    empire.research.computerTechnology = 2;
    const advanced = graphOf(view);
    const remaining = unlockingPlan(advanced, nodeKey('building', 'llmCore'));
    expect(remaining.map((step) => step.name)).toEqual(['Inférence IA']);
    expect(remaining[0]?.current).toBe(0);
    expect(remaining[0]?.required).toBe(1);

    empire.research.aiInference = 1;
    const unlocked = graphOf(view);
    expect(unlockingPlan(unlocked, nodeKey('building', 'llmCore'))).toEqual([]);
    expect(unlocked.byKey.get(nodeKey('building', 'llmCore'))?.state).toBe('available');
  });

  it('traite la Lune comme une porte, pas comme une entité du catalogue', async () => {
    const view = await freshView();
    const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
    expect(planet).toBeDefined();
    if (planet === undefined) return;

    const ground = graphOf(view);
    const lunarBase = ground.byKey.get(nodeKey('building', 'lunarBase'));
    expect(lunarBase?.state).toBe('locked');
    expect(lunarBase?.missing.map((requirement) => requirement.name)).toEqual(['Lune']);
    expect(lunarBase?.tier).toBe(1);

    planet.isMoon = true;
    planet.moonDiameter = 10_000;
    const moon = graphOf(view);
    expect(moon.byKey.get(nodeKey('building', 'lunarBase'))?.state).toBe('available');
    expect(moon.byKey.get(nodeKey('building', 'sensorPhalanx'))?.state).toBe('locked');
    expect(moon.byKey.get(nodeKey('building', 'sensorPhalanx'))?.tier).toBe(2);
  });

  it('dispose les 68 cartes en sept colonnes et normalise la recherche', async () => {
    const view = await freshView();
    const graph = graphOf(view);
    const layout = layoutTechGraph(graph);
    expect(layout.items).toHaveLength(68);
    expect(layout.columns).toHaveLength(7);
    expect(layout.width).toBeGreaterThan(1_000);
    expect(layout.height).toBeGreaterThan(500);
    const columns = new Set(layout.items.map((item) => item.x));
    expect(columns.size).toBe(7);

    expect(searchTechNodes(graph.nodes, 'etoile').map((node) => node.name)).toContain(
      'Étoile de la mort',
    );
    expect(searchTechNodes(graph.nodes, 'INFERENCE').map((node) => node.name)).toContain(
      'Inférence IA',
    );
    expect(searchTechNodes(graph.nodes, 'xyzzy')).toEqual([]);
  });

  it('calcule une progression stable vers un objectif épinglé', async () => {
    const view = await freshView();
    const planet = view.world.planets.find((item) => item.id === view.selectedPlanetId);
    const empire = view.world.empires[view.playerEmpireId];
    expect(planet).toBeDefined();
    expect(empire).toBeDefined();
    if (planet === undefined || empire === undefined) return;

    const initial = goalProgress(graphOf(view), nodeKey('building', 'llmCore'));
    expect(initial?.done).toBe(0);
    expect(initial?.total).toBe(3);
    expect(initial?.nextStep?.name).toBe('Laboratoire de recherche');
    expect(initial?.nextRoute).toBe('buildings');

    planet.buildings.researchLab = 2;
    empire.research.computerTechnology = 2;
    const partial = goalProgress(graphOf(view), nodeKey('building', 'llmCore'));
    expect(partial?.done).toBe(2);
    expect(partial?.total).toBe(3);
    expect(partial?.nextStep?.name).toBe('Inférence IA');
    expect(partial?.nextRoute).toBe('research');

    empire.research.aiInference = 1;
    const ready = goalProgress(graphOf(view), nodeKey('building', 'llmCore'));
    expect(ready?.done).toBe(3);
    expect(ready?.total).toBe(3);
    expect(ready?.nextStep).toBeNull();
    expect(ready?.nextRoute).toBe('buildings');

    const rootGoal = goalProgress(graphOf(view), nodeKey('building', 'metalMine'));
    expect(rootGoal?.total).toBe(1);
    expect(rootGoal?.done).toBe(1);
  });
});
