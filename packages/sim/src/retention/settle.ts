import { catalog as defaultCatalog, type Catalog } from '@ogame/data';
import { grantTokens } from '../tokens.ts';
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
  if (world.humanEmpireId !== null && world.empires[world.humanEmpireId]?.alive === false) return;
  const day = businessDay(nowMs);
  // Chaque jour traversé est matérialisé exactement une fois : un saut de 30 j
  // produit les mêmes débris d'événement que 30 appels quotidiens.
  while (state.day < day) {
    state.day += 1;
    state.event = generateEvent(world, cat, state, state.day);
    // Revenu diplomatique du jour traversé : 30 Tokens par PNA, 60 par alliance.
    if (world.humanEmpireId !== null) {
      const player = world.empires[world.humanEmpireId];
      if (player !== undefined) {
        let peace = 0;
        let alliance = 0;
        for (const relation of Object.values(player.relations)) {
          if (relation.state === 'peace') peace += 1;
          if (relation.state === 'alliance') alliance += 1;
        }
        if (peace > 0 || alliance > 0) {
          grantTokens(world, player, 30 * peace + 60 * alliance);
        }
      }
    }
  }
  if (state.ordersDay !== day) generateOrders(world, cat, state, day, 0);
  if (state.event === null || state.event.day !== day) state.event = generateEvent(world, cat, state, day);
  if (state.sector === null || state.sector.day !== day) generateEvent(world, cat, state, day);
  appendChronicle(world, state);
  refreshAchievements(world);
}
