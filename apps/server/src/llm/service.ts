import { catalog } from '@ogame/data';
import {
  LLM_DIRECTIVE_HOLD_MS,
  availableFields,
  buildStrategyOptions,
  canColonize,
  capitalPlanet,
  computePlanetEconomy,
  directiveGoalAllowed,
  empirePlanets,
  hashString,
  mix32,
  planetCapacity,
  totalResourceValue,
  WORLD_EVENT_TTL_MS,
  type Empire,
  type World,
  type WorldEvent,
  type WorldEventOption,
} from '@ogame/sim';
import type { WorldStore } from '../storage.ts';
import type { LlmConfig } from './config.ts';
import { createProvider, type LlmProvider } from './providers.ts';
import type {
  LlmDiplomacyPayload,
  LlmJobPayload,
  LlmMessageRow,
  LlmNewsPayload,
  LlmStrategyPayload,
  LlmWorldEventPayload,
  LlmWorldEventResult,
} from './types.ts';
import { MIN_CONFIDENCE } from './validation.ts';
import { LlmWorker, strategyResultOf, type DrainSummary, type LlmWorkerClock } from './worker.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Cadence stratégique : un créneau par empire toutes les 8 h (6–12 h). */
export const STRATEGY_SLOT_MS = 8 * HOUR;
const MAX_DIPLOMACY_MESSAGES_PER_TICK = 4;
const MAX_MESSAGES_IN_SNAPSHOT = 24;
const JOURNAL_CURSOR_META = 'llm:journalIndex';

export interface LlmMessageView {
  key: string;
  kind: 'diplomacy_message' | 'world_news';
  empireId: number | null;
  otherId: number | null;
  atGameMs: number;
  text: string;
  source: 'llm' | 'fallback';
  provider: string | null;
}

export interface LlmPublicState {
  enabled: boolean;
  diplomacy: LlmMessageView[];
  news: LlmMessageView[];
  /** Textes d'événements de monde ; le client préfère `source === 'llm'` au gabarit. */
  worldEvents: LlmWorldEventView[];
  counters: {
    dayCalls: number;
    monthCalls: number;
    tokensIn: number;
    tokensOut: number;
    costUsd: number;
    budgetUsd: number | null;
    invalid: number;
  };
}

export interface LlmWorldEventView extends LlmWorldEventResult {
  eventId: string;
  source: 'llm' | 'fallback';
}

const WORLD_EVENT_KEY_PREFIX = 'we:';

const RESOURCE_LABELS: Record<string, string> = {
  metal: 'métal',
  crystal: 'cristal',
  deuterium: 'deutérium',
  relics: 'relique',
  fragments: 'fragment',
};

function formatAmounts(amounts: Record<string, number | undefined> | undefined, sign: string): string {
  const parts = Object.entries(amounts ?? {})
    .filter((entry): entry is [string, number] => entry[1] !== undefined && entry[1] > 0)
    .map(([key, value]) => `${sign}${String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} ${RESOURCE_LABELS[key] ?? key}`);
  return parts.length === 0 ? 'aucun' : parts.join(', ');
}

function optionSummary(option: WorldEventOption): { id: string; cost: string; gain: string } {
  return {
    id: option.id,
    cost: `coût : ${formatAmounts(option.cost, '')}`,
    gain: `gain : ${formatAmounts(option.gain, '+')}`,
  };
}

