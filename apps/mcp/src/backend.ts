import {
  DAY_MS,
  TUNING_SPECS,
  applyAdminAction,
  applyCommand,
  runDirector,
  runOps,
  runStrategy,
  type AdminAction,
  type AdminResult,
  type PlayerCommand,
} from '@ogame/sim';
import type { z } from 'zod';
import type { LiveClient } from './live.ts';
import type { SandboxWorld } from './sandbox.ts';
import { estimateSummaryTokens, units } from './summary.ts';
import type {
  adminEventSchema,
  adminGiftSchema,
  grantSchema,
  InspectScope,
  tuningPatchSchema,
} from './validation.ts';

export type AdvanceArgs = { hours?: number; minutes?: number; untilNextEvent?: boolean };
export type CheckpointArgs = { action: 'save' | 'restore' | 'list' | 'delete'; id?: string; label?: string };
export type TuningArgs = { patch?: z.infer<typeof tuningPatchSchema>; preset?: z.infer<typeof tuningPatchSchema> };
export type LiveOpsArgs = {
  action: 'createEvent' | 'cancelEvent' | 'sendGift' | 'aiTrigger';
  event?: z.infer<typeof adminEventSchema>;
  eventId?: string;
  gift?: z.infer<typeof adminGiftSchema>;
  empireId?: number;
  cycle?: 'strategy' | 'ops' | 'director';
};
export type GrantArgs = z.infer<typeof grantSchema>;

/** Un appel par outil ; résultat synchrone (sandbox) ou promesse (live). */
export interface ToolBackend {
  readonly mode: 'sandbox' | 'live';
  simAdvance(args: AdvanceArgs): unknown;
  simSetTimeScale(args: { scale: number }): unknown;
  simCheckpoint(args: CheckpointArgs): unknown;
  gameGetSummary(): unknown;
  gameInspect(args: { scope: InspectScope; planetId?: number }): unknown;
  gameCommand(args: { command: PlayerCommand }): unknown;
  gameBatchCommands(args: { commands: PlayerCommand[]; stopOnError?: boolean }): unknown;
  adminUpdateTuning(args: TuningArgs): unknown;
  adminLiveops(args: LiveOpsArgs): unknown;
  adminGrant(args: GrantArgs): unknown;
  simCheckInvariants(): unknown;
  simAutoPlay(args: { days: number; commandsPerDay?: number }): unknown;
}

const dayOf = (gameMs: number) => Math.floor(gameMs / DAY_MS);
const SUMMARY_TOKEN_BUDGET = 600;

function required<T>(value: T | undefined, name: string): T {
  if (value === undefined) throw new Error(`${name} requis`);
  return value;
}

export class SandboxBackend implements ToolBackend {
  readonly mode = 'sandbox' as const;

  readonly sandbox: SandboxWorld;

  constructor(sandbox: SandboxWorld) {
    this.sandbox = sandbox;
  }

