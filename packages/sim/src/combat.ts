/**
 * Résolution de combat OGame (MECANIQUES §7).
 *
 * Modèle : 6 rounds maximum, ciblage aléatoire pondéré par les effectifs,
 * boucliers remis au maximum à chaque round, coque persistante, explosion sous
 * 70 % de coque, tirs rapides en chaîne, débris (vaisseaux seulement) et
 * reconstruction des défenses à 70 %.
 *
 * Toutes les statistiques sont converties en milli-unités entières avant le
 * combat (D12) :
 *   attaque = round(attaque × 100) × (10 + armes)
 *   bouclier = round(bouclier × 100) × (10 + boucliers)
 *   coque = structure × (10 + blindage) × 10
 *
 * Aucun état externe n'est muté hormis `rng` : deux combats lancés avec le même
 * état initial produisent exactement le même résultat. Aucune allocation n'a
 * lieu par tir (les tableaux de compte par type sont réutilisés).
 */

import type { Catalog, Cost, DefenseId, ShipId, UnitId } from '@ogame/data';
import type { CombatTrace } from './combatReplay.ts';
import { DEFENSE_IDS, SHIP_IDS } from '@ogame/data';
import { canonical } from './canonical.ts';
import { hashString } from './hash.ts';
import { nextU32, weightedIndex } from './rng.ts';
import type { RngState } from './rng.ts';
import type {
  CombatJournal,
  DefenseCounts,
  ResearchLevels,
  ShipCounts,
} from './types.ts';

/** Nombre de rounds maximum (MECANIQUES §7.1). */
const MAX_ROUNDS = 6;
/** Plafond d'un enchaînement de tirs rapides, garde-fou anti-boucle. */
const MAX_CHAIN_SHOTS = 1_000;
/** Plafond global de tirs par combat, garde-fou anti-boucle. */
const MAX_TOTAL_SHOTS = 1_000_000;
/** Budget de tirs par camp : le plafond global est partage a parts egales. */
const MAX_SHOTS_PER_SIDE = MAX_TOTAL_SHOTS / 2;
/**
 * Nombre maximal d'événements conservés pour un journal de combat. Le combat
 * continue au-delà ; le journal marque alors `truncated` et ne prétend plus
 * être rejouable à l'identique.
 */
export const MAX_JOURNAL_EVENTS = 6_000;
/** Probabilité de reconstruction d'une défense détruite (Q17). */
const REBUILD_PERCENT = 70;
/** Échelle des tirages 32 bits : `nextU32 / 2^32` donne une probabilité. */
const U32_SCALE = 4_294_967_296;
/** Recherches qui modifient les statistiques de combat. */
const COMBAT_RESEARCH_IDS = [
  'weaponsTechnology',
  'shieldingTechnology',
  'armourTechnology',
] as const;

export interface CombatAttacker {
  ships: ShipCounts;
  research: ResearchLevels;
}

export interface CombatDefender {
  ships: ShipCounts;
  defenses: DefenseCounts;
  research: ResearchLevels;
}

export interface CombatResult {
  winner: 'attacker' | 'defender' | 'draw';
  rounds: number;
  attackerSurvivors: ShipCounts;
  defenderShipSurvivors: ShipCounts;
  /** APRÈS reconstruction 70 %. */
  defenderDefenseSurvivors: DefenseCounts;
  attackerShipsLost: ShipCounts;
  defenderShipsLost: ShipCounts;
  /** Détruites ET non reconstruites. */
  defenderDefensesLost: DefenseCounts;
  defensesRebuilt: DefenseCounts;
  /** Unités entières. */
  debris: { metal: number; crystal: number };
  /** Coût total des unités détruites, en unités. */
  lossValue: { attacker: number; defender: number };
  shots: number;
}

/** État d'un type d'unité (tous les exemplaires partagent les statistiques). */
interface CombatType {
  readonly id: UnitId;
  /** Renseigné pour un vaisseau, `null` pour une défense. */
  readonly shipId: ShipId | null;
  /** Renseigné pour une défense, `null` pour un vaisseau. */
  readonly defenseId: DefenseId | null;
  readonly cost: Cost;
  readonly rapidFire: Partial<Record<UnitId, number>>;
  readonly attack: number;
  readonly shieldMax: number;
  readonly hullMax: number;
  /** Effectif initial, pour les pertes. */
  readonly initial: number;
  /** Coque et bouclier courants de chaque exemplaire vivant. */
  readonly hull: Float64Array;
  readonly shield: Float64Array;
  /** Exemplaires vivants : les indices `[0, count)` sont valides. */
  count: number;
  /** Exemplaires vivants au début du round : ils tirent tous, même s'ils meurent. */
  roundCount: number;
}

