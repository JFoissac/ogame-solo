import { describe, expect, it } from 'vitest';
import { satelliteEnergy } from '@ogame/sim';
import {
  energyCoverage,
  energySubtitle,
  energySubtitleCompact,
  energyTone,
  satellitesForDeficit,
} from '../src/energy.ts';

describe('énergie : lecture de la barre', () => {
  it('mesure la couverture consommée / produite, plafonnée à 100 %', () => {
    expect(energyCoverage(63, 159)).toBeCloseTo(63 / 159);
    expect(energyCoverage(598, 606)).toBeCloseTo(598 / 606);
    expect(energyCoverage(800, 600)).toBe(1);
    expect(energyCoverage(0, 600)).toBe(0);
    expect(energyCoverage(10, 0)).toBe(1);
  });

  it('passe au vert sous 85 %, à l’ambre de 85 à 99 %, au rouge à 100 %', () => {
    expect(energyTone(84, 100)).toBe('green');
    expect(energyTone(85, 100)).toBe('amber');
    expect(energyTone(99, 100)).toBe('amber');
    expect(energyTone(100, 100)).toBe('red');
    expect(energyTone(120, 100)).toBe('red');
    expect(energyTone(0, 100)).toBe('green');
  });

  it('écrit le déficit avec le rendement, sinon la marge', () => {
    expect(energySubtitle(159, 63)).toBe('déficit −96 E/h · rendement 39 %');
    expect(energySubtitle(100, 100)).toBe('marge +0 E/h');
    expect(energySubtitle(63, 159)).toBe('marge +96 E/h');
  });

  it('fournit une version courte pour l’entête', () => {
    expect(energySubtitleCompact(159, 63)).toBe('déficit −96 E/h (39 %)');
    expect(energySubtitleCompact(63, 159)).toBe('marge +96 E/h');
  });

  it('convertit un déficit en nombre de satellites', () => {
    expect(satelliteEnergy(20)).toBe(32);
    expect(satellitesForDeficit(96, 20)).toBe(3);
    expect(satellitesForDeficit(0, 20)).toBe(0);
    expect(satellitesForDeficit(32, 20)).toBe(1);
    expect(satellitesForDeficit(33, 20)).toBe(2);
  });
});