export function worldEventPayload(event: WorldEvent): LlmWorldEventPayload {
  const damage: LlmWorldEventPayload['damage'] = {};
  const source = event.damage;
  if (source?.planetId !== undefined) damage.planetId = source.planetId;
  if (source?.ships !== undefined) {
    damage.ships = Object.fromEntries(
      Object.entries(source.ships).filter((entry): entry is [string, number] => entry[1] !== undefined),
    );
  }
  if (source?.building !== undefined) {
    damage.building = { id: source.building.id, levels: source.building.fromLevel - source.building.toLevel };
  }
  if (source?.fleetId !== undefined) damage.fleetId = source.fleetId;
  if (source?.combatId !== undefined) damage.combatId = source.combatId;
  return {
    kind: 'world_event_text',
    eventId: event.id,
    eventKind: event.kind,
    site: { galaxy: event.site.galaxy, system: event.site.system, position: event.site.position },
    damage,
    debris: { metal: event.debris?.metal ?? 0, crystal: event.debris?.crystal ?? 0 },
    options: event.options.map(optionSummary),
    fallback: {
      title: event.template.title,
      description: event.template.description,
      optionLabels: { ...event.template.optionLabels },
    },
  };
}

function worldEventView(message: LlmMessageRow): LlmWorldEventView | null {
  if (!message.decisionKey.startsWith(WORLD_EVENT_KEY_PREFIX)) return null;
  try {
    const parsed = JSON.parse(message.text) as LlmWorldEventResult;
    return {
      eventId: message.decisionKey.slice(WORLD_EVENT_KEY_PREFIX.length),
      title: parsed.title,
      description: parsed.description,
      optionLabels: parsed.optionLabels,
      source: message.source,
    };
  } catch {
    return null;
  }
}

function dayStart(wallNow: number): number {
  const date = new Date(wallNow);
  date.setUTCHours(0, 0, 0, 0);
  return date.getTime();
}

function monthStart(wallNow: number): number {
  const date = new Date(wallNow);
  date.setUTCDate(1);
  date.setUTCHours(0, 0, 0, 0);
  return date.getTime();
}

function view(message: LlmMessageRow): LlmMessageView {
  return {
    key: message.decisionKey,
    kind: message.kind === 'world_news' ? 'world_news' : 'diplomacy_message',
    empireId: message.empireId,
    otherId: message.otherId,
    atGameMs: message.atGameMs,
    text: message.text,
    source: message.source,
    provider: message.provider,
  };
}

export function strategicContext(world: World, empire: Empire): string[] {
  const planets = empirePlanets(world, empire.id);
  const capital = capitalPlanet(world, empire.id);
  const economy = computePlanetEconomy(catalog, capital, empire.research, undefined, world.tuning, world.adminEvents);
  let resources = 0;
  let deficit = 0;
  let storage = 0;
  let storageFull = 0;
  for (const planet of planets) {
    const planetEconomy = computePlanetEconomy(catalog, planet, empire.research, undefined, world.tuning, world.adminEvents);
    if (planetEconomy.energyRatioNum < planetEconomy.energyRatioDen) deficit += 1;
    resources += totalResourceValue(planet.resources);
    const caps = planetCapacity(catalog, planet);
    const max = Math.max(planet.resources.metal / caps.metal, planet.resources.crystal / caps.crystal, planet.resources.deuterium / caps.deuterium);
    storage = Math.max(storage, max);
    if (max >= 0.9) storageFull += 1;
  }
  const wars = Object.values(empire.relations).filter((relation) => relation.state === 'war').length;
  const relations = Object.values(empire.relations)
    .filter((relation) => relation.state !== 'neutral')
    .slice(0, 3)
    .map((relation) => `${relation.state}:${relation.score}`);
  const memory = empire.memory
    .slice(-5)
    .map((entry) => `${entry.kind}:${entry.otherId ?? '-'}:${entry.magnitude}`);
  return [
    `âge ${Math.floor(world.nowMs / DAY)} j`,
    `planètes ${planets.length}`,
    `puissance ${Math.floor(empire.lastPower / 1000)}`,
    `ressources ${Math.floor(resources / 1000)}`,
    `rendement ${(economy.energyConsumed > 0 ? economy.energyProduced / economy.energyConsumed : 1).toFixed(2)}`,
    `déficits ${deficit}`,
    `stockage max ${storage.toFixed(2)}`,
    `stockage plein ${storageFull}`,
    `guerres ${wars}`,
    `relations ${relations.length === 0 ? 'aucune' : relations.join(',')}`,
    `mémoire ${memory.length === 0 ? 'vide' : memory.join(',')}`,
    `recherche énergie ${empire.research.energyTechnology}, ordinateur ${empire.research.computerTechnology}, astro ${empire.research.astrophysics}`,
    `champs libres ${availableFields(capital)}`,
    `tolérance au bluff ${world.tuning.aiBluffTolerancePct}%`,
  ];
}