interface CombatSide {
  readonly types: CombatType[];
  /** Poids de ciblage par type, aligné sur `types`. */
  readonly weights: number[];
}

interface ShotCounter {
  shots: number;
  attacker: number;
  defender: number;
}

/**
 * Résout un combat entre une flotte attaquante et une planète défendue.
 *
 * Les entrées ne sont jamais mutées ; seul `rng` avance, de façon déterministe.
 */
export function resolveCombat(
  cat: Catalog,
  attacker: CombatAttacker,
  defender: CombatDefender,
  rng: RngState,
  options?: { defenseReconstruction?: boolean; journal?: CombatJournal; trace?: CombatTrace },
): CombatResult {
  assertCounts(attacker.ships, cat.ships, 'vaisseau', 'attaquant');
  assertCounts(defender.ships, cat.ships, 'vaisseau', 'défenseur');
  assertCounts(defender.defenses, cat.defenses, 'défense', 'défenseur');
  assertResearch(cat, attacker.research, 'attaquant');
  assertResearch(cat, defender.research, 'défenseur');

  const atk = buildSide(cat, attacker.ships, null, attacker.research);
  const def = buildSide(cat, defender.ships, defender.defenses, defender.research);
  const atkRapidFire = buildRapidFire(atk.types, def.types);
  const defRapidFire = buildRapidFire(def.types, atk.types);
  const counter: ShotCounter = { shots: 0, attacker: 0, defender: 0 };
  const journal = options?.journal;
  const trace = options?.trace;
  if (journal !== undefined) {
    journal.version = 1;
    journal.events = [];
    journal.truncated = false;
    journal.totalShots = 0;
    journal.rounds = 0;
    journal.winner = 'draw';
    journal.attackerShipsBefore = copyShips(attacker.ships);
    journal.defenderShipsBefore = copyShips(defender.ships);
    journal.defenderDefensesBefore = copyDefenses(defender.defenses);
    journal.defensesRebuilt = zeroDefenses();
  }

  const atkStart = sideTotal(atk);
  const defStart = sideTotal(def);

  let winner: CombatResult['winner'] = 'draw';
  let rounds = 0;

  if (atkStart > 0 && defStart > 0) {
    for (let round = 1; round <= MAX_ROUNDS; round += 1) {
      for (const type of atk.types) {
        type.roundCount = type.count;
        type.shield.fill(type.shieldMax, 0, type.count);
      }
      for (const type of def.types) {
        type.roundCount = type.count;
        type.shield.fill(type.shieldMax, 0, type.count);
      }

      const traceRoundStartAtk = sideTotal(atk);
      const traceRoundStartDef = sideTotal(def);
      runPhase(rng, counter, atk, def, atkRapidFire, 'attacker', round, journal, trace);
      runPhase(rng, counter, def, atk, defRapidFire, 'defender', round, journal, trace);
      rounds = round;
      if (trace !== undefined) {
        trace.rounds.push({
          round,
          attackerAliveStart: traceRoundStartAtk,
          defenderAliveStart: traceRoundStartDef,
          attackerAliveEnd: sideTotal(atk),
          defenderAliveEnd: sideTotal(def),
        });
      }

      const atkAlive = sideTotal(atk);
      const defAlive = sideTotal(def);
      if (atkAlive === 0 || defAlive === 0) {
        winner = decideWinner(atkAlive, defAlive);
        break;
      }
      if (counter.attacker >= MAX_SHOTS_PER_SIDE && counter.defender >= MAX_SHOTS_PER_SIDE) {
        winner = decideWinner(atkAlive, defAlive);
        break;
      }
    }
  } else {
    winner = decideWinner(atkStart, defStart);
  }

  const attackerSurvivors = zeroShips();
  const attackerShipsLost = zeroShips();
  const defenderShipSurvivors = zeroShips();
  const defenderShipsLost = zeroShips();
  for (const type of atk.types) {
    if (type.shipId === null) continue;
    attackerSurvivors[type.shipId] = type.count;
    attackerShipsLost[type.shipId] = type.initial - type.count;
  }
  for (const type of def.types) {
    if (type.shipId === null) continue;
    defenderShipSurvivors[type.shipId] = type.count;
    defenderShipsLost[type.shipId] = type.initial - type.count;
  }

  const reconstruct = options?.defenseReconstruction !== false;
  const defenderDefenseSurvivors = zeroDefenses();
  const defenderDefensesLost = zeroDefenses();
  const defensesRebuilt = zeroDefenses();
  for (const type of def.types) {
    if (type.defenseId === null) continue;
    const destroyed = type.initial - type.count;
    let rebuilt = 0;
    if (reconstruct) {
      for (let i = 0; i < destroyed; i += 1) {
        if (nextU32(rng) / U32_SCALE < REBUILD_PERCENT / 100) rebuilt += 1;
      }
    }
    defenderDefenseSurvivors[type.defenseId] = type.count + rebuilt;
    defensesRebuilt[type.defenseId] = rebuilt;
    defenderDefensesLost[type.defenseId] = destroyed - rebuilt;
  }

  let debrisMetal = 0;
  let debrisCrystal = 0;
  let attackerLossValue = 0;
  let defenderLossValue = 0;

  for (const type of atk.types) {
    const lost = type.initial - type.count;
    if (lost <= 0) continue;
    attackerLossValue += unitValue(type.cost) * lost;
    debrisMetal += debrisOf(type.cost.metal) * lost;
    debrisCrystal += debrisOf(type.cost.crystal) * lost;
  }
  for (const type of def.types) {
    const lost = type.initial - type.count;
    if (lost <= 0) continue;
    defenderLossValue += unitValue(type.cost) * lost;
    if (type.shipId !== null) {
      debrisMetal += debrisOf(type.cost.metal) * lost;
      debrisCrystal += debrisOf(type.cost.crystal) * lost;
    }
  }

  if (journal !== undefined) {
    journal.totalShots = counter.shots;
    journal.rounds = rounds;
    journal.winner = winner;
    journal.defensesRebuilt = defensesRebuilt;
    if (counter.shots > journal.events.length) journal.truncated = true;
  }

  return {
    winner,
    rounds,
    attackerSurvivors,
    defenderShipSurvivors,
    defenderDefenseSurvivors,
    attackerShipsLost,
    defenderShipsLost,
    defenderDefensesLost,
    defensesRebuilt,
    debris: { metal: debrisMetal, crystal: debrisCrystal },
    lossValue: { attacker: attackerLossValue, defender: defenderLossValue },
    shots: counter.shots,
  };
}

