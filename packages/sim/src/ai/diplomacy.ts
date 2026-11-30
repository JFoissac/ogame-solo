import type { Catalog } from '@ogame/data';
import { log, milestone } from '../journal.ts';
import { mix32 } from '../rng.ts';
import { capitalPlanet } from '../rules.ts';
import { empirePlanets } from '../state.ts';
import { distance } from '../math.ts';
import type { Empire, Relation, World } from '../types.ts';
import { personalityOf } from './personalities.ts';
import { hasRecentMemory, addMemory } from './perception.ts';
import { offerProposal } from '../playerDiplomacy.ts';

const DAY = 86_400_000;

function relationOf(empire: Empire, otherId: number): Relation {
  const relation = empire.relations[String(otherId)];
  if (relation === undefined) throw new Error(`relation absente ${empire.id}->${otherId}`);
  return relation;
}

function minDistanceBetween(world: World, a: Empire, b: Empire): number {
  let best = Number.POSITIVE_INFINITY;
  for (const planetA of empirePlanets(world, a.id)) {
    for (const planetB of empirePlanets(world, b.id)) {
      const dist = distance(planetA.coord, planetB.coord);
      if (dist < best) best = dist;
    }
  }
  return best;
}

function setState(
  world: World,
  a: Empire,
  b: Empire,
  state: Relation['state'],
  scoreDelta: number,
): void {
  const forward = relationOf(a, b.id);
  const backward = relationOf(b, a.id);
  forward.state = state;
  backward.state = state;
  forward.score = Math.max(-100, Math.min(100, forward.score + scoreDelta));
  backward.score = Math.max(-100, Math.min(100, backward.score + scoreDelta));
  forward.lastChangeAt = world.nowMs;
  backward.lastChangeAt = world.nowMs;
}

function countWars(empire: Empire): number {
  let count = 0;
  for (const relation of Object.values(empire.relations)) {
    if (relation.state === 'war') count += 1;
  }
  return count;
}

function countAlliances(empire: Empire): number {
  let count = 0;
  for (const relation of Object.values(empire.relations)) {
    if (relation.state === 'alliance') count += 1;
  }
  return count;
}

function commonEnemy(a: Empire, b: Empire): boolean {
  for (const [id, relation] of Object.entries(a.relations)) {
    if (relation.state !== 'war') continue;
    if (b.relations[id]?.state === 'war') return true;
  }
  return false;
}

/**
 * Diplomatie simple : guerre, paix, hostilité. Pas d'alliance au Sprint 0
 * (DECISIONS D17). Les décisions sont déterministes et journalisées.
 */
