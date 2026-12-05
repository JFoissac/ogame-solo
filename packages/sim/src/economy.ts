import type { Catalog, DefenseId, ShipId } from '@ogame/data';
import { accrue } from './math.ts';
import {
  fusionDeuteriumUsePerHour,
  fusionEnergyPerHour,
  llmEnergyPerHour,
  mineEnergyUsePerHour,
  mineRatePerHour,
  satelliteEnergy,
  solarEnergyPerHour,
  storageCapacity,
} from './formulas.ts';
import {
  MULTI_BUILDINGS,
  activeExemplarLevels,
  buildingExemplars,
  stoppedExemplar,
} from './exemplars.ts';
import { DEFAULT_GAME_TUNING, mulPctFloor, type GameTuning } from './tuning.ts';
import { modifierPctAt, modifierSignatureAt } from './liveops.ts';
import type {
  AdminEvent,
  Planet,
  ResearchLevels,
  ResourceKey,
  ResourcesMilli,
  ShipCounts,
  DefenseCounts,
} from './types.ts';
import { RESOURCE_KEYS } from './types.ts';

export interface PlanetEconomy {
  energyProduced: number;
  energyConsumed: number;
  /** Rendement énergétique appliqué, sous forme de fraction entière. */
  energyRatioNum: number;
  energyRatioDen: number;
  /** Production nette par heure, en milli-unités (peut être négative en deut). */
  ratesMilli: ResourcesMilli;
  crawlerActive: number;
  fusionActive: boolean;
  storageFull: boolean;
}

const CRAWLER_ENERGY = 50;
const CRAWLER_BONUS_BP_PER_UNIT = 2; // 0,02 % = 2 points de base
const CRAWLER_BONUS_BP_MAX = 5_000; // +50 %
const MINING_DRONE_CAP_PER_MINE = 10;
const MINING_DRONE_BONUS_BP_PER_UNIT = 15; // 0,15 % = 15 points de base

function mulFloor(value: number, num: number, den: number): number {
  const product = value * num;
  if (Number.isSafeInteger(product) && Number.isSafeInteger(product / den)) {
    return Math.floor(product / den);
  }
  return Number((BigInt(value) * BigInt(num)) / BigInt(den));
}

export function crawlerActive(planet: Planet): number {
  const mineLevels =
    planet.buildings.metalMine + planet.buildings.crystalMine + planet.buildings.deuteriumSynthesizer;
  const cap = mineLevels * 8;
  return Math.min(planet.ships.crawler, cap);
}

/** Plafond de drones miniers actifs : 10 × somme des exemplaires construits des 3 mines. */
export function miningDroneCap(planet: Planet): number {
  const built = (id: 'metalMine' | 'crystalMine' | 'deuteriumSynthesizer'): number =>
    buildingExemplars(planet, id).filter((lvl) => lvl > 0).length;
  return (
    MINING_DRONE_CAP_PER_MINE *
    (built('metalMine') + built('crystalMine') + built('deuteriumSynthesizer'))
  );
}

export function miningDroneActive(planet: Planet): number {
  return Math.min(planet.ships.miningDrone ?? 0, miningDroneCap(planet));
}

/** Production et consommation d'énergie, production nette par ressource. */
interface EconomyCore {
  energyProduced: number;
  energyConsumed: number;
  energyRatioNum: number;
  energyRatioDen: number;
  ratesMilli: ResourcesMilli;
  crawlerActive: number;
  fusionActive: boolean;
}

/**
 * Cache d'économie par planète. La clé couvre tous les champs qui changent le
 * résultat : niveaux des bâtiments concernés, température, satellites,
 * crawlers, présence de deutérium (fusion), énergie et plasma. `storageFull`
 * dépend des ressources exactes et est recalculé à chaque appel.
 * Le cache est hors état et ne change aucun résultat.
 */
interface EconomyInputs {
  cat: Catalog;
  version: string;
  metalMine: number;
  crystalMine: number;
  deuteriumSynthesizer: number;
  solarPlant: number;
  fusionReactor: number;
  llmCore: number;
  metalStorage: number;
  crystalStorage: number;
  deuteriumTank: number;
  maxTemp: number;
  solarSatellite: number;
  crawler: number;
  miningDrone: number;
  calibratedDrills: number;
  crystalLens: number;
  energyTechnology: number;
  plasmaTechnology: number;
  hasDeuterium: boolean;
  /** Niveaux des exemplaires et exemplaire arrêté des quatre types multi. */
  multiKey: string;
  economyPct: number;
  /** Modificateurs admin actifs à l'instant du calcul (`''` si aucun). */
  modifierKey: string;
}

