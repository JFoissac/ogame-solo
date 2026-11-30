import { describe, expect, it } from 'vitest';
import { catalog } from '@ogame/data';
import { buildStrategyOptions, directiveGoalAllowed, LLM_DIRECTIVE_HOLD_MS } from '../src/ai/llm.ts';
import { runStrategy } from '../src/ai/index.ts';
import { Simulation } from '../src/engine.ts';
import { createWorld, DEFAULT_CONFIG } from '../src/state.ts';
import type { LlmDirective, World } from '../src/types.ts';

const DAY = 86_400_000;

function worldWithLlm(): World {
  const world = createWorld({ ...DEFAULT_CONFIG, seed: 42, humanEmpireId: 0 }, catalog);
  world.ai.llm = true;
  return world;
}

function directive(goal: LlmDirective['goal'], expiresAt: number): LlmDirective {
  return {
    key: `test:${goal}`,
    optionId: goal,
    goal,
    at: 0,
    expiresAt,
    source: 'llm',
  };
}

describe('options stratégiques chiffrées', () => {
  it('propose 4 à 6 options réelles, sans action libre ni prix inventé', () => {
    const world = worldWithLlm();
    const empire = world.empires[1];
    if (empire === undefined) throw new Error('empire absent');
    const options = buildStrategyOptions(world, catalog, empire);
    expect(options.length).toBeGreaterThanOrEqual(4);
    expect(options.length).toBeLessThanOrEqual(6);
    const ids = new Set(options.map((option) => option.id));
    expect(ids).toEqual(new Set(['economy', 'military', 'expand', 'energy', 'fields']));
    for (const option of options) {
      expect(Number.isInteger(option.costMilli)).toBe(true);
      expect(option.costMilli).toBeGreaterThanOrEqual(0);
      expect(option.label.length).toBeGreaterThan(0);
      expect(option.summary.length).toBeGreaterThan(0);
      expect(['low', 'medium', 'high']).toContain(option.risk);
    }
  });

  it('ignore une option qui n’est pas réalisable au moment de l’appliquer', () => {
    const world = worldWithLlm();
    const empire = world.empires[1];
    if (empire === undefined) throw new Error('empire absent');
    expect(directiveGoalAllowed(world, catalog, empire, 'expand')).toBe(false);
    empire.llmDirective = directive('expand', world.nowMs + LLM_DIRECTIVE_HOLD_MS);
    runStrategy(world, catalog, empire);
    expect(empire.plan?.goal).not.toBe('expand');
  });
});

describe('consommation déterministe des directives', () => {
  it('applique une directive valide puis l’ignore après expiration', () => {
    const world = worldWithLlm();
    const empire = world.empires[1];
    if (empire === undefined) throw new Error('empire absent');
    empire.llmDirective = directive('military', world.nowMs + LLM_DIRECTIVE_HOLD_MS);
    runStrategy(world, catalog, empire);
    expect(empire.plan?.goal).toBe('military');
    expect(empire.plan?.since).toBe(world.nowMs);

    world.nowMs += LLM_DIRECTIVE_HOLD_MS + 1;
    empire.plan = null;
    runStrategy(world, catalog, empire);
    const plan = empire.plan as { goal: string } | null;
    expect(plan?.goal).not.toBe('military');
    expect(plan?.goal).toBe('economy');
  });

  it('reste inerte quand world.ai.llm est absent, comme avant le Sprint 9', () => {
    const world = createWorld({ ...DEFAULT_CONFIG, seed: 42, humanEmpireId: 0 }, catalog);
    const empire = world.empires[1];
    if (empire === undefined) throw new Error('empire absent');
    empire.llmDirective = directive('military', world.nowMs + LLM_DIRECTIVE_HOLD_MS);
    runStrategy(world, catalog, empire);
    expect(empire.plan?.goal).toBe('economy');
  });

  it('deux mondes identiques avec la même directive donnent le même hash', () => {
    const a = worldWithLlm();
    const b = JSON.parse(JSON.stringify(a)) as World;
    for (const world of [a, b]) {
      const empire = world.empires[1];
      if (empire === undefined) throw new Error('empire absent');
      empire.llmDirective = directive('military', world.nowMs + 30 * DAY);
    }
    new Simulation(a, catalog).advanceTo(30 * DAY);
    new Simulation(b, catalog).advanceTo(30 * DAY);
    expect(new Simulation(a, catalog).hash()).toBe(new Simulation(b, catalog).hash());
  });
});