/** Vainqueur selon les effectifs restants (0 / 0 = match nul). */
function decideWinner(attackerAlive: number, defenderAlive: number): CombatResult['winner'] {
  if (attackerAlive === 0 && defenderAlive === 0) return 'draw';
  if (defenderAlive === 0) return 'attacker';
  if (attackerAlive === 0) return 'defender';
  return 'draw';
}

function sideTotal(side: CombatSide): number {
  let total = 0;
  for (const type of side.types) total += type.count;
  return total;
}

/** Coût total d'une unité (métal + cristal + deutérium), en unités. */
function unitValue(cost: Cost): number {
  return cost.metal + cost.crystal + cost.deuterium;
}

/** Débris d'une unité : 30 % du coût, arrondi au plancher, en unités. */
export function debrisOf(cost: number): number {
  return Math.floor((cost * 3) / 10);
}

function zeroShips(): ShipCounts {
  const counts = {} as ShipCounts;
  for (const id of SHIP_IDS) counts[id] = 0;
  return counts;
}

function zeroDefenses(): DefenseCounts {
  const counts = {} as DefenseCounts;
  for (const id of DEFENSE_IDS) counts[id] = 0;
  return counts;
}

function assertCounts(
  record: Record<string, number>,
  known: Readonly<Record<string, unknown>>,
  kind: string,
  side: string,
): void {
  for (const [id, count] of Object.entries(record)) {
    if (!Object.hasOwn(known, id)) {
      throw new Error(`resolveCombat: ${kind} inconnu du catalogue « ${id} » (${side})`);
    }
    if (!Number.isInteger(count) || count < 0) {
      throw new Error(`resolveCombat: effectif invalide pour « ${id} » : ${String(count)} (${side})`);
    }
  }
}

