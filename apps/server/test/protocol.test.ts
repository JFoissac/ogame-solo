import { describe, expect, it } from 'vitest';
import { validatePlayerCommand } from '../src/protocol.ts';

describe('validation réseau des pré-commandes bâtiment', () => {
  it('accepte la mise en file et l’annulation', () => {
    expect(
      validatePlayerCommand({ type: 'queueBuildingPreorder', planetId: 3, buildingId: 'metalMine' }),
    ).toEqual({ type: 'queueBuildingPreorder', planetId: 3, buildingId: 'metalMine' });
    expect(
      validatePlayerCommand({ type: 'cancelBuildingPreorder', planetId: 3, preorderId: 9 }),
    ).toEqual({ type: 'cancelBuildingPreorder', planetId: 3, preorderId: 9 });
  });

  it('refuse les charges incomplètes ou négatives', () => {
    expect(validatePlayerCommand({ type: 'queueBuildingPreorder', planetId: 3 })).toBeNull();
    expect(
      validatePlayerCommand({ type: 'queueBuildingPreorder', planetId: -1, buildingId: 'metalMine' }),
    ).toBeNull();
    expect(validatePlayerCommand({ type: 'cancelBuildingPreorder', planetId: 3 })).toBeNull();
    expect(
      validatePlayerCommand({ type: 'cancelBuildingPreorder', planetId: 3, preorderId: -2 }),
    ).toBeNull();
  });
});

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

  it('accepte les trois commandes de file de recherche et valide leurs charges', () => {
    expect(validatePlayerCommand({ type: 'queueResearch', researchId: 'energyTechnology' })).toEqual(
      { type: 'queueResearch', researchId: 'energyTechnology' },
    );
    expect(validatePlayerCommand({ type: 'cancelQueuedResearch', queueId: 7 })).toEqual({
      type: 'cancelQueuedResearch',
      queueId: 7,
    });
    expect(
      validatePlayerCommand({ type: 'moveQueuedResearch', queueId: 7, direction: -1 }),
    ).toEqual({ type: 'moveQueuedResearch', queueId: 7, direction: -1 });
    expect(validatePlayerCommand({ type: 'moveQueuedResearch', queueId: 7, direction: 1 })).toEqual({
      type: 'moveQueuedResearch',
      queueId: 7,
      direction: 1,
    });
    expect(validatePlayerCommand({ type: 'queueResearch', researchId: 42 })).toBeNull();
    expect(validatePlayerCommand({ type: 'cancelQueuedResearch', queueId: -1 })).toBeNull();
    expect(validatePlayerCommand({ type: 'cancelQueuedResearch', queueId: 1.5 })).toBeNull();
    expect(
      validatePlayerCommand({ type: 'moveQueuedResearch', queueId: 7, direction: 0 }),
    ).toBeNull();
    expect(
      validatePlayerCommand({ type: 'moveQueuedResearch', queueId: 7, direction: 2 }),
    ).toBeNull();
  });

  it('refuse un identifiant hors bornes ou une réponse non booléenne', () => {
    expect(validatePlayerCommand({ type: 'declareWar', targetEmpireId: -1 })).toBeNull();
    expect(validatePlayerCommand({ type: 'declareWar', targetEmpireId: 1.5 })).toBeNull();
    expect(
      validatePlayerCommand({ type: 'respondProposal', targetEmpireId: 1, accept: 'oui' }),
    ).toBeNull();
    expect(validatePlayerCommand({ type: 'respondProposal', targetEmpireId: 1 })).toBeNull();
  });

  it('accepte claimAdminGift (seule commande ajoutée par le lot admin) et refuse un id vide', () => {
    expect(validatePlayerCommand({ type: 'claimAdminGift', giftId: 'gift-1' })).toEqual({
      type: 'claimAdminGift',
      giftId: 'gift-1',
    });
    expect(validatePlayerCommand({ type: 'claimAdminGift', giftId: '' })).toBeNull();
    expect(validatePlayerCommand({ type: 'claimAdminGift' })).toBeNull();
  });
});
