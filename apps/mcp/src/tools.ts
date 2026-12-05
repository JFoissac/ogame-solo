import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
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
import { z } from 'zod';
import type { SandboxWorld } from './sandbox.ts';
import { units } from './summary.ts';
import {
  adminEventSchema,
  adminGiftSchema,
  grantSchema,
  inspectScopeSchema,
  playerCommandSchema,
  tuningPatchSchema,
  zodMessage,
} from './validation.ts';

/**
 * Contexte des outils. Le mode live (étape suivante) remplacera `never` par
 * son client ; chaque outil choisit son backend via `sandboxOf`.
 */
export type ToolContext = { mode: 'sandbox'; sandbox: SandboxWorld } | { mode: 'live'; client: never };

interface ToolDef {
  title: string;
  description: string;
  shape: z.ZodRawShape;
  run: (args: unknown) => unknown;
}

function sandboxOf(ctx: ToolContext): SandboxWorld {
  if (ctx.mode !== 'sandbox') throw new Error('outil disponible en mode sandbox uniquement');
  return ctx.sandbox;
}

function oneLine(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.split('\n')[0] ?? 'erreur';
}

function define<S extends z.ZodRawShape>(
  title: string,
  description: string,
  shape: S,
  run: (args: z.infer<z.ZodObject<S>>) => unknown,
): ToolDef {
  const schema = z.object(shape).strict();
  return {
    title,
    description,
    shape,
    run: (raw) => {
      const parsed = schema.safeParse(raw ?? {});
      if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };
      try {
        return run(parsed.data);
      } catch (error) {
        return { ok: false, error: oneLine(error) };
      }
    },
  };
}

function admin(sandbox: SandboxWorld, action: AdminAction): Exclude<AdminResult, { ok: false }> {
  const result = applyAdminAction(sandbox.world, sandbox.cat, action);
  if (!result.ok) throw new Error(result.reason);
  return result;
}

function humanId(sandbox: SandboxWorld): number {
  const id = sandbox.world.humanEmpireId;
  if (id === null) throw new Error('aucun empire joueur dans ce monde');
  return id;
}

function runCommand(sandbox: SandboxWorld, command: PlayerCommand) {
  return applyCommand(sandbox.world, sandbox.cat, humanId(sandbox), command);
}

const dayOf = (gameMs: number) => Math.floor(gameMs / DAY_MS);

