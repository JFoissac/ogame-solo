import type { ShipId } from '@ogame/data';

/** Vaisseaux de combat pris en compte par l'IA (partagés ops/raids). */
export const COMBAT_SHIPS: readonly ShipId[] = [
  'lightFighter',
  'heavyFighter',
  'cruiser',
  'battleship',
  'battlecruiser',
  'bomber',
  'destroyer',
  'reaper',
  'deathstar',
];
