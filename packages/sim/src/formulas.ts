import { catalog, type BuildingId, type Catalog, type Cost, type ResearchId, type ShipId, type ShipDef, type UnitId } from '@ogame/data';
import { powRatFloor, powRatFloorScaled } from './math.ts';
import type { ResearchLevels, ResourcesMilli } from './types.ts';

const MS_PER_HOUR = 3_600_000n;

export const GRAVITON_MIN_MS = 1_000;

/** Durée fixe de la Diplomatie artificielle : 48 h. */
export const ARTIFICIAL_DIPLOMACY_MS = 48 * Number(MS_PER_HOUR);
/** Durée fixe du Comptoir diplomatique : 80 h. */
export const DIPLOMATIC_OUTPOST_MS = 80 * Number(MS_PER_HOUR);

/**
 * Temps de la porte IA (Inférence IA et Large Language Model) : 8 h au
 * niveau 1, 100 h au niveau 10, interpolation géométrique sur 9 paliers.
 * Aucun diviseur (laboratoire, usine robotique, nanites) ne s'applique.
 */
export function aiGateTimeMs(level: number): number {
  if (level <= 0) return 0;
  const l = Math.floor(level);
  const hours = 8 * Math.pow(100 / 8, (l - 1) / 9);
  const clamped = Math.min(100, Math.max(8, hours));
  return Math.round(clamped * Number(MS_PER_HOUR));
}

export function emptyCost(): Cost {
  return { metal: 0, crystal: 0, deuterium: 0 };
}

export function costSum(cost: Cost): number {
  return cost.metal + cost.crystal + cost.deuterium;
}

export function toMilli(cost: Cost): ResourcesMilli {
  return { metal: cost.metal * 1000, crystal: cost.crystal * 1000, deuterium: cost.deuterium * 1000 };
}

export function fromMilli(res: ResourcesMilli): Cost {
  return {
    metal: Math.floor(res.metal / 1000),
    crystal: Math.floor(res.crystal / 1000),
    deuterium: Math.floor(res.deuterium / 1000),
  };
}

function assertLevel(level: number, what: string): void {
  if (!Number.isInteger(level) || level < 1) {
    throw new Error(`${what}: niveau cible invalide ${level}`);
  }
}

const buildingTables = new WeakMap<Catalog, Map<BuildingId, (Cost | undefined)[]>>();
const researchTables = new WeakMap<Catalog, Map<ResearchId, (Cost | undefined)[]>>();
const rateCache = new Map<string, number>();
const rateTables = new Map<string, (number | undefined)[]>();

/**
 * Table de coûts par catalogue et par identifiant. Une `WeakMap` évite une clé
 * de chaîne reconstruite à chaque appel : `buildingCost` est appelée des
 * millions de fois dans une décennie simulée et la concaténation dominait le
 * profil CPU.
 */
function costTable<T extends string>(
  tables: WeakMap<Catalog, Map<T, (Cost | undefined)[]>>,
  cat: Catalog,
  id: T,
): (Cost | undefined)[] {
  let byId = tables.get(cat);
  if (byId === undefined) {
    byId = new Map();
    tables.set(cat, byId);
  }
  let table = byId.get(id);
  if (table === undefined) {
    table = [];
    byId.set(id, table);
  }
  return table;
}

/** Coût d'un bâtiment au niveau cible (niveau 1 = coût de base). */
export function buildingCost(cat: Catalog, id: BuildingId, targetLevel: number): Cost {
  assertLevel(targetLevel, `buildingCost(${id})`);
  const table = costTable(buildingTables, cat, id);
  const cached = table[targetLevel];
  if (cached !== undefined) return cached;
  const def = cat.buildings[id];
  const exp = targetLevel - 1;
  const cost: Cost = {
    metal: powRatFloor(def.cost.metal, def.factor[0], def.factor[1], exp),
    crystal: powRatFloor(def.cost.crystal, def.factor[0], def.factor[1], exp),
    deuterium: powRatFloor(def.cost.deuterium, def.factor[0], def.factor[1], exp),
  };
  table[targetLevel] = cost;
  return cost;
}

