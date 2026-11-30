import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WorldStore } from '../src/storage.ts';
import { disabledLlmConfig, type LlmConfig, type LlmProviderName } from '../src/llm/config.ts';
import type { LlmProvider, ProviderRequest, ProviderResponse } from '../src/llm/providers.ts';
import { ProviderError } from '../src/llm/providers.ts';
import type {
  LlmDiplomacyPayload,
  LlmJobPayload,
  LlmNewsPayload,
  LlmStrategyPayload,
} from '../src/llm/types.ts';

export function tempStore(): WorldStore {
  const dir = mkdtempSync(join(tmpdir(), 'ogame-llm-test-'));
  return new WorldStore(join(dir, 'world.sqlite'));
}

export function llmConfig(overrides: Partial<LlmConfig> = {}): LlmConfig {
  const base = disabledLlmConfig();
  const keys: Record<LlmProviderName, string | null> = {
    deepseek: 'test-deepseek-key',
    gemini: null,
    ...(overrides.keys ?? {}),
  };
  return {
    ...base,
    enabled: true,
    ...overrides,
    keys,
    models: { ...base.models, ...(overrides.models ?? {}) },
    baseUrls: { ...base.baseUrls, ...(overrides.baseUrls ?? {}) },
    providerOrder: overrides.providerOrder ?? ['deepseek'],
  };
}

export function diplomacyPayload(fallback = 'Une flotte a été vue.'): LlmDiplomacyPayload {
  return {
    kind: 'diplomacy_message',
    empireId: 1,
    otherId: 0,
    eventKind: 'war',
    eventText: fallback,
    fallback,
  };
}

export function newsPayload(): LlmNewsPayload {
  return {
    kind: 'world_news',
    day: 1,
    entries: ['Guerre entre A et B.', 'Colonie fondée.'],
    fallback: ['Guerre entre A et B.', 'Colonie fondée.'],
  };
}

export function strategyPayload(fallbackOptionId = 'economy'): LlmStrategyPayload {
  return {
    kind: 'strategy',
    empireId: 1,
    empireName: 'Consortium de Véga',
    slot: 1,
    fallbackOptionId,
    contextFacts: ['âge 3 j', 'planètes 1', 'guerres 0'],
    options: [
      {
        id: 'economy',
        label: 'Économie',
        summary: 'rendement 1.00',
        costMilli: 1000,
        benefit: 'produire',
        risk: 'low',
      },
      {
        id: 'military',
        label: 'Militaire',
        summary: 'flotte 0',
        costMilli: 3000,
        benefit: 'protéger',
        risk: 'high',
      },
    ],
  };
}

export function enqueue(
  store: WorldStore,
  decisionKey: string,
  payload: LlmJobPayload,
  wallNow = 1_000_000,
): boolean {
  return store.enqueueLlmJob({
    decisionKey,
    kind: payload.kind,
    empireId: payload.kind === 'world_news' ? null : payload.empireId,
    atGameMs: 1,
    payloadJson: JSON.stringify(payload),
    wallNow,
  });
}

export interface FakeProvider extends LlmProvider {
  calls: number;
  prompts: ProviderRequest[];
}

export function fakeProvider(
  handler: (request: ProviderRequest, call: number) => ProviderResponse | Promise<ProviderResponse>,
  name: LlmProviderName = 'deepseek',
): FakeProvider {
  const provider: FakeProvider = {
    name,
    calls: 0,
    prompts: [],
    async complete(request: ProviderRequest): Promise<ProviderResponse> {
      provider.calls += 1;
      provider.prompts.push(request);
      return handler(request, provider.calls);
    },
  };
  return provider;
}

export function okProvider(text: string, tokensIn = 120, tokensOut = 40): FakeProvider {
  return fakeProvider(() => ({ text, tokensIn, tokensOut, provider: 'deepseek', model: 'fake' }));
}

export function timeoutProvider(): FakeProvider {
  return fakeProvider(
    (request) =>
      new Promise<ProviderResponse>((_, reject) => {
        if (request.signal.aborted) {
          reject(new ProviderError('timeout'));
          return;
        }
        request.signal.addEventListener(
          'abort',
          () => reject(new ProviderError('timeout')),
          { once: true },
        );
      }),
  );
}
