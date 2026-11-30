import type { Catalog, UnitId } from '@ogame/data';
import { isDefenseId, isShipId } from '@ogame/data';
import type {
  CombatEvent,
  CombatJournal,
  CombatRecord,
  DefenseCounts,
  ResearchLevels,
  ShipCounts,
} from '@ogame/sim';

/**
 * Rejeu de présentation d'un `CombatJournal`.
 *
 * Ce module est **pur** : il ne lit que le journal, le rapport et le catalogue,
 * ne touche jamais à la simulation et ne produit aucune commande. Il ne
 * fabrique aucun événement : un journal tronqué s'arrête à son dernier
 * événement et les totaux finaux affichés viennent alors du rapport.
 *
 * Les effectifs vivants et les pertes suivent exactement les événements
 * `killed`. Les coques et boucliers sont reconstruits à partir des dégâts
 * journalisés et des statistiques du catalogue (mêmes formules que le moteur,
 * mais en lecture seule) ; l'assignation à un exemplaire précis est une
 * convention d'affichage déterministe, pas une règle de jeu.
 */

export type CombatSide = 'attacker' | 'defender';

export type UnitKind = 'civil' | 'combat' | 'defense';

export interface UnitMeta {
  id: UnitId;
  name: string;
  role: string;
  kind: UnitKind;
  isDefense: boolean;
  hullMax: number;
  shieldMax: number;
}

export interface TypeSummary {
  side: CombatSide;
  id: UnitId;
  name: string;
  role: string;
  kind: UnitKind;
  isDefense: boolean;
  initial: number;
  alive: number;
  lost: number;
  /** Coque restante agrégée du type (milli-unités). */
  hull: number;
  /** Coque maximale agrégée du type (milli-unités). */
  hullMax: number;
  /** Bouclier restant agrégé du type (milli-unités). */
  shield: number;
  /** Bouclier maximal agrégé du type (milli-unités). */
  shieldMax: number;
  shotsFired: number;
  hitsTaken: number;
  lastTarget: UnitId | null;
  /** Coque de l'exemplaire sélectionné, s'il est vivant. */
  unitHull: number | null;
  /** Bouclier estimé de l'exemplaire sélectionné, s'il est vivant. */
  unitShield: number | null;
}

export interface SideSummary {
  side: CombatSide;
  initial: number;
  alive: number;
  lost: number;
  hull: number;
  shield: number;
  force: number;
  forceMax: number;
  ratio: number;
  types: TypeSummary[];
}

export interface CombatFrame {
  /** Nombre d'événements appliqués (0 = état initial). */
  eventIndex: number;
  /** Round courant ; 0 avant le premier événement. */
  round: number;
  /** Dernier événement appliqué, `null` à l'état initial. */
  event: CombatEvent | null;
  attacker: SideSummary;
  defender: SideSummary;
}

export interface ReelRound {
  /** Numéro de round (1 à 6). */
  round: number;
  /** Index du premier événement du round dans `journal.events`. */
  startIndex: number;
  /** Index après le dernier événement du round. */
  endIndex: number;
  events: readonly CombatEvent[];
}

export interface CombatSelection {
  side: CombatSide;
  id: UnitId;
  unitIndex: number;
}

export interface ReportTotals {
  attackerShipLosses: number;
  defenderShipLosses: number;
  defenderDefenseLosses: number;
  attackerSurvivors: number;
  defenderSurvivors: number;
  defenderDefenseDestroyed: number;
}

interface RuntimeType {
  meta: UnitMeta;
  initial: number;
  alive: number;
  lost: number;
  hulls: Float64Array;
  shields: Float64Array;
  hullMax: number;
  shieldMax: number;
  hull: number;
  shield: number;
  shotsFired: number;
  hitsTaken: number;
  lastTarget: UnitId | null;
}

interface RuntimeSide {
  side: CombatSide;
  types: RuntimeType[];
  byId: Map<UnitId, RuntimeType>;
  initial: number;
  alive: number;
  lost: number;
  hull: number;
  shield: number;
  forceMax: number;
}

