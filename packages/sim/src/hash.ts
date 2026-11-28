import { canonical } from './canonical.ts';
import type { World } from './types.ts';

/**
 * FNV-1a 32 bits, deux passes avec des offsets différents : 64 bits de sortie.
 * Rapide, déterministe, suffisant pour détecter une divergence d'état en test.
 * Ce n'est pas un hash cryptographique.
 */
function fnv1a32(text: string, offset: number): number {
  let hash = offset >>> 0;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

function hex8(value: number): string {
  return value.toString(16).padStart(8, '0');
}

export function hashString(text: string): string {
  return hex8(fnv1a32(text, 0x811c9dc5)) + hex8(fnv1a32(text, 0x9e3779b9));
}

/**
 * Hash de l'état de simulation. Exclut le journal (texte) et les champs
 * dérivés : le journal n'influence pas le futur, les dérivés sont recalculés.
 */
export function hashWorld(world: World): string {
  const state = {
    seed: world.seed,
    nowMs: world.nowMs,
    plannedEndMs: world.plannedEndMs,
    nextEntityId: world.nextEntityId,
    nextOrderId: world.nextOrderId,
    nextEventSeq: world.nextEventSeq,
    nextCombatId: world.nextCombatId,
    rng: world.rng,
    stats: world.stats,
    milestones: world.milestones,
    aiLastError: world.aiLastError,
    queue: world.queue,
    empires: world.empires,
    planets: world.planets,
    fleets: world.fleets,
  };
  return hashString(canonical(state));
}