  #admin(action: AdminAction): Exclude<AdminResult, { ok: false }> {
    const result = applyAdminAction(this.sandbox.world, this.sandbox.cat, action);
    if (!result.ok) throw new Error(result.reason);
    return result;
  }

  #run(command: PlayerCommand) {
    const id = this.sandbox.world.humanEmpireId;
    if (id === null) throw new Error('aucun empire joueur dans ce monde');
    return applyCommand(this.sandbox.world, this.sandbox.cat, id, command);
  }

  simAdvance({ hours, minutes, untilNextEvent }: AdvanceArgs) {
    const result =
      untilNextEvent === true
        ? this.sandbox.advanceToNextEvent()
        : this.sandbox.advanceMs(hours !== undefined ? hours * 3_600_000 : (minutes ?? 0) * 60_000);
    return { gameMs: result.gameMs, day: dayOf(result.gameMs), hash: result.hash };
  }

  simSetTimeScale(): never {
    throw new Error('outil disponible en mode live uniquement');
  }

  simCheckpoint({ action, id, label }: CheckpointArgs) {
    const sandbox = this.sandbox;
    if (action === 'list') return { ok: true, checkpoints: sandbox.checkpoints() };
    if (action === 'save') return { ok: true, id: sandbox.checkpointSave(label), hash: sandbox.hash() };
    const chosen = required(id, 'id');
    if (action === 'delete') return { ok: sandbox.checkpointDelete(chosen) };
    return { ok: true, ...sandbox.checkpointRestore(chosen) };
  }

  gameGetSummary() {
    return this.sandbox.summary();
  }

  gameInspect({ scope, planetId }: { scope: InspectScope; planetId?: number }): unknown {
    const world = this.sandbox.world;
    switch (scope) {
      case 'planet': {
        const planet = world.planets.find((item) => item.id === planetId);
        if (planet === undefined) throw new Error('planète inconnue (planetId requis)');
        const nonZero = (record: Record<string, number>) =>
          Object.fromEntries(Object.entries(record).filter(([, value]) => value !== 0));
        return {
          id: planet.id,
          name: planet.name,
          ownerId: planet.ownerId,
          coord: planet.coord,
          isMoon: planet.isMoon,
          fields: planet.fields,
          resources: units(planet.resources),
          buildings: nonZero(planet.buildings),
          ships: nonZero(planet.ships),
          defenses: nonZero(planet.defenses),
          buildingQueue: planet.buildingQueue,
          shipyardQueue: planet.shipyardQueue,
        };
      }
      case 'galaxy': {
        const systems: Record<string, { position: number; planetId: number; ownerId: number; name: string }[]> = {};
        for (const planet of world.planets) {
          const key = `${planet.coord.galaxy}:${planet.coord.system}`;
          (systems[key] ??= []).push({
            position: planet.coord.position,
            planetId: planet.id,
            ownerId: planet.ownerId,
            name: planet.name,
          });
        }
        return { systems };
      }
      case 'ai_empires':
        return world.empires.map((empire) => {
          const owned = world.planets.filter((planet) => planet.ownerId === empire.id);
          const resources = { metal: 0, crystal: 0, deuterium: 0 };
          for (const planet of owned) {
            resources.metal += planet.resources.metal;
            resources.crystal += planet.resources.crystal;
            resources.deuterium += planet.resources.deuterium;
          }
          return {
            id: empire.id,
            name: empire.name,
            alive: empire.alive,
            personality: empire.personality ?? null,
            posture: empire.posture,
            power: empire.lastPower,
            planets: owned.length,
            resources: units(resources),
            fleets: world.fleets.filter((fleet) => fleet.ownerId === empire.id).length,
          };
        });
      case 'reports':
        return world.missionReports.slice(-5);
      case 'llm_usage':
        return { messages: 0, cout24h: 0 };
      case 'tuning':
        // `events` en plus du brief : seul endroit où les événements LiveOps sont lisibles.
        return { tuning: world.tuning, specs: TUNING_SPECS, events: world.adminEvents };
    }
  }

  gameCommand({ command }: { command: PlayerCommand }) {
    return { ...this.#run(command), hash: this.sandbox.hash() };
  }

  gameBatchCommands({ commands, stopOnError }: { commands: PlayerCommand[]; stopOnError?: boolean }) {
    const results: { index: number; ok: boolean; code?: string; message?: string; hash: string }[] = [];
    for (const [index, command] of commands.entries()) {
      const result = this.#run(command);
      const hash = this.sandbox.hash();
      results.push(
        result.ok ? { index, ok: true, hash } : { index, ok: false, code: result.code, message: result.message, hash },
      );
      if (!result.ok && stopOnError === true) break;
    }
    return { results };
  }

  adminUpdateTuning({ patch, preset }: TuningArgs) {
    const chosen = patch ?? preset;
    if (chosen === undefined) throw new Error('objet patch ou preset attendu');
    const result = this.#admin({ type: 'updateTuning', patch: chosen });
    return result.type === 'updateTuning' ? { ok: true, before: result.before, after: result.after } : result;
  }

  adminLiveops({ action, event, eventId, gift, empireId, cycle }: LiveOpsArgs) {
    const sandbox = this.sandbox;
    switch (action) {
      case 'createEvent':
        return this.#admin({ type: 'createEvent', event: required(event, 'event') });
      case 'cancelEvent':
        return this.#admin({ type: 'cancelEvent', eventId: required(eventId, 'eventId') });
      case 'sendGift':
        return this.#admin({ type: 'sendGift', gift: required(gift, 'gift') });
      case 'aiTrigger': {
        const chosen = cycle ?? 'strategy';
        if (chosen === 'director') {
          runDirector(sandbox.world);
          return { ok: true, cycle: chosen, hash: sandbox.hash() };
        }
        const empire = empireId === undefined ? undefined : sandbox.world.empires[empireId];
        if (empire === undefined || empire.id === sandbox.world.humanEmpireId) {
          throw new Error('empireId d’un empire IA requis');
        }
        if (chosen === 'strategy') runStrategy(sandbox.world, sandbox.cat, empire);
        else runOps(sandbox.world, sandbox.cat, empire);
        return { ok: true, cycle: chosen, empireId: empire.id, hash: sandbox.hash() };
      }
    }
  }

  adminGrant(grant: GrantArgs) {
    return this.#admin({ type: 'grant', ...grant });
  }

  simCheckInvariants() {
    return { violations: this.sandbox.invariants() };
  }

  simAutoPlay({ days }: { days: number; commandsPerDay?: number }) {
    // shortcut: V1 sans heuristique de construction (commandsPerDay ignoré), à brancher plus tard.
    const sandbox = this.sandbox;
    for (let day = 0; day < days; day++) sandbox.advanceMs(DAY_MS);
    const world = sandbox.world;
    const human = world.humanEmpireId;
    const owned = world.planets.filter((planet) => planet.ownerId === human);
    const ressources = { metal: 0, crystal: 0, deuterium: 0 };
    for (const planet of owned) {
      ressources.metal += planet.resources.metal;
      ressources.crystal += planet.resources.crystal;
      ressources.deuterium += planet.resources.deuterium;
    }
    return {
      days,
      gameMs: world.nowMs,
      hash: sandbox.hash(),
      violations: sandbox.invariants(),
      resume: {
        ressources: units(ressources),
        planetes: owned.length,
        flottes: world.fleets.filter((fleet) => fleet.ownerId === human).length,
      },
    };
  }
}

