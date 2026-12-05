import { BUILDING_IDS, DEFENSE_IDS, RESEARCH_IDS, SHIP_IDS } from '@ogame/data';
import type { AdminAction, PlayerCommand } from '@ogame/sim';
import { z } from 'zod';

// Bornes reprises du moteur : speedPercent 10..100, count 1..10 000, ids entiers ≥ 0.
const id = z.number().int().min(0);
const amount = z.number().finite().min(0);
const coord = z.object({ galaxy: id, system: id, position: id }).strict();
const resourcesMilli = z.object({ metal: amount, crystal: amount, deuterium: amount }).strict();
const ships = z.record(z.enum(SHIP_IDS), z.number().int().min(0));
const buildingId = z.enum(BUILDING_IDS);
const researchId = z.enum(RESEARCH_IDS);
const unitId = z.enum([...SHIP_IDS, ...DEFENSE_IDS]);
const ITEM_IDS = [
  'fuelCell',
  'repairKit',
  'stealthProbe',
  'terraformSeed',
  'researchCatalyst',
  'mercenaryContract',
  'expeditionRelic',
  'jumpCell',
  'colonyPack',
  'decryptionKey',
  'continuitySeal',
  'blueprintFragment',
  'boostCell',
  'returnBeacon',
] as const;
const itemId = z.enum(ITEM_IDS);

const cmd = <T extends string, S extends z.ZodRawShape>(type: T, shape: S) =>
  z.object({ type: z.literal(type), ...shape }).strict();

export const playerCommandSchema: z.ZodType<PlayerCommand> = z.discriminatedUnion('type', [
  cmd('selectPlanet', { planetId: id }),
  cmd('enqueueBuilding', { planetId: id, buildingId, assist: z.boolean().optional() }),
  cmd('copyBuilding', { planetId: id, buildingId, count: z.number().int().min(1).max(10_000).optional() }),
  cmd('modernizeBuilding', { planetId: id, buildingId, assist: z.boolean().optional(), wave: z.boolean().optional() }),
  cmd('buyModule', {
    moduleId: z.enum(['calibratedDrills', 'crystalLens', 'compressedCargo', 'scanAlgorithm']),
    planetId: id.optional(),
  }),
  cmd('cancelBuilding', { planetId: id, orderId: id }),
  cmd('queueBuildingPreorder', { planetId: id, buildingId }),
  cmd('cancelBuildingPreorder', { planetId: id, preorderId: id }),
  cmd('enqueueResearch', { researchId, assist: z.boolean().optional() }),
  cmd('cancelResearch', {}),
  cmd('queueResearch', { researchId }),
  cmd('cancelQueuedResearch', { queueId: id }),
  cmd('moveQueuedResearch', { queueId: id, direction: z.union([z.literal(-1), z.literal(1)]) }),
  cmd('accelerate', { target: z.enum(['research', 'building', 'shipyard']), planetId: id.optional() }),
  cmd('enqueueUnit', { planetId: id, unitId, count: z.number().int().min(1).max(10_000), assist: z.boolean().optional() }),
  cmd('cancelUnit', { planetId: id, orderId: id }),
  cmd('launchFleet', {
    planetId: id,
    mission: z.enum(['attack', 'transport', 'colonize', 'espionage', 'station', 'recycle', 'expedition']),
    target: z.object({ planetId: id.nullable(), coord }).strict(),
    ships,
    cargo: resourcesMilli,
    speedPercent: z.number().int().min(10).max(100),
  }),
  cmd('recallFleet', { fleetId: id }),
  cmd('phalanxScan', { moonId: id, system: id }),
  cmd('jumpGate', { fromMoonId: id, toMoonId: id, ships }),
  cmd('declareWar', { targetEmpireId: id }),
  cmd('proposePeace', { targetEmpireId: id }),
  cmd('proposeAlliance', { targetEmpireId: id }),
  cmd('respondProposal', { targetEmpireId: id, accept: z.boolean() }),
  cmd('claimDailyGift', {}),
  cmd('claimOrder', { orderId: z.string().min(1).max(64) }),
  cmd('replaceOrders', {}),
  cmd('chooseDecree', { buff: z.enum(['production', 'research', 'fuel']) }),
  cmd('claimReturnPack', {}),
  cmd('claimEvent', {}),
  cmd('raidPirateNest', { planetId: id }),
  cmd('claimAdminGift', { giftId: z.string().min(1).max(64) }),
  cmd('useItem', { itemId, planetId: id.optional() }),
  cmd('forgeRelic', { recipe: z.enum(['researchCatalyst', 'terraformSeed']) }),
]);

