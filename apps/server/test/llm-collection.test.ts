import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { hashString, mix32 } from '@ogame/sim';
import { GameService } from '../src/game.ts';
import { STRATEGY_SLOT_MS } from '../src/llm/service.ts';
import { fakeProvider, llmConfig } from './llm-fixtures.ts';

const DAY = 86_400_000;
const services: GameService[] = [];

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
});

function provider() {
  return fakeProvider((request) => {
    if (request.user.includes('Options autorisées')) {
      return {
        text: '{"optionId":"economy","confidence":0.8,"message":"Priorité aux mines."}',
        tokensIn: 100,
        tokensOut: 20,
        provider: 'deepseek',
        model: 'fake',
      };
    }
    if (request.user.includes('Événements du jour')) {
      return {
        text: '{"headlines":["Une guerre éclate.","Une colonie est fondée."]}',
        tokensIn: 100,
        tokensOut: 20,
        provider: 'deepseek',
        model: 'fake',
      };
    }
    return {
      text: '{"message":"Nous défendrons nos frontières.","stance":"hostile"}',
      tokensIn: 100,
      tokensOut: 20,
      provider: 'deepseek',
      model: 'fake',
    };
  });
}

describe('déclenchement sur de vrais points de décision', () => {
  it('enfile guerre, stratégie et actualité une seule fois, puis les publie', async () => {
    let now = 1_000_000;
    const dir = mkdtempSync(join(tmpdir(), 'ogame-llm-collection-'));
    const service = new GameService({
      dbPath: join(dir, 'world.sqlite'),
      seed: 42,
      humanEmpireId: 0,
      now: () => now,
      llm: llmConfig(),
      llmProvider: provider(),
      llmLog: () => undefined,
    });
    services.push(service);
    const world = service.getWorld();
    const text = 'Consortium de Véga déclare la guerre à la Ligue de Proxima.';
    world.empires[1]!.relations['2']!.state = 'war';
    world.journal.push({
      at: 0,
      kind: 'war',
      text,
      empireId: 1,
      otherId: 2,
    });

    now += DAY + 1_000;
    service.tick(now);
    const after = service.getWorld();
    const day = Math.floor(after.nowMs / DAY);
    const offset = mix32(after.seed, 1 + 901, 0) % STRATEGY_SLOT_MS;
    const slot = Math.floor((after.nowMs + offset) / STRATEGY_SLOT_MS);
    const strategyKey = `strategy:1:${slot}`;
    const diplomacyKey = `diplo:0:1:war:${hashString(text)}`;
    const newsKey = `news:${day - 1}`;
    expect(service.store.llmGetJob(strategyKey)).not.toBeNull();
    expect(service.store.llmGetJob(diplomacyKey)).not.toBeNull();
    expect(service.store.llmGetJob(newsKey)).not.toBeNull();

    await service.drainLlmOnce();
    const snapshot = service.snapshot();
    expect(snapshot.llm?.enabled).toBe(true);
    expect(snapshot.llm?.diplomacy.some((message) => message.text.includes('frontières'))).toBe(true);
    expect(snapshot.llm?.news.some((message) => message.text.includes('guerre'))).toBe(true);

    // Deuxième tick : mêmes clés, aucun nouveau job, aucun nouvel appel.
    now += 1_000;
    service.tick(now);
    expect(service.store.llmGetJob(strategyKey)?.status).toBe('done');
    expect(service.store.llmGetJob(diplomacyKey)?.status).toBe('done');
    expect(service.store.llmGetJob(newsKey)?.status).toBe('done');
  });

  it('le mode LLM éteint ne crée aucun job ni panneau', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ogame-llm-off-'));
    const service = new GameService({
      dbPath: `${dir}/world.sqlite`,
      seed: 42,
      humanEmpireId: 0,
      now: () => 1_000_000,
    });
    services.push(service);
    service.tick(1_000_000 + DAY);
    expect(service.snapshot().llm).toBeUndefined();
    expect(service.store.llmListMessages()).toHaveLength(0);
  });
});
