import type { Catalog, ShipId } from '@ogame/data';
import { planetPowerMilli } from './economy.ts';
import { ADMIN_EVENT_MAX, ADMIN_EVENT_STORED_MAX, ADMIN_GIFT_MAX } from './liveops.ts';
import {
  accruePlanetWithRetention,
  clampResources,
  grantItem,
  ITEM_BY_ID,
  productionForMinutes,
  retentionOf,
} from './retention.ts';
import { capitalPlanet } from './rules.ts';
import { DEFAULT_CONFIG } from './state.ts';
import { grantTokens } from './tokens.ts';
import { clampTuning, type GameTuning } from './tuning.ts';
import type {
  AdminEvent,
  AdminEventKind,
  AdminGift,
  Coord,
  GlobalModifierKind,
  ItemId,
  PirateNestState,
  Planet,
  ResearchLevels,
  ResourcesMilli,
  World,
} from './types.ts';

/**
 * Actions d'administration (D127/D128). Jamais exposées comme `PlayerCommand` :
 * l'appelant (serveur) vérifie l'autorisation avant d'appeler `applyAdminAction`.
 */
export type AdminAction =
  | { type: 'updateTuning'; patch: Partial<GameTuning> }
  | {
      type: 'grant';
      planetId?: number;
      resources?: { metal?: number; crystal?: number; deuterium?: number };
      tokens?: number;
      items?: { itemId: string; count: number }[];
      relics?: number;
      fragments?: number;
    }
  | { type: 'setWorldLlm'; enabled: boolean }
  | { type: 'createEvent'; event: Omit<AdminEvent, 'id' | 'spawned'> }
  | { type: 'cancelEvent'; eventId: string }
  | { type: 'sendGift'; gift: Omit<AdminGift, 'id' | 'createdAtMs' | 'claimedAtMs'> };

export interface AdminGrantCredited {
  planetId: number;
  /** Ressources réellement créditées après plafond de stockage, en milli. */
  resourcesMilli: ResourcesMilli;
  /** Tokens réellement crédités après plafond de contexte, en milli. */
  tokensMilli: number;
  items: { itemId: ItemId; count: number }[];
  relics: number;
  fragments: number;
}

export type AdminResult =
  | { ok: true; type: 'updateTuning'; before: GameTuning; after: GameTuning }
  | { ok: true; type: 'grant'; credited: AdminGrantCredited }
  | { ok: true; type: 'setWorldLlm'; enabled: boolean }
  | { ok: true; type: 'createEvent'; event: AdminEvent }
  | { ok: true; type: 'cancelEvent'; eventId: string; wasActive: boolean }
  | { ok: true; type: 'sendGift'; gift: AdminGift }
  | { ok: false; reason: string };

const amountOk = (value: number | undefined): boolean =>
  value === undefined || (Number.isFinite(value) && value >= 0);

export function applyAdminAction(world: World, cat: Catalog, action: AdminAction): AdminResult {
  switch (action.type) {
    case 'updateTuning': {
      const before = { ...world.tuning };
      world.tuning = clampTuning(action.patch, world.tuning);
      return { ok: true, type: 'updateTuning', before, after: { ...world.tuning } };
    }
    case 'setWorldLlm':
      world.ai.llm = action.enabled;
      return { ok: true, type: 'setWorldLlm', enabled: action.enabled };
    case 'grant':
      return applyGrant(world, cat, action);
    case 'createEvent':
      return createEvent(world, cat, action.event);
    case 'cancelEvent': {
      const index = world.adminEvents.findIndex((event) => event.id === action.eventId);
      const event = world.adminEvents[index];
      if (event === undefined) return { ok: false, reason: 'événement inconnu' };
      // Rien n'est défait : segments accrus et débris matérialisés restent acquis.
      world.adminEvents.splice(index, 1);
      const wasActive = event.startsAtMs <= world.nowMs && world.nowMs < event.endsAtMs;
      return { ok: true, type: 'cancelEvent', eventId: event.id, wasActive };
    }
    case 'sendGift':
      return sendGift(world, action.gift);
  }
}