export function runDiplomacy(world: World, cat: Catalog, empire: Empire): void {
  void cat;
  if (!empire.alive) return;
  const personality = personalityOf(empire.personality);
  const capital = capitalPlanet(world, empire.id);
  let wars = countWars(empire);

  for (const other of world.empires) {
    if (other.id === empire.id || !other.alive) continue;
    const relation = relationOf(empire, other.id);
    const otherRelation = relationOf(other, empire.id);
    const dist = minDistanceBetween(world, empire, other);
    if (dist > 12_000) continue;

    // Décroissance lente de la rancune et du ressentiment.
    if (relation.grudge > 0) relation.grudge = Math.max(0, relation.grudge - 1);
    if (relation.score < 0) relation.score = Math.min(0, relation.score + 1);

    const publicIntel = empire.intel[String(other.id)];
    const powerRatio = empire.lastPower / Math.max(1, publicIntel?.power ?? other.lastPower);
    const age = world.nowMs;

    if (relation.state === 'alliance') {
      if (relation.score < 0 || relation.grudge > 50) {
        setState(world, empire, other, 'neutral', -30);
        relation.lastBetrayalAt = world.nowMs;
        otherRelation.lastBetrayalAt = world.nowMs;
        addMemory(empire, {
          at: world.nowMs,
          kind: 'betrayal',
          otherId: other.id,
          planetId: null,
          magnitude: 1,
        });
        addMemory(other, {
          at: world.nowMs,
          kind: 'betrayal',
          otherId: empire.id,
          planetId: null,
          magnitude: 1,
        });
        log(
          world,
          world.nowMs,
          'alliance',
          `${empire.name} et ${other.name} rompent leur alliance.`,
          { empireId: empire.id, otherId: other.id },
        );
      }
      continue;
    }

    if (relation.state === 'war') {
      const warAge = world.nowMs - relation.lastChangeAt;
      const roll = mix32(world.seed, empire.id * 131 + other.id, Math.floor(world.nowMs / DAY)) % 15;
      const warLimit = (30 + roll) * DAY;
      const losing = powerRatio < 0.3;
      const exhausted = warAge > warLimit && powerRatio < 1.05;
      const mutual = Math.abs(empire.lastPower - other.lastPower) < 0.2 * Math.max(1, other.lastPower);
      const betrayed = hasRecentMemory(empire, 'betrayal', other.id, world.nowMs, 30 * DAY);
      if (!betrayed && ((losing && warAge > 14 * DAY) || (exhausted && (mutual || warAge > 45 * DAY)))) {
        // B4 : une paix qui concerne le joueur est une proposition explicite,
        // pas une signature automatique. L'IA attend sa réponse.
        if (other.id === world.humanEmpireId) {
          offerProposal(world, empire, other, 'peace', 'Guerre devenue trop coûteuse');
          continue;
        }
        setState(world, empire, other, 'peace', -10);
        addMemory(empire, {
          at: world.nowMs,
          kind: 'peace',
          otherId: other.id,
          planetId: null,
          magnitude: Math.floor(warAge / DAY),
        });
        world.stats.peacesSigned += 1;
        log(
          world,
          world.nowMs,
          'peace',
          `${empire.name} et ${other.name} signent la paix après ${Math.floor(warAge / DAY)} jours de guerre.`,
          { empireId: empire.id, otherId: other.id },
        );
        wars -= 1;
      }
      continue;
    }

    if (relation.state === 'hostile' && relation.score > -15) {
      setState(world, empire, other, 'neutral', 5);
      continue;
    }

    // Déclaration de guerre : rancune forte, ou appétit de puissance.
    if (relation.state === 'neutral' || relation.state === 'peace') {
      // Dérive positive lente : sans elle, aucune alliance n'est atteignable.
      if (relation.grudge === 0) {
        relation.score = Math.min(100, relation.score + 1);
        otherRelation.score = Math.min(100, otherRelation.score + 1);
      }
      if (commonEnemy(empire, other)) {
        relation.score = Math.min(100, relation.score + 2);
        otherRelation.score = Math.min(100, otherRelation.score + 2);
      }
      const noBetrayal =
        (relation.lastBetrayalAt === null || world.nowMs - relation.lastBetrayalAt > 60 * DAY) &&
        (otherRelation.lastBetrayalAt === null || world.nowMs - otherRelation.lastBetrayalAt > 60 * DAY);
      const canAlliance =
        (countAlliances(empire) < 1 || other.id === world.humanEmpireId) &&
        (countAlliances(other) < 1 || other.id === world.humanEmpireId) &&
        relation.score >= 50 &&
        otherRelation.score >= 50 &&
        noBetrayal &&
        dist <= 12_000;
      if (canAlliance) {
        if (other.id === world.humanEmpireId) {
          // B4 : l'alliance avec le joueur reste une proposition à accepter/refuser.
          offerProposal(world, empire, other, 'alliance', 'Relations solides');
          continue;
        }
        setState(world, empire, other, 'alliance', 5);
        log(
          world,
          world.nowMs,
          'alliance',
          `${empire.name} et ${other.name} scellent une alliance.`,
          { empireId: empire.id, otherId: other.id },
        );
        continue;
      }
      if (relation.state === 'peace' && age - relation.lastChangeAt < 10 * DAY) continue;
      if (wars >= 1 && relation.grudge < 60) continue;
      if (age < 2 * DAY) continue;
      const roll = mix32(world.seed, empire.id * 97 + other.id, Math.floor(world.nowMs / DAY)) % 100;
      const aggressive = personality.risk >= 0.45 || relation.grudge >= 35;
      const stronger = powerRatio > 1.35;
      const muchStronger = powerRatio > 1.9;
      const canDeclare = relation.grudge >= 20 || personality.risk >= 0.5;
      const recentRaidLost = hasRecentMemory(empire, 'raidLost', other.id, world.nowMs, 14 * DAY);
      if (recentRaidLost && powerRatio < 1.5) continue;
      const retaliation = hasRecentMemory(empire, 'attackedBy', other.id, world.nowMs, 7 * DAY);
      const chance =
        (aggressive
          ? 30 + relation.grudge + (muchStronger ? 30 : stronger ? 15 : 0)
          : 5 + relation.grudge / 2) + (retaliation ? 20 : 0);
      if (canDeclare && stronger && roll < chance) {
        setState(world, empire, other, 'war', -50);
        // Une proposition pendante (paix ou alliance) devient caduque dès la
        // guerre : accepter une alliance en guerre serait une porte dérobée.
        relation.proposal = null;
        otherRelation.proposal = null;
        addMemory(empire, {
          at: world.nowMs,
          kind: 'war',
          otherId: other.id,
          planetId: null,
          magnitude: relation.grudge,
        });
        relation.warsDeclared += 1;
        otherRelation.warsDeclared += 1;
        empire.stats.declaredWars += 1;
        world.stats.warsDeclared += 1;
        wars += 1;
        log(
          world,
          world.nowMs,
          'war',
          `${empire.name} déclare la guerre à ${other.name} (${capital.name}).`,
          { empireId: empire.id, otherId: other.id },
        );
        milestone(
          world,
          `war:${empire.id}:${other.id}`,
          world.nowMs,
          `Première guerre entre ${empire.name} et ${other.name}.`,
          empire.id,
        );
      }
    }
  }
}
