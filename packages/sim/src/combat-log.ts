/**
 * B6 — Journal de combat détaillé, borné et 100 % déterministe.
 * Conçu pour packages/sim (aucun DOM, aucun flottant aléatoire, sérialisable JSON).
 *
 * Invariants :
 * - Même graine + mêmes flottes = même CombatReplayLog au bit près.
 * - Budget mémoire borné : MAX_REPLAY_EVENTS événements max ; au-delà de
 *   AGGREGATE_THRESHOLD unités par camp, regroupement automatique en escadrons.
 */

export type CombatSide = 'attacker' | 'defender';

export type ShipVisualClass =
  | 'fighter'
  | 'cruiser'
  | 'battleship'
  | 'bomber'
  | 'cargo'
  | 'deathstar'
  | 'defense';

export interface CombatUnitGroup {
  /** Identifiant stable de groupe : ex. "atk:lightFighter" */
  readonly groupId: string;
  readonly side: CombatSide;
  /** Identifiant catalogue (@ogame/data) : ex. "lightFighter", "cruiser", "deathstar" */
  readonly unitId: string;
  readonly visualClass: ShipVisualClass;
  readonly initialCount: number;
  /** Taille d'un escadron visuel (1, 10 ou 50 unités réelles par instance 3D) */
  readonly squadronScale: number;
  /** Puissance unitaire indicative (attaque + 0.6*bouclier + 0.4*coque) */
  readonly unitPower: number;
}

export type CombatReplayEvent =
  | {
      readonly t: number; // Temps normalisé dans le round [0..1000] (entier)
      readonly round: number;
      readonly type: 'shot';
      readonly fromGroup: string;
      readonly toGroup: string;
      readonly fromSlot: number;
      readonly toSlot: number;
      readonly damage: number;
      readonly shieldAbsorbed: number;
      readonly hullDamage: number;
      readonly rapidFire: boolean;
    }
  | {
      readonly t: number;
      readonly round: number;
      readonly type: 'explode';
      readonly groupId: string;
      readonly slot: number;
      readonly countLost: number;
    }
  | {
      readonly t: number;
      readonly round: number;
      readonly type: 'roundEnd';
      readonly attackerAlive: number;
      readonly defenderAlive: number;
      readonly attackerPower: number;
      readonly defenderPower: number;
    };

export interface CombatRoundSummary {
  readonly round: number;
  readonly attackerPowerStart: number;
  readonly defenderPowerStart: number;
  readonly attackerPowerEnd: number;
  readonly defenderPowerEnd: number;
  readonly attackerLost: Record<string, number>;
  readonly defenderLost: Record<string, number>;
  readonly shotsFired: number;
  readonly rapidFires: number;
}

export interface CombatReplayLog {
  readonly schemaVersion: 1;
  readonly combatId: string;
  readonly seed: number;
  readonly occurredAtMs: number;
  readonly location: {
    readonly galaxy: number;
    readonly system: number;
    readonly position: number;
    readonly planetName: string;
    readonly planetArchetype: 'terrestrial' | 'ocean' | 'desert' | 'ice' | 'gas';
  };
  readonly attackerName: string;
  readonly defenderName: string;
  readonly winner: 'attacker' | 'defender' | 'draw';
  readonly groups: readonly CombatUnitGroup[];
  readonly rounds: readonly CombatRoundSummary[];
  readonly events: readonly CombatReplayEvent[];
  /** true si le combat dépassait le budget et a été échantillonné par escadron */
  readonly sampled: boolean;
  readonly loot: { readonly metal: number; readonly crystal: number; readonly deuterium: number };
  readonly debris: { readonly metal: number; readonly crystal: number };
  readonly moonCreated: boolean;
}

export interface CombatLogBudget {
  readonly maxEvents: number;
  readonly maxEventsPerRound: number;
  readonly aggregateThreshold: number;
}

export const DEFAULT_COMBAT_LOG_BUDGET: CombatLogBudget = {
  maxEvents: 2_400,
  maxEventsPerRound: 400,
  aggregateThreshold: 2_000,
};

const UNIT_VISUAL_MAP: Record<string, ShipVisualClass> = {
  lightFighter: 'fighter',
  heavyFighter: 'fighter',
  espionageProbe: 'fighter',
  solarSatellite: 'fighter',
  cruiser: 'cruiser',
  battlecruiser: 'cruiser',
  pathfinder: 'cruiser',
  battleship: 'battleship',
  destroyer: 'battleship',
  reaper: 'battleship',
  bomber: 'bomber',
  smallCargo: 'cargo',
  largeCargo: 'cargo',
  colonyShip: 'cargo',
  recycler: 'cargo',
  crawler: 'cargo',
  miningDrone: 'cargo',
  combatDrone: 'fighter',
  deathstar: 'deathstar',
  rocketLauncher: 'defense',
  lightLaser: 'defense',
  heavyLaser: 'defense',
  ionCannon: 'defense',
  gaussCannon: 'defense',
  plasmaTurret: 'defense',
  smallShieldDome: 'defense',
  largeShieldDome: 'defense',
  orbitalSentinel: 'defense',
};

export function resolveShipVisualClass(unitId: string): ShipVisualClass {
  return UNIT_VISUAL_MAP[unitId] ?? 'cruiser';
}

