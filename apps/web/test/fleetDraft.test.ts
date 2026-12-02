import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearFleetDraft,
  deleteFleetTemplate,
  loadFleetDraft,
  loadFleetTemplates,
  saveFleetDraft,
  saveFleetTemplate,
} from '../src/session/fleetDraft.ts';

describe('brouillon et modèles de flotte', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('conserve la composition le temps de choisir une cible', () => {
    saveFleetDraft(7, 0, {
      mission: 'transport',
      targetId: 42,
      coords: { galaxy: 1, system: 8, position: 9 },
      debrisTarget: '',
      ships: { smallCargo: 3 },
      speed: 70,
      cargoUnits: { metal: 12, crystal: 0, deuterium: 0 },
    });
    expect(loadFleetDraft(7, 0)).toEqual({
      mission: 'transport',
      targetId: 42,
      coords: { galaxy: 1, system: 8, position: 9 },
      debrisTarget: '',
      ships: { smallCargo: 3 },
      speed: 70,
      cargoUnits: { metal: 12, crystal: 0, deuterium: 0 },
    });
    clearFleetDraft(7, 0);
    expect(loadFleetDraft(7, 0)).toBeNull();
  });

  it('sauvegarde, recharge et supprime un modèle local', () => {
    saveFleetTemplate(7, 0, 1, {
      mission: 'attack',
      ships: { lightFighter: 4 },
      speed: 90,
      cargoUnits: { metal: 0, crystal: 0, deuterium: 0 },
    });
    expect(loadFleetTemplates(7, 0)[1]).toEqual({
      mission: 'attack',
      ships: { lightFighter: 4 },
      speed: 90,
      cargoUnits: { metal: 0, crystal: 0, deuterium: 0 },
    });
    deleteFleetTemplate(7, 0, 1);
    expect(loadFleetTemplates(7, 0)[1]).toBeNull();
  });

  it('ignore un brouillon illisible sans casser l’écran', () => {
    sessionStorage.setItem('hs-fleet-draft-v1-7-0', '{');
    expect(loadFleetDraft(7, 0)).toBeNull();
  });
});