const economyCache = new WeakMap<Planet, { inputs: EconomyInputs; core: EconomyCore }>();

function economyInputs(
  cat: Catalog,
  planet: Planet,
  research: ResearchLevels,
  tuning: GameTuning,
  atMs: number,
  adminEvents: readonly AdminEvent[],
): EconomyInputs {
  const b = planet.buildings;
  return {
    cat,
    version: cat.version,
    metalMine: b.metalMine,
    crystalMine: b.crystalMine,
    deuteriumSynthesizer: b.deuteriumSynthesizer,
    solarPlant: b.solarPlant,
    fusionReactor: b.fusionReactor,
    llmCore: b.llmCore,
    metalStorage: b.metalStorage,
    crystalStorage: b.crystalStorage,
    deuteriumTank: b.deuteriumTank,
    maxTemp: planet.maxTemp,
    solarSatellite: planet.ships.solarSatellite,
    crawler: planet.ships.crawler,
    miningDrone: planet.ships.miningDrone ?? 0,
    calibratedDrills: planet.modules?.calibratedDrills ?? 0,
    crystalLens: planet.modules?.crystalLens ?? 0,
    energyTechnology: research.energyTechnology,
    plasmaTechnology: research.plasmaTechnology,
    hasDeuterium: planet.resources.deuterium > 0,
    multiKey: multiKeyAt(planet, planet.lastAccrualMs),
    economyPct: tuning.economyPct,
    modifierKey: modifierSignatureAt(adminEvents, atMs),
  };
}

/** Signature compacte des exemplaires : cache invalidé au moindre changement. */
function multiKeyAt(planet: Planet, atMs: number): string {
  let key = '';
  for (const id of MULTI_BUILDINGS) {
    key += `${id}:${buildingExemplars(planet, id).join(',')}:${stoppedExemplar(planet, id, atMs) ?? '-'};`;
  }
  return key;
}

/**
 * Comparaison champ par champ plutôt qu'une clé de chaîne : `computePlanetEconomy`
 * est appelée à chaque accrual et la concaténation de 15 valeurs était un
 * poste CPU mesurable sur une décennie.
 */
function sameEconomyInputs(a: EconomyInputs, b: EconomyInputs): boolean {
  return (
    a.cat === b.cat &&
    a.version === b.version &&
    a.metalMine === b.metalMine &&
    a.crystalMine === b.crystalMine &&
    a.deuteriumSynthesizer === b.deuteriumSynthesizer &&
    a.solarPlant === b.solarPlant &&
    a.fusionReactor === b.fusionReactor &&
    a.llmCore === b.llmCore &&
    a.metalStorage === b.metalStorage &&
    a.crystalStorage === b.crystalStorage &&
    a.deuteriumTank === b.deuteriumTank &&
    a.maxTemp === b.maxTemp &&
    a.solarSatellite === b.solarSatellite &&
    a.crawler === b.crawler &&
    a.miningDrone === b.miningDrone &&
    a.calibratedDrills === b.calibratedDrills &&
    a.crystalLens === b.crystalLens &&
    a.energyTechnology === b.energyTechnology &&
    a.plasmaTechnology === b.plasmaTechnology &&
    a.hasDeuterium === b.hasDeuterium &&
    a.multiKey === b.multiKey &&
    a.economyPct === b.economyPct &&
    a.modifierKey === b.modifierKey
  );
}

/** Réacteur colonial : énergie fixe fournie par toute planète habitée. */
export const COLONIAL_REACTOR_ENERGY = 80;

