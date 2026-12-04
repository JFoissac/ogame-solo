import { satelliteEnergy } from '@ogame/sim';

/**
 * Lecture de l'énergie d'une planète (lot B, D122).
 *
 * OGame affiche la consommation rapportée à la production : 63 / 159. La barre
 * mesure donc la couverture `consommée / produite`, plafonnée à 100 %, et non
 * le solde 598 / 606 qui restait vert alors que le monde était en déficit.
 */
export type EnergyTone = 'green' | 'amber' | 'red';

/** Couverture 0..1 (consommée / produite), plafonnée à 1. */
export function energyCoverage(consumed: number, produced: number): number {
  if (consumed <= 0) return 0;
  if (produced <= 0) return 1;
  return Math.min(1, consumed / produced);
}

/** < 85 % vert, 85–99 % ambre, ≥ 100 % rouge. */
export function energyTone(consumed: number, produced: number): EnergyTone {
  if (consumed > 0 && consumed >= produced) return 'red';
  if (consumed * 100 >= produced * 85) return 'amber';
  return 'green';
}

/** « déficit −96 E/h · rendement 60 % » ou « marge +8 E/h ». */
export function energySubtitle(consumed: number, produced: number): string {
  const balance = produced - consumed;
  if (balance < 0) {
    const efficiency = consumed > 0 ? Math.max(0, Math.floor((produced * 100) / consumed)) : 0;
    return `déficit −${Math.abs(balance)} E/h · rendement ${efficiency} %`;
  }
  return `marge +${balance} E/h`;
}

/** Version courte pour la cellule d'entête : « déficit −96 E/h (39 %) ». */
export function energySubtitleCompact(consumed: number, produced: number): string {
  const balance = produced - consumed;
  if (balance < 0) {
    const efficiency = consumed > 0 ? Math.max(0, Math.floor((produced * 100) / consumed)) : 0;
    return `déficit −${Math.abs(balance)} E/h (${efficiency} %)`;
  }
  return `marge +${balance} E/h`;
}

/** Satellites nécessaires pour couvrir un déficit, arrondi supérieur. */
export function satellitesForDeficit(deficit: number, maxTemp: number): number {
  if (deficit <= 0) return 0;
  const perSatellite = satelliteEnergy(maxTemp);
  if (perSatellite <= 0) return 0;
  return Math.ceil(deficit / perSatellite);
}
