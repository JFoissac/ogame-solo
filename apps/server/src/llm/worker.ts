import type { WorldStore } from '../storage.ts';
import type { LlmConfig } from './config.ts';
import { buildPrompt, type BuiltPrompt } from './prompt.ts';
import { ProviderError, type LlmProvider, type ProviderResponse } from './providers.ts';
import type {
  LlmJob,
  LlmJobPayload,
  LlmResult,
  LlmStrategyResult,
} from './types.ts';
import {
  fallbackResult,
  isDiplomacyResult,
  isNewsResult,
  isStrategyResult,
  isWorldEventTextResult,
  validateResponse,
} from './validation.ts';

export interface LlmWorkerClock {
  now(): number;
  sleep(ms: number, signal: AbortSignal): Promise<void>;
}

const PRUNE_INTERVAL_MS = 6 * 3_600_000;

const realClock: LlmWorkerClock = {
  now: () => Date.now(),
  sleep: (ms, signal) =>
    new Promise((resolve) => {
      if (signal.aborted) {
        resolve();
        return;
      }
      const timer = setTimeout(resolve, ms);
      signal.addEventListener('abort', () => {
        clearTimeout(timer);
        resolve();
      }, { once: true });
    }),
};

export interface LlmWorkerOptions {
  store: WorldStore;
  config: LlmConfig;
  provider: LlmProvider;
  clock?: LlmWorkerClock;
  /** Appelé après une écriture de message ou un changement applicable. */
  onActivity?: () => void;
  log?: (entry: Record<string, unknown>) => void;
}

export interface DrainSummary {
  processed: number;
  calls: number;
  cacheHits: number;
  invalid: number;
  failures: number;
  skipped: number;
}

function parsePayload(job: LlmJob): LlmJobPayload | null {
  try {
    const parsed = JSON.parse(job.payloadJson) as LlmJobPayload;
    if (parsed.kind !== job.kind) return null;
    return parsed;
  } catch {
    return null;
  }
}

function costOf(config: LlmConfig, tokensIn: number, tokensOut: number): number {
  if (config.inputUsdPerMTok === null || config.outputUsdPerMTok === null) return 0;
  return (
    (tokensIn / 1_000_000) * config.inputUsdPerMTok +
    (tokensOut / 1_000_000) * config.outputUsdPerMTok
  );
}

function dayStart(wallNow: number): number {
  const date = new Date(wallNow);
  date.setUTCHours(0, 0, 0, 0);
  return date.getTime();
}

export class LlmWorker {
  private readonly store: WorldStore;
  private readonly config: LlmConfig;
  private readonly provider: LlmProvider;
  private readonly clock: LlmWorkerClock;
  private readonly onActivity: () => void;
  private readonly log: (entry: Record<string, unknown>) => void;
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;
  private closed = false;
  private lastPruneWall = 0;
  private readonly abort = new AbortController();

  constructor(options: LlmWorkerOptions) {
    this.store = options.store;
    this.config = options.config;
    this.provider = options.provider;
    this.clock = options.clock ?? realClock;
    this.onActivity = options.onActivity ?? (() => undefined);
    this.log =
      options.log ??
      ((entry) => {
        console.log(JSON.stringify({ scope: 'llm', ...entry }));
      });
  }

  get enabled(): boolean {
    return this.config.enabled && !this.closed && this.config.providerOrder.length > 0;
  }

  start(): void {
    if (!this.enabled || this.timer !== null) return;
    const recovered = this.store.llmRecoverInflight(this.clock.now());
    if (recovered > 0) this.log({ event: 'recovered_inflight', count: recovered });
    // File asynchrone : le tick n'attend jamais ce timer ni les fetch.
    this.timer = setInterval(() => {
      void this.drainOnce();
    }, 1_000);
    this.timer.unref?.();
  }

  close(): void {
    this.closed = true;
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.abort.abort();
    const recovered = this.store.llmRecoverInflight(this.clock.now());
    if (recovered > 0) this.log({ event: 'requeued_on_shutdown', count: recovered });
  }

  /** Traite les jobs dus une fois. Peut être appelé par un test sans timer. */
  async drainOnce(): Promise<DrainSummary> {
    const summary: DrainSummary = {
      processed: 0,
      calls: 0,
      cacheHits: 0,
      invalid: 0,
      failures: 0,
      skipped: 0,
    };
    if (!this.enabled || this.running) return summary;
    this.running = true;
    try {
      const jobs = this.store.llmPendingJobs(this.clock.now(), 8);
      for (const job of jobs) {
        if (this.closed) break;
        await this.process(job, summary);
      }
      this.maybePrune();
    } finally {
      this.running = false;
    }
    return summary;
  }

  /** Purge périodique bornée ; jamais sur le chemin du tick. */
  private maybePrune(): void {
    const now = this.clock.now();
    if (now - this.lastPruneWall < PRUNE_INTERVAL_MS) return;
    this.lastPruneWall = now;
    const pruned = this.store.pruneLlm(now);
    if (pruned.jobs + pruned.usage + pruned.cache + pruned.messages > 0) {
      this.log({ event: 'pruned', ...pruned });
    }
  }