export interface CombatReel {
  readonly journal: CombatJournal;
  readonly record: CombatRecord;
  readonly rounds: readonly ReelRound[];
  /** Nombre d'événements réellement présents dans le journal. */
  readonly eventCount: number;
  readonly truncated: boolean;
  readonly totalShots: number;
  readonly winner: CombatJournal['winner'];
  readonly report: ReportTotals;
  readonly rebuiltDefenses: DefenseCounts;
  /** Index courant dans `journal.events` (0 = avant le premier tir). */
  readonly eventIndex: number;
  /** Applique les événements jusqu'à `index` (marche avant ou arrière). */
  seek(index: number): CombatEvent[];
  /** Avance d'un cran ; renvoie l'événement appliqué ou `null`. */
  stepForward(): CombatEvent | null;
  /** Recule d'un cran ; renvoie `true` si l'index a changé. */
  stepBackward(): boolean;
  /** Round courant, 0 avant le premier événement. */
  round(): number;
  /** État de présentation à l'index courant. */
  frame(selection?: CombatSelection | null): CombatFrame;
  /** État de présentation à un index donné, sans changer l'index courant. */
  frameAt(index: number, selection?: CombatSelection | null): CombatFrame;
  /** Vrai si l'unité sélectionnée existe encore. */
  hasUnit(selection: CombatSelection): boolean;
}

const ZERO_RESEARCH: ResearchLevels = {} as ResearchLevels;

function shieldMaxOf(
  stats: { shield: number },
  research: ResearchLevels,
): number {
  const shielding = 10 + (research.shieldingTechnology ?? 0);
  return Math.round(stats.shield * 100) * shielding;
}

function hullMaxOf(
  stats: { structure: number },
  research: ResearchLevels,
): number {
  const armour = 10 + (research.armourTechnology ?? 0);
  return stats.structure * armour * 10;
}

function metaFor(cat: Catalog, id: UnitId, research: ResearchLevels): UnitMeta | null {
  if (isShipId(id)) {
    const def = cat.ships[id];
    if (def === undefined) return null;
    return {
      id,
      name: def.name,
      role: def.role,
      kind: def.kind,
      isDefense: false,
      hullMax: hullMaxOf(def, research),
      shieldMax: shieldMaxOf(def, research),
    };
  }
  if (isDefenseId(id)) {
    const def = cat.defenses[id];
    if (def === undefined) return null;
    return {
      id,
      name: def.name,
      role: def.role,
      kind: 'defense',
      isDefense: true,
      hullMax: hullMaxOf(def, research),
      shieldMax: shieldMaxOf(def, research),
    };
  }
  return null;
}

function buildTypes(
  cat: Catalog,
  ships: ShipCounts,
  defenses: DefenseCounts | null,
  research: ResearchLevels,
): RuntimeType[] {
  const types: RuntimeType[] = [];
  for (const [rawId, count] of Object.entries(ships) as [UnitId, number][]) {
    if (count <= 0) continue;
    const meta = metaFor(cat, rawId, research);
    if (meta === null || meta.isDefense) continue;
    types.push(createRuntime(meta, count));
  }
  if (defenses !== null) {
    for (const [rawId, count] of Object.entries(defenses) as [UnitId, number][]) {
      if (count <= 0) continue;
      const meta = metaFor(cat, rawId, research);
      if (meta === null || !meta.isDefense) continue;
      types.push(createRuntime(meta, count));
    }
  }
  return types;
}

function createRuntime(meta: UnitMeta, count: number): RuntimeType {
  const hulls = new Float64Array(count).fill(meta.hullMax);
  const shields = new Float64Array(count).fill(meta.shieldMax);
  return {
    meta,
    initial: count,
    alive: count,
    lost: 0,
    hulls,
    shields,
    hullMax: meta.hullMax,
    shieldMax: meta.shieldMax,
    hull: meta.hullMax * count,
    shield: meta.shieldMax * count,
    shotsFired: 0,
    hitsTaken: 0,
    lastTarget: null,
  };
}