const EVENT_KINDS: readonly AdminEventKind[] = ['globalModifier', 'sectorDebris', 'sectorPirateNest', 'sectorConvoy'];
const MODIFIER_KINDS: readonly GlobalModifierKind[] = [
  'metalBoost',
  'crystalBoost',
  'deuteriumBoost',
  'energyBoost',
  'expeditionLootBoost',
  'buildSpeedBoost',
];

const intIn = (value: unknown, min: number, max: number): boolean =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;

/** `<prefix><n>` avec n = 1 + plus grand suffixe lisible déjà alloué. */
function nextId(prefix: string, ids: readonly string[]): string {
  let max = 0;
  for (const id of ids) {
    if (!id.startsWith(prefix)) continue;
    const n = Number.parseInt(id.slice(prefix.length), 10);
    if (Number.isInteger(n) && n > max) max = n;
  }
  return `${prefix}${max + 1}`;
}

function createEvent(world: World, cat: Catalog, input: Omit<AdminEvent, 'id' | 'spawned'>): AdminResult {
  const now = world.nowMs;
  if (!Number.isInteger(input.startsAtMs) || !Number.isInteger(input.endsAtMs) || input.endsAtMs <= input.startsAtMs) {
    return { ok: false, reason: 'dates invalides' };
  }
  if (input.startsAtMs < now) return { ok: false, reason: 'date passée' };
  const titleLength = typeof input.title === 'string' ? input.title.trim().length : 0;
  if (titleLength === 0 || titleLength > 80) return { ok: false, reason: 'titre invalide' };
  if ((input.description ?? '').length > 400) return { ok: false, reason: 'description trop longue' };
  if (!EVENT_KINDS.includes(input.kind)) return { ok: false, reason: 'type inconnu' };
  if (
    input.kind === 'globalModifier' &&
    (input.modifierKind === undefined || !MODIFIER_KINDS.includes(input.modifierKind) || !intIn(input.modifierPct, 1, 500))
  ) {
    return { ok: false, reason: 'modificateur invalide' };
  }
  const isSpawn = input.kind === 'sectorDebris' || input.kind === 'sectorPirateNest';
  const coord = input.targetCoord;
  if (isSpawn) {
    if (
      coord === undefined ||
      !intIn(coord.galaxy, 1, Number.MAX_SAFE_INTEGER) ||
      !intIn(coord.system, 1, DEFAULT_CONFIG.galaxySystems) ||
      !intIn(coord.position, 1, 16)
    ) {
      return { ok: false, reason: 'coordonnée invalide' };
    }
    const taken = world.planets.some(
      (planet) =>
        planet.coord.galaxy === coord.galaxy &&
        planet.coord.system === coord.system &&
        planet.coord.position === coord.position,
    );
    if (taken) return { ok: false, reason: 'coordonnée occupée' };
  }
  if (input.kind === 'sectorConvoy') return { ok: false, reason: 'type non supporté : aucun modèle de convoi' };
  if (world.adminEvents.filter((event) => event.endsAtMs > now).length >= ADMIN_EVENT_MAX) {
    return { ok: false, reason: '20 événements actifs maximum' };
  }
  const human = world.humanEmpireId;
  const empire = human === null ? undefined : world.empires[human];
  const capital =
    human === null || !world.planets.some((planet) => planet.ownerId === human)
      ? undefined
      : capitalPlanet(world, human);
  if (isSpawn && (empire === undefined || capital === undefined)) {
    return { ok: false, reason: 'aucune planète joueur' };
  }
  if (world.adminEvents.length >= ADMIN_EVENT_STORED_MAX) {
    const ended = world.adminEvents
      .filter((event) => event.endsAtMs <= now)
      .sort((a, b) => a.endsAtMs - b.endsAtMs || a.startsAtMs - b.startsAtMs);
    while (world.adminEvents.length >= ADMIN_EVENT_STORED_MAX && ended.length > 0) {
      const oldest = ended.shift();
      world.adminEvents = world.adminEvents.filter((event) => event !== oldest);
    }
    if (world.adminEvents.length >= ADMIN_EVENT_STORED_MAX) {
      return { ok: false, reason: 'limite d’événements conservés atteinte' };
    }
  }

  const event: AdminEvent = { ...input, id: nextId('evt-', world.adminEvents.map((item) => item.id)), spawned: false };
  if (isSpawn && coord !== undefined && empire !== undefined && capital !== undefined) {
    if (input.kind === 'sectorDebris') {
      const loot = productionForMinutes(cat, capital, empire.research, 120, world.tuning);
      event.debris = { metal: loot.metal, crystal: loot.crystal };
    } else {
      event.nest = buildPirateNest(world, cat, coord, empire.research, capital);
    }
  }
  world.adminEvents.push(event);
  world.adminEvents.sort((a, b) => a.startsAtMs - b.startsAtMs || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { ok: true, type: 'createEvent', event };
}

/** Nid pirate calibré sur la capitale joueur : composition sur la puissance, butin de 2 h de production. */
export function buildPirateNest(
  world: World,
  cat: Catalog,
  coord: Coord,
  research: ResearchLevels,
  capital: Planet,
): PirateNestState {
  const loot = productionForMinutes(cat, capital, research, 120, world.tuning);
  const scale = Math.max(1, Math.floor(planetPowerMilli(cat, capital, research) / 1_000_000));
  const ships: Partial<Record<ShipId, number>> = { lightFighter: 3 * scale, cruiser: scale };
  if (scale >= 3) ships.battleship = scale - 2;
  return { coord: { ...coord }, ships, loot, defeated: false };
}

function sendGift(world: World, input: Omit<AdminGift, 'id' | 'createdAtMs' | 'claimedAtMs'>): AdminResult {
  const titleLength = typeof input.title === 'string' ? input.title.trim().length : 0;
  if (titleLength === 0 || titleLength > 80) return { ok: false, reason: 'titre invalide' };
  if ((input.message ?? '').length > 400) return { ok: false, reason: 'message trop long' };
  const payload = input.payload ?? {};
  const res = payload.resources;
  const hasResources =
    res !== undefined && [res.metal, res.crystal, res.deuterium].some((value) => value !== undefined);
  const hasItems = payload.items !== undefined && payload.items.length > 0;
  if (
    !hasResources &&
    !hasItems &&
    payload.hoursOfProduction === undefined &&
    payload.tokens === undefined &&
    payload.relics === undefined &&
    payload.fragments === undefined
  ) {
    return { ok: false, reason: 'cadeau vide' };
  }
  if (res !== undefined) {
    for (const value of [res.metal, res.crystal, res.deuterium]) {
      if (value !== undefined && !intIn(value, 0, 1_000_000_000)) return { ok: false, reason: 'ressources invalides' };
    }
  }
  if (payload.hoursOfProduction !== undefined && !intIn(payload.hoursOfProduction, 1, 168)) {
    return { ok: false, reason: 'heures de production invalides' };
  }
  if (payload.tokens !== undefined && !intIn(payload.tokens, 1, 1_000_000)) return { ok: false, reason: 'tokens invalides' };
  if (payload.items !== undefined) {
    if (payload.items.length > 20) return { ok: false, reason: 'trop d’objets' };
    for (const entry of payload.items) {
      if (!ITEM_BY_ID.has(entry.itemId)) return { ok: false, reason: 'objet inconnu' };
      if (!intIn(entry.count, 1, 1000)) return { ok: false, reason: 'quantité invalide' };
    }
  }
  if (payload.relics !== undefined && !intIn(payload.relics, 0, 1000)) return { ok: false, reason: 'reliques invalides' };
  if (payload.fragments !== undefined && !intIn(payload.fragments, 0, 10_000)) {
    return { ok: false, reason: 'fragments invalides' };
  }
  const state = retentionOf(world);
  if (state === null) return { ok: false, reason: 'aucun joueur humain' };
  if (state.adminGifts.filter((gift) => gift.claimedAtMs === null).length >= ADMIN_GIFT_MAX) {
    return { ok: false, reason: '20 cadeaux non réclamés maximum' };
  }
  const gift: AdminGift = {
    ...input,
    payload,
    id: nextId('gift-', state.adminGifts.map((item) => item.id)),
    createdAtMs: world.nowMs,
    claimedAtMs: null,
  };
  state.adminGifts.push(gift);
  state.adminGifts.sort(
    (a, b) =>
      Number(a.claimedAtMs !== null) - Number(b.claimedAtMs !== null) ||
      a.createdAtMs - b.createdAtMs ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  return { ok: true, type: 'sendGift', gift };
}

function applyGrant(
  world: World,
  cat: Catalog,
  action: Extract<AdminAction, { type: 'grant' }>,
): AdminResult {
  const human = world.humanEmpireId;
  const empire = human === null ? undefined : world.empires[human];
  const state = retentionOf(world);
  if (human === null || empire === undefined || state === null) {
    return { ok: false, reason: 'aucun joueur humain' };
  }
  const res = action.resources ?? {};
  const amounts = [res.metal, res.crystal, res.deuterium, action.tokens, action.relics, action.fragments];
  if (!amounts.every(amountOk)) return { ok: false, reason: 'montant invalide' };
  // Validation complète avant tout crédit : un objet refusé n'applique rien.
  const items: { itemId: ItemId; count: number }[] = [];
  for (const entry of action.items ?? []) {
    if (!ITEM_BY_ID.has(entry.itemId as ItemId)) return { ok: false, reason: 'objet inconnu' };
    if (!Number.isInteger(entry.count) || entry.count <= 0) return { ok: false, reason: 'quantité invalide' };
    items.push({ itemId: entry.itemId as ItemId, count: entry.count });
  }
  const milli = (value: number | undefined): number => Math.floor((value ?? 0) * 1_000);
  const requested: ResourcesMilli = {
    metal: milli(res.metal),
    crystal: milli(res.crystal),
    deuterium: milli(res.deuterium),
  };
  const tokens = Math.floor(action.tokens ?? 0);
  const relics = Math.floor(action.relics ?? 0);
  const fragments = Math.floor(action.fragments ?? 0);
  const resourceTotal = requested.metal + requested.crystal + requested.deuterium;
  if (resourceTotal + tokens + relics + fragments === 0 && items.length === 0) {
    return { ok: false, reason: 'don vide' };
  }

  const chosen =
    action.planetId === undefined
      ? undefined
      : world.planets.find((planet) => planet.id === action.planetId && planet.ownerId === human);
  if (action.planetId !== undefined && chosen === undefined) return { ok: false, reason: 'planète inconnue' };
  const planet = chosen ?? capitalPlanet(world, human);
  // Accrual avant crédit : le plafond s'applique au stock à l'instant présent.
  accruePlanetWithRetention(world, cat, planet, empire.research, world.nowMs);
  const resourcesMilli =
    resourceTotal > 0 ? clampResources(planet, cat, requested) : { metal: 0, crystal: 0, deuterium: 0 };
  const tokensMilli = tokens > 0 ? grantTokens(world, empire, tokens) : 0;
  for (const item of items) grantItem(state, item.itemId, item.count);
  if (relics > 0) state.relics += relics;
  if (fragments > 0) grantItem(state, 'blueprintFragment', fragments);
  return {
    ok: true,
    type: 'grant',
    credited: { planetId: planet.id, resourcesMilli, tokensMilli, items, relics, fragments },
  };
}
