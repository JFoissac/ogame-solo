import { describe, expect, it } from 'vitest';
import {
  formatAge,
  formatBytes,
  formatDuration,
  energyPercent,
  formatExactResource,
  formatGameDate,
  formatParisClock,
  formatPercent,
  formatRate,
  formatResource,
} from '../src/format.ts';

describe('formatage des ressources', () => {
  it('sépare les unités sans dépasser un seuil', () => {
    expect(formatResource(0)).toBe('0');
    expect(formatResource(999)).toBe('1');
    expect(formatResource(999_000)).toBe('999');
    expect(formatResource(1_000_000)).toBe('1,0 k');
    expect(formatResource(1_500_000)).toBe('1,5 k');
    expect(formatResource(999_000_000)).toBe('999 k');
    expect(formatResource(1_000_000_000)).toBe('1,0 M');
  });

  it('affiche la valeur exacte entière pour les titres et l’accessibilité', () => {
    expect(formatExactResource(999_999)).toBe('999');
    expect(formatExactResource(1_000_000)).toBe('1\u202f000');
    expect(formatExactResource(1_500_000)).toBe('1\u202f500');
  });

  it('formate un taux avec signe et unité par heure', () => {
    expect(formatRate(0)).toBe('0/h');
    expect(formatRate(149_000)).toBe('+149/h');
    expect(formatRate(-1_500_000)).toBe('-1,5 k/h');
  });
});

describe('formatage du temps', () => {
  it('gère les bornes et les unités', () => {
    expect(formatDuration(0)).toBe('0 min');
    expect(formatDuration(-1)).toBe('0 min');
    expect(formatDuration(59_999)).toBe('< 1 min');
    expect(formatDuration(60_000)).toBe('1 min');
    expect(formatDuration(3_600_000)).toBe('1 h 00');
    expect(formatDuration(86_400_000)).toBe('1 j 0 h');
    expect(formatDuration(Number.NaN)).toBe('0 min');
  });

  it('date le monde en jours et minutes entiers', () => {
    expect(formatGameDate(0)).toBe('J0 · 00:00');
    expect(formatGameDate(86_400_000)).toBe('J1 · 00:00');
    expect(formatGameDate(86_400_000 + 14 * 3_600_000 + 32 * 60_000)).toBe('J1 · 14:32');
  });

  it('date l’âge d’une observation sans jamais annoncer une date négative', () => {
    expect(formatAge(-1)).toBe('date inconnue');
    expect(formatAge(0)).toBe('à l’instant');
    expect(formatAge(59_999)).toBe('à l’instant');
    expect(formatAge(60_000)).toBe('il y a 1 min');
    expect(formatAge(3 * 3_600_000)).toBe('il y a 3 h');
    expect(formatAge(2 * 86_400_000)).toBe('il y a 2 j');
  });

  it('formate les octets et les pourcentages', () => {
    expect(formatBytes(512)).toBe('512 o');
    expect(formatBytes(2048)).toBe('2.0 Ko');
    expect(formatPercent(0.996)).toBe('100 %');
  });

  it('ne montre jamais 100 % quand la production est réduite', () => {
    expect(energyPercent(1)).toBe(100);
    expect(energyPercent(0.9985)).toBe(99);
    expect(energyPercent(0.88)).toBe(88);
    expect(energyPercent(0.999)).toBe(99);
  });
});

describe('horloge de Paris', () => {
  it('affiche l’heure de Paris en 24 h, été comme hiver', () => {
    expect(formatParisClock(new Date('2026-12-02T13:04:00Z'))).toBe('14:04');
    expect(formatParisClock(new Date('2026-07-02T13:04:00Z'))).toBe('15:04');
  });

  it('affiche minuit « 00:00 », jamais « 24:00 »', () => {
    expect(formatParisClock(new Date('2026-12-01T23:00:00Z'))).toBe('00:00');
    expect(formatParisClock(new Date('2026-06-30T22:00:00Z'))).toBe('00:00');
  });
});
