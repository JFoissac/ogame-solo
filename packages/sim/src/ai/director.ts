import type { Catalog } from '@ogame/data';
import { log } from '../journal.ts';
import { distance } from '../math.ts';
import { availableFields, capitalPlanet } from '../rules.ts';
import { empirePlanets } from '../state.ts';
import { orientDailyEvent } from '../retention.ts';
import type { Empire, World } from '../types.ts';

const DAY = 86_400_000;

function lastCombatAt(world: World): number {
  let last = 0;
  for (const combat of world.combats) {
    if (combat.at > last) last = combat.at;
  }
  return last;
}

function isStagnant(world: World): boolean {
  const soloMode = world.humanEmpireId !== null;
  const combatWindow = (soloMode ? 3 : 14) * DAY;
  const fleetWindow = (soloMode ? 7 : 30) * DAY;
  if (world.nowMs - lastCombatAt(world) > combatWindow) return true;
  let staleFleets = 0;
  for (const empire of world.empires) {
    if (empire.id === world.humanEmpireId) continue;
    if (empire.lastFleetAt === null || world.nowMs - empire.lastFleetAt > fleetWindow) {
      staleFleets += 1;
    }
  }
  if (staleFleets >= 3) return true;
  for (const empire of world.empires) {
    if (empire.id === world.humanEmpireId) continue;
    const capital = capitalPlanet(world, empire.id);
    if (availableFields(capital) < 1 && capital.buildings.naniteFactory < 1) return true;
  }
  return false;
}

function relationOf(empire: Empire, otherId: number) {
  return empire.relations[String(otherId)];
}

function closestAiPair(world: World): [Empire, Empire] | null {
  let best: [Empire, Empire] | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const a of world.empires) {
    if (!a.alive || a.id === world.humanEmpireId) continue;
    for (const b of world.empires) {
      if (!b.alive || b.id === a.id || b.id === world.humanEmpireId) continue;
      if (relationOf(a, b.id)?.state === 'alliance') continue;
      const da = empirePlanets(world, a.id);
      const db = empirePlanets(world, b.id);
      let min = Number.POSITIVE_INFINITY;
      for (const pa of da) {
        for (const pb of db) min = Math.min(min, distance(pa.coord, pb.coord));
      }
      if (min < bestDistance) {
        bestDistance = min;
        best = [a, b];
      }
    }
  }
  return best;
}

/**
 * Score de tension galactique 0–100 : combats récents, raids en cours,
 * proportion de guerres et stagnation. Il est recalculé, jamais stocké.
 */
export function galacticTension(world: World): number {
  const now = world.nowMs;
  let score = 0;
  const recentCombats = world.combats.filter((combat) => now - combat.at <= 7 * DAY).length;
  score += Math.min(40, recentCombats * 8);
  const raids = world.fleets.filter((fleet) => fleet.mission === 'attack').length;
  score += Math.min(25, raids * 5);
  let hostile = 0;
  let pairs = 0;
  for (const empire of world.empires) {
    if (!empire.alive || empire.id === world.humanEmpireId) continue;
    for (const relation of Object.values(empire.relations)) {
      pairs += 1;
      if (relation.state === 'war' || relation.state === 'hostile') hostile += 1;
    }
  }
  if (pairs > 0) score += Math.round((20 * hostile) / pairs);
  if (now - lastCombatAt(world) > 7 * DAY) score += 15;
  return Math.min(100, score);
}

/**
 * Directeur déterministe : ne touche jamais aux ressources, vaisseaux,
 * bâtiments ni technologies. Il ne change que relations, rancunes et journal.
 */
export function runDirector(world: World): void {
  if (!world.ai.director) return;
  const now = world.nowMs;
  world.director.lastRunAt = now;
  const human = world.humanEmpireId === null ? undefined : world.empires[world.humanEmpireId];
  const ai = world.empires.filter((empire) => empire.alive && empire.id !== world.humanEmpireId);

  // Une capitulation dure 30 jours : l'empire vassal redevient neutre ensuite.
  if (human !== undefined && human.alive) {
    for (const empire of ai) {
      const relation = relationOf(empire, human.id);
      if (relation?.state !== 'vassal') continue;
      if (now - relation.lastChangeAt < 30 * DAY) continue;
      relation.state = 'peace';
      relation.lastChangeAt = now;
      const back = relationOf(human, empire.id);
      if (back !== undefined) {
        back.state = 'peace';
        back.lastChangeAt = now;
      }
      log(
        world,
        now,
        'peace',
        `${empire.name} n'est plus sous capitulation : la vassalité prend fin.`,
        { empireId: human.id, otherId: empire.id },
      );
    }
  }

  if (human !== undefined) {
    const others = ai.map((empire) => empire.lastPower).sort((a, b) => b - a);
    const second = others[0] ?? 0;
    const median =
      others.length === 0 ? 0 : (others[Math.floor(others.length / 2)] ?? 0);
    for (const empire of ai) {
      const relation = relationOf(empire, human.id);
      if (relation === undefined) continue;
      if (human.lastPower > second * 2) {
        relation.score = Math.max(-100, relation.score - 10);
        relation.lastChangeAt = now;
      } else if (human.lastPower < median * 0.5) {
        relation.score = Math.min(100, relation.score + 10);
        relation.lastChangeAt = now;
      }
    }
  }

  if (!isStagnant(world)) return;
  const tension = galacticTension(world);
  // Dès que la tension monte (guerres, raids, combats récents), le directeur
  // propose un événement actif plutôt qu'une journée calme.
  if (tension >= 40) orientDailyEvent(world);
  if (tension < 55 && now - lastCombatAt(world) <= 3 * DAY) return;
  orientDailyEvent(world);
  const incidentCooldown =
    world.humanEmpireId !== null
      ? Math.max(1, Math.round(world.tuning.directorIncidentCooldownDays * DAY))
      : 14 * DAY;
  if (
    world.director.lastIncidentAt !== null &&
    now - world.director.lastIncidentAt < incidentCooldown
  ) {
    return;
  }
  const pair = closestAiPair(world);
  if (pair === null) return;
  const [a, b] = pair;
  const relA = relationOf(a, b.id);
  const relB = relationOf(b, a.id);
  if (relA === undefined || relB === undefined) return;
  relA.score = Math.max(-100, relA.score - 25);
  relB.score = Math.max(-100, relB.score - 25);
  // Un incident doit pouvoir produire une escalade réelle : la rancune passe
  // au seuil qui autorise la déclaration de guerre normale, sans créer de
  // guerre de journal ni offrir de flottes. Sans ce seuil, l'incident restait
  // décoratif (A/B décennal delta 0, finding F3).
  relA.grudge = 60;
  relB.grudge = 60;
  relA.lastChangeAt = now;
  relB.lastChangeAt = now;
  world.director.lastIncidentAt = now;
  world.director.incidents += 1;
  log(
    world,
    now,
    'incident',
    `Un incident éclate entre ${a.name} et ${b.name}.`,
    { empireId: a.id, otherId: b.id },
  );
}

export type DirectorCatalog = Catalog;