function buildSide(
  cat: Catalog,
  side: CombatSide,
  ships: ShipCounts,
  defenses: DefenseCounts | null,
  research: ResearchLevels,
): RuntimeSide {
  const types = buildTypes(cat, ships, defenses, research);
  const byId = new Map<UnitId, RuntimeType>();
  let initial = 0;
  let hull = 0;
  let shield = 0;
  for (const type of types) {
    byId.set(type.meta.id, type);
    initial += type.initial;
    hull += type.hull;
    shield += type.shield;
  }
  return {
    side,
    types,
    byId,
    initial,
    alive: initial,
    lost: 0,
    hull,
    shield,
    forceMax: hull + shield,
  };
}

function sumCounts(counts: Record<string, number> | undefined): number {
  if (counts === undefined) return 0;
  let total = 0;
  for (const value of Object.values(counts)) total += value;
  return total;
}

function indexOfMinHull(type: RuntimeType): number {
  let best = 0;
  for (let index = 1; index < type.alive; index += 1) {
    if ((type.hulls[index] ?? 0) < (type.hulls[best] ?? 0)) best = index;
  }
  return best;
}

function indexOfMaxHull(type: RuntimeType): number {
  let best = 0;
  for (let index = 1; index < type.alive; index += 1) {
    if ((type.hulls[index] ?? 0) > (type.hulls[best] ?? 0)) best = index;
  }
  return best;
}

function removeUnit(type: RuntimeType, index: number): void {
  const last = type.alive - 1;
  const removedHull = type.hulls[index] ?? 0;
  const removedShield = type.shields[index] ?? 0;
  if (index !== last) {
    type.hulls[index] = type.hulls[last] ?? 0;
    type.shields[index] = type.shields[last] ?? 0;
  }
  type.hulls[last] = 0;
  type.shields[last] = 0;
  type.hull = Math.max(0, type.hull - removedHull);
  type.shield = Math.max(0, type.shield - removedShield);
  type.alive = last;
  type.lost += 1;
}

/** Répartit un montant de bouclier absorbé sur les exemplaires vivants. */
function absorbShield(type: RuntimeType, amount: number, start: number): number {
  if (amount <= 0 || type.alive === 0) return 0;
  let remaining = amount;
  for (let offset = 0; offset < type.alive && remaining > 0; offset += 1) {
    const index = (start + offset) % type.alive;
    const shield = type.shields[index] ?? 0;
    if (shield <= 0) continue;
    const take = Math.min(shield, remaining);
    type.shields[index] = shield - take;
    type.shield -= take;
    remaining -= take;
  }
  return amount - remaining;
}

/** Répartit les dégâts de coque sur les exemplaires vivants. */
function damageHull(type: RuntimeType, amount: number, start: number): number {
  if (amount <= 0 || type.alive === 0) return 0;
  let remaining = amount;
  for (let offset = 0; offset < type.alive && remaining > 0; offset += 1) {
    const index = (start + offset) % type.alive;
    const hull = type.hulls[index] ?? 0;
    if (hull <= 0) continue;
    const take = Math.min(hull, remaining);
    type.hulls[index] = hull - take;
    type.hull = Math.max(0, type.hull - take);
    remaining -= take;
  }
  return amount - remaining;
}

function sideSummary(
  side: RuntimeSide,
  selection: CombatSelection | null | undefined,
): SideSummary {
  const types: TypeSummary[] = side.types.map((type) => {
    const selected =
      selection !== null && selection !== undefined &&
      selection.side === side.side && selection.id === type.meta.id &&
      selection.unitIndex >= 0 && selection.unitIndex < type.alive
        ? selection.unitIndex
        : null;
    return {
      side: side.side,
      id: type.meta.id,
      name: type.meta.name,
      role: type.meta.role,
      kind: type.meta.kind,
      isDefense: type.meta.isDefense,
      initial: type.initial,
      alive: type.alive,
      lost: type.lost,
      hull: type.hull,
      hullMax: type.hullMax * type.alive,
      shield: type.shield,
      shieldMax: type.shieldMax * type.alive,
      shotsFired: type.shotsFired,
      hitsTaken: type.hitsTaken,
      lastTarget: type.lastTarget,
      unitHull: selected === null ? null : type.hulls[selected] ?? 0,
      unitShield:
        selected === null
          ? null
          : type.alive === 0
            ? 0
            : type.shield / type.alive,
    };
  });
  const force = side.hull + side.shield;
  return {
    side: side.side,
    initial: side.initial,
    alive: side.alive,
    lost: side.lost,
    hull: side.hull,
    shield: side.shield,
    force,
    forceMax: side.forceMax,
    ratio: side.forceMax === 0 ? 0 : force / side.forceMax,
    types,
  };
}

