import { catalog as defaultCatalog, type Catalog } from '@ogame/data';
import type { GameMs, World } from '../types.ts';
import { businessDay, ensureRetention } from './core.ts';
import { refreshAchievements } from './achievements.ts';
import { appendChronicle } from './chronicle.ts';
import { generateEvent } from './events.ts';
import { generateOrders } from './orders.ts';

/**
 * Avance de l'état de rétention jusqu'à un instant, sans toucher aux IA ni aux
 * flottes. Extrait de `retention.ts`.
 */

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
