import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { hashString } from '@ogame/sim';
import { GameService } from '../src/game.ts';
import { LlmService } from '../src/llm/service.ts';
import { ProviderError, RoutingProvider, type LlmProvider } from '../src/llm/providers.ts';
import { LLM_RETENTION } from '../src/storage.ts';
import type { LlmJobPayload } from '../src/llm/types.ts';
import { buildPrompt } from '../src/llm/prompt.ts';
import {
  diplomacyPayload,
  enqueue,
  llmConfig,
  newsPayload,
  strategyPayload,
  tempStore,
} from './llm-fixtures.ts';

const DAY = 86_400_000;
const stores: ReturnType<typeof tempStore>[] = [];
const services: GameService[] = [];

function store(): ReturnType<typeof tempStore> {
  const value = tempStore();
  stores.push(value);
  return value;
}

afterEach(() => {
  for (const service of services.splice(0)) {
    const dir = dirname(service.store.path);
    try {
      service.close();
    } catch {
      // déjà fermé
    }
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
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

describe('revue S9 — bascule fournisseur et timeout', () => {
  it('le fournisseur de secours est essayé avec son propre timeout après un timeout du principal', async () => {
    const primary: LlmProvider = {
      name: 'deepseek',
      complete: (request) =>
        new Promise((_, reject) => {
          request.signal.addEventListener('abort', () => reject(new ProviderError('timeout')), {
            once: true,
          });
        }),
    };
    let secondaryCalls = 0;
    const secondary: LlmProvider = {
      name: 'gemini',
      complete: (request) => {
        secondaryCalls += 1;
        if (request.signal.aborted) return Promise.reject(new ProviderError('aborted'));
        return Promise.resolve({
          text: '{"message":"Gemini prend le relais.","stance":"neutral"}',
          tokensIn: 1,
          tokensOut: 1,
          provider: 'gemini',
          model: 'fake',
        });
      },
    };
    const provider = new RoutingProvider([primary, secondary], 30);
    const trade = store();
    const service = new LlmService({
      store: trade,
      config: llmConfig({ timeoutMs: 30, maxAttempts: 1 }),
      provider,
      clock: { now: () => 1_000_000, sleep: () => Promise.resolve() },
      log: () => undefined,
    });
    enqueue(trade, 'diplo:failover-timeout', diplomacyPayload('Repli.'));
    await service.drainOnce();
    expect(secondaryCalls).toBe(1);
    expect(trade.llmListMessages()[0]?.text).toBe('Gemini prend le relais.');
    expect(trade.llmListMessages()[0]?.source).toBe('llm');
  });
});

describe('revue S9 — bornes Unicode', () => {
  function runWith(
    text: string,
    payload: LlmJobPayload = diplomacyPayload('Repli.'),
  ): { trade: ReturnType<typeof tempStore>; service: LlmService } {
    const trade = store();
    const service = new LlmService({
      store: trade,
      config: llmConfig(),
      provider: {
        name: 'deepseek',
        complete: () =>
          Promise.resolve({
            text,
            tokensIn: 1,
            tokensOut: 1,
            provider: 'deepseek',
            model: 'fake',
          }),
      },
      clock: { now: () => 1_000_000, sleep: () => Promise.resolve() },
      log: () => undefined,
    });
    enqueue(trade, 'unicode:job', payload);
    return { trade, service };
  }

  it('accepte 200 caractères Unicode (émojis) et refuse 201', async () => {
    const accepted = runWith(JSON.stringify({ message: '😀'.repeat(200), stance: 'neutral' }));
    await accepted.service.drainOnce();
    expect(accepted.trade.llmListMessages()[0]?.source).toBe('llm');

    const rejected = runWith(JSON.stringify({ message: '😀'.repeat(201), stance: 'neutral' }));
    await rejected.service.drainOnce();
    expect(rejected.trade.llmListMessages()[0]?.source).toBe('fallback');
  });

  it('accepte 160 caractères Unicode par titre et refuse 161', async () => {
    const payload = {
      kind: 'world_news' as const,
      day: 1,
      entries: ['Un événement.'],
      fallback: ['Un événement.'],
    };
    const accepted = runWith(JSON.stringify({ headlines: ['🔥'.repeat(160)] }), payload);
    await accepted.service.drainOnce();
    expect(accepted.trade.llmListMessages()[0]?.source).toBe('llm');

    const rejected = runWith(JSON.stringify({ headlines: ['🔥'.repeat(161)] }), payload);
    await rejected.service.drainOnce();
    expect(rejected.trade.llmListMessages()[0]?.source).toBe('fallback');
  });
});

describe('revue S9 — plafond quotidien des appels réels', () => {
  it('les hits de cache ne consomment pas le plafond d’appels', async () => {
    const trade = store();
    let calls = 0;
    const service = new LlmService({
      store: trade,
      config: llmConfig({ maxCallsPerDay: 2, maxAttempts: 1 }),
      provider: {
        name: 'deepseek',
        complete: () => {
          calls += 1;
          return Promise.resolve({
            text: '{"message":"Un texte identique.","stance":"neutral"}',
            tokensIn: 1,
            tokensOut: 1,
            provider: 'deepseek',
            model: 'fake',
          });
        },
      },
      clock: { now: () => 1_000_000, sleep: () => Promise.resolve() },
      log: () => undefined,
    });
    for (let index = 0; index < 4; index += 1) {
      enqueue(trade, `diplo:cache-cap:${index}`, diplomacyPayload('Un texte identique.'));
    }
    await service.drainOnce();
    expect(calls).toBe(1);
    expect(trade.llmListMessages(10).every((message) => message.source === 'llm')).toBe(true);
  });
});

describe('revue S9 — collecte diplomatique bornée sans perte', () => {
  it('enfile les événements au-delà de quatre par tick sans les perdre', () => {
    let now = 1_000_000;
    const dir = mkdtempSync(join(tmpdir(), 'ogame-llm-review-'));
    const service = new GameService({
      dbPath: join(dir, 'world.sqlite'),
      seed: 42,
      humanEmpireId: 0,
      now: () => now,
      llm: llmConfig(),
      llmProvider: {
        name: 'deepseek',
        complete: () => Promise.reject(new Error('pas d’appel réseau dans ce test')),
      },
      llmLog: () => undefined,
    });
    services.push(service);
    const world = service.getWorld();
    const texts: string[] = [];
    for (let index = 0; index < 6; index += 1) {
      const text = `Guerre ${index} entre empires.`;
      texts.push(text);
      world.journal.push({ at: index, kind: 'war', text, empireId: 1, otherId: 2 });
    }
    now += 1_000;
    service.tick(now);
    now += 1_000;
    service.tick(now);
    texts.forEach((text, index) => {
      const key = `diplo:${index}:1:war:${hashString(text)}`;
      expect(service.store.llmGetJob(key)).not.toBeNull();
    });
  });
});

describe('revue S9 — arrêt propre sans job perdu', () => {
  it('un arrêt pendant un appel remet le job en pending et il reste rejouable', async () => {
    const trade = store();
    let calls = 0;
    const provider: LlmProvider = {
      name: 'deepseek',
      complete: (request) => {
        calls += 1;
        return new Promise((_, reject) => {
          request.signal.addEventListener('abort', () => reject(new ProviderError('abort')), {
            once: true,
          });
        });
      },
    };
    const service = new LlmService({
      store: trade,
      config: llmConfig({ timeoutMs: 60_000, maxAttempts: 3 }),
      provider,
      clock: {
        now: () => 1_000_000,
        sleep: (ms, signal) =>
          new Promise((resolve) => {
            if (signal.aborted) return resolve();
            signal.addEventListener('abort', () => resolve(), { once: true });
            void ms;
          }),
      },
      log: () => undefined,
    });
    enqueue(trade, 'diplo:shutdown', diplomacyPayload());
    const drain = service.drainOnce();
    await new Promise((resolve) => setTimeout(resolve, 10));
    service.close();
    await drain;
    expect(calls).toBe(1);
    expect(trade.llmGetJob('diplo:shutdown')?.status).toBe('pending');

    const reopened = new LlmService({
      store: trade,
      config: llmConfig(),
      provider: {
        name: 'deepseek',
        complete: () =>
          Promise.resolve({
            text: '{"message":"Reprise après arrêt.","stance":"neutral"}',
            tokensIn: 1,
            tokensOut: 1,
            provider: 'deepseek',
            model: 'fake',
          }),
      },
      clock: { now: () => 1_001_000, sleep: () => Promise.resolve() },
      log: () => undefined,
    });
    await reopened.drainOnce();
    expect(trade.llmGetJob('diplo:shutdown')?.status).toBe('done');
    expect(trade.llmListMessages()[0]?.text).toBe('Reprise après arrêt.');
  });
});

describe('revue S9 — clé de cache complète', () => {
  it('ne mélange pas deux empires ni deux jours', () => {
    const empireA = buildPrompt({ ...strategyPayload(), empireName: 'Empire A' }, 800);
    const empireB = buildPrompt({ ...strategyPayload(), empireName: 'Empire B' }, 800);
    expect(empireA.promptHash).not.toBe(empireB.promptHash);

    const day1 = buildPrompt({ ...newsPayload(), day: 1 }, 800);
    const day2 = buildPrompt({ ...newsPayload(), day: 2 }, 800);
    expect(day1.promptHash).not.toBe(day2.promptHash);
  });
});

describe('revue S9 — rétention des tables LLM', () => {
  it('purge les jobs terminés, l’usage et le cache anciens, garde les récents et les pendants', () => {
    const trade = store();
    const now = 1_000 * DAY;
    const old = now - LLM_RETENTION.jobDays * DAY - 1;
    const oldCache = now - LLM_RETENTION.cacheDays * DAY - 1;
    const oldUsage = now - LLM_RETENTION.usageDays * DAY - 1;

    enqueue(trade, 'old:done', diplomacyPayload(), old);
    trade.llmRecordSuccess({
      decisionKey: 'old:done',
      resultJson: '{}',
      provider: 'deepseek',
      tokensIn: 0,
      tokensOut: 0,
      costUsd: 0,
      cacheHit: false,
      wallNow: old,
    });
    enqueue(trade, 'old:pending', diplomacyPayload(), old);
    enqueue(trade, 'recent:done', diplomacyPayload(), now - DAY);
    trade.llmRecordSuccess({
      decisionKey: 'recent:done',
      resultJson: '{}',
      provider: 'deepseek',
      tokensIn: 0,
      tokensOut: 0,
      costUsd: 0,
      cacheHit: false,
      wallNow: now - DAY,
    });

    trade.llmRecordUsage({
      decisionKey: 'usage:old',
      kind: 'diplomacy_message',
      provider: 'deepseek',
      tokensIn: 1,
      tokensOut: 1,
      costUsd: 0.1,
      status: 'ok',
      wallNow: oldUsage,
    });
    trade.llmRecordUsage({
      decisionKey: 'usage:recent',
      kind: 'diplomacy_message',
      provider: 'deepseek',
      tokensIn: 1,
      tokensOut: 1,
      costUsd: 0.1,
      status: 'ok',
      wallNow: now - DAY,
    });
    trade.llmCacheSet({
      kind: 'diplomacy_message',
      promptHash: 'old',
      resultJson: '{}',
      provider: 'deepseek',
      wallNow: oldCache,
    });
    trade.llmCacheSet({
      kind: 'diplomacy_message',
      promptHash: 'recent',
      resultJson: '{}',
      provider: 'deepseek',
      wallNow: now - DAY,
    });

    const result = trade.pruneLlm(now);
    expect(result.jobs).toBe(1);
    expect(result.usage).toBe(1);
    expect(result.cache).toBe(1);
    expect(trade.llmGetJob('old:done')).toBeNull();
    expect(trade.llmGetJob('old:pending')).not.toBeNull();
    expect(trade.llmGetJob('recent:done')).not.toBeNull();
    expect(trade.llmCacheGet('diplomacy_message', 'old')).toBeNull();
    expect(trade.llmCacheGet('diplomacy_message', 'recent')).not.toBeNull();
    expect(trade.llmUsageSummary(0).calls).toBe(1);
  });
});