  private async process(job: LlmJob, summary: DrainSummary): Promise<void> {
    const wallNow = this.clock.now();
    const payload = parsePayload(job);
    if (payload === null) {
      this.store.llmRecordSkip(job.decisionKey, 'payload illisible', wallNow);
      summary.skipped += 1;
      return;
    }
    const budget = this.config.budgetUsdMonthly;
    if (budget !== null && this.store.llmMonthlyCost(wallNow) >= budget) {
      this.finishFallback(job, payload, 'budget mensuel atteint', wallNow, summary);
      return;
    }
    if (this.store.llmCallsSince(dayStart(wallNow)) >= this.config.maxCallsPerDay) {
      this.finishFallback(job, payload, 'plafond quotidien atteint', wallNow, summary);
      return;
    }
    const prompt = buildPrompt(payload, this.config.maxContextTokens);
    const cached = this.store.llmCacheGet(job.kind, prompt.promptHash);
    if (cached !== null) {
      const validation = validateResponse(cached.resultJson, payload);
      if (validation.ok) {
        this.store.llmRecordSuccess({
          decisionKey: job.decisionKey,
          resultJson: JSON.stringify(validation.result),
          provider: 'cache',
          tokensIn: 0,
          tokensOut: 0,
          costUsd: 0,
          cacheHit: true,
          wallNow,
        });
        // Un hit de cache n'est pas un appel API : il ne consomme ni le
        // plafond quotidien ni le budget, et n'ajoute pas de ligne d'usage.
        this.publish(job, validation.result, 'cache');
        summary.processed += 1;
        summary.cacheHits += 1;
        return;
      }
    }

    this.store.llmMarkInflight(job.decisionKey, wallNow);
    let lastError: unknown = null;
    for (let attempt = 1; attempt <= this.config.maxAttempts; attempt += 1) {
      if (this.closed) {
        this.store.llmRecordFailure({
          decisionKey: job.decisionKey,
          terminal: false,
          error: 'arrêt du serveur',
          nextAttemptWall: wallNow + this.config.baseBackoffMs,
          wallNow: this.clock.now(),
        });
        return;
      }
      const controller = new AbortController();
      const onAbort = (): void => controller.abort();
      this.abort.signal.addEventListener('abort', onAbort, { once: true });
      // Quand le fournisseur gère lui-même un timeout par tentative (routage
      // principal/secours), un délai global ici couperait le secours au moment
      // même où le principal expire. Le signal du worker reste l'arrêt serveur.
      const timer =
        this.provider.managesTimeouts === true
          ? null
          : setTimeout(() => controller.abort(), this.config.timeoutMs);
      const started = this.clock.now();
      try {
        const response = await this.provider.complete({
          system: prompt.system,
          user: prompt.user,
          signal: controller.signal,
        });
        if (timer !== null) clearTimeout(timer);
        this.abort.signal.removeEventListener('abort', onAbort);
        summary.calls += 1;
        this.recordResponse(job, payload, prompt, response, started, summary);
        return;
      } catch (error) {
        if (timer !== null) clearTimeout(timer);
        this.abort.signal.removeEventListener('abort', onAbort);
        lastError = error;
        const aborted = controller.signal.aborted;
        this.log({
          event: 'call_failed',
          decisionKey: job.decisionKey,
          kind: job.kind,
          attempt,
          provider: this.provider.name,
          status: error instanceof ProviderError ? error.status : null,
          timeout: aborted && !this.closed,
          error: error instanceof Error ? error.name : 'unknown',
          latencyMs: this.clock.now() - started,
        });
        if (attempt < this.config.maxAttempts) {
          const backoff = this.config.baseBackoffMs * 2 ** (attempt - 1);
          await this.clock.sleep(backoff, this.abort.signal);
        }
      }
    }
    const now = this.clock.now();
    this.store.llmRecordFailure({
      decisionKey: job.decisionKey,
      terminal: true,
      error: lastError instanceof Error ? lastError.message : 'échec fournisseur',
      nextAttemptWall: now,
      wallNow: now,
    });
    this.store.llmRecordUsage({
      decisionKey: job.decisionKey,
      kind: job.kind,
      provider: this.provider.name,
      tokensIn: 0,
      tokensOut: 0,
      costUsd: 0,
      status: 'error',
      wallNow: now,
    });
    summary.failures += 1;
    this.finishFallback(job, payload, 'fournisseur indisponible', now, summary);
  }