function assertResearch(cat: Catalog, research: ResearchLevels, side: string): void {
  for (const [id, level] of Object.entries(research)) {
    if (!Object.hasOwn(cat.research, id)) {
      throw new Error(`resolveCombat: recherche inconnue du catalogue « ${id} » (${side})`);
    }
    if (!Number.isInteger(level) || level < 0) {
      throw new Error(`resolveCombat: niveau de recherche invalide pour « ${id} » (${side})`);
    }
  }
  for (const id of COMBAT_RESEARCH_IDS) {
    const level = research[id];
    if (!Number.isInteger(level) || level < 0) {
      throw new Error(`resolveCombat: recherche « ${id} » absente ou invalide (${side})`);
    }
  }
}

function buildSide(
  cat: Catalog,
  ships: ShipCounts,
  defenses: DefenseCounts | null,
  research: ResearchLevels,
): CombatSide {
  const weapons = 10 + research.weaponsTechnology;
  const shielding = 10 + research.shieldingTechnology;
  const armour = 10 + research.armourTechnology;

  const types: CombatType[] = [];
  for (const id of SHIP_IDS) {
    // Un enregistrement partiel équivaut à « aucun exemplaire de ce type ».
    const count = ships[id] ?? 0;
    if (count <= 0) continue;
    types.push(combatType(cat.ships[id], id, null, count, weapons, shielding, armour));
  }
  if (defenses !== null) {
    for (const id of DEFENSE_IDS) {
      const count = defenses[id] ?? 0;
      if (count <= 0) continue;
      types.push(combatType(cat.defenses[id], null, id, count, weapons, shielding, armour));
    }
  }
  return { types, weights: types.map((type) => type.initial) };
}

function combatType(
  def: {
    readonly id: UnitId;
    readonly cost: Cost;
    readonly structure: number;
    readonly shield: number;
    readonly attack: number;
    readonly rapidFire?: Partial<Record<UnitId, number>>;
  },
  shipId: ShipId | null,
  defenseId: DefenseId | null,
  count: number,
  weapons: number,
  shielding: number,
  armour: number,
): CombatType {
  const shieldMax = Math.round(def.shield * 100) * shielding;
  const hullMax = def.structure * armour * 10;
  return {
    id: def.id,
    shipId,
    defenseId,
    cost: def.cost,
    rapidFire: def.rapidFire ?? {},
    attack: Math.round(def.attack * 100) * weapons,
    shieldMax,
    hullMax,
    initial: count,
    hull: new Float64Array(count).fill(hullMax),
    shield: new Float64Array(count).fill(shieldMax),
    count,
    roundCount: count,
  };
}

/** Table des tirs rapides `[tireur][cible]`, 1 par défaut. */
function buildRapidFire(
  shooters: readonly CombatType[],
  targets: readonly CombatType[],
): number[][] {
  return shooters.map((shooter) => targets.map((target) => shooter.rapidFire[target.id] ?? 1));
}

/**
 * Un round de tirs pour un camp : chaque exemplaire vivant au début du round
 * tire une fois, plus les tirs rapides en chaîne. Les morts du round courant
 * restent comptés dans `roundCount` et tirent donc quand même.
 */
function runPhase(
  rng: RngState,
  counter: ShotCounter,
  shooters: CombatSide,
  targets: CombatSide,
  rapidFire: readonly (readonly number[])[],
  side: 'attacker' | 'defender',
  round: number,
  journal: CombatJournal | undefined,
  trace: CombatTrace | undefined,
): void {
  for (let typeIndex = 0; typeIndex < shooters.types.length; typeIndex += 1) {
    const shooter = shooters.types[typeIndex];
    if (shooter === undefined) continue;
    const volleys = shooter.roundCount;
    for (let volley = 0; volley < volleys; volley += 1) {
      let targetIndex = weightedIndex(rng, targets.weights);
      if (targetIndex < 0) return;
      let chain = 0;
      const tNorm = Math.min(1000, Math.round((volley / Math.max(1, volleys)) * 1000));
      for (;;) {
        const outcome = resolveShot(rng, shooter.attack, targets, targetIndex);
        counter.shots += 1;
        counter[side] += 1;
        if (trace !== undefined && trace.shots.length < 4000) {
          const targetType = targets.types[targetIndex];
          trace.shots.push({
            round,
            t: tNorm,
            side,
            fromUnit: shooter.id,
            toUnit: targetType?.id ?? shooter.id,
            fromSlot: volley,
            toSlot: outcome.slot,
            damage: shooter.attack,
            shieldAbsorbed: outcome.shieldAbsorbed,
            hullDamage: outcome.hullDamage,
            rapid: chain > 0,
            killed: outcome.killed,
          });
        }
        if (journal !== undefined && journal.events.length < MAX_JOURNAL_EVENTS) {
          const target = targets.types[targetIndex];
          if (target !== undefined) {
            journal.events.push({
              round,
              side,
              shooter: shooter.id,
              target: target.id,
              attack: shooter.attack,
              shieldAbsorbed: outcome.shieldAbsorbed,
              hullDamage: outcome.hullDamage,
              killed: outcome.killed,
              exploded: outcome.exploded,
              rapid: chain > 0,
            });
          }
        }
        chain += 1;
        if (counter[side] >= MAX_SHOTS_PER_SIDE) return;
        if (chain >= MAX_CHAIN_SHOTS) break;
        const rf = rapidFire[typeIndex]?.[targetIndex] ?? 1;
        if (rf <= 1) break;
        if (!(nextU32(rng) / U32_SCALE < 1 - 1 / rf)) break;
        targetIndex = weightedIndex(rng, targets.weights);
        if (targetIndex < 0) return;
      }
    }
  }
}

