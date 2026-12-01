import { catalog as defaultCatalog, DEFENSE_IDS, RESEARCH_IDS, SHIP_IDS, type Catalog, type ShipId } from '@ogame/data';
import { resolveCombat } from './combat.ts';
import {
  accruePlanet,
  addResources,
  computePlanetEconomy,
  planetCapacity,
} from './economy.ts';
import { mix32, nextInt, deriveRng, weightedIndex, type RngState } from './rng.ts';
import type {
  Coord,
  DailyEventKind,
  DailyEventState,
  DecreeBuff,
  Empire,
  GameMs,
  ItemId,
  PirateNestState,
  Planet,
  ResearchLevels,
  ResourcesMilli,
  RetentionOrderKind,
  RetentionReward,
  RetentionState,
  ShipCounts,
  DefenseCounts,
  World,
} from './types.ts';

export const DAY_MS = 86_400_000;
/** Frontière du jour métier : 04:00, heure de jeu. Valeur nommée D84. */
export const DAY_START_OFFSET_MS = 4 * 3_600_000;
/** Durée de la balise de retour (D90). */
export const RETURN_BEACON_DURATION_MS = 48 * 3_600_000;
/**
 * Position du champ de débris de la tempête. Elle doit rester dans 1..15 :
 * la mission Recycler refuse la position 16 (réservée à l'expédition), donc un
 * dépôt en 16 ne serait pas recyclable (revue S10).
 */
export const STORM_DEBRIS_POSITION = 8;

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
  { id: 'boostCell', name: "Cellule d'accélération", rarity: 'common', maxStack: 10, relicValue: 1, droppable: true },
];

export const ITEM_BY_ID = new Map(ITEMS.map((item) => [item.id, item]));

export * from './retention/items.ts';

const COMMON: readonly ItemId[] = ['fuelCell', 'stealthProbe', 'decryptionKey', 'boostCell'];
const RARE: readonly ItemId[] = ['repairKit', 'researchCatalyst', 'expeditionRelic'];
const EPIC: readonly ItemId[] = ['terraformSeed', 'colonyPack', 'jumpCell'];
const LEGENDARY: readonly ItemId[] = ['mercenaryContract'];

export const ORDER_LABELS: Record<RetentionOrderKind, string> = {
  buildBuilding: 'Construire ou améliorer un bâtiment',
  launchResearch: 'Terminer une recherche',
  buildShip: 'Construire un vaisseau',
  espionage: 'Espionner une planète',
  launchFleet: 'Obtenir un rapport de mission',
  winCombat: 'Gagner un combat',
  expedition: 'Ramener une expédition',
  recycle: 'Recycler un champ de débris',
};

export const DECREE_LABELS: Record<DecreeBuff, string> = {
  production: 'Production +10 % pendant 24 h',
  research: 'Recherche −20 % de durée pendant 24 h',
  fuel: 'Carburant −20 % pendant 24 h',
};

export const STREAK_MILESTONES: Readonly<Record<number, RetentionReward>> = {
  3: { fragments: 2 },
  7: { itemId: 'continuitySeal' },
  14: { itemId: 'continuitySeal' },
  30: { fragments: 5 },
  60: { relics: 3 },
  100: { relics: 5 },
  180: { relics: 7 },
  365: { relics: 10 },
};

export function businessDay(nowMs: GameMs, offsetMs = DAY_START_OFFSET_MS): number {
  if (!Number.isInteger(nowMs) || nowMs < 0) throw new Error('businessDay: instant invalide');
  return Math.floor((nowMs + (DAY_MS - offsetMs)) / DAY_MS);
}

