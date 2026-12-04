import type { Catalog } from '@ogame/data';
import { accruePlanetWithRetention, clampResources, grantItem, ITEM_BY_ID, retentionOf } from './retention.ts';
import { capitalPlanet } from './rules.ts';
import { grantTokens } from './tokens.ts';
import { clampTuning, type GameTuning } from './tuning.ts';
import type { ItemId, ResourcesMilli, World } from './types.ts';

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
  | { type: 'setWorldLlm'; enabled: boolean };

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
  }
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