function computeEconomyCore(
  cat: Catalog,
  planet: Planet,
  research: ResearchLevels,
  atMs: number,
  tuning: GameTuning,
  adminEvents: readonly AdminEvent[],
): EconomyCore {
  const b = planet.buildings;
  const fusionLevel = b.fusionReactor;
  const fusionActive = fusionLevel > 0 && planet.resources.deuterium > 0;

  let energyProduced =
    COLONIAL_REACTOR_ENERGY +
    activeExemplarLevels(planet, 'solarPlant', atMs).reduce(
      (total, level) => total + solarEnergyPerHour(cat, level),
      0,
    );
  if (fusionActive) energyProduced += fusionEnergyPerHour(cat, fusionLevel, research.energyTechnology);
  energyProduced += planet.ships.solarSatellite * satelliteEnergy(planet.maxTemp);
  const energyBoost = modifierPctAt(adminEvents, 'energyBoost', atMs);
  if (energyBoost !== 0) energyProduced = mulPctFloor(energyProduced, 100 + energyBoost);

  const active = crawlerActive(planet);
  const energyConsumed =
    activeExemplarLevels(planet, 'metalMine', atMs).reduce(
      (total, level) => total + mineEnergyUsePerHour(cat, 'metalMine', level),
      0,
    ) +
    activeExemplarLevels(planet, 'crystalMine', atMs).reduce(
      (total, level) => total + mineEnergyUsePerHour(cat, 'crystalMine', level),
      0,
    ) +
    activeExemplarLevels(planet, 'deuteriumSynthesizer', atMs).reduce(
      (total, level) => total + mineEnergyUsePerHour(cat, 'deuteriumSynthesizer', level),
      0,
    ) +
    llmEnergyPerHour(b.llmCore) +
    active * CRAWLER_ENERGY;

  const ratioNum = energyConsumed > energyProduced ? energyProduced : 1;
  const ratioDen = energyConsumed > energyProduced ? energyConsumed : 1;

  const plasma = research.plasmaTechnology;
  const droneBonusBp = miningDroneActive(planet) * MINING_DRONE_BONUS_BP_PER_UNIT;
  const bonusBp = Math.min(CRAWLER_BONUS_BP_MAX, active * CRAWLER_BONUS_BP_PER_UNIT) + droneBonusBp;

  const boostOf = { metalMine: 'metalBoost', crystalMine: 'crystalBoost', deuteriumSynthesizer: 'deuteriumBoost' } as const;
  const mine = (id: 'metalMine' | 'crystalMine' | 'deuteriumSynthesizer', plasmaBp: number): number => {
    let value = activeExemplarLevels(planet, id, atMs).reduce(
      (total, level) => total + mineRatePerHour(cat, id, level, planet.maxTemp),
      0,
    );
    if (id === 'metalMine') {
      value = mulFloor(value, 100 + plasma, 100);
    } else {
      value = mulFloor(value, 10_000 + plasmaBp * plasma, 10_000);
    }
    value = mulFloor(value, 10_000 + bonusBp, 10_000);
    value = mulFloor(value, ratioNum, ratioDen);
    value = mulPctFloor(value, tuning.economyPct);
    const modulePct =
      id === 'metalMine'
        ? (planet.modules?.calibratedDrills ?? 0) * 2
        : id === 'crystalMine'
          ? (planet.modules?.crystalLens ?? 0) * 2
          : 0;
    if (modulePct !== 0) value = mulPctFloor(value, 100 + modulePct);
    const boost = modifierPctAt(adminEvents, boostOf[id], atMs);
    if (boost !== 0) value = mulPctFloor(value, 100 + boost);
    return value;
  };

  let metal = mine('metalMine', 66);
  let crystal = mine('crystalMine', 66);
  let deuterium = mine('deuteriumSynthesizer', 33);
  metal += cat.baseProductionPerHour.metal;
  crystal += cat.baseProductionPerHour.crystal;
  deuterium += cat.baseProductionPerHour.deuterium;

  if (fusionActive) {
    deuterium -= fusionDeuteriumUsePerHour(cat, fusionLevel);
  }

  return {
    energyProduced,
    energyConsumed,
    energyRatioNum: ratioNum,
    energyRatioDen: ratioDen,
    ratesMilli: {
      metal: metal * 1000,
      crystal: crystal * 1000,
      deuterium: deuterium * 1000,
    },
    crawlerActive: active,
    fusionActive,
  };
}

/** Production et consommation d'énergie, production nette par ressource. */
export function computePlanetEconomy(
  cat: Catalog,
  planet: Planet,
  research: ResearchLevels,
  atMs: number = planet.lastAccrualMs,
  tuning: GameTuning = DEFAULT_GAME_TUNING,
  adminEvents: readonly AdminEvent[] = [],
): PlanetEconomy {
  const inputs = economyInputs(cat, planet, research, tuning, atMs, adminEvents);
  const cached = economyCache.get(planet);
  let core: EconomyCore;
  if (cached !== undefined && sameEconomyInputs(cached.inputs, inputs)) {
    core = cached.core;
  } else {
    core = computeEconomyCore(cat, planet, research, atMs, tuning, adminEvents);
    economyCache.set(planet, { inputs, core });
  }

  const capacities = planetCapacity(cat, planet);
  const storageFull =
    planet.resources.metal >= capacities.metal ||
    planet.resources.crystal >= capacities.crystal ||
    planet.resources.deuterium >= capacities.deuterium;

  return { ...core, ratesMilli: { ...core.ratesMilli }, storageFull };
}