function inspect(sandbox: SandboxWorld, scope: z.infer<typeof inspectScopeSchema>, planetId?: number): unknown {
  const world = sandbox.world;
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

/** Définitions des 12 outils, testables sans processus MCP. */
export function createToolHandlers(ctx: ToolContext): Record<string, ToolDef> {
  return {
    sim_advance: define(
      'Avancer le temps',
      'Avance le monde sandbox de quelques heures, minutes ou jusqu’au prochain événement (168 h maximum).',
      {
        hours: z.number().min(0).max(168).optional(),
        minutes: z.number().min(0).max(168 * 60).optional(),
        untilNextEvent: z.boolean().optional(),
      },
      ({ hours, minutes, untilNextEvent }) => {
        const given = [hours, minutes, untilNextEvent === true ? true : undefined].filter((v) => v !== undefined);
        if (given.length !== 1) throw new Error('indiquer exactement un de hours, minutes ou untilNextEvent');
        const sandbox = sandboxOf(ctx);
        const result =
          untilNextEvent === true
            ? sandbox.advanceToNextEvent()
            : sandbox.advanceMs(hours !== undefined ? hours * 3_600_000 : (minutes ?? 0) * 60_000);
        return { gameMs: result.gameMs, day: dayOf(result.gameMs), hash: result.hash };
      },
    ),
    sim_set_time_scale: define(
      'Échelle de temps',
      'Change la vitesse du temps réel du serveur live.',
      { scale: z.number().positive().max(10_000) },
      () => {
        throw new Error('outil disponible en mode live uniquement');
      },
    ),
    sim_checkpoint: define(
      'Checkpoints',
      'Sauvegarde, restaure, liste ou supprime un checkpoint en mémoire (10 maximum).',
      {
        action: z.enum(['save', 'restore', 'list', 'delete']),
        id: z.string().max(32).optional(),
        label: z.string().max(80).optional(),
      },
      ({ action, id, label }) => {
        const sandbox = sandboxOf(ctx);
        if (action === 'list') return { ok: true, checkpoints: sandbox.checkpoints() };
        if (action === 'save') return { ok: true, id: sandbox.checkpointSave(label), hash: sandbox.hash() };
        if (id === undefined) throw new Error('id requis');
        if (action === 'delete') return { ok: sandbox.checkpointDelete(id) };
        return { ok: true, ...sandbox.checkpointRestore(id) };
      },
    ),
    game_get_summary: define('Résumé de partie', 'Renvoie un résumé compact de la partie (≤ 600 tokens).', {}, () =>
      sandboxOf(ctx).summary(),
    ),
    game_inspect: define(
      'Inspecter',
      'Détaille une planète, la galaxie, les empires IA, les rapports, l’usage LLM ou le tuning.',
      { scope: inspectScopeSchema, planetId: z.number().int().min(0).optional() },
      ({ scope, planetId }) => inspect(sandboxOf(ctx), scope, planetId),
    ),
    game_command: define(
      'Commande joueur',
      'Applique une commande de jeu au nom de l’empire joueur.',
      { command: playerCommandSchema },
      ({ command }) => {
        const sandbox = sandboxOf(ctx);
        const result = runCommand(sandbox, command);
        return { ...result, hash: sandbox.hash() };
      },
    ),
    game_batch_commands: define(
      'Lot de commandes',
      'Applique une liste de commandes dans l’ordre, avec arrêt optionnel à la première erreur.',
      { commands: z.array(playerCommandSchema).min(1).max(100), stopOnError: z.boolean().optional() },
      ({ commands, stopOnError }) => {
        const sandbox = sandboxOf(ctx);
        const results: { index: number; ok: boolean; code?: string; message?: string; hash: string }[] = [];
        for (const [index, command] of commands.entries()) {
          const result = runCommand(sandbox, command);
          results.push(
            result.ok
              ? { index, ok: true, hash: sandbox.hash() }
              : { index, ok: false, code: result.code, message: result.message, hash: sandbox.hash() },
          );
          if (!result.ok && stopOnError === true) break;
        }
        return { results };
      },
    ),
    admin_update_tuning: define(
      'Réglages (tuning)',
      'Modifie les réglages de jeu, bornés par TUNING_SPECS.',
      { patch: tuningPatchSchema.optional(), preset: tuningPatchSchema.optional() },
      ({ patch, preset }) => {
        const chosen = patch ?? preset;
        if (chosen === undefined) throw new Error('objet patch ou preset attendu');
        const result = admin(sandboxOf(ctx), { type: 'updateTuning', patch: chosen });
        return result.type === 'updateTuning' ? { ok: true, before: result.before, after: result.after } : result;
      },
    ),
    admin_liveops: define(
      'LiveOps',
      'Crée ou annule un événement, envoie un cadeau ou déclenche un cycle IA.',
      {
        action: z.enum(['createEvent', 'cancelEvent', 'sendGift', 'aiTrigger']),
        event: adminEventSchema.optional(),
        eventId: z.string().max(64).optional(),
        gift: adminGiftSchema.optional(),
        empireId: z.number().int().min(0).optional(),
        cycle: z.enum(['strategy', 'ops', 'director']).optional(),
      },
      ({ action, event, eventId, gift, empireId, cycle }) => {
        const sandbox = sandboxOf(ctx);
        switch (action) {
          case 'createEvent':
            if (event === undefined) throw new Error('event requis');
            return admin(sandbox, { type: 'createEvent', event });
          case 'cancelEvent':
            if (eventId === undefined) throw new Error('eventId requis');
            return admin(sandbox, { type: 'cancelEvent', eventId });
          case 'sendGift':
            if (gift === undefined) throw new Error('gift requis');
            return admin(sandbox, { type: 'sendGift', gift });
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
      },
    ),
    admin_grant: define(
      'Créditer',
      'Crédite ressources, Tokens, objets, reliques ou fragments au joueur, plafonnés au stockage.',
      grantSchema.shape,
      (grant) => admin(sandboxOf(ctx), { type: 'grant', ...grant }),
    ),
    sim_check_invariants: define('Invariants', 'Vérifie les invariants du monde ; liste vide = sain.', {}, () => ({
      violations: sandboxOf(ctx).invariants(),
    })),
    sim_auto_play: define(
      'Jeu automatique',
      'Avance le monde jour par jour (30 jours maximum) sans action joueur et résume l’état.',
      { days: z.number().int().min(1).max(30), commandsPerDay: z.number().int().min(0).max(50).optional() },
      ({ days }) => {
        // shortcut: V1 sans heuristique de construction (commandsPerDay ignoré), à brancher plus tard.
        const sandbox = sandboxOf(ctx);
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
      },
    ),
  };
}

export function registerTools(server: McpServer, ctx: ToolContext): void {
  for (const [name, def] of Object.entries(createToolHandlers(ctx))) {
    server.registerTool(name, { title: def.title, description: def.description, inputSchema: def.shape }, (args) => {
      const output = def.run(args);
      const isError = typeof output === 'object' && output !== null && 'ok' in output && output.ok === false;
      return { content: [{ type: 'text', text: JSON.stringify(output) }], isError };
    });
  }
}