function hasThreat(world: World, empire: Empire): boolean {
  const owned = new Set(empirePlanets(world, empire.id).map((planet) => planet.id));
  return world.fleets.some(
    (fleet) =>
      fleet.ownerId !== empire.id &&
      fleet.status === 'outbound' &&
      fleet.targetPlanetId !== null &&
      owned.has(fleet.targetPlanetId) &&
      fleet.mission === 'attack',
  );
}

function isDecisionPoint(world: World, empire: Empire): boolean {
  const atWar = Object.values(empire.relations).some((relation) => relation.state === 'war');
  if (atWar || canColonize(world, empire) || hasThreat(world, empire)) return true;
  if (empire.lastColonyAt !== null && world.nowMs - empire.lastColonyAt < 24 * HOUR) return true;
  for (const relation of Object.values(empire.relations)) {
    if (relation.state === 'peace' && world.nowMs - relation.lastChangeAt < 24 * HOUR) return true;
  }
  for (const planet of empirePlanets(world, empire.id)) {
    const economy = computePlanetEconomy(catalog, planet, empire.research, undefined, world.tuning, world.adminEvents);
    if (economy.energyRatioNum < economy.energyRatioDen) return true;
    const caps = planetCapacity(catalog, planet);
    if (
      planet.resources.metal >= caps.metal * 0.9 ||
      planet.resources.crystal >= caps.crystal * 0.9 ||
      planet.resources.deuterium >= caps.deuterium * 0.9
    ) {
      return true;
    }
  }
  return false;
}

export interface LlmServiceOptions {
  store: WorldStore;
  config: LlmConfig;
  fetchImpl?: typeof fetch;
  provider?: LlmProvider;
  clock?: LlmWorkerClock;
  onActivity?: () => void;
  log?: (entry: Record<string, unknown>) => void;
}

/**
 * Orchestrateur hors tick : collecte les vrais points de décision, persiste des
 * jobs idempotents et applique les directives validées au tick suivant. Aucun
 * fetch n'est jamais attendu par la simulation.
 */
export class LlmService {
  readonly config: LlmConfig;
  private readonly store: WorldStore;
  private readonly worker: LlmWorker;
  private readonly now: () => number;
  private readonly onActivity: () => void;
  private readonly log: (entry: Record<string, unknown>) => void;

  constructor(options: LlmServiceOptions) {
    this.config = options.config;
    this.store = options.store;
    const clock = options.clock;
    this.now = clock === undefined ? () => Date.now() : () => clock.now();
    this.onActivity = options.onActivity ?? (() => undefined);
    this.log = options.log ?? ((entry) => console.log(JSON.stringify({ scope: 'llm', ...entry })));
    const provider = options.provider ?? (options.config.enabled ? createProvider(options.config, options.fetchImpl) : null);
    this.worker = new LlmWorker({
      store: options.store,
      config: options.config,
      // Un provider factice n'est jamais appelé si enabled est false.
      provider: provider ?? {
        name: 'deepseek',
        complete: () => Promise.reject(new Error('LLM désactivé')),
      },
      clock: options.clock,
      onActivity: this.onActivity,
      log: this.log,
    });
  }

  get enabled(): boolean {
    return this.config.enabled;
  }

  start(): void {
    this.worker.start();
    if (this.config.enabled && this.config.providerOrder.length === 0) {
      this.log({ event: 'disabled_without_provider' });
    }
  }

  close(): void {
    this.worker.close();
  }

  drainOnce(): Promise<DrainSummary> {
    return this.worker.drainOnce();
  }

