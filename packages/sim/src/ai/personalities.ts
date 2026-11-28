import type { Personality, PersonalityId } from '../types.ts';

/**
 * Cinq profils (IA-ET-SIMULATION-PERSISTANTE §3.7). Les poids économie /
 * militaire / expansion viennent du doc ; les seuils de raid sont des
 * hypothèses de simulation documentées dans DECISIONS.
 */
export const PERSONALITIES: Readonly<Record<PersonalityId, Personality>> = {
  miner: {
    id: 'miner',
    label: 'Mineur',
    economy: 0.6,
    military: 0.2,
    expansion: 0.2,
    risk: 0.2,
    raidProfitThreshold: 0.5,
    raidCommitment: 0.3,
  },
  raider: {
    id: 'raider',
    label: 'Raider',
    economy: 0.3,
    military: 0.6,
    expansion: 0.1,
    risk: 0.7,
    raidProfitThreshold: 0.2,
    raidCommitment: 0.85,
  },
  explorer: {
    id: 'explorer',
    label: 'Explorateur',
    economy: 0.3,
    military: 0.2,
    expansion: 0.5,
    risk: 0.3,
    raidProfitThreshold: 0.35,
    raidCommitment: 0.35,
  },
  builder: {
    id: 'builder',
    label: 'Bâtisseur',
    economy: 0.5,
    military: 0.3,
    expansion: 0.2,
    risk: 0.1,
    raidProfitThreshold: 0.6,
    raidCommitment: 0.25,
  },
  opportunist: {
    id: 'opportunist',
    label: 'Opportuniste',
    economy: 0.4,
    military: 0.4,
    expansion: 0.2,
    risk: 0.5,
    raidProfitThreshold: 0.25,
    raidCommitment: 0.7,
  },
};

export function personalityOf(id: PersonalityId): Personality {
  return PERSONALITIES[id];
}