export function planetCapacity(cat: Catalog, planet: Planet): ResourcesMilli {
  return {
    metal: storageCapacity(cat, planet.buildings.metalStorage) * 1000,
    crystal: storageCapacity(cat, planet.buildings.crystalStorage) * 1000,
    deuterium: storageCapacity(cat, planet.buildings.deuteriumTank) * 1000,
  };
}

/**
 * Avance les ressources d'une planète jusqu'à `toMs`.
 *
 * Le taux de deutérium peut être négatif (réacteur à fusion). Comme la fusion
 * s'arrête quand le deutérium atteint zéro, l'intervalle est découpé à
 * l'instant exact d'épuisement : un saut de 30 jours donne le même état que
 * 30 appels quotidiens, même avec une fusion.
 */
export function accruePlanet(
  cat: Catalog,
  planet: Planet,
  research: ResearchLevels,
  toMs: number,
  rateBonusBp = 0,
  tuning: GameTuning = DEFAULT_GAME_TUNING,
  adminEvents: readonly AdminEvent[] = [],
): void {
  if (toMs < planet.lastAccrualMs) {
    throw new Error(`accruePlanet: recul du temps (${toMs} < ${planet.lastAccrualMs})`);
  }
  const caps = planetCapacity(cat, planet);
  const bonus = Number.isInteger(rateBonusBp) ? rateBonusBp : 0;
  const rateOf = (value: number): number =>
    bonus > 0 && value > 0 ? Math.floor((value * (10_000 + bonus)) / 10_000) : value;
  let guard = 0;
  while (planet.lastAccrualMs < toMs) {
    guard += 1;
    if (guard > 64 + 2 * adminEvents.length) throw new Error('accruePlanet: trop de segments (fusion instable)');
    const economy = computePlanetEconomy(cat, planet, research, undefined, tuning, adminEvents);
    // À deutérium nul, la fusion s'arrête puis redémarre dès la première
    // goutte produite. Pour garder « un saut = N petits sauts », on applique
    // le taux effectif de la fusion au lieu de laisser la production de base
    // s'accumuler entre deux appels.
    const fusionLevel = planet.buildings.fusionReactor;
    const effectiveDeutRate =
      fusionLevel > 0 && !economy.fusionActive && planet.resources.deuterium === 0
        ? Math.max(
            0,
            cat.baseProductionPerHour.deuterium * 1000 -
              fusionDeuteriumUsePerHour(cat, fusionLevel) * 1000,
          )
        : null;
    let segmentEnd = toMs;
    // Couper au moment exact où une ressource atteint son plafond : sans cela,
    // un saut de 90 jours et 90 accruals quotidiens ne jettent pas les mêmes
    // fractions au plafond (divergence de rattrapage).
    for (const key of RESOURCE_KEYS) {
      const rate =
        key === 'deuterium' && effectiveDeutRate !== null
          ? effectiveDeutRate
          : rateOf(economy.ratesMilli[key]);
      if (rate <= 0) continue;
      const cap = caps[key];
      const missing = cap - planet.resources[key];
      if (missing <= 0) continue;
      const num = BigInt(missing) * 3_600_000n - BigInt(planet.accrualRemainder[key]);
      const msToCapBig = num <= 0n ? 0n : (num + BigInt(rate) - 1n) / BigInt(rate);
      const msToCap = msToCapBig > BigInt(Number.MAX_SAFE_INTEGER) ? Number.MAX_SAFE_INTEGER : Number(msToCapBig);
      if (msToCap <= 0) {
        planet.resources[key] = cap;
        planet.accrualRemainder[key] = 0;
        continue;
      }
      if (msToCap < segmentEnd - planet.lastAccrualMs) {
        segmentEnd = planet.lastAccrualMs + msToCap;
      }
    }
    const deutRate = economy.ratesMilli.deuterium;
    if (economy.fusionActive && deutRate < 0 && planet.resources.deuterium > 0) {
      const msToEmptyBig = (BigInt(planet.resources.deuterium) * 3_600_000n) / BigInt(-deutRate);
      const msToEmpty = msToEmptyBig > BigInt(Number.MAX_SAFE_INTEGER) ? Number.MAX_SAFE_INTEGER : Number(msToEmptyBig);
      if (msToEmpty <= 0) {
        planet.resources.deuterium = 0;
        continue;
      }
      if (msToEmpty < segmentEnd - planet.lastAccrualMs) {
        segmentEnd = planet.lastAccrualMs + msToEmpty;
      }
    }
    // Couper aux bornes des modificateurs admin : l'économie est lue au début du segment.
    for (const event of adminEvents) {
      if (event.modifierKind === undefined) continue;
      if (event.startsAtMs > planet.lastAccrualMs && event.startsAtMs < segmentEnd) segmentEnd = event.startsAtMs;
      if (event.endsAtMs > planet.lastAccrualMs && event.endsAtMs < segmentEnd) segmentEnd = event.endsAtMs;
    }
    const elapsed = segmentEnd - planet.lastAccrualMs;
    for (const key of RESOURCE_KEYS) {
      const rate =
        key === 'deuterium' && effectiveDeutRate !== null
          ? effectiveDeutRate
          : rateOf(economy.ratesMilli[key]);
      if (rate === 0) continue;
      const { gain, remainder } = accrue(rate, elapsed, planet.accrualRemainder[key]);
      const cap = caps[key];
      const next = planet.resources[key] + gain;
      if (next >= cap) {
        if (next > cap) planet.overflowLost[key] += next - cap;
        planet.resources[key] = cap;
        planet.accrualRemainder[key] = 0;
      } else if (next <= 0) {
        planet.resources[key] = 0;
        planet.accrualRemainder[key] = 0;
      } else {
        planet.resources[key] = next;
        planet.accrualRemainder[key] = remainder;
      }
    }
    planet.lastAccrualMs = segmentEnd;
  }
}

