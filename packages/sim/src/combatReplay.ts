/**
 * Conversion du journal de combat existant (`CombatJournal`) vers le format de
 * rejeu 3D (`CombatReplayLog`, Phases 7/8).
 *
 * Le journal du moteur ne connaît pas les emplacements individuels : les tirs
 * sont regroupés par type d'unité. Le rejeu est donc marqué `sampled: true` et
 * les slots valent 0 (les scènes animent le groupe, pas l'exemplaire). Aucun
 * tirage aléatoire n'est consommé ici : la conversion est pure et déterministe.
 */
import type { CombatRecord, CombatJournal } from './types.ts';
import {
  computeSquadronScale,
  resolveShipVisualClass,
  type CombatReplayEvent,
  type CombatReplayLog,
  type CombatRoundSummary,
  type CombatUnitGroup,
} from './combat-log.ts';

export interface ReplayContext {
  readonly attackerName: string;
  readonly defenderName: string;
  readonly location: CombatReplayLog['location'];
  readonly moonCreated: boolean;
}

const ARCHETYPES = ['terrestrial', 'ocean', 'desert', 'ice', 'gas'] as const;

export function archetypeForPlanet(planetId: number): CombatReplayLog['location']['planetArchetype'] {
  return ARCHETYPES[Math.abs(planetId) % ARCHETYPES.length] ?? 'terrestrial';
}

function countOf(map: Partial<Record<string, number>>): number {
  return Object.values(map).reduce<number>((total, value) => total + (value ?? 0), 0);
}

function groupsOf(record: CombatRecord): CombatUnitGroup[] {
  const groups: CombatUnitGroup[] = [];
  const attackerTotal = countOf(record.attackerShipsBefore);
  const defenderTotal = countOf(record.defenderShipsBefore) + countOf(record.defenderDefensesBefore);
  const atkScale = computeSquadronScale(attackerTotal);
  const defScale = computeSquadronScale(defenderTotal);
  for (const [unitId, count] of Object.entries(record.attackerShipsBefore)) {
    if ((count ?? 0) <= 0) continue;
    groups.push({
      groupId: `atk:${unitId}`,
      side: 'attacker',
      unitId,
      visualClass: resolveShipVisualClass(unitId),
      initialCount: count ?? 0,
      squadronScale: atkScale,
      unitPower: 1,
    });
  }
  for (const source of [record.defenderShipsBefore, record.defenderDefensesBefore]) {
    for (const [unitId, count] of Object.entries(source)) {
      if ((count ?? 0) <= 0) continue;
      const groupId = `def:${unitId}`;
      if (groups.some((group) => group.groupId === groupId)) continue;
      groups.push({
        groupId,
        side: 'defender',
        unitId,
        visualClass: resolveShipVisualClass(unitId),
        initialCount: count ?? 0,
        squadronScale: defScale,
        unitPower: 1,
      });
    }
  }
  return groups;
}

export function journalToReplayLog(
  record: CombatRecord,
  journal: CombatJournal,
  context: ReplayContext,
): CombatReplayLog {
  const groups = groupsOf(record);
  const events: CombatReplayEvent[] = [];
  const rounds: CombatRoundSummary[] = [];
  let attackerAlive = countOf(record.attackerShipsBefore);
  let defenderAlive = countOf(record.defenderShipsBefore) + countOf(record.defenderDefensesBefore);

  const byRound = new Map<number, typeof journal.events>();
  for (const event of journal.events) {
    const list = byRound.get(event.round) ?? [];
    list.push(event);
    byRound.set(event.round, list);
  }

  for (const [round, list] of [...byRound.entries()].sort((a, b) => a[0] - b[0])) {
    const attackerPowerStart = attackerAlive;
    const defenderPowerStart = defenderAlive;
    const attackerLost: Record<string, number> = {};
    const defenderLost: Record<string, number> = {};
    let shotsFired = 0;
    let rapidFires = 0;
    list.forEach((event, index) => {
      const t = Math.min(1000, Math.round((index / Math.max(1, list.length)) * 1000));
      const fromGroup = `${event.side === 'attacker' ? 'atk' : 'def'}:${event.shooter}`;
      const toGroup = `${event.side === 'attacker' ? 'def' : 'atk'}:${event.target}`;
      events.push({
        t,
        round,
        type: 'shot',
        fromGroup,
        toGroup,
        fromSlot: 0,
        toSlot: 0,
        damage: event.attack,
        shieldAbsorbed: event.shieldAbsorbed,
        hullDamage: event.hullDamage,
        rapidFire: event.rapid,
      });
      shotsFired += 1;
      if (event.rapid) rapidFires += 1;
      if (event.killed) {
        const lost = event.side === 'attacker' ? defenderLost : attackerLost;
        lost[event.target] = (lost[event.target] ?? 0) + 1;
        if (event.side === 'attacker') {
          defenderAlive = Math.max(0, defenderAlive - 1);
        } else {
          attackerAlive = Math.max(0, attackerAlive - 1);
        }
        events.push({
          t,
          round,
          type: 'explode',
          groupId: toGroup,
          slot: 0,
          countLost: 1,
        });
      }
    });
    rounds.push({
      round,
      attackerPowerStart,
      defenderPowerStart,
      attackerPowerEnd: attackerAlive,
      defenderPowerEnd: defenderAlive,
      attackerLost,
      defenderLost,
      shotsFired,
      rapidFires,
    });
  }

  return {
    schemaVersion: 1,
    combatId: `combat:${record.id}`,
    seed: record.seed,
    occurredAtMs: record.at,
    location: context.location,
    attackerName: context.attackerName,
    defenderName: context.defenderName,
    winner: record.winner,
    groups,
    rounds,
    events,
    sampled: true,
    loot: {
      metal: record.loot.metal,
      crystal: record.loot.crystal,
      deuterium: record.loot.deuterium,
    },
    debris: { metal: record.debris.metal, crystal: record.debris.crystal },
    moonCreated: context.moonCreated,
  };
}