/** Coût d'une recherche au niveau cible, avec arrondi éventuel (astrophysique). */
export function researchCost(cat: Catalog, id: ResearchId, targetLevel: number): Cost {
  assertLevel(targetLevel, `researchCost(${id})`);
  const table = costTable(researchTables, cat, id);
  const cached = table[targetLevel];
  if (cached !== undefined) return cached;
  const def = cat.research[id];
  const exp = targetLevel - 1;
  const round = def.roundCostTo ?? 1;
  const adjust = (base: number): number => {
    const raw = powRatFloor(base, def.factor[0], def.factor[1], exp);
    if (round <= 1) return raw;
    return Math.floor((raw + round / 2) / round) * round;
  };
  // Amorçage : le deutérium des recherches niveaux 1–3 est divisé par deux.
  // La courbe reprend son coût nominal dès le niveau 4.
  const deuterium =
    targetLevel <= 3 ? Math.floor(adjust(def.cost.deuterium) / 2) : adjust(def.cost.deuterium);
  const cost: Cost = {
    metal: adjust(def.cost.metal),
    crystal: adjust(def.cost.crystal),
    deuterium,
  };
  table[targetLevel] = cost;
  return cost;
}

export function unitCost(cat: Catalog, id: UnitId): Cost {
  const def = cat.ships[id as ShipId] ?? cat.defenses[id as keyof typeof cat.defenses];
  return def.cost;
}

export function unitCostMilli(cat: Catalog, id: UnitId): ResourcesMilli {
  return toMilli(unitCost(cat, id));
}

/** Temps de construction d'un bâtiment, en ms, vitesse univers ×1. */
export function buildingTimeMs(
  cat: Catalog,
  id: BuildingId,
  targetLevel: number,
  roboticsLevel: number,
  naniteLevel: number,
): number {
  if (id === 'llmCore') return aiGateTimeMs(targetLevel);
  if (id === 'diplomaticOutpost') return DIPLOMATIC_OUTPOST_MS;
  const cost = buildingCost(cat, id, targetLevel);
  // Formule OGame 1× : diviseur unique, sans accélérateur de début de partie
  // ni palier de niveau. Le temps suit le coût (×1,5 par niveau).
  return timeFromCostMs(cost, 2_500n, roboticsLevel, naniteLevel);
}

/** Temps de recherche, en ms, avec le niveau de laboratoire effectif. */
export function researchTimeMs(
  cat: Catalog,
  id: ResearchId,
  targetLevel: number,
  laboratoryLevel: number,
): number {
  if (id === 'gravitonTechnology') return GRAVITON_MIN_MS; // TODO(source) Q3
  if (id === 'aiInference') return aiGateTimeMs(targetLevel);
  if (id === 'artificialDiplomacy') return ARTIFICIAL_DIPLOMACY_MS;
  const cost = researchCost(cat, id, targetLevel);
  const num = BigInt(cost.metal + cost.crystal) * MS_PER_HOUR;
  const den = 1_000n * BigInt(1 + laboratoryLevel);
  return Math.max(1, Number(num / den));
}

/** Temps de production d'une unité de chantier, en ms. */
export function unitTimeMs(
  cat: Catalog,
  id: UnitId,
  shipyardLevel: number,
  naniteLevel: number,
): number {
  const def = cat.ships[id as ShipId] ?? cat.defenses[id as keyof typeof cat.defenses];
  const denBase = BigInt(1 + shipyardLevel) * (1n << BigInt(naniteLevel));
  if ('baseTimeMs' in def && def.baseTimeMs !== undefined) {
    const ms = Number(BigInt(def.baseTimeMs) / denBase);
    return Math.max(1, ms);
  }
  const num = BigInt(def.structure) * MS_PER_HOUR;
  const den = 4_000n * denBase;
  const ms = Number(num / den);
  return Math.max(1, ms);
}

function timeFromCostMs(cost: Cost, divisor: bigint, level: number, naniteLevel: number): number {
  const num = BigInt(cost.metal + cost.crystal) * MS_PER_HOUR;
  const den = divisor * BigInt(1 + level) * (1n << BigInt(naniteLevel));
  const ms = Number(num / den);
  return Math.max(1, ms);
}

/**
 * Débit brut d'une mine en unités/heure, avant bonus et rationnement.
 * `base × niveau × 1,1^niveau`, × facteur température pour le deutérium.
 */