export function computeSquadronScale(totalUnitsOnSide: number, budget = DEFAULT_COMBAT_LOG_BUDGET): number {
  if (totalUnitsOnSide > budget.aggregateThreshold * 2) return 50;
  if (totalUnitsOnSide > 200) return 10;
  return 1;
}

/**
 * Constructeur incrémental branché dans le moteur de combat (`packages/sim/src/combat.ts`).
 * Échantillonne de manière déterministe les tirs si le volume dépasse le budget mémoire,
 * sans jamais perdre les explosions clés ni les bilans de round.
 */
export class CombatLogBuilder {
  private readonly events: CombatReplayEvent[] = [];
  private readonly rounds: CombatRoundSummary[] = [];
  private readonly groups: CombatUnitGroup[];
  private readonly budget: CombatLogBudget;
  private roundEventCount = 0;
  private currentRound = 1;
  private shotCounter = 0;
  private sampled = false;
  private readonly meta: Omit<
    CombatReplayLog,
    'schemaVersion' | 'groups' | 'rounds' | 'events' | 'sampled'
  >;

  constructor(
    meta: Omit<CombatReplayLog, 'schemaVersion' | 'groups' | 'rounds' | 'events' | 'sampled'>,
    groups: CombatUnitGroup[],
    budget: CombatLogBudget = DEFAULT_COMBAT_LOG_BUDGET,
  ) {
    this.meta = meta;
    this.groups = groups;
    this.budget = budget;
  }

  public startRound(round: number): void {
    this.currentRound = round;
    this.roundEventCount = 0;
  }

  /**
   * Enregistre un tir. Utilise un stride déterministe si la bataille est massive
   * afin que les 6 rounds restent tous visuellement fournis sans dépasser maxEvents.
   */
  public recordShot(
    tNorm: number,
    fromGroup: string,
    toGroup: string,
    fromSlot: number,
    toSlot: number,
    damage: number,
    shieldAbsorbed: number,
    hullDamage: number,
    rapidFire: boolean,
    estimatedRoundShots: number,
  ): void {
    this.shotCounter += 1;
    const stride = Math.max(1, Math.ceil(estimatedRoundShots / Math.max(1, this.budget.maxEventsPerRound - 40)));
    if (stride > 1) {
      this.sampled = true;
      if (this.shotCounter % stride !== 0 && !rapidFire) {
        return;
      }
    }
    if (this.roundEventCount >= this.budget.maxEventsPerRound || this.events.length >= this.budget.maxEvents - 12) {
      this.sampled = true;
      return;
    }

    this.events.push({
      t: Math.max(0, Math.min(1000, Math.floor(tNorm))),
      round: this.currentRound,
      type: 'shot',
      fromGroup,
      toGroup,
      fromSlot,
      toSlot,
      damage,
      shieldAbsorbed,
      hullDamage,
      rapidFire,
    });
    this.roundEventCount += 1;
  }

  public recordExplosion(tNorm: number, groupId: string, slot: number, countLost: number): void {
    if (this.events.length >= this.budget.maxEvents - 6) {
      this.sampled = true;
      return;
    }
    this.events.push({
      t: Math.max(0, Math.min(1000, Math.floor(tNorm))),
      round: this.currentRound,
      type: 'explode',
      groupId,
      slot,
      countLost,
    });
    this.roundEventCount += 1;
  }

  public finishRound(summary: CombatRoundSummary, attackerAlive: number, defenderAlive: number): void {
    this.rounds.push(summary);
    this.events.push({
      t: 1000,
      round: summary.round,
      type: 'roundEnd',
      attackerAlive,
      defenderAlive,
      attackerPower: summary.attackerPowerEnd,
      defenderPower: summary.defenderPowerEnd,
    });
  }

  public build(): CombatReplayLog {
    return {
      schemaVersion: 1,
      ...this.meta,
      groups: this.groups,
      rounds: this.rounds,
      events: this.events,
      sampled: this.sampled,
    };
  }
}

export interface PowerPoint {
  readonly round: number;
  readonly attackerRatio: number; // [0..1]
  readonly defenderRatio: number; // [0..1]
  readonly attackerPower: number;
  readonly defenderPower: number;
}

export function computePowerCurve(log: CombatReplayLog): PowerPoint[] {
  const points: PowerPoint[] = [];
  if (log.rounds.length === 0) return points;

  const r0 = log.rounds[0];
  if (r0) {
    const tot0 = Math.max(1, r0.attackerPowerStart + r0.defenderPowerStart);
    points.push({
      round: 0,
      attackerRatio: r0.attackerPowerStart / tot0,
      defenderRatio: r0.defenderPowerStart / tot0,
      attackerPower: r0.attackerPowerStart,
      defenderPower: r0.defenderPowerStart,
    });
  }

  for (const r of log.rounds) {
    const tot = Math.max(1, r.attackerPowerEnd + r.defenderPowerEnd);
    points.push({
      round: r.round,
      attackerRatio: r.attackerPowerEnd / tot,
      defenderRatio: r.defenderPowerEnd / tot,
      attackerPower: r.attackerPowerEnd,
      defenderPower: r.defenderPowerEnd,
    });
  }
  return points;
}
