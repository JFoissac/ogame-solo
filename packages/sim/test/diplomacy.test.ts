import { describe, expect, it } from 'vitest';
import { catalog } from '@ogame/data';
import {
  applyCommand,
  availableDiplomacyActions,
  declareWar,
  evaluateProposal,
  hashWorld,
  offerProposal,
  pendingProposalsFor,
  proposeAlliance,
  proposePeace,
  respondProposal,
} from '../src/index.ts';
import type { World } from '../src/types.ts';
import { testWorld } from './helpers.ts';

function prepare(): World {
  const world = testWorld(2);
  world.humanEmpireId = 0;
  return world;
}

function relation(world: World, a: number, b: number) {
  const empire = world.empires[a];
  if (empire === undefined) throw new Error('empire absent');
  const value = empire.relations[String(b)];
  if (value === undefined) throw new Error('relation absente');
  return value;
}

function setWar(world: World): void {
  for (const [a, b] of [
    [0, 1],
    [1, 0],
  ] as const) {
    const r = relation(world, a, b);
    r.state = 'war';
    r.score = -40;
    r.grudge = 10;
    r.lastChangeAt = 0;
    r.lastBetrayalAt = null;
    r.proposal = null;
  }
  world.empires[1]!.memory = [];
}

describe('diplomatie joueur (B4)', () => {
  it('déclare la guerre de façon déterministe et lisible', () => {
    const world = prepare();
    declareWar(world, 0, 1);
    expect(relation(world, 0, 1).state).toBe('war');
    expect(relation(world, 1, 0).state).toBe('war');
    expect(world.stats.warsDeclared).toBe(1);
    expect(world.empires[0]?.stats.declaredWars).toBe(1);
    expect(world.journal.some((entry) => entry.kind === 'war')).toBe(true);
  });

  it('une proposition de paix acceptée devient un pacte', () => {
    const world = prepare();
    setWar(world);
    world.empires[0]!.lastPower = 1_000;
    world.empires[1]!.lastPower = 1_000;
    relation(world, 1, 0).score = -10;
    relation(world, 1, 0).grudge = 0;
    const verdict = evaluateProposal(world, world.empires[1]!, 0, 'peace');
    expect(verdict.accept).toBe(true);

    proposePeace(world, 0, 1);
    expect(relation(world, 0, 1).state).toBe('peace');
    expect(relation(world, 1, 0).state).toBe('peace');
    expect(relation(world, 0, 1).proposal?.status).toBe('accepted');
    expect(relation(world, 0, 1).proposal?.kind).toBe('peace');
    expect(world.stats.peacesSigned).toBe(1);
  });

  it('une proposition de paix refusée reste visible avec sa raison', () => {
    const world = prepare();
    setWar(world);
    world.empires[0]!.lastPower = 1_000;
    world.empires[1]!.lastPower = 10_000;
    relation(world, 1, 0).score = -60;
    relation(world, 1, 0).grudge = 20;
    const verdict = evaluateProposal(world, world.empires[1]!, 0, 'peace');
    expect(verdict.accept).toBe(false);

    proposePeace(world, 0, 1);
    expect(relation(world, 0, 1).state).toBe('war');
    expect(relation(world, 0, 1).proposal?.status).toBe('refused');
    expect(relation(world, 0, 1).proposal?.reason.length).toBeGreaterThan(0);
    expect(world.stats.peacesSigned).toBe(0);
  });

  it('une alliance acceptée et une alliance refusée sont toutes deux couvertes', () => {
    const accepted = prepare();
    relation(accepted, 1, 0).score = 60;
    relation(accepted, 0, 1).score = 60;
    accepted.empires[0]!.lastPower = 1_000;
    accepted.empires[1]!.lastPower = 1_000;
    proposeAlliance(accepted, 0, 1);
    expect(relation(accepted, 0, 1).state).toBe('alliance');
    expect(relation(accepted, 0, 1).proposal?.status).toBe('accepted');

    const refused = prepare();
    relation(refused, 1, 0).score = 10;
    relation(refused, 0, 1).score = 10;
    proposeAlliance(refused, 0, 1);
    expect(relation(refused, 0, 1).state).toBe('neutral');
    expect(relation(refused, 0, 1).proposal?.status).toBe('refused');
  });

  it('accepte ou refuse une proposition d’IA en attente, sans bouton mort', () => {
    const accepted = prepare();
    relation(accepted, 1, 0).score = 60;
    relation(accepted, 0, 1).score = 60;
    const ai = accepted.empires[1]!;
    const player = accepted.empires[0]!;
    expect(offerProposal(accepted, ai, player, 'alliance', 'Relations solides')).toBe(true);
    expect(pendingProposalsFor(accepted, 0)).toHaveLength(1);
    expect(pendingProposalsFor(accepted, 0)[0]?.proposal.fromId).toBe(1);
    respondProposal(accepted, 0, 1, true);
    expect(relation(accepted, 0, 1).state).toBe('alliance');
    expect(relation(accepted, 0, 1).proposal?.status).toBe('accepted');

    const refused = prepare();
    relation(refused, 1, 0).score = 60;
    relation(refused, 0, 1).score = 60;
    offerProposal(refused, refused.empires[1]!, refused.empires[0]!, 'peace', 'Test');
    respondProposal(refused, 0, 1, false);
    expect(relation(refused, 0, 1).proposal?.status).toBe('refused');
    expect(pendingProposalsFor(refused, 0)).toHaveLength(0);
  });

  it('n’affiche jamais une action que la commande refuserait', () => {
    // Régression : l'écran montrait « Proposer une alliance » en état hostile,
    // alors que proposeAlliance lève « signez d’abord la paix ».
    for (const state of ['neutral', 'peace', 'hostile', 'war', 'alliance'] as const) {
      const actions = availableDiplomacyActions(state);
      expect(actions.canProposeAlliance).toBe(state === 'neutral' || state === 'peace');
      expect(actions.canProposePeace).toBe(state === 'war' || state === 'hostile');
      expect(actions.canDeclareWar).toBe(state !== 'war');
    }

    const hostile = prepare();
    for (const [a, b] of [
      [0, 1],
      [1, 0],
    ] as const) {
      relation(hostile, a, b).state = 'hostile';
    }
    expect(availableDiplomacyActions('hostile').canProposeAlliance).toBe(false);
    expect(() => proposeAlliance(hostile, 0, 1)).toThrow(/paix/i);
  });

  it('la même graine et les mêmes commandes donnent le même état', () => {
    const run = (): string => {
      const world = prepare();
      setWar(world);
      world.empires[0]!.lastPower = 1_000;
      world.empires[1]!.lastPower = 1_000;
      relation(world, 1, 0).score = -10;
      relation(world, 1, 0).grudge = 0;
      const result = applyCommand(world, catalog, 0, { type: 'proposePeace', targetEmpireId: 1 });
      expect(result.ok).toBe(true);
      return hashWorld(world);
    };
    expect(run()).toBe(run());
  });
});

