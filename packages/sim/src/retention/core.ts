import { DEFENSE_IDS, RESEARCH_IDS, SHIP_IDS } from '@ogame/data';
import type {
  DefenseCounts,
  Empire,
  GameMs,
  ItemId,
  Planet,
  ResearchLevels,
  RetentionState,
  ShipCounts,
  World,
} from '../types.ts';

/**
 * Primitives de la rétention : jours métier, catalogue d'objets, état du joueur
 * et compteurs à zéro. Extrait du god file `retention.ts`.
 */

export const DAY_MS = 86_400_000;
/** Frontière du jour métier : 04:00, heure de jeu. Valeur nommée D84. */
export const DAY_START_OFFSET_MS = 4 * 3_600_000;
/** Durée de la balise de retour (D90). */
export const RETURN_BEACON_DURATION_MS = 48 * 3_600_000;

export interface ItemDef {
  id: ItemId;
  name: string;
  rarity: ItemRarityLocal;
  maxStack: number;
  relicValue: number;
  droppable: boolean;
}

type ItemRarityLocal = 'common' | 'rare' | 'epic' | 'legendary';

/** Catalogue DATA-ITEMS §6, complété par Q19 pour les trois objets de rétention. */
export const ITEMS: readonly ItemDef[] = [
  { id: 'fuelCell', name: 'Cellule de carburant', rarity: 'common', maxStack: 5, relicValue: 1, droppable: true },
  { id: 'repairKit', name: 'Kit de réparation', rarity: 'rare', maxStack: 3, relicValue: 2, droppable: true },
  { id: 'stealthProbe', name: 'Sonde furtive', rarity: 'common', maxStack: 10, relicValue: 1, droppable: true },
  { id: 'terraformSeed', name: 'Graine terraformée', rarity: 'epic', maxStack: 3, relicValue: 5, droppable: true },
  { id: 'researchCatalyst', name: 'Catalyseur de recherche', rarity: 'rare', maxStack: 2, relicValue: 3, droppable: true },
  { id: 'mercenaryContract', name: 'Contrat mercenaire', rarity: 'legendary', maxStack: 1, relicValue: 8, droppable: true },
  { id: 'expeditionRelic', name: 'Relique d’expédition', rarity: 'rare', maxStack: 3, relicValue: 2, droppable: true },
  { id: 'jumpCell', name: 'Cellule de saut', rarity: 'epic', maxStack: 2, relicValue: 2, droppable: true },
  { id: 'colonyPack', name: 'Pack colonial', rarity: 'epic', maxStack: 1, relicValue: 4, droppable: true },
  { id: 'decryptionKey', name: 'Clé de déchiffrement', rarity: 'common', maxStack: 5, relicValue: 1, droppable: true },
  { id: 'continuitySeal', name: 'Sceau de continuité', rarity: 'epic', maxStack: 2, relicValue: 0, droppable: false },
  { id: 'blueprintFragment', name: 'Fragment de blueprint', rarity: 'legendary', maxStack: 10, relicValue: 1, droppable: false },
  { id: 'returnBeacon', name: 'Balise de retour', rarity: 'rare', maxStack: 1, relicValue: 0, droppable: false },
  // Source restreinte (D123) : cadeau du jour et ordre du jour uniquement.
  { id: 'boostCell', name: "Cellule d'accélération", rarity: 'common', maxStack: 10, relicValue: 1, droppable: false },
];

export const ITEM_BY_ID = new Map(ITEMS.map((item) => [item.id, item]));

export function businessDay(nowMs: GameMs, offsetMs = DAY_START_OFFSET_MS): number {
  if (!Number.isInteger(nowMs) || nowMs < 0) throw new Error('businessDay: instant invalide');
  return Math.floor((nowMs + (DAY_MS - offsetMs)) / DAY_MS);
}

export function nextBusinessDayStart(nowMs: GameMs, offsetMs = DAY_START_OFFSET_MS): GameMs {
  return (businessDay(nowMs, offsetMs) + 1) * DAY_MS - (DAY_MS - offsetMs);
}

/** Début du jour ouvré `day` (borné à 0) : instant stable, indépendant du découpage des ticks. */
export function businessDayStart(day: number, offsetMs = DAY_START_OFFSET_MS): GameMs {
  return Math.max(0, day * DAY_MS - (DAY_MS - offsetMs));
}

export function zeroItems(): Partial<Record<ItemId, number>> {
  return {};
}

export function createRetentionState(nowMs: GameMs): RetentionState {
  const day = businessDay(nowMs);
  return {
    day,
    lastClaimedDay: null,
    lastActiveDay: day,
    lastActiveAt: nowMs,
    packAnchorDay: day,
    streak: 0,
    bestStreak: 0,
    seals: 0,
    lastSealDay: null,
    calendarEpochDay: day,
    calendar: new Array<boolean>(28).fill(false),
    ordersDay: null,
    ordersReplacedDay: null,
    orders: [],
    orderBaseline: {},
    ordersBonusDay: null,
    decree: null,
    sector: null,
    items: zeroItems(),
    relics: 0,
    blueprints: [],
    titles: [],
    achievements: [],
    chronicle: [],
    chronicleAt: nowMs,
    packKeys: [],
    adminGifts: [],
    protectionUntil: 0,
    returnBeaconUntil: 0,
    event: null,
    totalClaims: 0,
    totalResourcesClaimed: 0,
  };
}

/** Initialise la rétention d'une sauvegarde migrée, sans cadeau rétroactif. */
export function initRetention(world: World): Record<string, RetentionState> {
  const human = world.humanEmpireId;
  if (human === null) return {};
  return { [String(human)]: createRetentionState(world.nowMs) };
}

export function retentionOf(world: World): RetentionState | null {
  const human = world.humanEmpireId;
  if (human === null) return null;
  const state = world.retention?.[String(human)];
  return state ?? null;
}

export function ensureRetention(world: World): RetentionState | null {
  const human = world.humanEmpireId;
  if (human === null) return null;
  if (world.retention === undefined) world.retention = {};
  let state = world.retention[String(human)];
  if (state === undefined) {
    state = createRetentionState(world.nowMs);
    world.retention[String(human)] = state;
  }
  return state;
}

export function capitalPlanetOf(world: World, empireId: number): Planet {
  const planet = world.planets.find((item) => item.ownerId === empireId && !item.isMoon);
  if (planet === undefined) throw new Error('Aucune planète pour cet empire');
  return planet;
}

export function empireOf(world: World, empireId: number): Empire {
  const empire = world.empires[empireId];
  if (empire === undefined) throw new Error('Empire joueur absent');
  return empire;
}

export function zeroShips(): ShipCounts {
  const record = {} as ShipCounts;
  for (const id of SHIP_IDS) record[id] = 0;
  return record;
}

export function zeroDefenses(): DefenseCounts {
  const record = {} as DefenseCounts;
  for (const id of DEFENSE_IDS) record[id] = 0;
  return record;
}

export function zeroResearch(): ResearchLevels {
  const record = {} as ResearchLevels;
  for (const id of RESEARCH_IDS) record[id] = 0;
  return record;
}