export function mineRatePerHour(
  cat: Catalog,
  id: BuildingId,
  level: number,
  maxTemp: number,
): number {
  if (level <= 0) return 0;
  const rule = cat.buildings[id].production;
  if (rule === undefined) throw new Error(`mineRatePerHour: ${id} ne produit rien`);
  const tempNum = rule.tempFactor ? 1_440 - 4 * maxTemp : 1_000;
  if (tempNum <= 0) return 0;
  const key = `m|${rule.base}|${tempNum}`;
  let table = rateTables.get(key);
  if (table === undefined) {
    table = [];
    rateTables.set(key, table);
  }
  const cached = table[level];
  if (cached !== undefined) return cached;
  const value = powRatFloorScaled(rule.base * level, 11, 10, level, tempNum, 1_000);
  table[level] = value;
  return value;
}

/** Consommation d'énergie d'une mine, en unités/heure. */
export function mineEnergyUsePerHour(cat: Catalog, id: BuildingId, level: number): number {
  if (level <= 0) return 0;
  const rule = cat.buildings[id].energyUse;
  if (rule === undefined) return 0;
  const key = `e|${rule.base}`;
  let table = rateTables.get(key);
  if (table === undefined) {
    table = [];
    rateTables.set(key, table);
  }
  const cached = table[level];
  if (cached !== undefined) return cached;
  const value = powRatFloorScaled(rule.base * level, 11, 10, level, 1, 1);
  table[level] = value;
  return value;
}

/** Production d'énergie de la centrale solaire, en unités/heure. */
export function solarEnergyPerHour(cat: Catalog, level: number): number {
  if (level <= 0) return 0;
  const rule = cat.buildings.solarPlant.energyProduction;
  if (rule === undefined || rule.kind !== 'solar') throw new Error('solarPlant: règles absentes');
  const key = `s|${rule.base}|${level}`;
  const cached = rateCache.get(key);
  if (cached !== undefined) return cached;
  const value = powRatFloorScaled(rule.base * level, 11, 10, level, 1, 1);
  rateCache.set(key, value);
  return value;
}

/** Production d'énergie du réacteur à fusion, selon la techno Énergie. */
export function fusionEnergyPerHour(cat: Catalog, level: number, energyTech: number): number {
  if (level <= 0) return 0;
  const rule = cat.buildings.fusionReactor.energyProduction;
  if (rule === undefined || rule.kind !== 'fusion') throw new Error('fusionReactor: règles absentes');
  const key = `f|${rule.base}|${level}|${energyTech}`;
  const cached = rateCache.get(key);
  if (cached !== undefined) return cached;
  const value = powRatFloorScaled(rule.base * level, 105 + energyTech, 100, level, 1, 1);
  rateCache.set(key, value);
  return value;
}

/** Consommation de deutérium du réacteur à fusion, en unités/heure. */
export function fusionDeuteriumUsePerHour(cat: Catalog, level: number): number {
  if (level <= 0) return 0;
  const rule = cat.buildings.fusionReactor.deuteriumUse;
  if (rule === undefined) return 0;
  return powRatFloorScaled(rule.base * level, 11, 10, level, 1, 1);
}

/**
 * Consommation d'énergie du Large Language Model, en unités/heure :
 * `floor(35 × L × (3/2)^L)`.
 */
export function llmEnergyPerHour(level: number): number {
  if (level <= 0) return 0;
  return powRatFloor(35 * level, 3, 2, level);
}

/**
 * Production passive de Tokens du Large Language Model, en Tokens/heure :
 * `floor(6 × L × (6/5)^L)`.
 */
export function llmTokenRatePerHour(level: number): number {
  if (level <= 0) return 0;
  return powRatFloor(6 * level, 6, 5, level);
}

/** Plafond de stockage de Tokens, en milli-Tokens. */
export function tokenCapMilli(aiInferenceLevel: number): number {
  const level = Math.max(0, Math.floor(aiInferenceLevel));
  return (300 + 250 * level) * 1_000;
}

/** Slots de pré-commande bâtiment : 1 de base, +1 aux paliers 1, 4 et 7. */
export function maxPreorderSlots(aiInferenceLevel: number): number {
  const level = Math.max(0, Math.floor(aiInferenceLevel));
  return 1 + (level >= 1 ? 1 : 0) + (level >= 4 ? 1 : 0) + (level >= 7 ? 1 : 0);
}

