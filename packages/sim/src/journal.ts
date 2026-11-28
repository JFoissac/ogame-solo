import type { GameMs, JournalEntry, JournalKind, World } from './types.ts';

/** Taille maximale du journal en mémoire. Au-delà, on purge par blocs. */
const JOURNAL_HARD_CAP = 30_000;

export function log(
  world: World,
  at: GameMs,
  kind: JournalKind,
  text: string,
  actors: { empireId?: number; otherId?: number; planetId?: number } = {},
): void {
  if (world.journal.length >= JOURNAL_HARD_CAP) {
    world.journal.splice(0, 2_000);
  }
  const entry: JournalEntry = { at, kind, text };
  if (actors.empireId !== undefined) entry.empireId = actors.empireId;
  if (actors.otherId !== undefined) entry.otherId = actors.otherId;
  if (actors.planetId !== undefined) entry.planetId = actors.planetId;
  world.journal.push(entry);
}

/** Enregistre un jalon une seule fois. */
export function milestone(
  world: World,
  key: string,
  at: GameMs,
  text: string,
  empireId?: number,
): boolean {
  if (world.milestones.includes(key)) return false;
  world.milestones.push(key);
  log(world, at, 'milestone', text, empireId === undefined ? {} : { empireId });
  return true;
}