export function buildCombatReel(
  cat: Catalog,
  journal: CombatJournal,
  record: CombatRecord,
): CombatReel {
  const attacker = buildSide(
    cat,
    'attacker',
    journal.attackerShipsBefore,
    null,
    record.attackerResearch ?? ZERO_RESEARCH,
  );
  const defender = buildSide(
    cat,
    'defender',
    journal.defenderShipsBefore,
    journal.defenderDefensesBefore,
    record.defenderResearch ?? ZERO_RESEARCH,
  );
  const sides: Record<CombatSide, RuntimeSide> = { attacker, defender };

  const events = journal.events;
  const rounds: ReelRound[] = [];
  for (let index = 0; index < events.length; index += 1) {
    const event = events[index];
    if (event === undefined) continue;
    const previous = rounds[rounds.length - 1];
    if (previous !== undefined && previous.round === event.round) {
      previous.endIndex = index + 1;
      (previous.events as CombatEvent[]).push(event);
    } else {
      rounds.push({
        round: event.round,
        startIndex: index,
        endIndex: index + 1,
        events: [event],
      });
    }
  }

  let eventIndex = 0;
  let currentRound = 0;
  let lastEvent: CombatEvent | null = null;

  function startRound(round: number): void {
    currentRound = round;
    for (const side of [attacker, defender]) {
      for (const type of side.types) {
        type.shields.fill(type.shieldMax, 0, type.alive);
        type.shield = type.shieldMax * type.alive;
      }
      side.shield = side.types.reduce((total, type) => total + type.shield, 0);
    }
  }

  function applyEvent(event: CombatEvent): void {
    if (event.round > currentRound) startRound(event.round);
    const shooterSide = sides[event.side];
    const targetSide = event.side === 'attacker' ? defender : attacker;
    const shooter = shooterSide.byId.get(event.shooter);
    const target = targetSide.byId.get(event.target);
    if (shooter === undefined || target === undefined || target.alive === 0) return;

    shooter.shotsFired += 1;
    shooter.lastTarget = target.meta.id;
    target.hitsTaken += 1;

    if (event.killed) {
      // Le moteur ne tue qu'une cible dont le bouclier a été vidé par le tir.
      // On choisit donc un exemplaire dont le bouclier tient dans l'absorption
      // journalisée, puis on le draine en premier : le bouclier agrégé reste
      // exactement égal au journal.
      let killIndex = -1;
      let bestHull = Number.POSITIVE_INFINITY;
      for (let index = 0; index < target.alive; index += 1) {
        const shield = target.shields[index] ?? 0;
        const hull = target.hulls[index] ?? 0;
        if (shield <= event.shieldAbsorbed && hull < bestHull) {
          bestHull = hull;
          killIndex = index;
        }
      }
      if (killIndex < 0) killIndex = indexOfMinHull(target);
      const shieldBefore = target.shields[killIndex] ?? 0;
      absorbShield(target, shieldBefore, killIndex);
      const rest = Math.max(0, event.shieldAbsorbed - shieldBefore);
      if (rest > 0) absorbShield(target, rest, (killIndex + 1) % Math.max(1, target.alive));
      // La coque encaissée est journalisée ; l'explosion emporte le reste.
      damageHull(target, event.hullDamage, killIndex);
      removeUnit(target, killIndex);
    } else {
      const index = indexOfMaxHull(target);
      absorbShield(target, event.shieldAbsorbed, index);
      if (event.hullDamage > 0) damageHull(target, event.hullDamage, index);
    }

    targetSide.hull = targetSide.types.reduce((total, type) => total + type.hull, 0);
    targetSide.alive = targetSide.types.reduce((total, type) => total + type.alive, 0);
    targetSide.lost = targetSide.types.reduce((total, type) => total + type.lost, 0);
    shooterSide.alive = shooterSide.types.reduce((total, type) => total + type.alive, 0);
    shooterSide.lost = shooterSide.types.reduce((total, type) => total + type.lost, 0);
  }

  function seek(index: number): CombatEvent[] {
    const target = Math.max(0, Math.min(events.length, Math.trunc(index)));
    const applied: CombatEvent[] = [];
    if (target < eventIndex) {
      reset();
    }
    while (eventIndex < target) {
      const event = events[eventIndex];
      eventIndex += 1;
      if (event === undefined) continue;
      lastEvent = event;
      applyEvent(event);
      applied.push(event);
    }
    return applied;
  }

  function reset(): void {
    for (const side of [attacker, defender]) {
      for (const type of side.types) {
        type.alive = type.initial;
        type.lost = 0;
        type.hulls.fill(type.hullMax, 0, type.initial);
        type.shields.fill(type.shieldMax, 0, type.initial);
        type.hull = type.hullMax * type.initial;
        type.shield = type.shieldMax * type.initial;
        type.shotsFired = 0;
        type.hitsTaken = 0;
        type.lastTarget = null;
      }
      side.alive = side.initial;
      side.lost = 0;
      side.hull = side.types.reduce((total, type) => total + type.hull, 0);
      side.shield = side.types.reduce((total, type) => total + type.shield, 0);
    }
    eventIndex = 0;
    currentRound = 0;
    lastEvent = null;
  }

  function frameAt(index: number, selection?: CombatSelection | null): CombatFrame {
    const saved = eventIndex;
    seek(index);
    const result = frame(selection);
    seek(saved);
    return result;
  }

  function frame(selection?: CombatSelection | null): CombatFrame {
    return {
      eventIndex,
      round: currentRound,
      event: lastEvent,
      attacker: sideSummary(attacker, selection),
      defender: sideSummary(defender, selection),
    };
  }

  const report: ReportTotals = {
    attackerShipLosses: sumCounts(record.attackerShipLosses),
    defenderShipLosses: sumCounts(record.defenderShipLosses),
    defenderDefenseLosses: sumCounts(record.defenderDefenseLosses),
    attackerSurvivors: sumCounts(record.attackerShipsBefore) - sumCounts(record.attackerShipLosses),
    defenderSurvivors:
      sumCounts(record.defenderShipsBefore) +
      sumCounts(record.defenderDefensesBefore) -
      sumCounts(record.defenderShipLosses) -
      sumCounts(record.defenderDefenseLosses),
    defenderDefenseDestroyed:
      sumCounts(record.defenderDefenseLosses) + sumCounts(journal.defensesRebuilt),
  };

  return {
    journal,
    record,
    rounds,
    eventCount: events.length,
    truncated: journal.truncated,
    totalShots: journal.totalShots,
    winner: journal.winner,
    report,
    rebuiltDefenses: journal.defensesRebuilt,
    get eventIndex() {
      return eventIndex;
    },
    seek,
    stepForward() {
      if (eventIndex >= events.length) return null;
      const applied = seek(eventIndex + 1);
      return applied[0] ?? null;
    },
    stepBackward() {
      if (eventIndex <= 0) return false;
      seek(eventIndex - 1);
      return true;
    },
    round() {
      return currentRound;
    },
    frame,
    frameAt,
    hasUnit(selection) {
      const side = sides[selection.side];
      const type = side.byId.get(selection.id);
      return type !== undefined && selection.unitIndex >= 0 && selection.unitIndex < type.alive;
    },
  };
}