export function nextBusinessDayStart(nowMs: GameMs, offsetMs = DAY_START_OFFSET_MS): GameMs {
  return (businessDay(nowMs, offsetMs) + 1) * DAY_MS - (DAY_MS - offsetMs);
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

function empireOf(world: World, empireId: number): Empire {
  const empire = world.empires[empireId];
  if (empire === undefined) throw new Error('Empire joueur absent');
  return empire;
}

function clampResources(planet: Planet, cat: Catalog, reward: ResourcesMilli): ResourcesMilli {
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
): ResourcesMilli {
  const rates = computePlanetEconomy(cat, planet, research).ratesMilli;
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

function rollItem(rng: RngState): ItemId {
  const rarity = weightedIndex(rng, [60, 30, 9, 1]);
  const pool = rarity === 0 ? COMMON : rarity === 1 ? RARE : rarity === 2 ? EPIC : LEGENDARY;
  return pool[nextInt(rng, pool.length)] ?? 'fuelCell';
}

export interface DailyGiftResult {
  day: number;
  streak: number;
  milestone: RetentionReward | null;
  reward: RetentionReward;
  items: ItemId[];
}

/** Réclame le cadeau et la série du jour. Idempotent : un second appel refuse. */
export function claimDailyGift(
  world: World,
  cat: Catalog,
  empireId: number,
  nowMs: GameMs = world.nowMs,
): DailyGiftResult {
  const state = ensureRetention(world);
  if (state === null || world.humanEmpireId !== empireId) throw new Error('Rituel réservé au joueur');
  settleRetention(world, cat, nowMs);
  const day = businessDay(nowMs);
  if (state.lastClaimedDay === day) throw new Error('Cadeau déjà réclamé aujourd’hui');
  const empire = empireOf(world, empireId);
  const planet = capitalPlanetOf(world, empireId);
  const gap = state.lastClaimedDay === null ? 0 : day - state.lastClaimedDay - 1;
  let milestone: RetentionReward | null = null;
  let coveredAll = false;
  if (gap > 0) {
    const covered = Math.min(gap, state.seals);
    if (covered >= gap) {
      state.seals -= covered;
      state.items.continuitySeal = state.seals;
      state.streak += covered;
      coveredAll = true;
    } else {
      state.seals = 0;
      state.items.continuitySeal = 0;
      state.streak = 0;
    }
  }
  if (state.lastClaimedDay === null) state.streak = 1;
  else if (day === state.lastClaimedDay + 1) state.streak += 1;
  else if (coveredAll) state.streak += 1;
  else if (state.streak === 0) state.streak = 1;

  const gift = productionForMinutes(cat, planet, empire.research, 30);
  const reward: RetentionReward = {
    metal: gift.metal,
    crystal: gift.crystal,
    deuterium: gift.deuterium,
    fragments: 1,
  };
  const rng = deriveRng(world.seed, 701, day);
  const items: ItemId[] = [];
  if (nextInt(rng, 100) < 10) {
    const itemId = rollItem(rng);
    reward.itemId = itemId;
    reward.itemCount = 1;
    items.push(itemId);
  }
  const milestoneReward = STREAK_MILESTONES[state.streak];
  if (milestoneReward !== undefined) {
    milestone = milestoneReward;
    if (milestoneReward.itemId !== undefined) items.push(milestoneReward.itemId);
  }
  grantReward(world, cat, state, planet, reward);
  if (milestone !== null) grantReward(world, cat, state, planet, milestone);

  markCalendar(state, day);
  state.lastClaimedDay = day;
  state.lastActiveDay = day;
  state.lastActiveAt = nowMs;
  // Pack de retour : on fige le palier au moment du retour (l'absence réelle),
  // puis l'ancre avance chaque jour. Sans cela, une absence de 3 j non
  // réclamée continuait de « grandir » pendant une activité quotidienne
  // (short → medium → long) et offrait une protection de 7 j sans absence.
  const absentAtClaim = day - state.packAnchorDay;
  if (absentAtClaim >= 3) {
    const tier = packTierForDays(absentAtClaim);
    const readyPrefix = `ready:${state.packAnchorDay}:`;
    if (tier !== 'none' && !state.packKeys.some((key) => key.startsWith(readyPrefix))) {
      state.packKeys.push(`${readyPrefix}${absentAtClaim}`);
    }
  }
  state.packAnchorDay = day;
  state.totalClaims += 1;
  if (state.streak > state.bestStreak) state.bestStreak = state.streak;
  // Sceau mensuel (D86) : après avoir atteint le jour 14, un sceau tous les
  // 30 jours, dans la limite des 2 emplacements. Le premier point de départ
  // est fixé au jour où le palier 14 est atteint.
  if (state.bestStreak >= 14) {
    if (state.lastSealDay === null) {
      state.lastSealDay = day;
    } else if (day - state.lastSealDay >= 30) {
      if ((state.items.continuitySeal ?? 0) < 2) grantItem(state, 'continuitySeal', 1);
      state.lastSealDay = day;
    }
  }
  grantStreakTitles(state);
  refreshAchievements(world);
  return { day, streak: state.streak, milestone, reward, items };
}

function markCalendar(state: RetentionState, day: number): void {
  const index = ((day - state.calendarEpochDay) % 28 + 28) % 28;
  if (state.calendar[index] === true) return;
  state.calendar[index] = true;
}

function grantStreakTitles(state: RetentionState): void {
  const titles: [number, string][] = [
    [7, 'Habitué du poste'],
    [14, 'Gardien de la routine'],
    [30, 'Commandant constant'],
    [100, 'Légende de la série'],
    [365, 'Inébranlable'],
  ];
  for (const [threshold, title] of titles) {
    if (state.streak >= threshold && !state.titles.includes(title)) state.titles.push(title);
  }
}

export interface OrderProgress {
  kind: RetentionOrderKind;
  current: number;
  target: number;
  done: boolean;
  claimed: boolean;
}

function orderCounters(world: World, empire: Empire): Record<string, number> {
  let buildings = 0;
  for (const planet of world.planets) {
    if (planet.ownerId !== empire.id || planet.isMoon) continue;
    for (const level of Object.values(planet.buildings)) buildings += level;
  }
  let research = 0;
  for (const level of Object.values(empire.research)) research += level;
  let espionage = 0;
  let expedition = 0;
  let recycle = 0;
  let fleets = 0;
  for (const report of world.missionReports) {
    if (report.empireId !== empire.id) continue;
    fleets += 1;
    if (report.mission === 'espionage') espionage += 1;
    if (report.mission === 'expedition') expedition += 1;
    if (report.mission === 'recycle') recycle += 1;
  }
  return {
    buildBuilding: buildings,
    launchResearch: research,
    buildShip: empire.stats.shipsBuilt,
    espionage,
    launchFleet: fleets,
    winCombat: empire.stats.attacksWon,
    expedition,
    recycle,
  };
}

export function orderProgress(world: World, state: RetentionState): OrderProgress[] {
  const human = world.humanEmpireId;
  if (human === null) return [];
  const empire = world.empires[human];
  if (empire === undefined) return [];
  const counters = orderCounters(world, empire);
  return state.orders.map((order) => {
    const base = state.orderBaseline[order.kind] ?? 0;
    const current = Math.max(0, (counters[order.kind] ?? 0) - base);
    return {
      kind: order.kind,
      current,
      target: order.target,
      done: current >= order.target,
      claimed: order.claimed,
    };
  });
}

const ORDER_KINDS: readonly RetentionOrderKind[] = [
  'buildBuilding',
  'launchResearch',
  'buildShip',
  'espionage',
  'launchFleet',
  'winCombat',
  'expedition',
  'recycle',
];

const ORDER_TARGETS: Record<RetentionOrderKind, number> = {
  buildBuilding: 1,
  launchResearch: 1,
  buildShip: 5,
  espionage: 1,
  launchFleet: 1,
  winCombat: 1,
  expedition: 1,
  recycle: 1,
};

function generateOrders(world: World, cat: Catalog, state: RetentionState, day: number, salt: number): void {
  const human = world.humanEmpireId;
  if (human === null) return;
  const empire = world.empires[human];
  if (empire === undefined) return;
  const planet = capitalPlanetOf(world, human);
  const rng = deriveRng(world.seed, 702 + salt, day);
  const chosen: RetentionOrderKind[] = [];
  while (chosen.length < 3) {
    const index = nextInt(rng, ORDER_KINDS.length);
    const kind = ORDER_KINDS[index];
    if (kind === undefined || chosen.includes(kind)) continue;
    chosen.push(kind);
  }
  const base = orderCounters(world, empire);
  const bonus = productionForMinutes(cat, planet, empire.research, 30);
  state.orders = chosen.map((kind, index) => {
    const reward: RetentionReward = {
      // 30 min de production, avec plancher début de partie (unités -> milli).
      metal: Math.max(bonus.metal, 1_500_000),
      crystal: Math.max(bonus.crystal, 750_000),
      deuterium: Math.max(bonus.deuterium, 250_000),
      fragments: 1,
    };
    if (nextInt(rng, 100) < 10) reward.relics = 1;
    return {
      id: `${day}:${salt}:${index}:${kind}`,
      kind,
      target: ORDER_TARGETS[kind],
      reward,
      claimed: false,
    };
  });
  state.orderBaseline = base;
  state.ordersDay = day;
}

export function replaceOrders(world: World, nowMs: GameMs = world.nowMs): void {
  const state = ensureRetention(world);
  if (state === null) throw new Error('Ordres réservés au joueur');
  settleRetention(world, defaultCatalog, nowMs);
  const day = businessDay(nowMs);
  if (state.ordersReplacedDay === day) throw new Error('Ordres déjà remplacés aujourd’hui');
  state.ordersReplacedDay = day;
  generateOrders(world, defaultCatalog, state, day, 1);
}

export function claimOrder(
  world: World,
  cat: Catalog,
  orderId: string,
  nowMs: GameMs = world.nowMs,
): RetentionReward {
  const state = ensureRetention(world);
  if (state === null) throw new Error('Ordres réservés au joueur');
  settleRetention(world, cat, nowMs);
  const order = state.orders.find((item) => item.id === orderId);
  if (order === undefined) throw new Error('Ordre inconnu');
  if (order.claimed) throw new Error('Ordre déjà réclamé');
  const progress = orderProgress(world, state).find((item) => item.kind === order.kind);
  if (progress === undefined || !progress.done) throw new Error('Ordre non terminé');
  const human = world.humanEmpireId;
  if (human === null) throw new Error('Ordres réservés au joueur');
  const planet = capitalPlanetOf(world, human);
  const empire = world.empires[human];
  if (empire === undefined) throw new Error('Empire joueur inconnu');
  grantReward(world, cat, state, planet, order.reward);
  order.claimed = true;
  // Bonus de complétion 3/3 : une seule fois par jour, réarmé au reset 04:00.
  const day = businessDay(nowMs);
  if (state.orders.every((item) => item.claimed) && state.ordersBonusDay !== day) {
    const production = productionForMinutes(cat, planet, empire.research, 60);
    const common = ['fuelCell', 'stealthProbe', 'decryptionKey'] as const;
    const rng = deriveRng(world.seed, streamForOrdersBonus(), day);
    const itemId = common[nextInt(rng, common.length)] ?? 'fuelCell';
    grantReward(world, cat, state, planet, {
      metal: Math.max(production.metal, 3_000_000),
      crystal: Math.max(production.crystal, 1_500_000),
      deuterium: Math.max(production.deuterium, 500_000),
      itemId,
      itemCount: 1,
    });
    state.ordersBonusDay = day;
  }
  state.lastActiveDay = businessDay(nowMs);
  state.lastActiveAt = nowMs;
  state.totalClaims += 1;
  refreshAchievements(world);
  return order.reward;
}

export function chooseDecree(
  world: World,
  buff: DecreeBuff,
  nowMs: GameMs = world.nowMs,
): void {
  const state = ensureRetention(world);
  if (state === null) throw new Error('Décret réservé au joueur');
  settleRetention(world, defaultCatalog, nowMs);
  if (state.decree !== null && state.decree.expiresAt > nowMs) {
    throw new Error('Un décret est déjà actif');
  }
  if (buff !== 'production' && buff !== 'research' && buff !== 'fuel') {
    throw new Error('Décret inconnu');
  }
  state.decree = {
    day: businessDay(nowMs),
    buff,
    chosenAt: nowMs,
    expiresAt: nowMs + DAY_MS,
  };
  state.lastActiveDay = businessDay(nowMs);
  state.lastActiveAt = nowMs;
}

export function activeDecree(state: RetentionState | null, nowMs: GameMs): DecreeBuff | null {
  if (state === null || state.decree === null) return null;
  if (state.decree.expiresAt <= nowMs) return null;
  return state.decree.buff;
}

interface BonusWindow {
  from: GameMs;
  to: GameMs;
  bp: number;
}

function productionBonusWindows(world: World): BonusWindow[] {
  const state = retentionOf(world);
  if (state === null) return [];
  const windows: BonusWindow[] = [];
  if (state.decree !== null && state.decree.buff === 'production') {
    windows.push({ from: state.decree.chosenAt, to: state.decree.expiresAt, bp: 1000 });
  }
  if (state.returnBeaconUntil > 0) {
    windows.push({
      from: state.returnBeaconUntil - RETURN_BEACON_DURATION_MS,
      to: state.returnBeaconUntil,
      bp: 1000,
    });
  }
  return windows;
}

function bonusBpAt(windows: readonly BonusWindow[], atMs: GameMs): number {
  let bp = 0;
  for (const window of windows) {
    if (atMs >= window.from && atMs < window.to) bp += window.bp;
  }
  return bp;
}

export function activeProductionBonusBp(world: World): number {
  if (world.humanEmpireId === null) return 0;
  if (retentionOf(world) === null) return 0;
  return bonusBpAt(productionBonusWindows(world), world.nowMs);
}

/**
 * Accumulation d'une planète avec le bonus de production de rétention, coupée
 * aux bornes exactes des fenêtres (décret, balise). Le résultat ne dépend donc
 * pas du découpage des appels à `advanceTo` : un seul saut = des appels répétés,
 * y compris pendant un rattrapage serveur. Seules les planètes du joueur
 * reçoivent le bonus ; les planètes IA sont accumulées au taux de base, ce qui
 * laisse inchangés les hashes dorés des parties 100 % IA.
 */
export function accruePlanetWithRetention(
  world: World,
  cat: Catalog,
  planet: Planet,
  research: ResearchLevels,
  toMs: GameMs,
): void {
  if (planet.ownerId !== world.humanEmpireId) {
    accruePlanet(cat, planet, research, toMs);
    return;
  }
  const windows = productionBonusWindows(world);
  const from = planet.lastAccrualMs;
  if (windows.length === 0 || toMs <= from) {
    accruePlanet(cat, planet, research, toMs);
    return;
  }
  const cuts = new Set<number>([from, toMs]);
  for (const window of windows) {
    if (window.from > from && window.from < toMs) cuts.add(window.from);
    if (window.to > from && window.to < toMs) cuts.add(window.to);
  }
  const points = [...cuts].sort((a, b) => a - b);
  for (let index = 0; index < points.length - 1; index += 1) {
    const start = points[index];
    const end = points[index + 1];
    if (start === undefined || end === undefined || end <= start) continue;
    accruePlanet(cat, planet, research, end, bonusBpAt(windows, start));
  }
}

const EVENT_KINDS: readonly DailyEventKind[] = [
  'quiet',
  'merchantConvoy',
  'merchantConvoy',
  'refugees',
  'debrisStorm',
  'researchBreakthrough',
  'pirateNest',
  'pirateNest',
];

function generateEvent(
  world: World,
  cat: Catalog,
  state: RetentionState,
  day: number,
  forceKind?: DailyEventKind,
): DailyEventState {
  const rng = deriveRng(world.seed, 720, day);
  const kind = forceKind ?? EVENT_KINDS[nextInt(rng, EVENT_KINDS.length)] ?? 'quiet';
  const human = world.humanEmpireId ?? 0;
  const system = 1 + (mix32(world.seed, 721, day) % Math.max(1, 250));
  const sectorCoord: Coord = { galaxy: 1, system, position: 16 };
  if (state.sector === null || state.sector.day !== day) {
    state.sector = { day, coord: sectorCoord };
  }
  const planet = world.planets.find((item) => item.ownerId === human && !item.isMoon);
  const empire = world.empires[human];
  let base: ResourcesMilli | null = null;
  const baseProduction = (): ResourcesMilli => {
    if (base !== null) return base;
    base = planet === undefined || empire === undefined
      ? { metal: 0, crystal: 0, deuterium: 0 }
      : productionForMinutes(cat, planet, empire.research, 60);
    return base;
  };
  let rewardClaimed = false;
  let nest: PirateNestState | null = null;
  let title = 'Journée calme';
  let text = 'Aucun événement notable dans la galaxie.';
  switch (kind) {
    case 'merchantConvoy':
      title = 'Convoi marchand';
      text = 'Un convoi indépendant propose une cargaison au commandant.';
      break;
    case 'refugees':
      title = 'Réfugiés';
      text = 'Des réfugiés offrent des fragments d’archives en échange d’un abri.';
      break;
    case 'debrisStorm':
      title = 'Tempête de débris';
      text = 'Une tempête dépose un petit champ de débris dans le secteur du jour.';
      break;
    case 'researchBreakthrough':
      title = 'Percée théorique';
      text = 'Une percée théorique rapporte des fragments de blueprint.';
      break;
    case 'pirateNest': {
      title = 'Nid pirate';
      text = 'Un nid pirate est signalé : attaquez-le pour récupérer son butin.';
      const ships: Partial<Record<ShipId, number>> = {
        lightFighter: 3 + (day % 5),
        cruiser: 1 + (day % 3),
      };
      if (day % 4 === 0) ships.battleship = 1;
      nest = {
        coord: { galaxy: 1, system, position: 10 },
        ships,
        loot: {
          metal: baseProduction().metal * 2,
          crystal: baseProduction().crystal * 2,
          deuterium: Math.floor(baseProduction().deuterium),
        },
        defeated: state.event?.nest?.defeated === true && state.event.day === day,
      };
      if (state.event?.nest?.defeated === true && state.event.day === day) rewardClaimed = true;
      break;
    }
    default:
      break;
  }
  if (kind === 'debrisStorm' && planet !== undefined) {
    const field = world.debrisFields.find(
      (item) =>
        item.galaxy === sectorCoord.galaxy &&
        item.system === sectorCoord.system &&
        item.position === STORM_DEBRIS_POSITION,
    );
    const metal = 2_000 + (day % 7) * 500;
    const crystal = 1_000 + (day % 5) * 300;
    if (field === undefined) {
      world.debrisFields.push({
        galaxy: sectorCoord.galaxy,
        system: sectorCoord.system,
        position: STORM_DEBRIS_POSITION,
        metal,
        crystal,
      });
    }
  }
  return { day, kind, title, text, rewardClaimed, nest };
}

/**
 * Le directeur peut orienter l'événement du jour vers un nid pirate quand le
 * monde stagne. Il ne crédite aucune ressource et reste invisible : le joueur
 * voit seulement l'événement, comme les autres.
 */
export function orientDailyEvent(world: World): boolean {
  const state = retentionOf(world);
  if (state === null) return false;
  settleRetention(world, defaultCatalog, world.nowMs);
  const day = businessDay(world.nowMs);
  if (state.event === null || state.event.day !== day) return false;
  if (state.event.kind !== 'quiet' || state.event.rewardClaimed) return false;
  state.event = generateEvent(world, defaultCatalog, state, day, 'pirateNest');
  return true;
}

export function claimEvent(
  world: World,
  cat: Catalog,
  nowMs: GameMs = world.nowMs,
): RetentionReward {
  const state = ensureRetention(world);
  if (state === null) throw new Error('Événement réservé au joueur');
  settleRetention(world, cat, nowMs);
  const event = state.event;
  if (event === null || event.day !== businessDay(nowMs)) throw new Error('Aucun événement aujourd’hui');
  if (event.rewardClaimed) throw new Error('Événement déjà réclamé');
  if (event.kind === 'pirateNest') throw new Error('Le nid pirate se pille par un raid');
  if (event.kind === 'quiet') throw new Error('Aucune récompense aujourd’hui');
  const human = world.humanEmpireId;
  if (human === null) throw new Error('Événement réservé au joueur');
  const empire = empireOf(world, human);
  const planet = capitalPlanetOf(world, human);
  const base = productionForMinutes(cat, planet, empire.research, 60);
  let reward: RetentionReward;
  switch (event.kind) {
    case 'merchantConvoy':
      reward = { metal: base.metal, crystal: base.crystal, deuterium: base.deuterium };
      break;
    case 'refugees':
      reward = { fragments: 2, relics: 1 };
      break;
    case 'researchBreakthrough':
      reward = { fragments: 3 };
      break;
    case 'debrisStorm':
      reward = { metal: Math.floor(base.metal / 2), crystal: Math.floor(base.crystal / 2) };
      break;
    default:
      reward = {};
  }
  grantReward(world, cat, state, planet, reward);
  event.rewardClaimed = true;
  state.lastActiveDay = businessDay(nowMs);
  state.lastActiveAt = nowMs;
  state.totalClaims += 1;
  refreshAchievements(world);
  return reward;
}

/** Raid d'un nid pirate : réutilise le moteur de combat existant. */
export function raidPirateNest(
  world: World,
  cat: Catalog,
  planetId: number,
  nowMs: GameMs = world.nowMs,
): { winner: string; loot: ResourcesMilli; lost: number } {
  const state = ensureRetention(world);
  if (state === null) throw new Error('Nid pirate réservé au joueur');
  settleRetention(world, cat, nowMs);
  const event = state.event;
  if (event === null || event.kind !== 'pirateNest' || event.nest === null || event.day !== businessDay(nowMs)) {
    throw new Error('Aucun nid pirate aujourd’hui');
  }
  if (event.nest.defeated) throw new Error('Nid pirate déjà détruit');
  const human = world.humanEmpireId;
  if (human === null) throw new Error('Nid pirate réservé au joueur');
  const planet = world.planets.find((item) => item.id === planetId);
  if (planet === undefined || planet.ownerId !== human) throw new Error('Planète étrangère');
  const ships = { ...planet.ships };
  let total = 0;
  for (const id of SHIP_IDS) total += ships[id];
  if (total === 0) throw new Error('Aucun vaisseau pour attaquer le nid');
  const empire = empireOf(world, human);
  const nestShips = zeroShips();
  for (const [id, count] of Object.entries(event.nest.ships) as [ShipId, number][]) {
    if (count > 0) nestShips[id] = count;
  }
  const rng = deriveRng(world.seed, 730, event.day);
  const result = resolveCombat(
    cat,
    { ships, research: empire.research },
    { ships: nestShips, defenses: zeroDefenses(), research: zeroResearch() },
    rng,
  );
  planet.ships = result.attackerSurvivors;
  let lost = 0;
  for (const id of SHIP_IDS) lost += result.attackerShipsLost[id];
  empire.stats.shipsLost += lost;
  empire.stats.attacksLaunched += 1;
  let loot: ResourcesMilli = { metal: 0, crystal: 0, deuterium: 0 };
  if (result.winner === 'attacker') {
    empire.stats.attacksWon += 1;
    loot = event.nest.loot;
    clampResources(planet, cat, loot);
    event.nest.defeated = true;
    event.rewardClaimed = true;
    state.totalClaims += 1;
  }
  state.lastActiveDay = businessDay(nowMs);
  state.lastActiveAt = nowMs;
  refreshAchievements(world);
  return { winner: result.winner, loot, lost };
}

function packTierForDays(days: number): ReturnReport['tier'] {
  return days >= 30 ? 'long' : days >= 7 ? 'medium' : days >= 3 ? 'short' : 'none';
}

interface PendingPack {
  key: string;
  anchorDay: number;
  absenceDays: number;
}

/**
 * Pack figé au retour, conservé même après une réclamation de cadeau. Encodé
 * dans `packKeys` (aucun nouveau champ de sauvegarde) sous la forme
 * `ready:<ancre>:<jours d'absence>`.
 */
function findPendingPack(state: RetentionState): PendingPack | null {
  for (let index = state.packKeys.length - 1; index >= 0; index -= 1) {
    const key = state.packKeys[index];
    if (key === undefined) continue;
    const match = /^ready:(\d+):(\d+)$/.exec(key);
    if (match !== null) {
      return { key, anchorDay: Number(match[1]), absenceDays: Number(match[2]) };
    }
  }
  return null;
}

export interface ReturnReport {
  daysAbsent: number;
  tier: 'none' | 'short' | 'medium' | 'long';
  packAvailable: boolean;
  reward: RetentionReward;
  protectionHours: number;
  productionEstimate: ResourcesMilli;
  combats: number;
  losses: number;
  fleetsReturned: number;
  events: string[];
}

export function returnReport(world: World, cat: Catalog, nowMs: GameMs = world.nowMs): ReturnReport {
  const state = ensureRetention(world);
  const human = world.humanEmpireId;
  if (state === null || human === null) {
    return {
      daysAbsent: 0,
      tier: 'none',
      packAvailable: false,
      reward: {},
      protectionHours: 0,
      productionEstimate: { metal: 0, crystal: 0, deuterium: 0 },
      combats: 0,
      losses: 0,
      fleetsReturned: 0,
      events: [],
    };
  }
  const day = businessDay(nowMs);
  const pending = findPendingPack(state);
  const daysAbsent = pending?.absenceDays ?? Math.max(0, day - state.packAnchorDay);
  const tier = packTierForDays(daysAbsent);
  const key = `${state.packAnchorDay}:${tier}`;
  const packAvailable = pending !== null || (tier !== 'none' && !state.packKeys.includes(key));
  const empire = world.empires[human];
  const planet = empire === undefined ? undefined : world.planets.find((item) => item.ownerId === human && !item.isMoon);
  const hours = tier === 'long' ? 12 : tier === 'medium' ? 6 : tier === 'short' ? 2 : 0;
  const reward: RetentionReward = {};
  if (planet !== undefined && empire !== undefined && hours > 0) {
    const produced = productionForMinutes(cat, planet, empire.research, hours * 60);
    reward.metal = produced.metal;
    reward.crystal = produced.crystal;
    reward.deuterium = produced.deuterium;
    if (tier === 'short') {
      reward.itemId = 'fuelCell';
      reward.itemCount = 1;
    } else if (tier === 'medium') {
      reward.itemId = 'repairKit';
      reward.itemCount = 2;
    } else {
      reward.itemId = 'returnBeacon';
      reward.itemCount = 1;
    }
    reward.fragments = tier === 'long' ? 5 : tier === 'medium' ? 2 : 1;
  }
  const since = state.lastActiveAt;
  const combats = world.combats.filter(
    (combat) => combat.at >= since && (combat.attackerId === human || combat.defenderId === human),
  ).length;
  let losses = 0;
  for (const combatReport of world.combats) {
    if (combatReport.at < since) continue;
    if (combatReport.attackerId === human) {
      for (const count of Object.values(combatReport.attackerShipLosses)) losses += count;
    }
    if (combatReport.defenderId === human) {
      for (const count of Object.values(combatReport.defenderShipLosses)) losses += count;
    }
  }
  const fleetsReturned = world.fleets.filter(
    (fleet) => fleet.ownerId === human && fleet.status === 'returning',
  ).length;
  const productionEstimate = planet === undefined || empire === undefined
    ? { metal: 0, crystal: 0, deuterium: 0 }
    : productionForMinutes(cat, planet, empire.research, Math.min(daysAbsent * 24 * 60, 7 * 24 * 60));
  const events: string[] = [];
  if (daysAbsent >= 3) events.push(`Vous étiez absent ${daysAbsent} jour(s).`);
  if (combats > 0) events.push(`${combats} combat(s) pendant l’absence.`);
  if (losses > 0) events.push(`${losses} vaisseau(x) perdu(s).`);
  if (fleetsReturned > 0) events.push(`${fleetsReturned} flotte(s) rentrée(s).`);
  return {
    daysAbsent,
    tier,
    packAvailable,
    reward,
    protectionHours: tier === 'long' ? 168 : tier === 'medium' ? 72 : tier === 'short' ? 48 : 0,
    productionEstimate,
    combats,
    losses,
    fleetsReturned,
    events,
  };
}

export function claimReturnPack(world: World, cat: Catalog, nowMs: GameMs = world.nowMs): ReturnReport {
  const state = ensureRetention(world);
  const human = world.humanEmpireId;
  if (state === null || human === null) throw new Error('Pack réservé au joueur');
  settleRetention(world, cat, nowMs);
  const report = returnReport(world, cat, nowMs);
  if (!report.packAvailable) throw new Error('Aucun pack de retour disponible');
  const empire = empireOf(world, human);
  const planet = capitalPlanetOf(world, human);
  const pending = findPendingPack(state);
  const anchorDay = pending?.anchorDay ?? state.packAnchorDay;
  state.packKeys = state.packKeys.filter((entry) => entry !== pending?.key);
  state.packKeys.push(`${anchorDay}:${report.tier}`);
  if (state.packKeys.length > 32) state.packKeys.splice(0, state.packKeys.length - 32);
  grantReward(world, cat, state, planet, report.reward);
  state.protectionUntil = nowMs + report.protectionHours * 3_600_000;
  if (report.tier === 'long') state.returnBeaconUntil = nowMs + 48 * 3_600_000;
  state.packAnchorDay = businessDay(nowMs);
  state.lastActiveDay = businessDay(nowMs);
  state.lastActiveAt = nowMs;
  state.totalClaims += 1;
  refreshAchievements(world);
  void empire;
  return report;
}

/** Protection active contre les raids IA sur l'empire joueur. */
export function isProtected(world: World, empireId: number, nowMs: GameMs = world.nowMs): boolean {
  if (world.humanEmpireId !== empireId) return false;
  const state = retentionOf(world);
  return state !== null && state.protectionUntil > nowMs;
}

/** Jours protégés par la série courante, sans bonus de production permanent. */
export function achievementMetrics(world: World, state: RetentionState | null): Record<string, number> {
  const human = world.humanEmpireId;
  let buildings = 0;
  let research = 0;
  let ships = 0;
  let planets = 0;
  let moons = 0;
  let fields = 0;
  if (human !== null) {
    for (const planet of world.planets) {
      if (planet.ownerId !== human) continue;
      if (planet.isMoon) moons += 1;
      else planets += 1;
      fields += planet.fields;
      for (const level of Object.values(planet.buildings)) buildings += level;
      for (const count of Object.values(planet.ships)) ships += count;
    }
    const empire = world.empires[human];
    if (empire !== undefined) {
      for (const level of Object.values(empire.research)) research += level;
    }
  }
  const empire = human === null ? undefined : world.empires[human];
  return {
    buildings,
    research,
    ships,
    planets,
    moons,
    fields,
    shipsBuilt: empire?.stats.shipsBuilt ?? 0,
    shipsLost: empire?.stats.shipsLost ?? 0,
    attacksWon: empire?.stats.attacksWon ?? 0,
    attacksLaunched: empire?.stats.attacksLaunched ?? 0,
    defensesBuilt: empire?.stats.defensesBuilt ?? 0,
    colonies: empire?.stats.coloniesFounded ?? 0,
    looted: empire?.stats.resourcesLooted ?? 0,
    peakPower: empire?.stats.peakPower ?? 0,
    streak: state?.streak ?? 0,
    bestStreak: state?.bestStreak ?? 0,
    claims: state?.totalClaims ?? 0,
    relics: state?.relics ?? 0,
    blueprints: state?.blueprints.length ?? 0,
    items: state === null ? 0 : Object.values(state.items).reduce((total, count) => total + (count ?? 0), 0),
    seals: state?.seals ?? 0,
    combats: world.stats.combats,
    wars: world.stats.warsDeclared,
    peaces: world.stats.peacesSigned,
    debris: world.stats.debrisMetal + world.stats.debrisCrystal,
    achievements: state?.achievements.length ?? 0,
  };
}

export interface AchievementDef {
  id: string;
  label: string;
  description: string;
  metric: string;
  threshold: number;
}

/** 50 objectifs data-driven (D85). Chacun a son test de déverrouillage. */
export const ACHIEVEMENTS: readonly AchievementDef[] = [
  { id: 'first-building', label: 'Premier chantier', description: 'Atteindre 10 niveaux de bâtiment.', metric: 'buildings', threshold: 10 },
  { id: 'builder-50', label: 'Bâtisseur', description: 'Atteindre 50 niveaux de bâtiment.', metric: 'buildings', threshold: 50 },
  { id: 'builder-100', label: 'Architecte', description: 'Atteindre 100 niveaux de bâtiment.', metric: 'buildings', threshold: 100 },
  { id: 'builder-200', label: 'Urbaniste', description: 'Atteindre 200 niveaux de bâtiment.', metric: 'buildings', threshold: 200 },
  { id: 'builder-400', label: 'Civilisation', description: 'Atteindre 400 niveaux de bâtiment.', metric: 'buildings', threshold: 400 },
  { id: 'research-5', label: 'Curieux', description: 'Atteindre 5 niveaux de recherche.', metric: 'research', threshold: 5 },
  { id: 'research-20', label: 'Savant', description: 'Atteindre 20 niveaux de recherche.', metric: 'research', threshold: 20 },
  { id: 'research-50', label: 'Théoricien', description: 'Atteindre 50 niveaux de recherche.', metric: 'research', threshold: 50 },
  { id: 'research-100', label: 'Omniscient', description: 'Atteindre 100 niveaux de recherche.', metric: 'research', threshold: 100 },
  { id: 'research-200', label: 'Transcendant', description: 'Atteindre 200 niveaux de recherche.', metric: 'research', threshold: 200 },
  { id: 'ships-1', label: 'Premier vaisseau', description: 'Posséder un vaisseau.', metric: 'ships', threshold: 1 },
  { id: 'ships-10', label: 'Escadrille', description: 'Posséder 10 vaisseaux.', metric: 'ships', threshold: 10 },
  { id: 'ships-100', label: 'Flotte', description: 'Posséder 100 vaisseaux.', metric: 'ships', threshold: 100 },
  { id: 'ships-1000', label: 'Armada', description: 'Posséder 1 000 vaisseaux.', metric: 'ships', threshold: 1_000 },
  { id: 'ships-10000', label: 'Invasion', description: 'Posséder 10 000 vaisseaux.', metric: 'ships', threshold: 10_000 },
  { id: 'built-10', label: 'Chantier actif', description: 'Construire 10 vaisseaux.', metric: 'shipsBuilt', threshold: 10 },
  { id: 'built-100', label: 'Production de série', description: 'Construire 100 vaisseaux.', metric: 'shipsBuilt', threshold: 100 },
  { id: 'built-1000', label: 'Arsenal', description: 'Construire 1 000 vaisseaux.', metric: 'shipsBuilt', threshold: 1_000 },
  { id: 'lost-10', label: 'Leçon de guerre', description: 'Perdre 10 vaisseaux.', metric: 'shipsLost', threshold: 10 },
  { id: 'lost-100', label: 'Vétéran', description: 'Perdre 100 vaisseaux.', metric: 'shipsLost', threshold: 100 },
  { id: 'attack-1', label: 'Premier sang', description: 'Gagner un combat.', metric: 'attacksWon', threshold: 1 },
  { id: 'attack-10', label: 'Razziateur', description: 'Gagner 10 combats.', metric: 'attacksWon', threshold: 10 },
  { id: 'attack-50', label: 'Fléau', description: 'Gagner 50 combats.', metric: 'attacksWon', threshold: 50 },
  { id: 'attack-200', label: 'Conquérant', description: 'Gagner 200 combats.', metric: 'attacksWon', threshold: 200 },
  { id: 'launch-1', label: 'Départ', description: 'Lancer une attaque.', metric: 'attacksLaunched', threshold: 1 },
  { id: 'launch-50', label: 'Stratège', description: 'Lancer 50 attaques.', metric: 'attacksLaunched', threshold: 50 },
  { id: 'defense-10', label: 'Rempart', description: 'Construire 10 défenses.', metric: 'defensesBuilt', threshold: 10 },
  { id: 'defense-100', label: 'Forteresse', description: 'Construire 100 défenses.', metric: 'defensesBuilt', threshold: 100 },
  { id: 'colony-1', label: 'Colon', description: 'Fonder une colonie.', metric: 'colonies', threshold: 1 },
  { id: 'colony-3', label: 'Empire', description: 'Fonder 3 colonies.', metric: 'colonies', threshold: 3 },
  { id: 'colony-6', label: 'Hégémonie', description: 'Fonder 6 colonies.', metric: 'colonies', threshold: 6 },
  { id: 'planets-2', label: 'Deux mondes', description: 'Contrôler 2 planètes.', metric: 'planets', threshold: 2 },
  { id: 'planets-5', label: 'Cinq mondes', description: 'Contrôler 5 planètes.', metric: 'planets', threshold: 5 },
  { id: 'moon-1', label: 'Satellite', description: 'Posséder une lune.', metric: 'moons', threshold: 1 },
  { id: 'moon-3', label: 'Archipel lunaire', description: 'Posséder 3 lunes.', metric: 'moons', threshold: 3 },
  { id: 'loot-1000', label: 'Butin', description: 'Razzier 1 000 ressources.', metric: 'looted', threshold: 1_000 },
  { id: 'loot-100000', label: 'Pillage', description: 'Razzier 100 000 ressources.', metric: 'looted', threshold: 100_000 },
  { id: 'loot-1000000', label: 'Saignée', description: 'Razzier 1 000 000 ressources.', metric: 'looted', threshold: 1_000_000 },
  { id: 'power-10000', label: 'Puissance', description: 'Atteindre 10 000 de puissance.', metric: 'peakPower', threshold: 10_000 },
  { id: 'power-100000', label: 'Superpuissance', description: 'Atteindre 100 000 de puissance.', metric: 'peakPower', threshold: 100_000 },
  { id: 'streak-1', label: 'Présent', description: 'Réclamer le cadeau une fois.', metric: 'claims', threshold: 1 },
  { id: 'streak-3', label: 'Habitué', description: 'Atteindre une série de 3 jours.', metric: 'streak', threshold: 3 },
  { id: 'streak-7', label: 'Semaine parfaite', description: 'Atteindre une série de 7 jours.', metric: 'streak', threshold: 7 },
  { id: 'streak-14', label: 'Quinzaine', description: 'Atteindre une série de 14 jours.', metric: 'streak', threshold: 14 },
  { id: 'streak-30', label: 'Mois complet', description: 'Atteindre une série de 30 jours.', metric: 'streak', threshold: 30 },
  { id: 'best-7', label: 'Régularité', description: 'Meilleure série de 7 jours.', metric: 'bestStreak', threshold: 7 },
  { id: 'best-30', label: 'Constance', description: 'Meilleure série de 30 jours.', metric: 'bestStreak', threshold: 30 },
  { id: 'relic-1', label: 'Collectionneur', description: 'Posséder une relique.', metric: 'relics', threshold: 1 },
  { id: 'relic-10', label: 'Musée', description: 'Posséder 10 reliques.', metric: 'relics', threshold: 10 },
  { id: 'blueprint-1', label: 'Plan bleu', description: 'Débloquer un blueprint.', metric: 'blueprints', threshold: 1 },
  { id: 'combats-10', label: 'Champ de bataille', description: 'Voir 10 combats dans le monde.', metric: 'combats', threshold: 10 },
  { id: 'wars-1', label: 'Première guerre', description: 'Voir une guerre déclarée.', metric: 'wars', threshold: 1 },
  { id: 'peaces-1', label: 'Pacificateur', description: 'Voir une paix signée.', metric: 'peaces', threshold: 1 },
  { id: 'debris-100000', label: 'Cimetière orbital', description: 'Produire 100 000 débris.', metric: 'debris', threshold: 100_000 },
  { id: 'achievements-10', label: 'Collection vivante', description: 'Débloquer 10 succès.', metric: 'achievements', threshold: 10 },
];

/** Vrai si les métriques satisfont le seuil de l'objectif. */
export function achievementMet(def: AchievementDef, metrics: Record<string, number>): boolean {
  return (metrics[def.metric] ?? 0) >= def.threshold;
}

/** Recalcule les succès atteints. Aucun n'est retiré. */
export function refreshAchievements(world: World): string[] {
  const state = retentionOf(world);
  if (state === null) return [];
  const metrics = achievementMetrics(world, state);
  const unlocked: string[] = [];
  for (const def of ACHIEVEMENTS) {
    if (state.achievements.includes(def.id)) continue;
    if (achievementMet(def, metrics)) {
      state.achievements.push(def.id);
      unlocked.push(def.id);
    }
  }
  return unlocked;
}

const CHRONICLE_KINDS = new Set(['war', 'peace', 'combat', 'colony', 'milestone', 'incident', 'alliance']);

function appendChronicle(world: World, state: RetentionState): void {
  let start = world.journal.length;
  while (start > 0) {
    const entry = world.journal[start - 1];
    if (entry === undefined || entry.at <= state.chronicleAt) break;
    start -= 1;
  }
  for (let index = start; index < world.journal.length; index += 1) {
    const entry = world.journal[index];
    if (entry === undefined) continue;
    if (!CHRONICLE_KINDS.has(entry.kind)) continue;
    state.chronicle.push({ at: entry.at, kind: entry.kind, text: entry.text });
  }
  if (world.journal.length > 0) {
    const last = world.journal[world.journal.length - 1];
    if (last !== undefined && last.at > state.chronicleAt) state.chronicleAt = last.at;
  }
  if (state.chronicle.length > 100) state.chronicle.splice(0, state.chronicle.length - 100);
}

/**
 * Fait avancer l'état de rétention jusqu'à `nowMs`. Appelé par le moteur après
 * l'accrual ; ne touche jamais aux IA ni aux flottes.
 */
export function settleRetention(
  world: World,
  cat: Catalog = defaultCatalog,
  nowMs: GameMs = world.nowMs,
): void {
  const state = ensureRetention(world);
  if (state === null) return;
  const day = businessDay(nowMs);
  // Chaque jour traversé est matérialisé exactement une fois : un saut de 30 j
  // produit les mêmes débris d'événement que 30 appels quotidiens.
  while (state.day < day) {
    state.day += 1;
    state.event = generateEvent(world, cat, state, state.day);
  }
  if (state.ordersDay !== day) generateOrders(world, cat, state, day, 0);
  if (state.event === null || state.event.day !== day) state.event = generateEvent(world, cat, state, day);
  if (state.sector === null || state.sector.day !== day) generateEvent(world, cat, state, day);
  appendChronicle(world, state);
  refreshAchievements(world);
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

/** Sel numérique stable du bonus d'ordres (FNV-1a sur le libellé). */
function streamForOrdersBonus(): number {
  let hash = 0x811c9dc5;
  for (const char of 'daily-orders-bonus') {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash % 100_000;
}