  /** Applique les résultats déjà terminés ; appelé avant `advanceTo`. */
  beforeTick(world: World): void {
    if (!this.enabled || world.ai.llm !== true) return;
    const jobs = this.store.llmUnappliedStrategyJobs(20);
    for (const job of jobs) {
      const result = strategyResultOf(job);
      let payload: LlmStrategyPayload | null = null;
      try {
        const parsed = JSON.parse(job.payloadJson) as LlmJobPayload;
        if (parsed.kind === 'strategy') payload = parsed;
      } catch {
        payload = null;
      }
      const empire = job.empireId === null ? undefined : world.empires[job.empireId];
      if (payload !== null && result !== null && empire !== undefined && result.confidence >= MIN_CONFIDENCE) {
        const option = payload.options.find((candidate) => candidate.id === result.optionId);
        if (option !== undefined && directiveGoalAllowed(world, catalog, empire, option.id)) {
          empire.llmDirective = {
            key: job.decisionKey,
            optionId: option.id,
            goal: option.id,
            at: world.nowMs,
            expiresAt: world.nowMs + LLM_DIRECTIVE_HOLD_MS,
            source: 'llm',
          };
          this.log({
            event: 'directive_applied',
            decisionKey: job.decisionKey,
            empireId: empire.id,
            optionId: option.id,
            confidence: result.confidence,
          });
        }
      }
      this.store.llmMarkApplied(job.decisionKey, this.now());
    }
  }

  /** Détecte les décisions réelles et enfile les jobs (aucun appel réseau). */
  afterTick(world: World): void {
    if (!this.enabled || world.ai.llm !== true) return;
    const wallNow = this.now();
    this.collectStrategy(world, wallNow);
    this.collectDiplomacy(world, wallNow);
    this.collectNews(world, wallNow);
    this.collectWorldEventText(world, wallNow);
  }

  /** Un job par événement non résolu et récent ; la clé `we:<id>` rend l'enfilage idempotent. */
  private collectWorldEventText(world: World, wallNow: number): void {
    for (const event of world.worldEvents) {
      if (event.resolvedAtMs !== null || event.createdAtMs < world.nowMs - WORLD_EVENT_TTL_MS) continue;
      const key = `${WORLD_EVENT_KEY_PREFIX}${event.id}`;
      if (
        this.store.enqueueLlmJob({
          decisionKey: key,
          kind: 'world_event_text',
          empireId: null,
          atGameMs: event.createdAtMs,
          payloadJson: JSON.stringify(worldEventPayload(event)),
          wallNow,
        })
      ) {
        this.log({ event: 'enqueued', kind: 'world_event_text', decisionKey: key });
      }
    }
  }

  private collectStrategy(world: World, wallNow: number): void {
    for (const empire of world.empires) {
      if (!empire.alive || empire.id === world.humanEmpireId) continue;
      if (!isDecisionPoint(world, empire)) continue;
      const offset = mix32(world.seed, empire.id + 901, 0) % STRATEGY_SLOT_MS;
      const slot = Math.floor((world.nowMs + offset) / STRATEGY_SLOT_MS);
      const key = `strategy:${empire.id}:${slot}`;
      const options = buildStrategyOptions(world, catalog, empire);
      const fallback = empire.plan?.goal ?? 'economy';
      const payload: LlmStrategyPayload = {
        kind: 'strategy',
        empireId: empire.id,
        empireName: empire.name,
        slot,
        options,
        fallbackOptionId: fallback,
        contextFacts: strategicContext(world, empire),
      };
      if (
        this.store.enqueueLlmJob({
          decisionKey: key,
          kind: 'strategy',
          empireId: empire.id,
          atGameMs: world.nowMs,
          payloadJson: JSON.stringify(payload),
          wallNow,
        })
      ) {
        this.log({ event: 'enqueued', kind: 'strategy', decisionKey: key, empireId: empire.id });
      }
    }
  }

