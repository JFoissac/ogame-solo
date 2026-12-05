/**
 * Expéditions en position 16 (F7) — résolution déterministe.
 *
 * Table du plan pré-playtest : ressources 34 %, vaisseaux 22 %, objet 14 %,
 * embuscade 12 %, retard/avance 10 %, vide 7 %, trou noir 1 %.
 * Aucun tirage hors `deriveRng` ; aucun butin d'embuscade inventé.
 */
import { SHIP_IDS, type Catalog, type ShipId } from '@ogame/data';
import type { Empire, Fleet, ItemId, ResearchLevels } from './types.ts';
import { deriveRng, nextInt } from './rng.ts';
import { resolveCombat } from './combat.ts';
import { zeroShips } from './state.ts';
import { ITEMS, grantItem, retentionOf } from './retention.ts';
import type { World } from './types.ts';
import { modifierPctAt } from './liveops.ts';
import { cargoBonusPctOf, expeditionScanBonusPctOf } from './modules.ts';
import { mulPctFloor } from './tuning.ts';

export type ExpeditionKind =
  | 'resources'
  | 'ships'
  | 'item'
  | 'ambush'
  | 'delay'
  | 'empty'
  | 'blackhole';

export interface ExpeditionResult {
  readonly kind: ExpeditionKind;
  readonly text: string;
  readonly resources?: { metal: number; crystal: number; deuterium: number };
  readonly shipsGained?: Partial<Record<ShipId, number>>;
  readonly shipsLost?: Partial<Record<ShipId, number>>;
  readonly itemId?: ItemId;
  readonly relics?: number;
  readonly delayMultiplier?: number;
  readonly ambush?: 'pirate' | 'alien';
  readonly destroyed?: boolean;
}

const GIFTS: readonly ShipId[] = SHIP_IDS.filter(
  (id) => id !== 'deathstar' && id !== 'colonyShip',
);

function capacityMilli(
  cat: Catalog,
  ships: Partial<Record<ShipId, number>>,
  cargoBonusPct = 0,
): number {
  let total = 0;
  for (const id of SHIP_IDS) {
    const count = ships[id] ?? 0;
    if (count > 0) total += count * cat.ships[id].cargo * 1000;
  }
  return cargoBonusPct > 0 ? Math.floor((total * (100 + cargoBonusPct)) / 100) : total;
}

function structureOf(cat: Catalog, ships: Partial<Record<ShipId, number>>): number {
  let total = 0;
  for (const id of SHIP_IDS) {
    const count = ships[id] ?? 0;
    if (count <= 0) continue;
    const cost = cat.ships[id].cost;
    total += count * (cost.metal + cost.crystal);
  }
  return total;
}

/** Points d'expédition : structure de la flotte / 1000, plafonnés par la progression. */
export function expeditionPoints(cat: Catalog, fleet: Fleet, maxPoints: number): number {
  return Math.min(Math.floor(structureOf(cat, fleet.ships) / 1000), maxPoints);
}

/**
 * Mesure de progression déterministe, sans champ persistant : valeur de
 * structure de la flotte du joueur + recherches (×500) + niveaux de bâtiments
 * (×100) sur toutes ses planètes.
 */
export function playerProgressScore(cat: Catalog, world: World, empire: Empire): number {
  let score = 0;
  for (const planet of world.planets) {
    if (planet.ownerId !== empire.id) continue;
    score += structureOf(cat, planet.ships);
    for (const level of Object.values(planet.buildings)) score += level * 100;
  }
  for (const level of Object.values(empire.research)) score += level * 500;
  return score;
}

export function maxExpeditionPoints(score: number): number {
  return Math.max(2_500, Math.min(25_000, Math.floor(score * 20)));
}

/** Classification pure, testable (protection early-game incluse). */
export function expeditionKind(roll: number, fleetStructure: number): ExpeditionKind {
  if (roll <= 33) return 'resources';
  if (roll <= 55) return 'ships';
  if (roll <= 69) return 'item';
  if (roll <= 81) return 'ambush';
  if (roll <= 91) return 'delay';
  if (roll <= 98) return 'empty';
  return fleetStructure < 50_000 ? 'empty' : 'blackhole';
}

function zeroResearch(): ResearchLevels {
  return {} as ResearchLevels;
}

function techWith(research: ResearchLevels, delta: number): ResearchLevels {
  const out = zeroResearch();
  for (const [id, level] of Object.entries(research)) {
    out[id as keyof ResearchLevels] = Math.max(0, level + delta);
  }
  return out;
}

function ambushShips(
  fleet: Fleet,
  ratio: number,
  rng: { s: number },
): Partial<Record<ShipId, number>> {
  const ships: Partial<Record<ShipId, number>> = {};
  for (const id of SHIP_IDS) {
    const count = fleet.ships[id] ?? 0;
    if (count <= 0) continue;
    ships[id] = Math.max(1, Math.floor((count * ratio) / 100));
  }
  if (Object.keys(ships).length === 0) ships.lightFighter = 1 + nextInt(rng, 3);
  return ships;
}

function emptyDefenses(): never {
  return {} as never;
}

