import { log, milestone } from './journal.ts';
import { distance } from './math.ts';
import { SHIP_IDS } from '@ogame/data';
import { capitalPlanet } from './rules.ts';
import { empirePlanets } from './state.ts';
import { grantTokens } from './tokens.ts';
import { addMemory, hasRecentMemory } from './ai/perception.ts';
import type {
  DiplomaticProposal,
  Empire,
  GameMs,
  ProposalKind,
  Relation,
  World,
} from './types.ts';

/**
 * Diplomatie joueur (B4).
 *
 * L'IA décide de façon purement déterministe à partir de sa relation (score,
 * rancune, état), de sa mémoire bornée, de sa puissance et de la distance.
 * Aucun LLM, aucun tirage : le même état produit la même réponse.
 *
 * Les propositions sont stockées symétriquement dans les deux relations. Une
 * proposition d'IA reste `pending` jusqu'à la réponse du joueur ; une
 * proposition du joueur est évaluée immédiatement et conserve son statut pour
 * que l'écran Diplomatie puisse afficher « refusée » ou « pacte ».
 */

const DAY = 86_400_000;
const PROPOSAL_RETRY_MS = 7 * DAY;

function relationOf(empire: Empire, otherId: number): Relation {
  const relation = empire.relations[String(otherId)];
  if (relation === undefined) throw new Error(`Diplomatie : relation absente ${empire.id}→${otherId}`);
  return relation;
}

