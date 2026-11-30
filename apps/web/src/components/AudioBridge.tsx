import { useEffect, useRef } from 'react';
import { audio } from '../audio.ts';
import { useGame } from '../gameContext.ts';
import { retentionOf } from '@ogame/sim';
import type { World } from '../session/types.ts';

interface Snapshot {
  claims: number;
  combats: number;
  buildings: Map<string, number>;
  research: Map<string, number>;
}

function capture(world: World, playerId: number): Snapshot {
  const buildings = new Map<string, number>();
  const research = new Map<string, number>();
  for (const planet of world.planets) {
    if (planet.ownerId !== playerId) continue;
    for (const [id, level] of Object.entries(planet.buildings)) {
      buildings.set(`${planet.id}:${id}`, level);
    }
  }
  const empire = world.empires[playerId];
  if (empire !== undefined) {
    for (const [id, level] of Object.entries(empire.research)) {
      research.set(id, level);
    }
  }
  return {
    claims: retentionOf(world)?.totalClaims ?? 0,
    combats: world.combats.length,
    buildings,
    research,
  };
}

function grew(previous: Map<string, number>, current: Map<string, number>): boolean {
  for (const [key, value] of current) {
    const before = previous.get(key);
    if (before !== undefined && value > before) return true;
  }
  return false;
}

/**
 * Traduit les transitions d'état en sons discrets. Le premier rendu ne joue
 * rien (rattrapage initial), et `audio.play` est silencieux avant geste.
 */
export function AudioBridge(): null {
  const { view } = useGame();
  const previous = useRef<Snapshot | null>(null);

  useEffect(() => {
    const current = capture(view.world, view.playerEmpireId);
    const before = previous.current;
    previous.current = current;
    if (before === null) return;
    if (current.claims > before.claims) audio.play('reward');
    if (current.combats > before.combats) audio.play('combat');
    if (grew(before.research, current.research)) audio.play('research');
    else if (grew(before.buildings, current.buildings)) audio.play('build');
  }, [view]);

  return null;
}
