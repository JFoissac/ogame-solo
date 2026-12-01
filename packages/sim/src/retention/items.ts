import type { Catalog } from '@ogame/data';
import { accruePlanet, planetCapacity } from '../economy.ts';
import { ITEM_BY_ID, retentionOf } from '../retention.ts';
import type { ItemId, World } from '../types.ts';

/**
 * Objets consommables et Forge à reliques, extraits du god file `retention.ts`.
 * Les fonctions restent ré-exportées par `retention.ts` pour ne pas casser les
 * imports historiques.
 */

export type RelicForgeRecipe = 'boostCell' | 'researchCatalyst' | 'terraformSeed';

export const RELIC_FORGE_COSTS: Readonly<Record<RelicForgeRecipe, number>> = {
  boostCell: 2,
  researchCatalyst: 3,
  terraformSeed: 5,
};

/** Consomme un objet d'inventaire avec un effet concret en jeu. */
export function useRetentionItem(
  world: World,
  cat: Catalog,
  itemId: ItemId,
  planetId?: number,
): string {
  const state = retentionOf(world);
  if (state === null || world.humanEmpireId === null) {
    throw new Error('Inventaire indisponible.');
  }
  const owned = state.items[itemId] ?? 0;
  if (owned < 1) throw new Error('Objet absent de votre inventaire.');
  const empire = world.empires[world.humanEmpireId];
  if (empire === undefined) throw new Error('Empire joueur introuvable.');
  const planet =
    planetId !== undefined
      ? world.planets.find((p) => p.id === planetId && p.ownerId === empire.id)
      : world.planets.find((p) => p.ownerId === empire.id && !p.isMoon);

  switch (itemId) {
    case 'terraformSeed': {
      if (planet === undefined || planet.isMoon) {
        throw new Error('Sélectionnez une planète (hors lune) pour la graine terraformée.');
      }
      planet.fields += 3;
      state.items[itemId] = owned - 1;
      return `${planet.name} gagne +3 champs constructibles.`;
    }
    case 'fuelCell': {
      if (planet === undefined) throw new Error('Planète introuvable.');
      accruePlanet(cat, planet, empire.research, world.nowMs);
      const caps = planetCapacity(cat, planet);
      const gain = Math.min(50_000_000, Math.max(0, caps.deuterium - planet.resources.deuterium));
      planet.resources.deuterium += gain;
      state.items[itemId] = owned - 1;
      return `+${Math.floor(gain / 1000)} deutérium livrés sur ${planet.name}.`;
    }
    case 'colonyPack': {
      if (planet === undefined) throw new Error('Planète introuvable.');
      accruePlanet(cat, planet, empire.research, world.nowMs);
      const caps = planetCapacity(cat, planet);
      planet.resources.metal = Math.min(caps.metal, planet.resources.metal + 25_000_000);
      planet.resources.crystal = Math.min(caps.crystal, planet.resources.crystal + 15_000_000);
      planet.resources.deuterium = Math.min(caps.deuterium, planet.resources.deuterium + 5_000_000);
      state.items[itemId] = owned - 1;
      return `Pack colonial déployé sur ${planet.name} (+25k M / +15k C / +5k D).`;
    }
    case 'repairKit': {
      if (planet === undefined) throw new Error('Planète introuvable.');
      planet.defenses.rocketLauncher += 5;
      planet.defenses.lightLaser += 3;
      state.items[itemId] = owned - 1;
      return `Défenses renforcées sur ${planet.name} (+5 LM, +3 LL).`;
    }
    case 'researchCatalyst': {
      const order = empire.researchOrder;
      if (order === null) throw new Error('Aucune recherche en cours à accélérer.');
      const remaining = Math.max(0, order.finishAt - world.nowMs);
      const cut = Math.max(900_000, Math.floor(remaining * 0.25));
      order.finishAt = Math.max(world.nowMs + 1_000, order.finishAt - cut);
      for (const ev of world.queue) {
        if (ev.kind === 'researchDone' && ev.empireId === empire.id && ev.orderId === order.id) {
          ev.at = order.finishAt;
          ev.finishAt = order.finishAt;
        }
      }
      state.items[itemId] = owned - 1;
      return 'Catalyseur appliqué : durée restante de recherche réduite de 25 %.';
    }
    default:
      throw new Error("Cet objet ne s'active pas directement depuis l'inventaire.");
  }
}

/** Forge un objet utile à partir des reliques accumulées (puits de dépense). */
export function forgeFromRelics(world: World, recipe: RelicForgeRecipe): string {
  const state = retentionOf(world);
  if (state === null) throw new Error('Forge à reliques indisponible.');
  const cost = RELIC_FORGE_COSTS[recipe];
  if (state.relics < cost) {
    throw new Error(`Reliques insuffisantes (${state.relics}/${cost}).`);
  }
  const def = ITEM_BY_ID.get(recipe);
  const current = state.items[recipe] ?? 0;
  if (def !== undefined && current >= def.maxStack) {
    throw new Error(`Pile pleine pour ${def.name} (${current}/${def.maxStack}).`);
  }
  state.relics -= cost;
  state.items[recipe] = current + 1;
  return `${def?.name ?? recipe} forgé contre ${cost} reliques.`;
}