/** Énergie produite par un satellite solaire, selon la température. */
export function satelliteEnergy(maxTemp: number): number {
  return Math.max(0, Math.floor((maxTemp + 140) / 5));
}

/** Capacité de stockage pour un niveau de bâtiment de stockage. */
export function storageCapacity(cat: Catalog, level: number): number {
  if (level < 0) throw new Error(`storageCapacity: niveau négatif ${level}`);
  const value = cat.storageCapacity[level];
  if (value === undefined) throw new Error(`storageCapacity: niveau hors table ${level}`);
  return value;
}

/** Recherche requise pour coloniser une position (MECANIQUES §9.1). */
export function astrophysicsForPosition(position: number): number {
  if (position >= 4 && position <= 12) return 1;
  if (position === 3 || position === 13) return 4;
  if (position === 2 || position === 14) return 6;
  if (position === 1 || position === 15) return 8;
  throw new Error(`astrophysicsForPosition: position invalide ${position}`);
}

export function maxColonies(astrophysicsLevel: number): number {
  return Math.floor((astrophysicsLevel + 1) / 2);
}

export function maxExpeditionSlots(astrophysicsLevel: number): number {
  return Math.floor(astrophysicsLevel / 3) + 1;
}

/** Niveau de moteur effectif d'un vaisseau, selon sa technologie de propulsion. */
export function driveLevel(research: ResearchLevels, drive: ShipDef['drive']): number {
  switch (drive) {
    case 'combustion':
      return research.combustionDrive;
    case 'impulse':
      return research.impulseDrive;
    case 'hyperspace':
      return research.hyperspaceDrive;
  }
}

/** Vitesse et carburant effectifs d'un vaisseau, variantes de moteur incluses. */
export function shipEffectiveStats(
  cat: Catalog,
  id: ShipId,
  research: ResearchLevels,
): { speed: number; fuel: number } {
  const def = cat.ships[id];
  let speed = def.speed;
  let fuel = def.fuel;
  let drive = def.drive;
  if (def.upgrades !== undefined) {
    for (const upgrade of def.upgrades) {
      if (research[upgradeDriveToResearch(upgrade.drive)] >= upgrade.minLevel) {
        speed = upgrade.speed;
        fuel = upgrade.fuel ?? fuel;
        drive = upgrade.drive;
      }
    }
  }
  const level = driveLevel(research, drive);
  if (drive === 'combustion') speed = Math.floor(speed * (1 + 0.1 * level));
  if (drive === 'impulse') speed = Math.floor(speed * (1 + 0.2 * level));
  if (drive === 'hyperspace') speed = Math.floor(speed * (1 + 0.3 * level));
  return { speed, fuel };
}

function upgradeDriveToResearch(drive: ShipDef['drive']): ResearchId {
  switch (drive) {
    case 'combustion':
      return 'combustionDrive';
    case 'impulse':
      return 'impulseDrive';
    case 'hyperspace':
      return 'hyperspaceDrive';
  }
}

/** Vitesse du vaisseau le plus lent d'une flotte (0 si la flotte est vide). */
export function fleetSlowestSpeed(
  cat: Catalog,
  ships: Partial<Record<ShipId, number>>,
  research: ResearchLevels,
): number {
  let slowest = Number.POSITIVE_INFINITY;
  for (const [id, count] of Object.entries(ships) as [ShipId, number][]) {
    if (count <= 0) continue;
    const stats = shipEffectiveStats(cat, id, research);
    if (stats.speed < slowest) slowest = stats.speed;
  }
  return Number.isFinite(slowest) ? slowest : 0;
}

/** Total des unités d'une flotte. */
export function totalShips(ships: Partial<Record<ShipId, number>>): number {
  let total = 0;
  for (const count of Object.values(ships)) total += count ?? 0;
  return total;
}

export function isEmptyShips(ships: Partial<Record<ShipId, number>>): boolean {
  return totalShips(ships) === 0;
}

/** Lecture du catalogue par défaut, pour les modules qui n'ont pas besoin d'un autre. */
export const defaultCatalog: Catalog = catalog;
