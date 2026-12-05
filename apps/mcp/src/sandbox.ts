import { catalog, type Catalog } from '@ogame/data';
import {
  DAY_MS,
  DEFAULT_CONFIG,
  Simulation,
  createWorld,
  fleetInvariantViolations,
  peekEvent,
  planetCapacity,
  type World,
} from '@ogame/sim';
import { buildSummary, type GameSummary } from './summary.ts';

export interface SandboxOptions {
  seed?: number;
  empireCount?: number;
  /** -1 ou null = aucun empire joueur. */
  humanEmpireId?: number | null;
  startDays?: number;
}

export const MAX_ADVANCE_MS = 168 * 3_600_000;
export const MAX_CHECKPOINTS = 10;

/** Monde de simulation en RAM : aucun fichier, aucun réseau. */
export class SandboxWorld {
  readonly cat: Catalog = catalog;
  #sim: Simulation;
  #checkpoints = new Map<string, { label: string | null; world: World }>();
  #nextCheckpoint = 1;

  constructor(options: SandboxOptions = {}) {
    const human = options.humanEmpireId ?? 0;
    const world = createWorld(
      {
        ...DEFAULT_CONFIG,
        seed: options.seed ?? DEFAULT_CONFIG.seed,
        empireCount: options.empireCount ?? 6,
        humanEmpireId: human < 0 ? null : human,
      },
      this.cat,
    );
    world.plannedEndMs = 0;
    this.#sim = new Simulation(world, this.cat);
    const startDays = options.startDays ?? 0;
    if (startDays > 0) this.#sim.advanceTo(world.nowMs + Math.round(startDays * DAY_MS));
  }

  get world(): World {
    return this.#sim.world;
  }

  get sim(): Simulation {
    return this.#sim;
  }

  advanceMs(ms: number): { gameMs: number; hash: string } {
    if (!Number.isFinite(ms) || ms < 0) throw new Error('durée invalide');
    if (ms > MAX_ADVANCE_MS) throw new Error('durée trop longue (168 h maximum par appel)');
    this.#sim.advanceTo(this.world.nowMs + Math.round(ms));
    return { gameMs: this.world.nowMs, hash: this.hash() };
  }

  /** Avance jusqu'au prochain événement planifié, borné à 168 h. */
  advanceToNextEvent(): { gameMs: number; hash: string } {
    const next = peekEvent(this.world);
    const delta = next === undefined ? MAX_ADVANCE_MS : Math.max(0, next.at - this.world.nowMs);
    return this.advanceMs(Math.min(delta, MAX_ADVANCE_MS));
  }

  hash(): string {
    return this.#sim.hash();
  }

  summary(): GameSummary {
    return buildSummary(this.world, this.cat, { hash: this.hash() });
  }

  checkpoints(): string[] {
    return [...this.#checkpoints.keys()];
  }

  checkpointSave(label?: string): string {
    const id = `cp-${this.#nextCheckpoint++}`;
    this.#checkpoints.set(id, { label: label ?? null, world: structuredClone(this.world) });
    while (this.#checkpoints.size > MAX_CHECKPOINTS) {
      const oldest = this.#checkpoints.keys().next().value;
      if (oldest === undefined) break;
      this.#checkpoints.delete(oldest);
    }
    return id;
  }

  checkpointRestore(id: string): { gameMs: number; hash: string } {
    const saved = this.#checkpoints.get(id);
    if (saved === undefined) throw new Error(`checkpoint inconnu : ${id}`);
    // Clone à nouveau : le checkpoint reste restaurable plusieurs fois.
    this.#sim = new Simulation(structuredClone(saved.world), this.cat);
    return { gameMs: this.world.nowMs, hash: this.hash() };
  }

  checkpointDelete(id: string): boolean {
    return this.#checkpoints.delete(id);
  }

  invariants(): string[] {
    return invariantViolations(this.world, this.cat);
  }
}

/** Même logique que la route `invariants` du serveur (recopiée, non importée). */
export function invariantViolations(world: World, cat: Catalog): string[] {
  const violations = [...fleetInvariantViolations(world)];
  for (const planet of world.planets) {
    const capacity = planetCapacity(cat, planet);
    for (const key of ['metal', 'crystal', 'deuterium'] as const) {
      const value = planet.resources[key];
      if (value < 0) violations.push(`planète ${planet.id} : ${key} négatif (${value})`);
      if (planet.ownerId !== null && value > capacity[key]) {
        violations.push(`planète ${planet.id} : ${key} au-delà de la capacité (${value} > ${capacity[key]})`);
      }
    }
    let previousFinish = -Infinity;
    for (const order of planet.buildingQueue) {
      if (order.startedAt > order.finishAt || order.startedAt < previousFinish) {
        violations.push(`planète ${planet.id} : file de bâtiment non croissante (ordre ${order.id})`);
      }
      previousFinish = order.finishAt;
    }
  }
  return violations;
}
