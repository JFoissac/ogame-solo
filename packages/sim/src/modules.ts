import type { Catalog, Cost } from '@ogame/data';
import { resourcesAtLeast, subtractResources } from './economy.ts';
import { toMilli } from './formulas.ts';
import { accruePlanetWithRetention } from './retention.ts';
import { capitalPlanet } from './rules.ts';
import type {
  Empire,
  EmpireModuleId,
  MicroModuleId,
  Planet,
  PlanetModuleId,
  World,
} from './types.ts';

export interface MicroModuleDef {
  readonly id: MicroModuleId;
  readonly scope: 'planet' | 'empire';
  readonly screen: 'buildings' | 'research';
  readonly name: string;
  readonly bonusLabel: string;
  readonly maxLevel: number;
  readonly baseCost: Cost;
  readonly effectPerLevelPct: number;
}

export const MICRO_MODULES: Readonly<Record<MicroModuleId, MicroModuleDef>> = {
  calibratedDrills: {
    id: 'calibratedDrills',
    scope: 'planet',
    screen: 'buildings',
    name: 'Foreuses calibrées',
    bonusLabel: '+2 % Métal / palier',
    maxLevel: 5,
    baseCost: { metal: 600, crystal: 200, deuterium: 0 },
    effectPerLevelPct: 2,
  },
  crystalLens: {
    id: 'crystalLens',
    scope: 'planet',
    screen: 'buildings',
    name: 'Optiques de raffinage',
    bonusLabel: '+2 % Cristal / palier',
    maxLevel: 5,
    baseCost: { metal: 500, crystal: 350, deuterium: 0 },
    effectPerLevelPct: 2,
  },
  compressedCargo: {
    id: 'compressedCargo',
    scope: 'empire',
    screen: 'research',
    name: 'Soutes compressées',
    bonusLabel: '+5 % soute cargos / palier',
    maxLevel: 5,
    baseCost: { metal: 800, crystal: 600, deuterium: 0 },
    effectPerLevelPct: 5,
  },
  scanAlgorithm: {
    id: 'scanAlgorithm',
    scope: 'empire',
    screen: 'research',
    name: 'Algorithme de scan',
    bonusLabel: '+2 % bonus expédition / palier',
    maxLevel: 5,
    baseCost: { metal: 700, crystal: 700, deuterium: 150 },
    effectPerLevelPct: 2,
  },
};

export const MICRO_MODULE_IDS: readonly MicroModuleId[] = [
  'calibratedDrills',
  'crystalLens',
  'compressedCargo',
  'scanAlgorithm',
];

export function isMicroModuleId(id: string): id is MicroModuleId {
  return Object.hasOwn(MICRO_MODULES, id);
}

/** Niveau courant d'un micro-module (0 si absent). */
export function microModuleLevel(
  id: MicroModuleId,
  planet: Planet | undefined,
  empire: Empire | undefined,
): number {
  const def = MICRO_MODULES[id];
  if (def.scope === 'planet') {
    return planet?.modules?.[id as PlanetModuleId] ?? 0;
  }
  return empire?.modules?.[id as EmpireModuleId] ?? 0;
}

/** Coût du prochain palier d'un micro-module (`baseCost × 2^currentLevel`). */
export function microModuleCost(id: MicroModuleId, currentLevel: number): Cost {
  const def = MICRO_MODULES[id];
  const mult = 2 ** Math.max(0, Math.floor(currentLevel));
  return {
    metal: def.baseCost.metal * mult,
    crystal: def.baseCost.crystal * mult,
    deuterium: def.baseCost.deuterium * mult,
  };
}

/** Bonus de capacité de soute de l'empire en pourcentage (`+5 %` par palier). */
export function cargoBonusPctOf(empire: Empire | undefined): number {
  return (empire?.modules?.compressedCargo ?? 0) * MICRO_MODULES.compressedCargo.effectPerLevelPct;
}

/** Bonus d'expédition de l'empire en pourcentage (`+2 %` par palier). */
export function expeditionScanBonusPctOf(empire: Empire | undefined): number {
  return (empire?.modules?.scanAlgorithm ?? 0) * MICRO_MODULES.scanAlgorithm.effectPerLevelPct;
}

export interface ModuleCheck {
  readonly ok: boolean;
  readonly reason?: string;
  readonly level: number;
  readonly maxLevel: number;
  readonly cost: Cost;
}

export function checkBuyModule(
  world: World,
  cat: Catalog,
  empire: Empire,
  planet: Planet | undefined,
  id: MicroModuleId,
): ModuleCheck {
  const def = MICRO_MODULES[id];
  const payingPlanet = def.scope === 'planet' ? planet : capitalPlanet(world, empire.id);
  if (payingPlanet === undefined) {
    return {
      ok: false,
      reason: 'planète inconnue',
      level: 0,
      maxLevel: def.maxLevel,
      cost: def.baseCost,
    };
  }
  const level = microModuleLevel(id, payingPlanet, empire);
  const cost = microModuleCost(id, level);
  if (level >= def.maxLevel) {
    return { ok: false, reason: 'niveau maximal atteint', level, maxLevel: def.maxLevel, cost };
  }
  accruePlanetWithRetention(world, cat, payingPlanet, empire.research, world.nowMs);
  if (!resourcesAtLeast(payingPlanet.resources, toMilli(cost))) {
    return { ok: false, reason: 'ressources insuffisantes', level, maxLevel: def.maxLevel, cost };
  }
  return { ok: true, level, maxLevel: def.maxLevel, cost };
}

/** Installe instantanément (1 clic, sans file) le prochain palier du micro-module. */
export function buyModule(
  world: World,
  cat: Catalog,
  empire: Empire,
  planet: Planet | undefined,
  id: MicroModuleId,
): number {
  const def = MICRO_MODULES[id];
  const payingPlanet = def.scope === 'planet' ? planet : capitalPlanet(world, empire.id);
  const check = checkBuyModule(world, cat, empire, payingPlanet, id);
  if (!check.ok || payingPlanet === undefined) {
    throw new Error(`buyModule(${id}): ${check.reason ?? 'refusé'}`);
  }
  subtractResources(payingPlanet.resources, toMilli(check.cost));
  const nextLevel = check.level + 1;
  if (def.scope === 'planet') {
    const current = payingPlanet.modules ?? {};
    payingPlanet.modules = { ...current, [id]: nextLevel };
  } else {
    const current = empire.modules ?? {};
    empire.modules = { ...current, [id]: nextLevel };
  }
  return nextLevel;
}
