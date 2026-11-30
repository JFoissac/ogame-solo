import { rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { LlmService } from '../src/llm/service.ts';
import { disabledLlmConfig } from '../src/llm/config.ts';
import { ProviderError } from '../src/llm/providers.ts';
import { validateResponse, fallbackResult, parseJsonObject } from '../src/llm/validation.ts';
import type { LlmJobPayload } from '../src/llm/types.ts';
import { GameService } from '../src/game.ts';
import {
  diplomacyPayload,
  enqueue,
  fakeProvider,
  llmConfig,
  newsPayload,
  okProvider,
  strategyPayload,
  tempStore,
  timeoutProvider,
} from './llm-fixtures.ts';

const stores: ReturnType<typeof tempStore>[] = [];
const closers: (() => void)[] = [];

function store(): ReturnType<typeof tempStore> {
  const value = tempStore();
  stores.push(value);
  return value;
}

afterEach(() => {
  for (const close of closers.splice(0)) close();
  for (const value of stores.splice(0)) {
    const dir = dirname(value.path);
    try {
      value.close();
    } catch {
      // déjà fermé
    }
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

function serviceWith(
  provider = okProvider('{"message":"Paix acceptée.","stance":"neutral"}'),
  overrides = {},
): { service: LlmService; provider: typeof provider; trade: ReturnType<typeof tempStore>; now: { value: number } } {
  const trade = store();
  const now = { value: 1_000_000 };
  const clock = { now: () => now.value, sleep: () => Promise.resolve() };
  const service = new LlmService({
    store: trade,
    config: llmConfig(overrides),
    provider,
    clock,
    log: () => undefined,
  });
  return { service, provider, trade, now };
}

describe('file LLM persistante et idempotence', () => {
  it('ne duplique pas une clé de décision et survit à un redémarrage', async () => {
    const { service, provider, trade } = serviceWith();
    expect(enqueue(trade, 'diplo:1', diplomacyPayload())).toBe(true);
    expect(enqueue(trade, 'diplo:1', diplomacyPayload())).toBe(false);
    const first = await service.drainOnce();
    expect(first.calls).toBe(1);
    expect(provider.calls).toBe(1);
    expect(trade.llmListMessages()).toHaveLength(1);
    service.close();

    const reopened = new LlmService({
      store: trade,
      config: llmConfig(),
      provider,
      clock: { now: () => 1_000_000, sleep: () => Promise.resolve() },
      log: () => undefined,
    });
    const again = await reopened.drainOnce();
    expect(again.calls).toBe(0);
    expect(provider.calls).toBe(1);
    expect(trade.llmListMessages()).toHaveLength(1);
  });

  it('reprend un job resté en vol après un arrêt et ne rejoue pas un résultat terminé', async () => {
    const { trade } = serviceWith();
    enqueue(trade, 'diplo:inflight', diplomacyPayload());
    trade.llmMarkInflight('diplo:inflight', 999);
    expect(trade.llmRecoverInflight(1_000)).toBe(1);
    const provider = okProvider('{"message":"Reprise.","stance":"neutral"}');
    const service = new LlmService({
      store: trade,
      config: llmConfig(),
      provider,
      clock: { now: () => 1_000_000, sleep: () => Promise.resolve() },
      log: () => undefined,
    });
    await service.drainOnce();
    expect(provider.calls).toBe(1);
    expect(trade.llmGetJob('diplo:inflight')?.status).toBe('done');
  });
});

describe('retries, timeout et fallback', () => {
  it('borne les tentatives et applique un backoff exponentiel', async () => {
    const delays: number[] = [];
    const provider = fakeProvider((_request, call) => {
      if (call < 3) throw new ProviderError('HTTP 500', 500);
      return {
        text: '{"message":"Après reprise.","stance":"neutral"}',
        tokensIn: 10,
        tokensOut: 5,
        provider: 'deepseek',
        model: 'fake',
      };
    });
    const trade = store();
    const service = new LlmService({
      store: trade,
      config: llmConfig({ baseBackoffMs: 1, maxAttempts: 3 }),
      provider,
      clock: {
        now: () => 1_000_000,
        sleep: (ms) => {
          delays.push(ms);
          return Promise.resolve();
        },
      },
      log: () => undefined,
    });
    enqueue(trade, 'diplo:retry', diplomacyPayload());
    const summary = await service.drainOnce();
    expect(provider.calls).toBe(3);
    expect(delays).toEqual([1, 2]);
    expect(summary.failures).toBe(0);
    expect(trade.llmGetJob('diplo:retry')?.status).toBe('done');
  });

  it('timeout par appel puis repli déterministe visible, sans erreur joueur', async () => {
    const provider = timeoutProvider();
    const { service, trade } = serviceWith(provider, { timeoutMs: 30, maxAttempts: 1 });
    enqueue(trade, 'diplo:timeout', diplomacyPayload('Repli court.'));
    const started = performance.now();
    const summary = await service.drainOnce();
    const elapsed = performance.now() - started;
    expect(elapsed).toBeGreaterThanOrEqual(20);
    expect(provider.calls).toBe(1);
    expect(summary.failures).toBe(1);
    const message = trade.llmListMessages()[0];
    expect(message?.source).toBe('fallback');
    expect(message?.text).toBe('Repli court.');
  });

  it('rejette un JSON hors schéma et bascule immédiatement sur le repli', async () => {
    const provider = okProvider('{"optionId":"build_colony","confidence":0.9}');
    const { service, trade } = serviceWith(provider);
    enqueue(trade, 'strategy:bad', strategyPayload());
    const summary = await service.drainOnce();
    expect(summary.invalid).toBe(1);
    expect(trade.llmGetJob('strategy:bad')?.status).toBe('failed');
    expect(trade.llmGetJob('strategy:bad')?.resultJson).toBeNull();
  });

  it('un fournisseur lent ne bloque jamais le tick et le monde avance', async () => {
    const provider = fakeProvider(
      () =>
        new Promise((resolve) => {
          setTimeout(
            () =>
              resolve({
                text: '{"message":"Lent mais valide.","stance":"neutral"}',
                tokensIn: 10,
                tokensOut: 5,
                provider: 'deepseek',
                model: 'fake',
              }),
            2_000,
          );
        }),
    );
    const service = new GameService({
      dbPath: `${dirname(store().path)}/game.sqlite`,
      seed: 42,
      humanEmpireId: 0,
      now: () => 1_000_000,
      llm: llmConfig(),
      llmProvider: provider,
      llmLog: () => undefined,
    });
    closers.push(() => service.close());
    enqueue(service.store, 'diplo:slow', diplomacyPayload());
    const drain = service.drainLlmOnce();
    const before = service.getWorld().nowMs;
    const started = performance.now();
    service.tick(1_010_000);
    const elapsed = performance.now() - started;
    expect(elapsed).toBeLessThan(250);
    expect(service.getWorld().nowMs).toBeGreaterThan(before);
    await drain;
    expect(provider.calls).toBe(1);
  });
});

describe('cache, budget et plafond quotidien', () => {
  it('sert un prompt identique depuis le cache sans second appel', async () => {
    const { service, provider, trade } = serviceWith();
    enqueue(trade, 'diplo:cache-a', diplomacyPayload('Même texte.'));
    enqueue(trade, 'diplo:cache-b', diplomacyPayload('Même texte.'));
    const summary = await service.drainOnce();
    expect(provider.calls).toBe(1);
    expect(summary.cacheHits).toBe(1);
    expect(trade.llmListMessages()).toHaveLength(2);
  });

  it('budget mensuel atteint : aucun appel, repli stocké', async () => {
    const trade = store();
    trade.llmRecordUsage({
      decisionKey: 'precedent',
      kind: 'strategy',
      provider: 'deepseek',
      tokensIn: 10,
      tokensOut: 5,
      costUsd: 2,
      status: 'ok',
      wallNow: 1_000,
    });
    const provider = okProvider('{"message":"Ne doit pas être appelé.","stance":"neutral"}');
    const service = new LlmService({
      store: trade,
      config: llmConfig({ budgetUsdMonthly: 1, inputUsdPerMTok: 1, outputUsdPerMTok: 1 }),
      provider,
      clock: { now: () => 1_000_000, sleep: () => Promise.resolve() },
      log: () => undefined,
    });
    enqueue(trade, 'diplo:budget', diplomacyPayload('Repli budget.'));
    await service.drainOnce();
    expect(provider.calls).toBe(0);
    expect(trade.llmListMessages()[0]?.source).toBe('fallback');
    expect(trade.llmListMessages()[0]?.text).toBe('Repli budget.');
  });

  it('plafond quotidien : aucun appel au-delà de la limite', async () => {
    const trade = store();
    trade.llmRecordUsage({
      decisionKey: 'precedent',
      kind: 'strategy',
      provider: 'deepseek',
      tokensIn: 10,
      tokensOut: 5,
      costUsd: 0,
      status: 'ok',
      wallNow: 1_000,
    });
    const provider = okProvider('{"message":"Bloqué.","stance":"neutral"}');
    const service = new LlmService({
      store: trade,
      config: llmConfig({ maxCallsPerDay: 1 }),
      provider,
      clock: { now: () => 1_000_000, sleep: () => Promise.resolve() },
      log: () => undefined,
    });
    enqueue(trade, 'diplo:cap', diplomacyPayload('Repli plafond.'));
    await service.drainOnce();
    expect(provider.calls).toBe(0);
    expect(trade.llmListMessages()[0]?.text).toBe('Repli plafond.');
  });

  it('aucune clé : worker désactivé, aucun fournisseur appelé', async () => {
    const trade = store();
    const provider = okProvider('{"message":"X","stance":"neutral"}');
    const service = new LlmService({
      store: trade,
      config: disabledLlmConfig(),
      provider,
      clock: { now: () => 1_000_000, sleep: () => Promise.resolve() },
      log: () => undefined,
    });
    enqueue(trade, 'diplo:off', diplomacyPayload());
    const summary = await service.drainOnce();
    expect(summary.processed).toBe(0);
    expect(provider.calls).toBe(0);
    expect(service.snapshot().enabled).toBe(false);
    expect(service.snapshot().diplomacy).toHaveLength(0);
  });
});

describe('budget de contexte et déterminisme du repli', () => {
  const validDiplomacy = (index: number): string =>
    JSON.stringify({
      message: `Message ${index} valide.`,
      stance: index % 2 === 0 ? 'neutral' : 'friendly',
    });

  it('mesure un taux de JSON invalide brut puis nul après validation/repli', () => {
    const payload: LlmJobPayload = diplomacyPayload();
    const corpus = Array.from({ length: 200 }, (_, index) => {
      if (index < 60) {
        if (index % 3 === 0) return 'pas du json';
        if (index % 3 === 1) return '{"message":';
        return JSON.stringify({ message: 'x'.repeat(300), stance: 'neutral' });
      }
      return validDiplomacy(index);
    });
    let rawInvalid = 0;
    let afterInvalid = 0;
    for (const text of corpus) {
      const validation = validateResponse(text, payload);
      if (!validation.ok) {
        rawInvalid += 1;
        // Le repli est lui-même repassé par le schéma : un repli valide doit
        // toujours être accepté, sinon le taux « après repli » ne veut rien dire.
        const fallback = fallbackResult(payload);
        if (!validateResponse(JSON.stringify(fallback), payload).ok) afterInvalid += 1;
      }
    }
    const rawRate = rawInvalid / corpus.length;
    const afterRate = afterInvalid / corpus.length;
    expect(rawRate).toBeCloseTo(0.3, 5);
    expect(afterRate).toBeLessThan(0.01);
  });

  it('rejette clés inconnues, mauvaise option, valeurs hors bornes', () => {
    const strategy = strategyPayload();
    expect(validateResponse('{"optionId":"military","confidence":0.8,"message":"ok","extra":1}', strategy).ok).toBe(false);
    expect(validateResponse('{"optionId":"build_colony","confidence":0.8,"message":"ok"}', strategy).ok).toBe(false);
    expect(validateResponse('{"optionId":"military","confidence":1.5,"message":"ok"}', strategy).ok).toBe(false);
    expect(validateResponse('{"optionId":"military","confidence":0.8,"message":"' + 'x'.repeat(201) + '"}', strategy).ok).toBe(false);
    expect(validateResponse('{"optionId":"military","confidence":0.8,"message":"ok"}', strategy).ok).toBe(true);
    expect(parseJsonObject('```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });

  it('les actualités restent bornées à 1–3 titres de 160 caractères', () => {
    const payload = newsPayload();
    expect(validateResponse('{"headlines":[]}', payload).ok).toBe(false);
    expect(validateResponse('{"headlines":["a","b","c","d"]}', payload).ok).toBe(false);
    expect(validateResponse(`{"headlines":["${'x'.repeat(161)}"]}`, payload).ok).toBe(false);
    expect(validateResponse('{"headlines":["Un titre factuel."]}', payload).ok).toBe(true);
  });
});