interface ShotOutcome {
  shieldAbsorbed: number;
  hullDamage: number;
  killed: boolean;
  exploded: boolean;
  /** Emplacement de l'exemplaire ciblé (pour le rejeu 3D). */
  slot: number;
}

/** Applique un tir sur un exemplaire tiré au hasard dans le type ciblé. */
function resolveShot(
  rng: RngState,
  attack: number,
  targets: CombatSide,
  typeIndex: number,
): ShotOutcome {
  const target = targets.types[typeIndex];
  if (target === undefined || target.count <= 0) {
    throw new Error('resolveCombat: cible absente du champ de bataille');
  }
  const unitIndex = Math.floor((nextU32(rng) / U32_SCALE) * target.count);
  const shield = target.shield[unitIndex] ?? 0;

  if (attack * 100 < target.shieldMax) {
    return { shieldAbsorbed: 0, hullDamage: 0, killed: false, exploded: false, slot: unitIndex };
  }

  let shieldAbsorbed = 0;
  let hullDamage = 0;
  if (attack < shield) {
    shieldAbsorbed = attack;
    target.shield[unitIndex] = shield - attack;
  } else {
    shieldAbsorbed = shield;
    const hullBefore = target.hull[unitIndex] ?? 0;
    const raw = attack - shield;
    hullDamage = Math.min(hullBefore, raw);
    const remaining = hullBefore - raw;
    target.shield[unitIndex] = 0;
    target.hull[unitIndex] = remaining;
    if (remaining <= 0) {
      removeUnit(targets, typeIndex, unitIndex);
      return { shieldAbsorbed, hullDamage, killed: true, exploded: false, slot: unitIndex };
    }
  }

  const hull = target.hull[unitIndex] ?? 0;
  if (shouldRollExplosion(hullDamage, hull, target.hullMax)) {
    const p = 1 - hull / target.hullMax;
    if (nextU32(rng) / U32_SCALE < p) {
      removeUnit(targets, typeIndex, unitIndex);
      return { shieldAbsorbed, hullDamage, killed: true, exploded: true, slot: unitIndex };
    }
  }
  return { shieldAbsorbed, hullDamage, killed: false, exploded: false, slot: unitIndex };
}

/**
 * Jet d'explosion uniquement si le tir a réellement entamé la coque : un tir
 * absorbé par le bouclier (ou un ricochet) ne peut pas faire exploser une unité
 * déjà entamée (BUG #1 du plan pré-playtest).
 */
export function shouldRollExplosion(hullDamage: number, hull: number, hullMax: number): boolean {
  return hullDamage > 0 && hull > 0 && hull * 10 < hullMax * 7;
}

/** Retire un exemplaire mort : échange avec le dernier vivant du type. */
function removeUnit(side: CombatSide, typeIndex: number, unitIndex: number): void {
  const type = side.types[typeIndex];
  if (type === undefined) throw new Error('resolveCombat: type hors bornes');
  const last = type.count - 1;
  if (unitIndex !== last) {
    type.hull[unitIndex] = type.hull[last] ?? 0;
    type.shield[unitIndex] = type.shield[last] ?? 0;
  }
  type.count = last;
  side.weights[typeIndex] = last;
}

function copyShips(source: ShipCounts): ShipCounts {
  const copy = zeroShips();
  for (const id of SHIP_IDS) copy[id] = source[id] ?? 0;
  return copy;
}

