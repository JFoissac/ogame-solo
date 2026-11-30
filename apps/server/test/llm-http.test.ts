import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { LlmService } from '../src/llm/service.ts';
import { estimateTokens } from '../src/llm/prompt.ts';
import { disabledLlmConfig, type LlmConfig } from '../src/llm/config.ts';
import { diplomacyPayload, enqueue, llmConfig, strategyPayload, tempStore } from './llm-fixtures.ts';

interface Captured {
  path: string;
  authorization: string;
  body: unknown;
}

const servers: Server[] = [];
const stores: ReturnType<typeof tempStore>[] = [];

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function fakeHttp(
  handler: (captured: Captured, res: ServerResponse) => void,
): Promise<{ base: string; captured: Captured[] }> {
  const captured: Captured[] = [];
  const server = createServer((req, res) => {
    void (async () => {
      const raw = await readBody(req);
      const entry: Captured = {
        path: req.url ?? '/',
        authorization: String(req.headers.authorization ?? ''),
        body: raw.length === 0 ? null : JSON.parse(raw),
      };
      captured.push(entry);
      res.setHeader('Content-Type', 'application/json');
      handler(entry, res);
    })().catch(() => {
      res.statusCode = 500;
      res.end('{"error":"test"}');
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  if (typeof address !== 'object' || address === null) throw new Error('adresse test absente');
  return { base: `http://127.0.0.1:${address.port}`, captured };
}

function configFor(base: string, overrides: Partial<LlmConfig> = {}): LlmConfig {
  return llmConfig({
    baseUrls: {
      deepseek: base,
      gemini: base,
    },
    ...overrides,
  });
}

function deepseekAnswer(res: ServerResponse, content: string): void {
  res.end(
    JSON.stringify({
      choices: [{ message: { content } }],
      usage: { prompt_tokens: 321, completion_tokens: 42 },
    }),
  );
}

afterEach(() => {
  for (const store of stores.splice(0)) {
    const dir = dirname(store.path);
    try {
      store.close();
    } catch {
      // déjà fermé
    }
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
  return Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          server.close(() => resolve());
        }),
    ),
  );
});

describe('pipeline HTTP local sans clé réelle', () => {
  it('appelle DeepSeek via fetch natif, valide le JSON et ne journalise jamais la clé', async () => {
    const logs: Record<string, unknown>[] = [];
    const { base, captured } = await fakeHttp((_entry, res) => {
      deepseekAnswer(res, '{"message":"Nous acceptons la trêve.","stance":"friendly"}');
    });
    const store = tempStore();
    stores.push(store);
    const service = new LlmService({
      store,
      config: configFor(base),
      fetchImpl: fetch,
      log: (entry) => logs.push(entry),
      clock: { now: () => 1_000_000, sleep: () => Promise.resolve() },
    });
    enqueue(store, 'diplo:http', diplomacyPayload());
    const summary = await service.drainOnce();
    expect(summary.calls).toBe(1);
    expect(captured).toHaveLength(1);
    expect(captured[0]?.path).toBe('/chat/completions');
    expect(captured[0]?.authorization).toContain('test-deepseek-key');
    const body = captured[0]?.body as { messages?: { content?: string }[] };
    const user = body.messages?.[1]?.content ?? '';
    expect(estimateTokens(user)).toBeLessThanOrEqual(800);
    const message = store.llmListMessages()[0];
    expect(message?.source).toBe('llm');
    expect(message?.text).toBe('Nous acceptons la trêve.');
    expect(message?.provider).toBe('deepseek');
    expect(JSON.stringify(logs)).not.toContain('test-deepseek-key');
    expect(JSON.stringify(logs)).not.toContain('Nous acceptons');
  });

  it('bascule sur Gemini Flash quand DeepSeek répond 503', async () => {
    const { base, captured } = await fakeHttp((entry, res) => {
      if (entry.path.includes('/chat/completions')) {
        res.statusCode = 503;
        res.end('{"error":"down"}');
        return;
      }
      res.end(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: '{"message":"Gemini prend le relais.","stance":"neutral"}' }] } }],
          usageMetadata: { promptTokenCount: 200, candidatesTokenCount: 20 },
        }),
      );
    });
    const store = tempStore();
    stores.push(store);
    const service = new LlmService({
      store,
      config: configFor(base, {
        keys: { deepseek: 'test-deepseek-key', gemini: 'test-gemini-key' },
        providerOrder: ['deepseek', 'gemini'],
      }),
      fetchImpl: fetch,
      log: () => undefined,
      clock: { now: () => 1_000_000, sleep: () => Promise.resolve() },
    });
    enqueue(store, 'diplo:fallback-provider', diplomacyPayload());
    const summary = await service.drainOnce();
    expect(summary.calls).toBe(1);
    expect(captured.some((entry) => entry.path.includes('generateContent'))).toBe(true);
    const message = store.llmListMessages()[0];
    expect(message?.provider).toBe('gemini');
    expect(message?.text).toBe('Gemini prend le relais.');
  });

  it('sans clé, aucune requête HTTP n’est émise', async () => {
    let hits = 0;
    const { base } = await fakeHttp((_entry, res) => {
      hits += 1;
      deepseekAnswer(res, '{"message":"X","stance":"neutral"}');
    });
    const store = tempStore();
    stores.push(store);
    const config = disabledLlmConfig();
    const service = new LlmService({
      store,
      config: { ...config, baseUrls: { deepseek: base, gemini: base } },
      fetchImpl: fetch,
      log: () => undefined,
      clock: { now: () => 1_000_000, sleep: () => Promise.resolve() },
    });
    enqueue(store, 'diplo:nokey', diplomacyPayload());
    const summary = await service.drainOnce();
    expect(summary.processed).toBe(0);
    expect(hits).toBe(0);
  });

  it('applique une directive stratégique reçue hors tick au tick suivant', async () => {
    const { base } = await fakeHttp((_entry, res) => {
      deepseekAnswer(res, '{"optionId":"military","confidence":0.9,"message":"Renforce la flotte."}');
    });
    const store = tempStore();
    stores.push(store);
    const service = new LlmService({
      store,
      config: configFor(base),
      fetchImpl: fetch,
      log: () => undefined,
      clock: { now: () => 1_000_000, sleep: () => Promise.resolve() },
    });
    enqueue(store, 'strategy:1:0', strategyPayload());
    await service.drainOnce();
    const before = { ai: false, directive: null as unknown };
    // Un monde minimal suffit : la directive cible l'empire 1.
    const { createWorld, DEFAULT_CONFIG } = await import('@ogame/sim');
    const { catalog } = await import('@ogame/data');
    const world = createWorld({ ...DEFAULT_CONFIG, seed: 42, humanEmpireId: 0 }, catalog);
    world.ai.llm = true;
    before.ai = world.ai.llm ?? false;
    service.beforeTick(world);
    expect(before.ai).toBe(true);
    expect(world.empires[1]?.llmDirective?.optionId).toBe('military');
    expect(world.empires[1]?.llmDirective?.expiresAt).toBeGreaterThan(world.nowMs);
    service.beforeTick(world);
    expect(store.llmUnappliedStrategyJobs()).toHaveLength(0);
  });
});