export function zeroResources(): ResourcesMilli {
  return { metal: 0, crystal: 0, deuterium: 0 };
}

export function addResources(target: ResourcesMilli, delta: ResourcesMilli): void {
  target.metal += delta.metal;
  target.crystal += delta.crystal;
  target.deuterium += delta.deuterium;
}

export function resourcesAtLeast(have: ResourcesMilli, cost: ResourcesMilli): boolean {
  return have.metal >= cost.metal && have.crystal >= cost.crystal && have.deuterium >= cost.deuterium;
}

export function subtractResources(target: ResourcesMilli, cost: ResourcesMilli): void {
  if (!resourcesAtLeast(target, cost)) throw new Error('subtractResources: ressources insuffisantes');
  target.metal -= cost.metal;
  target.crystal -= cost.crystal;
  target.deuterium -= cost.deuterium;
}

export function totalResourceValue(res: ResourcesMilli): number {
  // Pondération : 1 métal = 1, cristal = 2, deutérium = 4 (valeur d'échange OGame usuelle).
  const milli = res.metal + 2 * res.crystal + 4 * res.deuterium;
  return Math.floor(milli / 1000);
}

export function shipsEmpty(ships: ShipCounts): boolean {
  for (const count of Object.values(ships)) if (count > 0) return false;
  return true;
}

export function defensesEmpty(defenses: DefenseCounts): boolean {
  for (const count of Object.values(defenses)) if (count > 0) return false;
  return true;
}

/**
 * Puissance militaire d'une planète, en milli-unités entières :
 * `attaque + 0,6 × bouclier + 0,4 × coque` (DATA-ITEMS §7.2).
 */
export function planetPowerMilli(
  cat: Catalog,
  planet: Planet,
  research: ResearchLevels,
): number {
  const weapons = research.weaponsTechnology;
  const shielding = research.shieldingTechnology;
  const armour = research.armourTechnology;
  let total = 0n;
  const add = (attack: number, shield: number, structure: number, count: number): void => {
    if (count <= 0) return;
    const attackMilli = BigInt(Math.round(attack * 100)) * BigInt(10 + weapons);
    const shieldMilli = BigInt(Math.round(shield * 100)) * BigInt(10 + shielding);
    const hullMilli = BigInt(structure) * BigInt(10 + armour) * 10n;
    const unit = attackMilli + (6n * shieldMilli) / 10n + (4n * hullMilli) / 10n;
    total += unit * BigInt(count);
  };
  for (const [id, count] of Object.entries(planet.ships) as [ShipId, number][]) {
    const def = cat.ships[id];
    add(def.attack, def.shield, def.structure, count);
  }
  for (const [id, count] of Object.entries(planet.defenses) as [DefenseId, number][]) {
    const def = cat.defenses[id];
    add(def.attack, def.shield, def.structure, count);
  }
  if (total > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('planetPowerMilli: dépassement');
  return Number(total);
}

export function resourceList(): readonly ResourceKey[] {
  return RESOURCE_KEYS;
}