function copyDefenses(source: DefenseCounts): DefenseCounts {
  const copy = zeroDefenses();
  for (const id of DEFENSE_IDS) copy[id] = source[id] ?? 0;
  return copy;
}

/**
 * Rejoue un journal sans le RNG ni les statistiques d'origine : seuls les
 * événements de tir comptent. Les survivants valent l'effectif initial moins
 * les destructions enregistrées. Un journal tronqué est refusé.
 */
export function replayCombatJournal(cat: Catalog, journal: CombatJournal): {
  attackerSurvivors: ShipCounts;
  defenderShipSurvivors: ShipCounts;
  defenderDefenseSurvivors: DefenseCounts;
  attackerShipsLost: ShipCounts;
  defenderShipsLost: ShipCounts;
  defenderDefensesLost: DefenseCounts;
  debris: { metal: number; crystal: number };
  winner: CombatJournal['winner'];
  rounds: number;
} {
  if (journal.truncated) throw new Error('replayCombatJournal: journal tronqué, rejeu impossible');
  const attackerShipsLost = zeroShips();
  const defenderShipsLost = zeroShips();
  const defenderDefensesLost = zeroDefenses();
  const isShip = (id: UnitId): id is ShipId => (SHIP_IDS as readonly string[]).includes(id);
  const isDefense = (id: UnitId): id is DefenseId => (DEFENSE_IDS as readonly string[]).includes(id);
  for (const event of journal.events) {
    if (!event.killed) continue;
    if (event.side === 'defender') {
      if (isShip(event.target)) attackerShipsLost[event.target] += 1;
    } else if (isShip(event.target)) {
      defenderShipsLost[event.target] += 1;
    } else if (isDefense(event.target)) {
      defenderDefensesLost[event.target] += 1;
    }
  }
  const attackerSurvivors = zeroShips();
  const defenderShipSurvivors = zeroShips();
  const defenderDefenseSurvivors = zeroDefenses();
  for (const id of SHIP_IDS) {
    attackerSurvivors[id] = journal.attackerShipsBefore[id] - attackerShipsLost[id];
    defenderShipSurvivors[id] = journal.defenderShipsBefore[id] - defenderShipsLost[id];
  }
  for (const id of DEFENSE_IDS) {
    defenderDefenseSurvivors[id] =
      journal.defenderDefensesBefore[id] -
      defenderDefensesLost[id] +
      journal.defensesRebuilt[id];
  }
  let debrisMetal = 0;
  let debrisCrystal = 0;
  for (const id of SHIP_IDS) {
    const cost = cat.ships[id].cost;
    debrisMetal += debrisOf(cost.metal) * attackerShipsLost[id];
    debrisCrystal += debrisOf(cost.crystal) * attackerShipsLost[id];
    debrisMetal += debrisOf(cost.metal) * defenderShipsLost[id];
    debrisCrystal += debrisOf(cost.crystal) * defenderShipsLost[id];
  }
  return {
    attackerSurvivors,
    defenderShipSurvivors,
    defenderDefenseSurvivors,
    attackerShipsLost,
    defenderShipsLost,
    defenderDefensesLost,
    debris: { metal: debrisMetal, crystal: debrisCrystal },
    winner: journal.winner,
    rounds: journal.rounds,
  };
}

/** Empreinte stable du résultat, pour comparer un combat et son rejeu. */
export function combatOutcomeHash(input: {
  winner: string;
  rounds: number;
  attackerSurvivors: ShipCounts;
  defenderShipSurvivors: ShipCounts;
  defenderDefenseSurvivors: DefenseCounts;
  debris: { metal: number; crystal: number };
}): string {
  return hashString(
    canonical({
      winner: input.winner,
      rounds: input.rounds,
      attackerSurvivors: input.attackerSurvivors,
      defenderShipSurvivors: input.defenderShipSurvivors,
      defenderDefenseSurvivors: input.defenderDefenseSurvivors,
      debris: input.debris,
    }),
  );
}

/** Journal vide prêt à être rempli par `resolveCombat`. */
export function createCombatJournal(): CombatJournal {
  return {
    version: 1,
    events: [],
    truncated: false,
    totalShots: 0,
    rounds: 0,
    winner: 'draw',
    attackerShipsBefore: zeroShips(),
    defenderShipsBefore: zeroShips(),
    defenderDefensesBefore: zeroDefenses(),
    defensesRebuilt: zeroDefenses(),
  };
}
