import type { Catalog } from '@ogame/data';
import { resolveCombat } from './combat.ts';
import { computePlanetEconomy } from './economy.ts';
import type { CombatRecord, Planet, ResearchLevels } from './types.ts';

/**
 * Façade de la flotte. Le god file d'origine est découpé sous `flight/`
 * (navigation, debris, launch, recall, attack, arrivals, reports) ; les
 * fonctions restent ré-exportées ici pour les imports historiques.
 */
export * from './flight/navigation.ts';
export * from './flight/debris.ts';
export * from './flight/launch.ts';
export * from './flight/recall.ts';
export * from './flight/attack.ts';
export * from './flight/arrivals.ts';
export * from './flight/reports.ts';

/** Rejoue un combat enregistré : mêmes entrées, même graine, même résultat. */
export function replayCombatRecord(
  cat: Catalog,
  record: CombatRecord,
): ReturnType<typeof resolveCombat> {
  return resolveCombat(
    cat,
    { ships: record.attackerShipsBefore, research: record.attackerResearch },
    {
      ships: record.defenderShipsBefore,
      defenses: record.defenderDefensesBefore,
      research: record.defenderResearch,
    },
    { s: record.seed },
  );
}

/** Énergie courante d'une planète, pour les rapports. */
export function planetEnergy(
  cat: Catalog,
  planet: Planet,
  research: ResearchLevels,
): { produced: number; consumed: number } {
  const economy = computePlanetEconomy(cat, planet, research);
  return { produced: economy.energyProduced, consumed: economy.energyConsumed };
}