export function resolveExpedition(
  cat: Catalog,
  world: World,
  fleet: Fleet,
  empire: Empire,
): ExpeditionResult {
  const rng = deriveRng(world.seed, 611 + empire.id, fleet.id);
  const roll = nextInt(rng, 100);
  const structure = structureOf(cat, fleet.ships);
  const kind = expeditionKind(roll, structure);
  const points = expeditionPoints(cat, fleet, maxExpeditionPoints(playerProgressScore(cat, world, empire)));

  const cargoBonusPct = cargoBonusPctOf(empire);
  const scanBonusPct = expeditionScanBonusPctOf(empire);

  switch (kind) {
    case 'resources': {
      const usedCargo = fleet.cargo.metal + fleet.cargo.crystal + fleet.cargo.deuterium;
      const capacity = Math.max(0, capacityMilli(cat, fleet.ships, cargoBonusPct) - usedCargo);
      if (capacity <= 0) return { kind: 'empty', text: 'Expédition : aucune soute disponible.' };
      const resourceRoll = nextInt(rng, 100);
      const resource = resourceRoll < 50 ? 'metal' : resourceRoll < 85 ? 'crystal' : 'deuterium';
      const big = nextInt(rng, 100) < 2 ? 2 : nextInt(rng, 100) < 18 ? 1 : 0;
      const mult = big === 2 ? 60 + nextInt(rng, 41) : big === 1 ? 25 + nextInt(rng, 26) : 10 + nextInt(rng, 11);
      const divisor = resource === 'metal' ? 1 : resource === 'crystal' ? 2 : 3;
      const base = Math.floor((points * mult) / divisor) * 1000;
      const lootBoost = modifierPctAt(world.adminEvents, 'expeditionLootBoost', world.nowMs) + scanBonusPct;
      const amount = Math.min(capacity, lootBoost === 0 ? base : mulPctFloor(base, 100 + lootBoost));
      const resources = { metal: 0, crystal: 0, deuterium: 0 };
      resources[resource] = amount;
      fleet.cargo = {
        metal: fleet.cargo.metal + resources.metal,
        crystal: fleet.cargo.crystal + resources.crystal,
        deuterium: fleet.cargo.deuterium + resources.deuterium,
      };
      return {
        kind,
        resources,
        text: `Expédition : cargaison de ${resource} récupérée.`,
      };
    }
    case 'ships': {
      const value = points * (8 + nextInt(rng, 18)) * 1000;
      const gift = GIFTS[nextInt(rng, GIFTS.length)] ?? 'lightFighter';
      const cost = cat.ships[gift].cost;
      const count = Math.max(1, Math.floor(value / Math.max(1, cost.metal + cost.crystal)));
      fleet.ships[gift] += count;
      return {
        kind,
        shipsGained: { [gift]: count },
        text: `Expédition : ${count} vaisseau(x) retrouvé(s).`,
      };
    }
    case 'item': {
      const isHuman = world.humanEmpireId !== null && empire.id === world.humanEmpireId;
      const state = isHuman ? retentionOf(world) : null;
      const rarityRoll = Math.min(99, nextInt(rng, 100) + scanBonusPct);
      const rarity =
        rarityRoll < 60 ? 'common' : rarityRoll < 90 ? 'rare' : rarityRoll < 99 ? 'epic' : 'legendary';
      const pool = ITEMS.filter((item) => item.rarity === rarity && item.droppable);
      const chosen = pool[nextInt(rng, Math.max(1, pool.length))];
      if (chosen === undefined || state === null) {
        return { kind: 'empty', text: 'Expédition : traces d’une épave déjà pillée.' };
      }
      const current = state.items[chosen.id] ?? 0;
      if (current >= chosen.maxStack) {
        state.relics += chosen.relicValue;
        return {
          kind: 'item',
          relics: chosen.relicValue,
          text: `Expédition : ${chosen.name} converti en ${chosen.relicValue} relique(s).`,
        };
      }
      grantItem(state, chosen.id, 1);
      return { kind: 'item', itemId: chosen.id, text: `Expédition : ${chosen.name} récupéré.` };
    }
    case 'ambush': {
      const alien = nextInt(rng, 100) < 30;
      const ratio = alien ? 45 : 35;
      const enemyResearch = techWith(empire.research, alien ? 3 : -3);
      const enemyShips = ambushShips(fleet, ratio, rng);
      const attackerShips = zeroShips();
      for (const id of SHIP_IDS) attackerShips[id] = enemyShips[id] ?? 0;
      const defenderShips = zeroShips();
      for (const id of SHIP_IDS) defenderShips[id] = fleet.ships[id] ?? 0;
      const combat = resolveCombat(
        cat,
        { ships: attackerShips, research: enemyResearch },
        { ships: defenderShips, defenses: emptyDefenses(), research: empire.research },
        deriveRng(world.seed, 613 + empire.id, fleet.id),
        { defenseReconstruction: false },
      );
      const lost: Partial<Record<ShipId, number>> = {};
      for (const id of SHIP_IDS) {
        const before = fleet.ships[id] ?? 0;
        const after = combat.defenderShipSurvivors[id] ?? 0;
        if (after < before) lost[id] = before - after;
        fleet.ships[id] = after;
      }
      const alive = SHIP_IDS.some((id) => (fleet.ships[id] ?? 0) > 0);
      return {
        kind: 'ambush',
        ambush: alien ? 'alien' : 'pirate',
        shipsLost: lost,
        text: alien
          ? 'Expédition : embuscade alien, la flotte a combattu.'
          : 'Expédition : embuscade pirate, la flotte a combattu.',
        ...(alive ? {} : { destroyed: true }),
      };
    }
    case 'delay': {
      const advance = nextInt(rng, 100) < 30;
      const factor = advance ? 0.5 + nextInt(rng, 21) / 100 : 1.3 + nextInt(rng, 71) / 100;
      return {
        kind,
        delayMultiplier: factor,
        text: advance
          ? 'Expédition : la flotte est revenue en avance.'
          : 'Expédition : la flotte a été retardée.',
      };
    }
    case 'blackhole':
      return { kind, destroyed: true, text: 'Expédition : trou noir, la flotte est perdue.' };
    case 'empty':
    default:
      return { kind: 'empty', text: 'Expédition : rien à signaler.' };
  }
}
