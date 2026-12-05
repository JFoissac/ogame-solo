import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { catalog } from '@ogame/data';
import { spawnWorldEventOfKind, type WorldEvent } from '@ogame/sim';
import { GameService } from '../src/game.ts';
import { buildPrompt, estimateTokens } from '../src/llm/prompt.ts';
import { worldEventPayload } from '../src/llm/service.ts';
import { validateResponse } from '../src/llm/validation.ts';
import { fakeProvider, llmConfig, type FakeProvider } from './llm-fixtures.ts';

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

const VALID = JSON.stringify({
  title: 'Exode aux portes',
  description: 'Une colonie en fuite implore l’asile et offre ses archives.',
  optionLabels: { welcome: 'Ouvrir les hangars', refuse: 'Fermer les portes' },
});

function setup(responseText: string, enabled = true): { service: GameService; provider: FakeProvider; event: WorldEvent; tick: () => void } {
  let now = 1_000_000;
  const provider = fakeProvider(() => ({ text: responseText, tokensIn: 100, tokensOut: 30, provider: 'deepseek', model: 'fake' }));
  const dir = mkdtempSync(join(tmpdir(), 'ogame-llm-we-'));
  const service = new GameService({
    dbPath: join(dir, 'world.sqlite'),
    seed: 42,
    humanEmpireId: 0,
    now: () => now,
    llm: llmConfig({ enabled }),
    llmProvider: provider,
    llmLog: () => undefined,
  });
  services.push(service);
  const event = spawnWorldEventOfKind(service.getWorld(), catalog, 'refugees');
  if (event === null) throw new Error('événement non créé');
  return {
    service,
    provider,
    event,
    tick: () => {
      now += 1_000;
      service.tick(now);
    },
  };
}

function worldEventJobs(service: GameService): number {
  return service.store.llmPendingJobs(Number.MAX_SAFE_INTEGER, 100).filter((job) => job.kind === 'world_event_text').length;
}

describe('job world_event_text', () => {
  it('un événement en attente produit un seul job, même après deux ticks', () => {
    const { service, event, tick } = setup(VALID);
    tick();
    tick();
    expect(worldEventJobs(service)).toBe(1);
    expect(service.store.llmGetJob(`we:${event.id}`)?.kind).toBe('world_event_text');
  });

  it('réponse valide : message stocké et exposé avec source llm', async () => {
    const { service, event, tick } = setup(VALID);
    tick();
    await service.drainLlmOnce();
    const row = service.store.llmListMessages().find((message) => message.decisionKey === `we:${event.id}`);
    expect(row?.kind).toBe('world_event_text');
    expect(row?.source).toBe('llm');
    expect(service.snapshot().llm?.worldEvents).toEqual([
      {
        eventId: event.id,
        title: 'Exode aux portes',
        description: 'Une colonie en fuite implore l’asile et offre ses archives.',
        optionLabels: { welcome: 'Ouvrir les hangars', refuse: 'Fermer les portes' },
        source: 'llm',
      },
    ]);
  });

  it('réponse invalide : repli gabarit, compteur invalid, aucune exception', async () => {
    const extraKey = JSON.stringify({ ...JSON.parse(VALID), mood: 'x' });
    const { service, event, tick } = setup(extraKey);
    tick();
    await expect(service.drainLlmOnce()).resolves.not.toBeNull();
    const llm = service.snapshot().llm;
    expect(llm?.counters.invalid).toBe(1);
    expect(llm?.worldEvents).toEqual([
      {
        eventId: event.id,
        title: event.template.title,
        description: event.template.description,
        optionLabels: event.template.optionLabels,
        source: 'fallback',
      },
    ]);

    const payload = worldEventPayload(event);
    const base = JSON.parse(VALID) as { title: string; description: string; optionLabels: Record<string, string> };
    expect(validateResponse(extraKey, payload).ok).toBe(false);
    expect(validateResponse(JSON.stringify({ ...base, optionLabels: { welcome: 'Oui' } }), payload).ok).toBe(false);
    expect(validateResponse(JSON.stringify({ ...base, description: 'x'.repeat(241) }), payload).ok).toBe(false);
    expect(validateResponse(VALID, payload).ok).toBe(true);
  });

  it('LLM désactivé : aucun job ni appel', async () => {
    const { service, provider, tick } = setup(VALID, false);
    tick();
    await service.drainLlmOnce();
    expect(worldEventJobs(service)).toBe(0);
    expect(service.store.llmListMessages()).toHaveLength(0);
    expect(provider.calls).toBe(0);
  });

  it('le prompt contient le type, les options chiffrées et tient en 800 tokens', async () => {
    const { service, provider, event, tick } = setup(VALID);
    tick();
    await service.drainLlmOnce();
    const sent = provider.prompts[0];
    expect(sent?.user).toContain('refugees');
    const welcome = worldEventPayload(event).options.find((option) => option.id === 'welcome');
    expect(welcome?.cost).toMatch(/^coût : \d[\d ]* métal/);
    expect(welcome?.gain).toContain('+1 relique');
    expect(sent?.user).toContain(welcome?.cost ?? '?');
    expect(estimateTokens(`${sent?.system ?? ''}\n${sent?.user ?? ''}`)).toBeLessThanOrEqual(800);
    expect(buildPrompt(worldEventPayload(event), 800).estimatedTokens).toBeLessThanOrEqual(800);
  });
});
