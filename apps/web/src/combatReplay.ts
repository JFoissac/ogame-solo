import type { CombatRecord } from '@ogame/sim';

/** Le rejeu 3D n'est proposé que si le combat possède un journal de rejeu. */
export function canReplayIn3D(record: CombatRecord | null | undefined): boolean {
  return record !== null && record !== undefined && record.replayLog !== undefined;
}
