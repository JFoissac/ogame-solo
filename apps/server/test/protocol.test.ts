import { describe, expect, it } from 'vitest';
import { validatePlayerCommand } from '../src/protocol.ts';

describe('validation réseau des commandes diplomatiques (B4)', () => {
  it('accepte guerre, paix, alliance et réponse', () => {
    expect(validatePlayerCommand({ type: 'declareWar', targetEmpireId: 1 })).toEqual({
      type: 'declareWar',
      targetEmpireId: 1,
    });
    expect(validatePlayerCommand({ type: 'proposePeace', targetEmpireId: 2 })).toEqual({
      type: 'proposePeace',
      targetEmpireId: 2,
    });
    expect(validatePlayerCommand({ type: 'proposeAlliance', targetEmpireId: 3 })).toEqual({
      type: 'proposeAlliance',
      targetEmpireId: 3,
    });
    expect(
      validatePlayerCommand({ type: 'respondProposal', targetEmpireId: 4, accept: true }),
    ).toEqual({ type: 'respondProposal', targetEmpireId: 4, accept: true });
  });

  it('accepte les commandes de rétention et refuse les charges invalides', () => {
    expect(validatePlayerCommand({ type: 'claimDailyGift' })).toEqual({ type: 'claimDailyGift' });
    expect(validatePlayerCommand({ type: 'claimOrder', orderId: '3:0:1:buildShip' })).toEqual({
      type: 'claimOrder',
      orderId: '3:0:1:buildShip',
    });
    expect(validatePlayerCommand({ type: 'replaceOrders' })).toEqual({ type: 'replaceOrders' });
    expect(validatePlayerCommand({ type: 'chooseDecree', buff: 'fuel' })).toEqual({
      type: 'chooseDecree',
      buff: 'fuel',
    });
    expect(validatePlayerCommand({ type: 'claimReturnPack' })).toEqual({ type: 'claimReturnPack' });
    expect(validatePlayerCommand({ type: 'claimEvent' })).toEqual({ type: 'claimEvent' });
    expect(validatePlayerCommand({ type: 'raidPirateNest', planetId: 12 })).toEqual({
      type: 'raidPirateNest',
      planetId: 12,
    });
    expect(validatePlayerCommand({ type: 'chooseDecree', buff: 'or' })).toBeNull();
    expect(validatePlayerCommand({ type: 'claimOrder', orderId: 42 })).toBeNull();
    expect(validatePlayerCommand({ type: 'raidPirateNest', planetId: -1 })).toBeNull();
  });

  it('refuse un identifiant hors bornes ou une réponse non booléenne', () => {
    expect(validatePlayerCommand({ type: 'declareWar', targetEmpireId: -1 })).toBeNull();
    expect(validatePlayerCommand({ type: 'declareWar', targetEmpireId: 1.5 })).toBeNull();
    expect(
      validatePlayerCommand({ type: 'respondProposal', targetEmpireId: 1, accept: 'oui' }),
    ).toBeNull();
    expect(validatePlayerCommand({ type: 'respondProposal', targetEmpireId: 1 })).toBeNull();
  });
});
