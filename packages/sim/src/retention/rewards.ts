import type { Catalog } from '@ogame/data';
import { addResources, computePlanetEconomy, planetCapacity } from '../economy.ts';
import { nextInt, weightedIndex, type RngState } from '../rng.ts';
import { DEFAULT_GAME_TUNING, type GameTuning } from '../tuning.ts';
import type {
  AdminEvent,
  GameMs,
  ItemId,
  Planet,
  ResearchLevels,
  ResourcesMilli,
  RetentionReward,
  RetentionState,
  World,
} from '../types.ts';
import { ITEM_BY_ID } from './core.ts';

/**
 * Crédit des récompenses : plafonnement au stockage, objets empilables,
 * fragments convertis en blueprints et tirage de rareté. Extrait de
 * `retention.ts`.
 */

const COMMON: readonly ItemId[] = ['fuelCell', 'stealthProbe', 'decryptionKey', 'boostCell'];
const RARE: readonly ItemId[] = ['repairKit', 'researchCatalyst', 'expeditionRelic'];
const EPIC: readonly ItemId[] = ['terraformSeed', 'colonyPack', 'jumpCell'];
const LEGENDARY: readonly ItemId[] = ['mercenaryContract'];

export function clampResources(planet: Planet, cat: Catalog, reward: ResourcesMilli): ResourcesMilli {
  const caps = planetCapacity(cat, planet);
  const before = { ...planet.resources };
  addResources(planet.resources, reward);
  planet.resources.metal = Math.min(planet.resources.metal, caps.metal);
  planet.resources.crystal = Math.min(planet.resources.crystal, caps.crystal);
  planet.resources.deuterium = Math.min(planet.resources.deuterium, caps.deuterium);
  // F8 : on ne compte que le delta réellement crédité, plafonnement inclus.
  return {
    metal: planet.resources.metal - before.metal,
    crystal: planet.resources.crystal - before.crystal,
    deuterium: planet.resources.deuterium - before.deuterium,
  };
}

/** Production nette positive pendant `minutes`, en milli-unités. */
export function productionForMinutes(
  cat: Catalog,
  planet: Planet,
  research: ResearchLevels,
  minutes: number,
  tuning: GameTuning = DEFAULT_GAME_TUNING,
  adminEvents: readonly AdminEvent[] = [],
  atMs: GameMs = planet.lastAccrualMs,
): ResourcesMilli {
  const rates = computePlanetEconomy(cat, planet, research, atMs, tuning, adminEvents).ratesMilli;
  return {
    metal: Math.max(0, Math.floor((rates.metal * minutes) / 60)),
    crystal: Math.max(0, Math.floor((rates.crystal * minutes) / 60)),
    deuterium: Math.max(0, Math.floor((rates.deuterium * minutes) / 60)),
  };
}

function rewardSum(reward: ResourcesMilli): number {
  return reward.metal + reward.crystal + reward.deuterium;
}

export function grantItem(state: RetentionState, itemId: ItemId, count = 1): void {
  const def = ITEM_BY_ID.get(itemId);
  if (def === undefined) throw new Error(`Objet inconnu : ${itemId}`);
  // Les fragments sont une monnaie de collection : ils s'accumulent puis se
  // convertissent par paquets de 10 en blueprint. On ne les traite donc pas
  // comme une pile plafonnée (sinon 8 + 5 fragments perdraient 3 fragments en
  // reliques au lieu de donner 1 blueprint + 3 fragments).
  if (itemId === 'blueprintFragment') {
    state.items.blueprintFragment = (state.items.blueprintFragment ?? 0) + Math.max(0, count);
    convertBlueprints(state);
    return;
  }
  let current = state.items[itemId] ?? 0;
  let remaining = count;
  while (remaining > 0) {
    const room = def.maxStack - current;
    if (room > 0) {
      const added = Math.min(room, remaining);
      current += added;
      remaining -= added;
      continue;
    }
    // Doublon : converti en reliques, jamais perdu silencieusement.
    state.relics += def.relicValue;
    remaining -= 1;
  }
  state.items[itemId] = current;
  if (itemId === 'continuitySeal') state.seals = current;
}

function convertBlueprints(state: RetentionState): void {
  const fragments = state.items.blueprintFragment ?? 0;
  const complete = Math.floor(fragments / 10);
  if (complete <= 0) return;
  state.items.blueprintFragment = fragments - complete * 10;
  for (let index = 0; index < complete; index += 1) {
    state.blueprints.push(`blueprint-${state.blueprints.length + 1}`);
  }
}

export function grantReward(
  world: World,
  cat: Catalog,
  state: RetentionState,
  planet: Planet,
  reward: RetentionReward,
): void {
  const resources: ResourcesMilli = {
    metal: reward.metal ?? 0,
    crystal: reward.crystal ?? 0,
    deuterium: reward.deuterium ?? 0,
  };
  if (rewardSum(resources) > 0) {
    const credited = clampResources(planet, cat, resources);
    state.totalResourcesClaimed += rewardSum(credited);
  }
  if ((reward.fragments ?? 0) > 0) grantItem(state, 'blueprintFragment', reward.fragments ?? 0);
  if ((reward.relics ?? 0) > 0) state.relics += reward.relics ?? 0;
  if (reward.itemId !== undefined) grantItem(state, reward.itemId, reward.itemCount ?? 1);
  void world;
}

export function rollItem(rng: RngState): ItemId {
  const rarity = weightedIndex(rng, [60, 30, 9, 1]);
  const pool = rarity === 0 ? COMMON : rarity === 1 ? RARE : rarity === 2 ? EPIC : LEGENDARY;
  return pool[nextInt(rng, pool.length)] ?? 'fuelCell';
}
