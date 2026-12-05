import type { BuildingId, Catalog } from '@ogame/data';
import { computePlanetEconomy, totalResourceValue } from '../economy.ts';
import { buildingCost, unitCost } from '../formulas.ts';
import {
  availableFields,
  canColonize,
  capitalPlanet,
  colonyLimit,
  nextBuildingLevel,
} from '../rules.ts';
import { empirePlanets } from '../state.ts';
import type {
  Empire,
  GameMs,
  LlmDirective,
  LlmStrategyOption,
  Planet,
  World,
} from '../types.ts';
import { fleetPowerMilli } from './power.ts';

const HOUR = 3_600_000;
/** Fenêtre de validité d'une directive : la cadence stratégique 6–12 h. */
export const LLM_DIRECTIVE_HOLD_MS = 12 * HOUR;

function nextLevelCostMilli(cat: Catalog, id: BuildingId, planet: Planet): number {
  const cost = buildingCost(cat, id, nextBuildingLevel(planet, id));
  return (cost.metal + cost.crystal + cost.deuterium) * 1000;
}

function fleetPower(world: World, cat: Catalog, empire: Empire): number {
  let total = 0;
  for (const fleet of world.fleets) {
    if (fleet.ownerId !== empire.id) continue;
    total += fleetPowerMilli(cat, fleet.ships, empire.research);
  }
  return total;
}

/**
 * Construit 4 à 6 options chiffrées à partir de l'état courant. Aucune option
 * n'est une action libre : chacune correspond à un objectif déjà compris par
 * `choosePlan`, avec un coût tiré du catalogue et des faits réels.
 */
export function buildStrategyOptions(
  world: World,
  cat: Catalog,
  empire: Empire,
): LlmStrategyOption[] {
  const planets = empirePlanets(world, empire.id);
  const capital = capitalPlanet(world, empire.id);
  const economy = computePlanetEconomy(cat, capital, empire.research, undefined, world.tuning, world.adminEvents);
  const energyRatio =
    economy.energyConsumed > 0 ? economy.energyProduced / economy.energyConsumed : 1;
  let deficitPlanets = 0;
  let resources = 0;
  let usedFields = 0;
  let totalFields = 0;
  for (const planet of planets) {
    const planetEconomy = computePlanetEconomy(cat, planet, empire.research, undefined, world.tuning, world.adminEvents);
    if (planetEconomy.energyRatioNum < planetEconomy.energyRatioDen) deficitPlanets += 1;
    resources += totalResourceValue(planet.resources);
    usedFields += planet.fields - availableFields(planet);
    totalFields += planet.fields;
  }
  const atWar = Object.values(empire.relations).some((relation) => relation.state === 'war');
  const fleet = fleetPower(world, cat, empire);
  const colonyShipCost = unitCost(cat, 'colonyShip');

  return [
    {
      id: 'economy',
      label: 'Développer l’économie',
      summary: `${planets.length} planète(s), ${Math.floor(resources / 1000)} ressources, rendement énergétique ${energyRatio.toFixed(2)}.`,
      costMilli: nextLevelCostMilli(cat, 'metalMine', capital),
      benefit:
        deficitPlanets > 0
          ? 'Prépare la prochaine mine sans aggraver le déficit.'
          : 'Augmente la production de métal dès le prochain niveau.',
      risk: deficitPlanets > 0 ? 'medium' : 'low',
    },
    {
      id: 'military',
      label: 'Renforcer la flotte',
      summary: `Puissance de flotte ${Math.floor(fleet / 1000)}, ${atWar ? 'guerre en cours' : 'aucune guerre'}.`,
      costMilli: unitCost(cat, 'lightFighter').metal * 1000,
      benefit: atWar ? 'Sécurise les fronts ouverts.' : 'Décourage les raids opportunistes.',
      risk: atWar ? 'medium' : 'high',
    },
    {
      id: 'expand',
      label: 'Coloniser',
      summary: `${planets.length - 1}/${colonyLimit(empire)} colonie(s) autorisée(s) par l’astrophysique.`,
      costMilli:
        (colonyShipCost.metal + colonyShipCost.crystal + colonyShipCost.deuterium) * 1000,
      benefit: canColonize(world, empire)
        ? 'Ouvre un nouveau champ de ressources.'
        : 'Aucune colonie disponible sans recherche.',
      risk: 'medium',
    },
    {
      id: 'energy',
      label: 'Régler l’énergie',
      summary: `Rendement ${energyRatio.toFixed(2)}, ${deficitPlanets} planète(s) en déficit.`,
      costMilli: nextLevelCostMilli(cat, 'solarPlant', capital),
      benefit:
        deficitPlanets > 0 ? 'Rétablit la production à 100 %.' : 'Marge pour les prochains bâtiments.',
      risk: 'low',
    },
    {
      id: 'fields',
      label: 'Préserver les champs',
      summary: `${totalFields - usedFields} champ(s) libre(s) sur ${totalFields}.`,
      costMilli: nextLevelCostMilli(cat, 'terraformer', capital),
      benefit: 'Évite la saturation de la capitale.',
      risk: 'low',
    },
  ];
}

/** Vrai si l'objectif choisi reste réalisable au moment de l'appliquer. */
export function directiveGoalAllowed(
  world: World,
  cat: Catalog,
  empire: Empire,
  goal: LlmDirective['goal'],
): boolean {
  if (goal === 'expand') return canColonize(world, empire);
  if (goal === 'fields') {
    const capital = capitalPlanet(world, empire.id);
    const used = capital.fields - availableFields(capital);
    return availableFields(capital) <= 12 || (capital.fields > 0 && used / capital.fields >= 0.85);
  }
  if (goal === 'energy') {
    for (const planet of empirePlanets(world, empire.id)) {
      const economy = computePlanetEconomy(cat, planet, empire.research, undefined, world.tuning, world.adminEvents);
      if (economy.energyRatioNum < economy.energyRatioDen) return true;
    }
    return false;
  }
  return true;
}

export function activeDirective(empire: Empire, now: GameMs): LlmDirective | null {
  const directive = empire.llmDirective;
  if (directive === undefined || directive === null) return null;
  if (directive.expiresAt <= now) return null;
  return directive;
}
