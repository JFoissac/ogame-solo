import type { RetentionState, World } from '../types.ts';

/** Chronique du joueur alimentée par le journal du monde. Extrait de `retention.ts`. */

const CHRONICLE_KINDS = new Set(['war', 'peace', 'combat', 'colony', 'milestone', 'incident', 'alliance']);

export function appendChronicle(world: World, state: RetentionState): void {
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
