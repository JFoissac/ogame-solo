import { catalog } from '@ogame/data';
import { createWorld, DEFAULT_CONFIG } from './state.ts';

/**
 * Choix de nouvelle partie partagés par le client local, le client serveur et
 * le serveur lui-même. Une seule définition évite que l'écran propose un empire
 * que le serveur refuserait ensuite (D57).
 */
export interface EmpireChoice {
  id: number;
  name: string;
  personality: string;
}

export const MIN_SEED = 0;
export const MAX_SEED = 2_147_483_647;

export function isValidSeed(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= MIN_SEED &&
    value <= MAX_SEED
  );
}

export function isValidEmpireId(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value < DEFAULT_CONFIG.empireCount
  );
}

/** Liste déterministe des empires proposés pour une graine donnée. */
export function listEmpireChoices(seed: number): EmpireChoice[] {
  if (!isValidSeed(seed)) throw new Error('Graine invalide.');
  const world = createWorld({ ...DEFAULT_CONFIG, seed, humanEmpireId: null }, catalog);
  return world.empires.map((empire) => ({
    id: empire.id,
    name: empire.name,
    personality: empire.personality,
  }));
}
