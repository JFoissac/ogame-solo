import { describe, expect, it } from 'vitest';
import { catalog } from '@ogame/data';
import { buildStrategyOptions, createWorld, DEFAULT_CONFIG } from '@ogame/sim';
import { buildPrompt, estimateTokens } from '../src/llm/prompt.ts';
import { strategicContext } from '../src/llm/service.ts';
import { diplomacyPayload, newsPayload, strategyPayload } from './llm-fixtures.ts';

describe('prompt compact', () => {
  it('garde le contexte sous 800 tokens et le bloc stratégique entre 400 et 800', () => {
    const world = createWorld({ ...DEFAULT_CONFIG, seed: 42, humanEmpireId: 0 }, catalog);
    const empire = world.empires[1];
    if (empire === undefined) throw new Error('empire absent');
    const options = buildStrategyOptions(world, catalog, empire);
    const prompt = buildPrompt(
      {
        ...strategyPayload(),
        options,
        contextFacts: [
          'âge 3 j',
          'planètes 1',
          'puissance 0',
          'ressources 3500',
          'rendement 1.00',
          'déficits 0',
          'stockage max 0.10',
          'stockage plein 0',
          'guerres 0',
          'relations aucune',
          'mémoire vide',
          'recherche énergie 0, ordinateur 0, astro 0',
          'champs libres 155',
        ],
      },
      800,
    );
    expect(prompt.estimatedTokens).toBeGreaterThanOrEqual(400);
    expect(prompt.estimatedTokens).toBeLessThanOrEqual(800);
    expect(prompt.combined).toContain('optionId');
  });

  it('borne aussi les prompts diplomatie et actualités à 800 tokens', () => {
    const diplomacy = buildPrompt(diplomacyPayload(), 800);
    const news = buildPrompt(newsPayload(), 800);
    for (const prompt of [diplomacy, news]) {
      expect(prompt.estimatedTokens).toBeLessThanOrEqual(800);
      expect(estimateTokens(prompt.combined)).toBe(prompt.estimatedTokens);
      expect(prompt.combined).not.toContain('API_KEY');
    }
  });

  it('tronque les faits plutôt que de dépasser le plafond configuré', () => {
    const payload = {
      ...strategyPayload(),
      contextFacts: Array.from({ length: 200 }, (_, index) => `fait ${index} ${'x'.repeat(40)}`),
    };
    const prompt = buildPrompt(payload, 500);
    expect(prompt.estimatedTokens).toBeLessThanOrEqual(500);
  });

  it('expose la tolérance au bluff du tuning dans les faits stratégiques', () => {
    const world = createWorld({ ...DEFAULT_CONFIG, seed: 42, humanEmpireId: 0 }, catalog);
    const empire = world.empires[1];
    if (empire === undefined) throw new Error('empire absent');
    expect(strategicContext(world, empire)).toContain('tolérance au bluff 35%');
  });
});