  private collectDiplomacy(world: World, wallNow: number): void {
    const raw = this.store.getMeta(JOURNAL_CURSOR_META);
    const parsed = raw === null ? 0 : Number.parseInt(raw, 10);
    let cursor = Number.isInteger(parsed) && parsed >= 0 ? parsed : 0;
    if (cursor > world.journal.length) cursor = 0;
    const start = Math.max(cursor, Math.max(0, world.journal.length - 80));
    let enqueued = 0;
    // Curseur avancé seulement sur les entrées réellement traitées : au-delà du
    // plafond par tick, les événements restants sont repris au tick suivant au
    // lieu d'être perdus.
    let nextCursor = start;
    for (let index = start; index < world.journal.length; index += 1) {
      const entry = world.journal[index];
      if (entry === undefined || entry.empireId === undefined) {
        nextCursor = index + 1;
        continue;
      }
      if (entry.kind !== 'war' && entry.kind !== 'peace' && entry.kind !== 'alliance') {
        nextCursor = index + 1;
        continue;
      }
      if (enqueued >= MAX_DIPLOMACY_MESSAGES_PER_TICK) break;
      const key = `diplo:${entry.at}:${entry.empireId}:${entry.kind}:${hashString(entry.text)}`;
      const payload: LlmDiplomacyPayload = {
        kind: 'diplomacy_message',
        empireId: entry.empireId,
        otherId: entry.otherId ?? null,
        eventKind: entry.kind,
        eventText: entry.text,
        fallback: entry.text,
      };
      const inserted = this.store.enqueueLlmJob({
        decisionKey: key,
        kind: 'diplomacy_message',
        empireId: entry.empireId,
        atGameMs: entry.at,
        payloadJson: JSON.stringify(payload),
        wallNow,
      });
      nextCursor = index + 1;
      if (inserted) {
        enqueued += 1;
        this.log({ event: 'enqueued', kind: 'diplomacy_message', decisionKey: key });
      }
    }
    this.store.setMeta(JOURNAL_CURSOR_META, String(nextCursor));
  }

  private collectNews(world: World, wallNow: number): void {
    const day = Math.floor(world.nowMs / DAY);
    if (day < 1) return;
    const from = (day - 1) * DAY;
    const to = day * DAY;
    const entries = world.journal
      .filter((entry) => entry.at >= from && entry.at < to)
      .slice(-12)
      .map((entry) => entry.text);
    if (entries.length === 0) return;
    const key = `news:${day - 1}`;
    const payload: LlmNewsPayload = {
      kind: 'world_news',
      day: day - 1,
      entries,
      fallback: entries.slice(0, 3),
    };
    if (
      this.store.enqueueLlmJob({
        decisionKey: key,
        kind: 'world_news',
        empireId: null,
        atGameMs: world.nowMs,
        payloadJson: JSON.stringify(payload),
        wallNow,
      })
    ) {
      this.log({ event: 'enqueued', kind: 'world_news', decisionKey: key });
    }
  }

  snapshot(): LlmPublicState {
    const wallNow = this.now();
    const all = this.store.llmListMessages(MAX_MESSAGES_IN_SNAPSHOT);
    const diplomacy = all.filter((message) => message.kind === 'diplomacy_message').map(view);
    const news = all.filter((message) => message.kind === 'world_news').map(view);
    const month = this.store.llmUsageSummary(monthStart(wallNow));
    const day = this.store.llmUsageSummary(dayStart(wallNow));
    return {
      enabled: this.enabled,
      diplomacy,
      news,
      worldEvents: all
        .filter((message) => message.kind === 'world_event_text')
        .map(worldEventView)
        .filter((item): item is LlmWorldEventView => item !== null),
      counters: {
        dayCalls: day.calls,
        monthCalls: month.calls,
        tokensIn: month.tokensIn,
        tokensOut: month.tokensOut,
        costUsd: month.costUsd,
        budgetUsd: this.config.budgetUsdMonthly,
        invalid: month.invalid,
      },
    };
  }
}