/** Chaque outil = une route admin du monde `client.world`. */
export class LiveBackend implements ToolBackend {
  readonly mode = 'live' as const;

  readonly client: LiveClient;

  constructor(client: LiveClient) {
    this.client = client;
  }

  get #w(): string {
    return this.client.worldPath;
  }

  simAdvance({ hours, minutes, untilNextEvent }: AdvanceArgs) {
    if (untilNextEvent === true) throw new Error('untilNextEvent non supporté en live');
    const total = Math.round(hours !== undefined ? hours * 60 : (minutes ?? 0));
    // Route globale côté serveur : le monde est passé dans le corps.
    return this.client.post('/dev/advance', { minutes: total, slug: this.client.world });
  }

  simSetTimeScale({ scale }: { scale: number }) {
    return this.client.post('/dev/time-scale', { scale });
  }

  simCheckpoint(): never {
    throw new Error('outil disponible en mode sandbox uniquement');
  }

  async gameGetSummary() {
    const [summary, info] = await Promise.all([
      this.client.get<Record<string, unknown>>(`${this.#w}/summary`),
      this.client.get<{ world?: { hash?: unknown; seq?: unknown } }>(this.#w),
    ]);
    const out: Record<string, unknown> = { ...summary, hash: info.world?.hash ?? null, seq: info.world?.seq ?? null };
    // Borne : on retire les champs les plus lourds (hors hash/seq) jusqu'à tenir dans le budget.
    const dropped: string[] = [];
    while (estimateSummaryTokens(out) > SUMMARY_TOKEN_BUDGET) {
      const heaviest = Object.keys(out)
        .filter((key) => key !== 'hash' && key !== 'seq' && key !== 'ok')
        .sort((a, b) => JSON.stringify(out[b]).length - JSON.stringify(out[a]).length)[0];
      if (heaviest === undefined) break;
      delete out[heaviest];
      dropped.push(heaviest);
    }
    if (dropped.length > 0) out['tronque'] = dropped;
    return out;
  }

  gameInspect({ scope, planetId }: { scope: InspectScope; planetId?: number }) {
    const query = new URLSearchParams({ what: scope });
    if (planetId !== undefined) query.set('planetId', String(planetId));
    return this.client.get(`${this.#w}/inspect?${query.toString()}`);
  }

  gameCommand({ command }: { command: PlayerCommand }) {
    return this.client.post(`${this.#w}/command`, { command });
  }

  gameBatchCommands({ commands, stopOnError }: { commands: PlayerCommand[]; stopOnError?: boolean }) {
    // Le serveur arrête par défaut ; on envoie la valeur explicite (sandbox : false par défaut).
    return this.client.post(`${this.#w}/command/batch`, { commands, stopOnError: stopOnError === true });
  }

  adminUpdateTuning({ patch, preset }: TuningArgs) {
    if (patch !== undefined) return this.client.post(`${this.#w}/tuning`, { patch });
    if (preset !== undefined) return this.client.post(`${this.#w}/tuning`, { preset });
    throw new Error('objet patch ou preset attendu');
  }

  adminLiveops({ action, event, eventId, gift, empireId, cycle }: LiveOpsArgs) {
    switch (action) {
      case 'createEvent':
        return this.client.post(`${this.#w}/events`, { event: required(event, 'event') });
      case 'cancelEvent':
        return this.client.del(`${this.#w}/events/${encodeURIComponent(required(eventId, 'eventId'))}`, {});
      case 'sendGift':
        return this.client.post(`${this.#w}/gifts`, { gift: required(gift, 'gift') });
      case 'aiTrigger':
        return this.client.post(`${this.#w}/ai/trigger`, { empireId, cycle: cycle ?? 'strategy' });
    }
  }

  adminGrant(grant: GrantArgs) {
    return this.client.post(`${this.#w}/grant`, grant);
  }

  simCheckInvariants() {
    return this.client.get(`${this.#w}/invariants`);
  }

  simAutoPlay(): never {
    throw new Error('outil disponible en mode sandbox uniquement');
  }
}