const resources = z.object({ metal: amount.optional(), crystal: amount.optional(), deuterium: amount.optional() }).strict();
const items = z.array(z.object({ itemId, count: z.number().int().min(1).max(10_000) }).strict()).max(20);
const pct = z.number().int();

export const tuningPatchSchema = z
  .object({
    economyPct: pct,
    buildSpeedPct: pct,
    researchSpeedPct: pct,
    shipyardSpeedPct: pct,
    fleetSpeedPct: pct,
    tokenProdPct: pct,
    aiRaidCooldownPct: pct,
    aiScoutRatePct: pct,
    aiRaidCargoPct: pct,
    directorIncidentCooldownDays: pct,
    aiBluffTolerancePct: pct,
    calmDayProbPct: pct,
    expeditionAmbushPct: pct,
    rareDropChancePct: pct,
    dailyRewardMultPct: pct,
  })
  .partial()
  .strict();

const gameMs = z.number().int().min(0);
export const adminEventSchema = z
  .object({
    kind: z.enum(['globalModifier', 'sectorDebris', 'sectorPirateNest', 'sectorConvoy']),
    title: z.string().min(1).max(120),
    description: z.string().max(500),
    startsAtMs: gameMs,
    endsAtMs: gameMs,
    modifierKind: z
      .enum(['metalBoost', 'crystalBoost', 'deuteriumBoost', 'energyBoost', 'expeditionLootBoost', 'buildSpeedBoost'])
      .optional(),
    modifierPct: z.number().int().min(1).max(500).optional(),
    targetCoord: coord.optional(),
    journal: z.boolean(),
  })
  .strict();

export const adminGiftSchema = z
  .object({
    title: z.string().min(1).max(120),
    message: z.string().max(500),
    payload: z
      .object({
        resources: resources.optional(),
        hoursOfProduction: z.number().int().min(0).max(168).optional(),
        tokens: amount.optional(),
        items: items.optional(),
        relics: z.number().int().min(0).optional(),
        fragments: z.number().int().min(0).optional(),
      })
      .strict(),
  })
  .strict();

export const grantSchema = z
  .object({
    planetId: id.optional(),
    resources: resources.optional(),
    tokens: amount.optional(),
    items: items.optional(),
    relics: z.number().int().min(0).optional(),
    fragments: z.number().int().min(0).optional(),
  })
  .strict();

export const adminActionSchema: z.ZodType<AdminAction> = z.discriminatedUnion('type', [
  z.object({ type: z.literal('updateTuning'), patch: tuningPatchSchema }).strict(),
  grantSchema.extend({ type: z.literal('grant') }),
  z.object({ type: z.literal('setWorldLlm'), enabled: z.boolean() }).strict(),
  z.object({ type: z.literal('createEvent'), event: adminEventSchema }).strict(),
  z.object({ type: z.literal('cancelEvent'), eventId: z.string().min(1).max(64) }).strict(),
  z.object({ type: z.literal('sendGift'), gift: adminGiftSchema }).strict(),
]);

export const inspectScopeSchema = z.enum(['planet', 'galaxy', 'ai_empires', 'reports', 'llm_usage', 'tuning']);
export type InspectScope = z.infer<typeof inspectScopeSchema>;

/** Message d'erreur zod en une phrase (premier problème seulement). */
export function zodMessage(error: z.ZodError): string {
  const issue = error.issues[0];
  if (issue === undefined) return 'entrée invalide';
  const path = issue.path.join('.');
  return `entrée invalide${path === '' ? '' : ` (${path})`} : ${issue.message}`;
}
