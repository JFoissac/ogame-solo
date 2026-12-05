import type { Catalog } from '@ogame/data';
import { grantTokens } from '../tokens.ts';
import type { GameMs, ItemId, ResourcesMilli, World } from '../types.ts';
import { capitalPlanetOf, empireOf, ensureRetention, ITEM_BY_ID } from './core.ts';
import { accruePlanetWithRetention } from './decree.ts';
import { grantItem, grantReward, productionForMinutes } from './rewards.ts';

/** Ouverture d'un cadeau admin (LiveOps, phase 2). */
export interface ClaimedGift {
  giftId: string;
  /** Ressources réellement créditées (plafond de stockage inclus, heures de production converties incluses). */
  resources: ResourcesMilli;
  /** Tokens réellement crédités, en milli (retour de `grantTokens`, plafond inclus). */
  tokens: number;
  items: { itemId: ItemId; count: number }[];
  relics: number;
  fragments: number;
}

export function claimAdminGift(
  world: World,
  cat: Catalog,
  giftId: string,
  nowMs: GameMs = world.nowMs,
): ClaimedGift {
  const state = ensureRetention(world);
  const human = world.humanEmpireId;
  if (state === null || human === null) throw new Error('Cadeau réservé au joueur');
  const gift = state.adminGifts.find((item) => item.id === giftId);
  if (gift === undefined) throw new Error('Cadeau inconnu');
  if (gift.claimedAtMs !== null) throw new Error('Cadeau déjà ouvert');
  const payload = gift.payload;
  const items = payload.items ?? [];
  for (const item of items) {
    if (!ITEM_BY_ID.has(item.itemId)) throw new Error(`Objet inconnu : ${item.itemId}`);
  }

  const empire = empireOf(world, human);
  const planet = capitalPlanetOf(world, human);
  accruePlanetWithRetention(world, cat, planet, empire.research, nowMs);
  const before = { ...planet.resources };
  // Le payload est en unités de jeu (comme l'action `grant`), le moteur en milli.
  const res = payload.resources ?? {};
  grantReward(world, cat, state, planet, {
    metal: (res.metal ?? 0) * 1_000,
    crystal: (res.crystal ?? 0) * 1_000,
    deuterium: (res.deuterium ?? 0) * 1_000,
  });
  if (payload.hoursOfProduction !== undefined && payload.hoursOfProduction > 0) {
    const produced = productionForMinutes(
      cat,
      planet,
      empire.research,
      payload.hoursOfProduction * 60,
      world.tuning,
      world.adminEvents,
    );
    grantReward(world, cat, state, planet, produced);
  }
  const resources: ResourcesMilli = {
    metal: planet.resources.metal - before.metal,
    crystal: planet.resources.crystal - before.crystal,
    deuterium: planet.resources.deuterium - before.deuterium,
  };
  const tokens = (payload.tokens ?? 0) > 0 ? grantTokens(world, empire, payload.tokens ?? 0) : 0;
  for (const item of items) grantItem(state, item.itemId, item.count);
  const relics = payload.relics ?? 0;
  if (relics > 0) state.relics += relics;
  const fragments = payload.fragments ?? 0;
  if (fragments > 0) grantItem(state, 'blueprintFragment', fragments);

  gift.claimedAtMs = nowMs;
  state.totalClaims += 1;
  state.chronicle.push({ at: nowMs, kind: 'gift', text: `Colis spécial ouvert : ${gift.title}` });
  if (state.chronicle.length > 100) state.chronicle.splice(0, state.chronicle.length - 100);
  return { giftId, resources, tokens, items: items.map((item) => ({ ...item })), relics, fragments };
}
