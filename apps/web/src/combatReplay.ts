import { archetypeForPlanet, journalToReplayLog } from '@ogame/sim';
import type { CombatJournal, CombatRecord, World } from '@ogame/sim';
import type { CombatReplayLog } from '@ogame/sim';

/** Le rejeu 3D n'est proposé que si le combat possède un journal de rejeu. */
export function canReplayIn3D(
  record: CombatRecord | null | undefined,
  journal?: CombatJournal,
): boolean {
  if (record === null || record === undefined) return false;
  return record.replayLog !== undefined || journal !== undefined;
}

/**
 * Rejeu à donner au viewer : le log exact du combat s'il existe, sinon une
 * conversion du journal 2D (combats anciens ou importés). Aucun tirage
 * aléatoire, aucun évènement inventé.
 */
export function replayLogFor(
  world: World,
  record: CombatRecord,
  journal?: CombatJournal,
): CombatReplayLog | undefined {
  if (record.replayLog !== undefined) return record.replayLog;
  if (journal === undefined) return undefined;
  const planet = world.planets.find((item) => item.id === record.planetId);
  return journalToReplayLog(record, journal, {
    attackerName: world.empires[record.attackerId]?.name ?? 'Attaquant',
    defenderName: world.empires[record.defenderId]?.name ?? 'Défenseur',
    location: {
      galaxy: planet?.coord.galaxy ?? 1,
      system: planet?.coord.system ?? 1,
      position: planet?.coord.position ?? 1,
      planetName: planet?.name ?? 'Planète',
      planetArchetype: archetypeForPlanet(planet?.id ?? 0),
    },
    moonCreated: false,
  });
}