function requireTarget(world: World, playerId: number, targetId: number): Empire {
  if (!Number.isInteger(targetId) || targetId < 0 || targetId >= world.empires.length) {
    throw new Error('Diplomatie : empire cible invalide');
  }
  if (targetId === playerId) throw new Error('Diplomatie : on ne négocie pas avec soi-même');
  const target = world.empires[targetId];
  if (target === undefined || !target.alive) throw new Error('Diplomatie : empire cible absent');
  return target;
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

function countAlliances(empire: Empire): number {
  let count = 0;
  for (const relation of Object.values(empire.relations)) {
    if (relation.state === 'alliance') count += 1;
  }
  return count;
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

function recentBetrayal(empire: Empire, otherId: number, now: GameMs): boolean {
  const relation = relationOf(empire, otherId);
  const durable =
    relation.lastBetrayalAt !== null && now - relation.lastBetrayalAt < 60 * DAY;
  return durable || hasRecentMemory(empire, 'betrayal', otherId, now, 60 * DAY);
}

function proposalOf(relation: Relation): DiplomaticProposal | null {
  return relation.proposal ?? null;
}

function writeProposal(
  world: World,
  a: Empire,
  b: Empire,
  proposal: DiplomaticProposal,
): void {
  relationOf(a, b.id).proposal = { ...proposal };
  relationOf(b, a.id).proposal = { ...proposal };
  void world;
}

function clearProposals(a: Empire, b: Empire): void {
  relationOf(a, b.id).proposal = null;
  relationOf(b, a.id).proposal = null;
}

export interface DiplomacyActions {
  canDeclareWar: boolean;
  canProposePeace: boolean;
  canProposeAlliance: boolean;
}

/**
 * Actions réellement applicables pour un état de relation. L'écran Diplomatie
 * ne rend que celles-ci : aucune commande affichée ne doit lever d'erreur.
 * Une alliance exige la paix ; on ne la propose ni en guerre ni en hostilité.
 */
export function availableDiplomacyActions(state: Relation['state']): DiplomacyActions {
  return {
    canDeclareWar: state !== 'war' && state !== 'vassal',
    canProposePeace: state === 'war' || state === 'hostile',
    canProposeAlliance:
      state !== 'war' && state !== 'hostile' && state !== 'alliance' && state !== 'vassal',
  };
}

export interface ProposalVerdict {
  accept: boolean;
  reason: string;
}

/**
 * Évaluation déterministe d'une proposition. `ai` est l'empire qui reçoit la
 * proposition ; `playerId` est l'auteur. Aucune horloge murale, aucun aléa.
 */
export function evaluateProposal(
  world: World,
  ai: Empire,
  playerId: number,
  kind: ProposalKind,
): ProposalVerdict {
  const player = world.empires[playerId];
  if (player === undefined) throw new Error('Diplomatie : joueur absent');
  const relation = relationOf(ai, playerId);
  const ratio = ai.lastPower / Math.max(1, player.lastPower);
  const betrayal = recentBetrayal(ai, playerId, world.nowMs);
  const dist = minDistanceBetween(world, ai, player);

  if (kind === 'peace') {
    if (relation.state !== 'war' && relation.state !== 'hostile') {
      return { accept: true, reason: 'Aucune guerre en cours' };
    }
    if (betrayal) return { accept: false, reason: 'Trahison trop récente' };
    if (relation.grudge >= 50) return { accept: false, reason: 'Rancune trop forte' };
    if (ratio < 0.55) return { accept: true, reason: 'Guerre devenue trop coûteuse' };
    if (relation.score >= -20 && ratio < 1.2) {
      return { accept: true, reason: 'Rapport de force équilibré' };
    }
    return { accept: false, reason: 'Veut poursuivre la guerre' };
  }

  if (relation.state === 'war' || relation.state === 'hostile') {
    return { accept: false, reason: 'Encore en conflit' };
  }
  if (betrayal) return { accept: false, reason: 'Trahison trop récente' };
  if (relation.grudge > 20) return { accept: false, reason: 'Rancune trop forte' };
  if (relation.score < 50) return { accept: false, reason: 'Relations insuffisantes' };
  if (countAlliances(ai) >= 1) return { accept: false, reason: 'Alliance déjà en cours' };
  if (dist > 12_000) return { accept: false, reason: 'Trop éloigné' };
  if (ratio > 1.6) return { accept: false, reason: 'Méfiance envers un trop fort' };
  return { accept: true, reason: 'Relations solides' };
}

/** Déclaration de guerre immédiate du joueur. */
export function declareWar(world: World, playerId: number, targetId: number): void {
  const player = world.empires[playerId];
  if (player === undefined) throw new Error('Diplomatie : joueur absent');
  const target = requireTarget(world, playerId, targetId);
  const forward = relationOf(player, target.id);
  const backward = relationOf(target, player.id);
  if (forward.state === 'war' && backward.state === 'war') {
    throw new Error('Diplomatie : déjà en guerre');
  }
  const wasPact = forward.state === 'peace' || forward.state === 'alliance';
  clearProposals(player, target);
  setState(world, player, target, 'war', -50);
  if (wasPact) {
    forward.lastBetrayalAt = world.nowMs;
    backward.lastBetrayalAt = world.nowMs;
    addMemory(target, {
      at: world.nowMs,
      kind: 'betrayal',
      otherId: player.id,
      planetId: null,
      magnitude: 1,
    });
  }
  forward.warsDeclared += 1;
  backward.warsDeclared += 1;
  player.stats.declaredWars += 1;
  world.stats.warsDeclared += 1;
  addMemory(player, {
    at: world.nowMs,
    kind: 'war',
    otherId: target.id,
    planetId: null,
    magnitude: forward.grudge,
  });
  addMemory(target, {
    at: world.nowMs,
    kind: 'war',
    otherId: player.id,
    planetId: null,
    magnitude: backward.grudge,
  });
  log(
    world,
    world.nowMs,
    'war',
    `${player.name} déclare la guerre à ${target.name}.`,
    { empireId: player.id, otherId: target.id },
  );
  milestone(
    world,
    `playerwar:${player.id}:${target.id}`,
    world.nowMs,
    `Première guerre déclarée par ${player.name} à ${target.name}.`,
    player.id,
  );
}

function applyPeace(world: World, player: Empire, target: Empire): void {
  setState(world, player, target, 'peace', 10);
  world.stats.peacesSigned += 1;
  grantTokens(world, player, 50);
  addMemory(player, {
    at: world.nowMs,
    kind: 'peace',
    otherId: target.id,
    planetId: null,
    magnitude: 0,
  });
  addMemory(target, {
    at: world.nowMs,
    kind: 'peace',
    otherId: player.id,
    planetId: null,
    magnitude: 0,
  });
  log(
    world,
    world.nowMs,
    'peace',
    `${player.name} et ${target.name} signent la paix.`,
    { empireId: player.id, otherId: target.id },
  );
}

function applyAlliance(world: World, player: Empire, target: Empire): void {
  setState(world, player, target, 'alliance', 5);
  grantTokens(world, player, 50);
  log(
    world,
    world.nowMs,
    'alliance',
    `${player.name} et ${target.name} scellent une alliance.`,
    { empireId: player.id, otherId: target.id },
  );
}

function refusedProposal(
  world: World,
  player: Empire,
  target: Empire,
  kind: ProposalKind,
  reason: string,
): void {
  writeProposal(world, player, target, {
    kind,
    fromId: player.id,
    at: world.nowMs,
    status: 'refused',
    decidedAt: world.nowMs,
    reason,
  });
  log(
    world,
    world.nowMs,
    kind === 'peace' ? 'peace' : 'alliance',
    `${target.name} refuse la proposition de ${kind === 'peace' ? 'paix' : 'd’alliance'} de ${player.name} (${reason}).`,
    { empireId: player.id, otherId: target.id },
  );
}

/** Proposition de paix du joueur, évaluée immédiatement par l'IA. */
export function proposePeace(world: World, playerId: number, targetId: number): void {
  const player = world.empires[playerId];
  if (player === undefined) throw new Error('Diplomatie : joueur absent');
  const target = requireTarget(world, playerId, targetId);
  const forward = relationOf(player, target.id);
  if (forward.state !== 'war' && forward.state !== 'hostile') {
    throw new Error('Diplomatie : aucune guerre à terminer');
  }
  const verdict = evaluateProposal(world, target, playerId, 'peace');
  if (verdict.accept) {
    const capitulation = isMilitarilyBroken(world, target, player);
    if (capitulation) applyCapitulation(world, player, target);
    else applyPeace(world, player, target);
    writeProposal(world, player, target, {
      kind: 'peace',
      fromId: player.id,
      at: world.nowMs,
      status: 'accepted',
      decidedAt: world.nowMs,
      reason: capitulation ? 'Capitulation et tribut' : verdict.reason,
    });
  } else {
    refusedProposal(world, player, target, 'peace', verdict.reason);
  }
}

/** Un empire sans vaisseau et très dominé accepte la paix comme une capitulation. */
function isMilitarilyBroken(world: World, ai: Empire, player: Empire): boolean {
  if (ai.lastPower > Math.max(1, player.lastPower) * 0.35) return false;
  for (const planet of world.planets) {
    if (planet.ownerId !== ai.id) continue;
    for (const id of SHIP_IDS) {
      if (planet.ships[id] > 0) return false;
    }
  }
  return true;
}

/**
 * Capitulation : la cible devient vassale et verse 20 % des ressources de sa
 * capitale. Elle ne raid plus le joueur tant que la vassalité dure (30 jours).
 */
function applyCapitulation(world: World, player: Empire, target: Empire): void {
  setState(world, player, target, 'vassal', 10);
  const source = capitalPlanet(world, target.id);
  const dest = capitalPlanet(world, player.id);
  for (const key of ['metal', 'crystal', 'deuterium'] as const) {
    const amount = Math.floor(source.resources[key] * 0.2);
    source.resources[key] -= amount;
    dest.resources[key] += amount;
  }
  addMemory(target, {
    at: world.nowMs,
    kind: 'peace',
    otherId: player.id,
    planetId: source.id,
    magnitude: 1,
  });
  addMemory(player, {
    at: world.nowMs,
    kind: 'peace',
    otherId: target.id,
    planetId: dest.id,
    magnitude: 1,
  });
  log(
    world,
    world.nowMs,
    'peace',
    `${target.name} capitule devant ${player.name} et verse un tribut.`,
    { empireId: player.id, otherId: target.id },
  );
  milestone(
    world,
    `capitulation:${player.id}:${target.id}`,
    world.nowMs,
    `${target.name} capitule devant ${player.name}.`,
    player.id,
  );
}

/** Proposition d'alliance du joueur, évaluée immédiatement par l'IA. */
export function proposeAlliance(world: World, playerId: number, targetId: number): void {
  const player = world.empires[playerId];
  if (player === undefined) throw new Error('Diplomatie : joueur absent');
  const target = requireTarget(world, playerId, targetId);
  const forward = relationOf(player, target.id);
  if (forward.state === 'alliance') throw new Error('Diplomatie : alliance déjà scellée');
  if (forward.state === 'war' || forward.state === 'hostile') {
    throw new Error('Diplomatie : signez d’abord la paix');
  }
  const verdict = evaluateProposal(world, target, playerId, 'alliance');
  if (verdict.accept) {
    applyAlliance(world, player, target);
    writeProposal(world, player, target, {
      kind: 'alliance',
      fromId: player.id,
      at: world.nowMs,
      status: 'accepted',
      decidedAt: world.nowMs,
      reason: verdict.reason,
    });
  } else {
    refusedProposal(world, player, target, 'alliance', verdict.reason);
  }
}

/** Réponse du joueur à une proposition d'IA en attente. */
export function respondProposal(
  world: World,
  playerId: number,
  targetId: number,
  accept: boolean,
): void {
  const player = world.empires[playerId];
  if (player === undefined) throw new Error('Diplomatie : joueur absent');
  const target = requireTarget(world, playerId, targetId);
  const relation = relationOf(player, target.id);
  const proposal = proposalOf(relation);
  if (proposal === null || proposal.status !== 'pending') {
    throw new Error('Diplomatie : aucune proposition en attente');
  }
  if (proposal.fromId === player.id) {
    throw new Error('Diplomatie : cette proposition vient de vous');
  }
  if (accept) {
    if (proposal.kind === 'peace') applyPeace(world, player, target);
    else applyAlliance(world, player, target);
    writeProposal(world, player, target, {
      ...proposal,
      status: 'accepted',
      decidedAt: world.nowMs,
      reason: proposal.reason,
    });
    return;
  }
  const reason = 'Refusée par le joueur';
  writeProposal(world, target, player, {
    ...proposal,
    fromId: target.id,
    status: 'refused',
    decidedAt: world.nowMs,
    reason,
  });
  relation.score = Math.max(-100, relation.score - 5);
  relationOf(target, player.id).score = Math.max(
    -100,
    relationOf(target, player.id).score - 5,
  );
  log(
    world,
    world.nowMs,
    proposal.kind === 'peace' ? 'peace' : 'alliance',
    `${player.name} refuse la proposition de ${proposal.kind === 'peace' ? 'paix' : 'd’alliance'} de ${target.name}.`,
    { empireId: player.id, otherId: target.id },
  );
}

/**
 * Une IA propose la paix ou l'alliance au joueur. Une proposition en attente
 * n'est pas dupliquée ; un refus bloque une nouvelle tentative pendant 7 jours.
 */
export function offerProposal(
  world: World,
  from: Empire,
  to: Empire,
  kind: ProposalKind,
  reason: string,
): boolean {
  const relation = relationOf(from, to.id);
  const existing = proposalOf(relation);
  if (existing !== null) {
    if (existing.status === 'pending') return false;
    if (existing.decidedAt !== null && world.nowMs - existing.decidedAt < PROPOSAL_RETRY_MS) {
      return false;
    }
  }
  writeProposal(world, from, to, {
    kind,
    fromId: from.id,
    at: world.nowMs,
    status: 'pending',
    decidedAt: null,
    reason,
  });
  log(
    world,
    world.nowMs,
    kind === 'peace' ? 'peace' : 'alliance',
    `${from.name} propose ${kind === 'peace' ? 'la paix' : 'une alliance'} à ${to.name}.`,
    { empireId: from.id, otherId: to.id },
  );
  return true;
}

/** Propositions en attente reçues par le joueur, pour l'écran Diplomatie. */
export function pendingProposalsFor(
  world: World,
  playerId: number,
): { targetId: number; proposal: DiplomaticProposal }[] {
  const player = world.empires[playerId];
  if (player === undefined) return [];
  const pending: { targetId: number; proposal: DiplomaticProposal }[] = [];
  for (const [key, relation] of Object.entries(player.relations)) {
    const proposal = proposalOf(relation);
    if (proposal !== null && proposal.status === 'pending' && proposal.fromId !== playerId) {
      pending.push({ targetId: Number(key), proposal });
    }
  }
  pending.sort((a, b) =>
    a.proposal.at === b.proposal.at
      ? a.targetId - b.targetId
      : b.proposal.at - a.proposal.at,
  );
  return pending;
}