  private recordResponse(
    job: LlmJob,
    payload: LlmJobPayload,
    prompt: BuiltPrompt,
    response: ProviderResponse,
    startedWall: number,
    summary: DrainSummary,
  ): void {
    const now = this.clock.now();
    const cost = costOf(this.config, response.tokensIn, response.tokensOut);
    const validation = validateResponse(response.text, payload);
    this.log({
      event: 'call_ok',
      decisionKey: job.decisionKey,
      kind: job.kind,
      provider: response.provider,
      latencyMs: now - startedWall,
      tokensIn: response.tokensIn,
      tokensOut: response.tokensOut,
      costUsd: cost,
      promptTokensEstimated: prompt.estimatedTokens,
      promptHash: prompt.promptHash,
      valid: validation.ok,
    });
    if (!validation.ok) {
      summary.invalid += 1;
      this.store.llmRecordUsage({
        decisionKey: job.decisionKey,
        kind: job.kind,
        provider: response.provider,
        tokensIn: response.tokensIn,
        tokensOut: response.tokensOut,
        costUsd: cost,
        status: 'invalid',
        wallNow: now,
      });
      this.store.llmRecordFailure({
        decisionKey: job.decisionKey,
        terminal: true,
        error: `JSON invalide: ${validation.error}`,
        nextAttemptWall: now,
        wallNow: now,
      });
      this.finishFallback(job, payload, 'réponse invalide', now, summary);
      return;
    }
    this.store.llmRecordSuccess({
      decisionKey: job.decisionKey,
      resultJson: JSON.stringify(validation.result),
      provider: response.provider,
      tokensIn: response.tokensIn,
      tokensOut: response.tokensOut,
      costUsd: cost,
      cacheHit: false,
      wallNow: now,
    });
    this.store.llmRecordUsage({
      decisionKey: job.decisionKey,
      kind: job.kind,
      provider: response.provider,
      tokensIn: response.tokensIn,
      tokensOut: response.tokensOut,
      costUsd: cost,
      status: 'ok',
      wallNow: now,
    });
    this.store.llmCacheSet({
      kind: job.kind,
      promptHash: prompt.promptHash,
      resultJson: JSON.stringify(validation.result),
      provider: response.provider,
      wallNow: now,
    });
    this.publish(job, validation.result, 'llm');
    summary.processed += 1;
  }

  private finishFallback(
    job: LlmJob,
    payload: LlmJobPayload,
    reason: string,
    wallNow: number,
    summary: DrainSummary,
  ): void {
    const result = fallbackResult(payload);
    const current = this.store.llmGetJob(job.decisionKey);
    if (current !== null && (current.status === 'pending' || current.status === 'inflight')) {
      // Budget/plafond épuisé ou fournisseur indisponible : le job est terminé
      // avec un repli valide, jamais bloqué indéfiniment. Un job déjà marqué
      // `failed` (réponse invalide) n'est pas réécrit en succès.
      this.store.llmRecordFailure({
        decisionKey: job.decisionKey,
        terminal: true,
        error: reason,
        nextAttemptWall: wallNow,
        wallNow,
      });
      this.store.llmRecordSuccess({
        decisionKey: job.decisionKey,
        resultJson: JSON.stringify(result),
        provider: 'cache',
        tokensIn: 0,
        tokensOut: 0,
        costUsd: 0,
        cacheHit: false,
        wallNow,
      });
    }
    this.publish(job, result, 'fallback');
    this.log({ event: 'fallback', decisionKey: job.decisionKey, kind: job.kind, reason });
    summary.skipped += 1;
    summary.processed += 1;
  }

  private publish(job: LlmJob, result: LlmResult, source: 'llm' | 'fallback' | 'cache'): void {
    if (isStrategyResult(result)) {
      // La directive est appliquée par GameService au prochain tick, jamais
      // par le worker : le LLM ne touche pas l'état directement.
      return;
    }
    const payload = parsePayload(job);
    if (payload === null) return;
    const storedProvider = this.store.llmGetJob(job.decisionKey)?.provider ?? this.provider.name;
    if (isDiplomacyResult(result)) {
      this.store.llmInsertMessage({
        decisionKey: job.decisionKey,
        kind: job.kind,
        empireId: payload.kind === 'diplomacy_message' ? payload.empireId : null,
        otherId: payload.kind === 'diplomacy_message' ? payload.otherId : null,
        atGameMs: job.atGameMs,
        text: result.message,
        source: source === 'llm' || source === 'cache' ? 'llm' : 'fallback',
        provider: source === 'llm' || source === 'cache' ? storedProvider : null,
        createdWallMs: this.clock.now(),
      });
      this.onActivity();
      return;
    }
    if (isNewsResult(result) || isWorldEventTextResult(result)) {
      // Texte d'événement : JSON complet, relu par `LlmService.snapshot()`.
      const text = isNewsResult(result) ? result.headlines.join(' ') : JSON.stringify(result);
      this.store.llmInsertMessage({
        decisionKey: job.decisionKey,
        kind: job.kind,
        empireId: null,
        otherId: null,
        atGameMs: job.atGameMs,
        text,
        source: source === 'llm' || source === 'cache' ? 'llm' : 'fallback',
        provider: source === 'llm' || source === 'cache' ? storedProvider : null,
        createdWallMs: this.clock.now(),
      });
      this.onActivity();
    }
  }
}

export function strategyResultOf(job: LlmJob): LlmStrategyResult | null {
  if (job.resultJson === null) return null;
  try {
    const parsed = JSON.parse(job.resultJson) as LlmResult;
    return isStrategyResult(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
