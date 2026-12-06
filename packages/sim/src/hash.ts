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
 * Hash de l'état de simulation. Exclut le journal (récit non structuré) et les
 * champs dérivés : le journal n'influence pas le futur, les dérivés sont
 * recalculés. Les rapports de mission sont structurés et hashés.
 */
export function hashWorld(world: World): string {
  const state = {
    seed: world.seed,
    catalogVersion: world.catalogVersion,
    saveVersion: world.saveVersion,
    // `humanEmpireId` change le futur (l'empire joueur ne reçoit pas d'IA) ;
    // il est omis quand il vaut null pour ne pas changer les hashes des runs
    // 100 % IA (bench, décennie, verrous historiques).
    ...(world.humanEmpireId === null ? {} : { humanEmpireId: world.humanEmpireId }),
    nowMs: world.nowMs,
    nextEntityId: world.nextEntityId,
    nextOrderId: world.nextOrderId,
    nextPreorderId: world.nextPreorderId,
    nextEventSeq: world.nextEventSeq,
    nextCombatId: world.nextCombatId,
    nextReportId: world.nextReportId,
    rng: world.rng,
    stats: world.stats,
    milestones: world.milestones,
    tuning: world.tuning,
    adminEvents: world.adminEvents,
    worldEvents: world.worldEvents,
    nextWorldEventAtMs: world.nextWorldEventAtMs,
    nextWorldEventSeq: world.nextWorldEventSeq,
    ai: world.ai,
    director: world.director,
    // La rétention du joueur est hashée sans sa chronique narrative (comme le
    // journal) : les récompenses modifient déjà les ressources, qui sont hashées.
    ...(world.humanEmpireId === null
      ? {}
      : {
          retention: Object.fromEntries(
            Object.entries(world.retention).map(([key, value]) => {
              // Champs narratifs/cosmétiques, sans effet futur : la chronique,
              // les titres et les succès ne sont pas hashés (comme le journal).
              const { chronicle, chronicleAt, achievements, titles, ...rest } = value;
              void chronicle;
              void chronicleAt;
              void achievements;
              void titles;
              return [key, rest];
            }),
          ),
        }),
    // Le tas est hashé trié : un chargement qui reconstruit le tas dans un
    // autre ordre interne doit produire le même hash.
    queue: [...world.queue].sort((a, b) => (a.at === b.at ? a.seq - b.seq : a.at - b.at)),
    empires: world.empires,
    // `overflowLost` est un compteur de diagnostic (production jetée au
    // plafond). Il ne influence pas le futur et n'est donc pas hashé : son
    // découpage dépend des instants d'appel, pas de l'état.
    planets: world.planets.map((planet) => {
      const rest: Record<string, unknown> = {
        ...planet,
        // Toujours présent, même vide : deux mondes équivalents hashsent pareil.
        buildingsExtra: planet.buildingsExtra ?? {},
      };
      delete rest.overflowLost;
      return rest;
    }),
    fleets: world.fleets,
    debrisFields: [...world.debrisFields].sort((a, b) =>
      a.galaxy !== b.galaxy
        ? a.galaxy - b.galaxy
        : a.system !== b.system
          ? a.system - b.system
          : a.position - b.position,
    ),
    // Les champs de rentrée (v13) sont descriptifs : ils n'influencent pas le
    // futur et restent hors du hash, comme `overflowLost` et le journal.
    missionReports: world.missionReports.map((report) => {
      const rest: Record<string, unknown> = { ...report };
      delete rest['returnedAt'];
      delete rest['shipsReturned'];
      delete rest['lootCredited'];
      delete rest['overflowLost'];
      return rest;
    }),
    phalanxReports: world.phalanxReports,
    // `combatJournals` est un récit détaillé, exclu du hash comme `journal` :
    // il ne influence pas le futur et peut être borné sans changer la partie.
  };
  return hashString(canonical(state));
}
