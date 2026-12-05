import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { ToolBackend } from './backend.ts';
import {
  adminEventSchema,
  adminGiftSchema,
  grantSchema,
  inspectScopeSchema,
  playerCommandSchema,
  tuningPatchSchema,
  zodMessage,
} from './validation.ts';

interface ToolDef {
  title: string;
  description: string;
  shape: z.ZodRawShape;
  /** Résultat synchrone (sandbox) ou promesse (live) ; ne lève jamais. */
  run: (args: unknown) => unknown;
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
        const output = run(parsed.data);
        if (output instanceof Promise) {
          return output.catch((error: unknown) => ({ ok: false, error: oneLine(error) }));
        }
        return output;
      } catch (error) {
        return { ok: false, error: oneLine(error) };
      }
    },
  };
}

/** Définitions des 12 outils, testables sans processus MCP. */
export function createToolHandlers(backend: ToolBackend): Record<string, ToolDef> {
  return {
    sim_advance: define(
      'Avancer le temps',
      'Avance le monde de quelques heures, minutes ou (sandbox) jusqu’au prochain événement (168 h maximum).',
      {
        hours: z.number().min(0).max(168).optional(),
        minutes: z.number().min(0).max(168 * 60).optional(),
        untilNextEvent: z.boolean().optional(),
      },
      (args) => {
        const given = [args.hours, args.minutes, args.untilNextEvent === true ? true : undefined];
        if (given.filter((v) => v !== undefined).length !== 1) {
          throw new Error('indiquer exactement un de hours, minutes ou untilNextEvent');
        }
        return backend.simAdvance(args);
      },
    ),
    sim_set_time_scale: define(
      'Échelle de temps',
      'Change la vitesse du temps réel du serveur live.',
      { scale: z.number().positive().max(10_000) },
      (args) => backend.simSetTimeScale(args),
    ),
    sim_checkpoint: define(
      'Checkpoints',
      'Sauvegarde, restaure, liste ou supprime un checkpoint en mémoire (10 maximum, sandbox).',
      {
        action: z.enum(['save', 'restore', 'list', 'delete']),
        id: z.string().max(32).optional(),
        label: z.string().max(80).optional(),
      },
      (args) => backend.simCheckpoint(args),
    ),
    game_get_summary: define('Résumé de partie', 'Renvoie un résumé compact de la partie (≤ 600 tokens).', {}, () =>
      backend.gameGetSummary(),
    ),
    game_inspect: define(
      'Inspecter',
      'Détaille une planète, la galaxie, les empires IA, les rapports, l’usage LLM ou le tuning.',
      { scope: inspectScopeSchema, planetId: z.number().int().min(0).optional() },
      (args) => backend.gameInspect(args),
    ),
    game_command: define(
      'Commande joueur',
      'Applique une commande de jeu au nom de l’empire joueur.',
      { command: playerCommandSchema },
      (args) => backend.gameCommand(args),
    ),
    game_batch_commands: define(
      'Lot de commandes',
      'Applique une liste de commandes dans l’ordre, avec arrêt optionnel à la première erreur.',
      { commands: z.array(playerCommandSchema).min(1).max(100), stopOnError: z.boolean().optional() },
      (args) => backend.gameBatchCommands(args),
    ),
    admin_update_tuning: define(
      'Réglages (tuning)',
      'Modifie les réglages de jeu, bornés par TUNING_SPECS.',
      { patch: tuningPatchSchema.optional(), preset: tuningPatchSchema.optional() },
      (args) => backend.adminUpdateTuning(args),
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
      (args) => backend.adminLiveops(args),
    ),
    admin_grant: define(
      'Créditer',
      'Crédite ressources, Tokens, objets, reliques ou fragments au joueur, plafonnés au stockage.',
      grantSchema.shape,
      (grant) => backend.adminGrant(grant),
    ),
    sim_check_invariants: define('Invariants', 'Vérifie les invariants du monde ; liste vide = sain.', {}, () =>
      backend.simCheckInvariants(),
    ),
    sim_auto_play: define(
      'Jeu automatique',
      'Avance le monde sandbox jour par jour (30 jours maximum) sans action joueur et résume l’état.',
      { days: z.number().int().min(1).max(30), commandsPerDay: z.number().int().min(0).max(50).optional() },
      (args) => backend.simAutoPlay(args),
    ),
  };
}

export function registerTools(server: McpServer, backend: ToolBackend): void {
  for (const [name, def] of Object.entries(createToolHandlers(backend))) {
    server.registerTool(
      name,
      { title: def.title, description: def.description, inputSchema: def.shape },
      async (args) => {
        const output: unknown = await def.run(args);
        const isError = typeof output === 'object' && output !== null && 'ok' in output && output.ok === false;
        return { content: [{ type: 'text', text: JSON.stringify(output) }], isError };
      },
    );
  }
}
