import type { Catalog } from '@ogame/data';
import {
  computePlanetEconomy,
  planetCapacity,
  planetPowerMilli,
  totalResourceValue,
} from './economy.ts';
import { fleetPowerMilli } from './ai/power.ts';
import { empirePlanets } from './state.ts';
import type { Empire, World } from './types.ts';
import type { DaySnapshot } from './sim.ts';

export interface EmpireReport {
  id: number;
  name: string;
  personality: string;
  planets: number;
  colonies: number;
  power: number;
  peakPower: number;
  resources: number;
  resourcesStart: number;
  powerStart: number;
  ships: number;
  buildings: number;
  researchLevels: number;
  attacksLaunched: number;
  attacksWon: number;
  attacksLost: number;
  shipsBuilt: number;
  shipsLost: number;
  defensesLost: number;
  looted: number;
  lost: number;
  warsDeclared: number;
  energyDeficits: number;
  energyDeficitsCritical: number;
  storageFull: number;
}

export interface ReportSignals {
  expansions: number;
  wars: number;
  battles: number;
  shipsDestroyed: number;
  shortages: number;
  energyDeficits: number;
  energyDeficitsCritical: number;
  healthy: boolean;
}

export interface YearMetrics {
  year: number;
  combats: number;
  warsDeclared: number;
  peacesSigned: number;
  coloniesFounded: number;
  planets: number;
  empiresAlive: number;
  shipsBuilt: number;
  shipsLost: number;
  resourcesLooted: number;
  storageFullEvents: number;
  energyCrises: number;
  energyDeficitsFinal: number;
  frozenEmpires: number;
  averagePower: number;
}

export interface SimulationReport {
  meta: {
    seed: number;
    days: number;
    empires: number;
    hash: string;
    catalogVersion: string;
    nowMs: number;
  };
  totals: {
    planets: number;
    colonies: number;
    shipsAlive: number;
    resources: number;
    power: number;
    combats: number;
    shipsDestroyed: number;
    resourcesLooted: number;
    debrisMetal: number;
    debrisCrystal: number;
    warsDeclared: number;
    peacesSigned: number;
    energyCrises: number;
    aiDecisionErrors: number;
    energyDeficitsFinal: number;
    energyDeficitsCriticalFinal: number;
    overflowLost: { metal: number; crystal: number; deuterium: number };
  };
  /** Aucune conquête dans OGame : liste vide, documentée par `notes`. */
  planetsChangedHands: number[];
  notes: string[];
  empires: EmpireReport[];
  wars: { at: number; text: string }[];
  colonies: { at: number; text: string }[];
  milestones: string[];
  signals: ReportSignals;
  yearly: YearMetrics[];
  text: string;
}

function sumShips(empire: Empire, world: World): number {
  let total = 0;
  for (const planet of empirePlanets(world, empire.id)) {
    for (const count of Object.values(planet.ships)) total += count;
  }
  for (const fleet of world.fleets) {
    if (fleet.ownerId !== empire.id) continue;
    for (const count of Object.values(fleet.ships)) total += count;
  }
  return total;
}
function empireReport(
  world: World,
  cat: Catalog,
  empire: Empire,
  first: DaySnapshot | undefined,
): EmpireReport {
  const planets = empirePlanets(world, empire.id);
  let resources = 0;
  let power = 0;
  let buildings = 0;
  let researchLevels = 0;
  let energyDeficits = 0;
  let energyDeficitsCritical = 0;
  let storageFull = 0;
  for (const planet of planets) {
    resources += totalResourceValue(planet.resources);
    power += Math.floor(planetPowerMilli(cat, planet, empire.research) / 1000);
    for (const level of Object.values(planet.buildings)) buildings += level;
    const economy = computePlanetEconomy(cat, planet, empire.research, undefined, world.tuning, world.adminEvents);
    if (economy.energyRatioNum < economy.energyRatioDen) {
      energyDeficits += 1;
      if (economy.energyRatioNum * 10 < economy.energyRatioDen * 9) energyDeficitsCritical += 1;
    }
    const caps = planetCapacity(cat, planet);
    if (
      planet.resources.metal >= caps.metal ||
      planet.resources.crystal >= caps.crystal ||
      planet.resources.deuterium >= caps.deuterium
    ) {
      storageFull += 1;
    }
  }
  const ships = sumShips(empire, world);
  for (const level of Object.values(empire.research)) researchLevels += level;
  for (const fleet of world.fleets) {
    if (fleet.ownerId !== empire.id) continue;
    power += Math.floor(fleetPowerMilli(cat, fleet.ships, empire.research) / 1000);
  }
  const start = first?.empires.find((entry) => entry.empireId === empire.id);
  const warsDeclared = empire.stats.declaredWars;

  return {
    id: empire.id,
    name: empire.name,
    personality: empire.personality,
    planets: planets.length,
    colonies: planets.filter((planet) => planet.colonizedAt > 0).length,
    power,
    peakPower: empire.stats.peakPower,
    resources,
    resourcesStart: start?.resources ?? 0,
    powerStart: start?.power ?? 0,
    ships,
    buildings,
    researchLevels,
    attacksLaunched: empire.stats.attacksLaunched,
    attacksWon: empire.stats.attacksWon,
    attacksLost: empire.stats.attacksLost,
    shipsBuilt: empire.stats.shipsBuilt,
    shipsLost: empire.stats.shipsLost,
    defensesLost: empire.stats.defensesLost,
    looted: empire.stats.resourcesLooted,
    lost: empire.stats.resourcesLost,
    warsDeclared,
    energyDeficits,
    energyDeficitsCritical,
    storageFull,
  };
}

function formatNumber(value: number): string {
  return value.toLocaleString('fr-FR').replace(/\u202f/g, ' ');
}

function buildYearly(series: readonly DaySnapshot[], days: number): YearMetrics[] {
  if (series.length === 0 || days <= 0) return [];
  const years = Math.ceil(days / 365);
  const result: YearMetrics[] = [];
  for (let year = 1; year <= years; year += 1) {
    const end = year * 365;
    const previousEnd = (year - 1) * 365;
    const last = [...series].reverse().find((snapshot) => snapshot.day <= end);
    if (last === undefined) break;
    const previous =
      [...series].reverse().find((snapshot) => snapshot.day <= previousEnd) ?? series[0];
    if (previous === undefined) break;
    const empires = last.empires;
    const averagePower =
      empires.length === 0
        ? 0
        : Math.floor(empires.reduce((total, empire) => total + empire.power, 0) / empires.length);
    result.push({
      year,
      combats: last.combats - previous.combats,
      warsDeclared: last.warsDeclared - previous.warsDeclared,
      peacesSigned: last.peacesSigned - previous.peacesSigned,
      coloniesFounded: last.coloniesFounded - previous.coloniesFounded,
      planets: empires.reduce((total, empire) => total + empire.planets, 0),
      empiresAlive: empires.filter((empire) => empire.alive).length,
      shipsBuilt: last.shipsBuilt - previous.shipsBuilt,
      shipsLost: last.shipsLost - previous.shipsLost,
      resourcesLooted: last.resourcesLooted - previous.resourcesLooted,
      storageFullEvents: last.storageFullEvents,
      energyCrises: last.energyCrises - previous.energyCrises,
      energyDeficitsFinal: empires.reduce((total, empire) => total + empire.energyDeficitPlanets, 0),
      frozenEmpires: empires.filter(
        (empire) =>
          empire.lastFleetAt === null || last.at - empire.lastFleetAt > 180 * 86_400_000,
      ).length,
      averagePower,
    });
  }
  return result;
}

export function buildReport(
  world: World,
  cat: Catalog,
  series: readonly DaySnapshot[],
  meta: { seed: number; days: number; hash: string },
): SimulationReport {
  const first = series[0];
  const empires = world.empires.map((empire) => empireReport(world, cat, empire, first));
  empires.sort((a, b) => b.power - a.power);

  const overflowLost = { metal: 0, crystal: 0, deuterium: 0 };
  for (const planet of world.planets) {
    overflowLost.metal += planet.overflowLost.metal;
    overflowLost.crystal += planet.overflowLost.crystal;
    overflowLost.deuterium += planet.overflowLost.deuterium;
  }
  const energyDeficitsFinal = empires.reduce((total, empire) => total + empire.energyDeficits, 0);
  const energyDeficitsCriticalFinal = empires.reduce(
    (total, empire) => total + empire.energyDeficitsCritical,
    0,
  );
  const totals = {
    planets: world.planets.length,
    colonies: world.planets.filter((planet) => planet.colonizedAt > 0).length,
    shipsAlive: world.empires.reduce((total, empire) => total + sumShips(empire, world), 0),
    resources: empires.reduce((total, empire) => total + empire.resources, 0),
    power: empires.reduce((total, empire) => total + empire.power, 0),
    combats: world.stats.combats,
    shipsDestroyed: world.stats.shipsDestroyed,
    resourcesLooted: world.stats.resourcesLooted,
    debrisMetal: world.stats.debrisMetal,
    debrisCrystal: world.stats.debrisCrystal,
    warsDeclared: world.stats.warsDeclared,
    peacesSigned: world.stats.peacesSigned,
    energyCrises: world.stats.energyCrises,
    aiDecisionErrors: world.stats.aiDecisionErrors,
    energyDeficitsFinal,
    energyDeficitsCriticalFinal,
    overflowLost,
  };

  const wars = world.journal
    .filter((entry) => entry.kind === 'war' || entry.kind === 'peace')
    .map((entry) => ({ at: entry.at, text: entry.text }));
  const colonies = world.journal
    .filter((entry) => entry.kind === 'colony')
    .map((entry) => ({ at: entry.at, text: entry.text }));

  const shortages =
    empires.reduce((total, empire) => total + empire.energyDeficits, 0) +
    empires.filter((empire) => empire.storageFull > 0).length;

  const signals: ReportSignals = {
    expansions: totals.colonies,
    wars: totals.warsDeclared,
    battles: totals.combats,
    shipsDestroyed: totals.shipsDestroyed,
    shortages,
    energyDeficits: energyDeficitsFinal,
    energyDeficitsCritical: energyDeficitsCriticalFinal,
    healthy:
      meta.days >= 30 &&
      totals.colonies > 0 &&
      totals.warsDeclared > 0 &&
      totals.combats > 0 &&
      totals.shipsDestroyed > 0 &&
      shortages > 0 &&
      energyDeficitsCriticalFinal === 0,
  };

  const notes = [
    'Aucune capture de planète : OGame ne permet pas la conquête par combat (D13) ; les seuls changements de propriété sont les colonies fondées.',
    'Butin compté après clamp de stockage ; le surplus perdu est exposé dans overflowLost.',
    'IA v1 : perception estimée, mémoire bornée, directeur et logistique (phase 4) ; le mode full est un debug A/B.',
    'Les empires ne peuvent pas être éliminés : aucune capture, aucune condition de défaite (Q23/B9).',
  ];
  const yearly = buildYearly(series, meta.days);

  const lines: string[] = [];
  lines.push('=== Simulation OGame Solo ===');
  lines.push(
    `Graine ${meta.seed} · ${meta.days} jours · ${world.empires.length} empires · hash ${meta.hash}`,
  );
  lines.push('');
  lines.push('Empire                    Type          Planètes  Puissance  Ressources  Vaisseaux  Pertes  Déf.  Razzié');
  for (const empire of empires) {
    lines.push(
      [
        empire.name.padEnd(26),
        empire.personality.padEnd(12),
        String(empire.planets).padStart(8),
        formatNumber(empire.power).padStart(10),
        formatNumber(empire.resources).padStart(10),
        formatNumber(empire.ships).padStart(10),
        formatNumber(empire.shipsLost).padStart(7),
        formatNumber(empire.defensesLost).padStart(5),
        formatNumber(empire.looted).padStart(8),
      ].join(' '),
    );
  }
  lines.push('');
  lines.push(
    `Bilan : ${totals.combats} combats, ${formatNumber(totals.shipsDestroyed)} vaisseaux détruits, ` +
      `${formatNumber(totals.resourcesLooted)} ressources créditées, ${totals.colonies} colonies, ` +
      `${totals.warsDeclared} guerres (${totals.peacesSigned} paix).`,
  );
  lines.push(
    `Économie : ${formatNumber(totals.resources)} ressources stockées, ${formatNumber(totals.shipsAlive)} vaisseaux vivants. ` +
      `Déficits énergétiques finaux : ${energyDeficitsFinal} (dont ${energyDeficitsCriticalFinal} critiques). ` +
      `Pertes au plafond : ` +
      `${formatNumber(Math.floor((overflowLost.metal + overflowLost.crystal + overflowLost.deuterium) / 1000))} unités. ` +
      `Erreurs IA : ${totals.aiDecisionErrors}.`,
  );
  if (wars.length > 0) {
    lines.push('');
    lines.push('Chronologie des guerres :');
    for (const war of wars.slice(0, 20)) {
      lines.push(`  J+${(war.at / 86_400_000).toFixed(1)} ${war.text}`);
    }
  }
  if (colonies.length > 0) {
    lines.push('');
    lines.push('Colonisations :');
    for (const colony of colonies.slice(0, 15)) {
      lines.push(`  J+${(colony.at / 86_400_000).toFixed(1)} ${colony.text}`);
    }
  }
  const growth = empires
    .map((empire) => {
      const ratio =
        empire.powerStart > 0
          ? empire.power / empire.powerStart
          : empire.resourcesStart > 0
            ? empire.resources / empire.resourcesStart
            : null;
      return { name: empire.name, ratio, power: empire.power, resources: empire.resources };
    })
    .sort((a, b) => (b.ratio ?? 0) - (a.ratio ?? 0));
  lines.push('');
  lines.push('Croissance (puissance ou ressources finale / initiale) :');
  for (const entry of growth.slice(0, 5)) {
    lines.push(
      `  ${entry.name} : ${entry.ratio === null ? 'n/a' : `×${entry.ratio.toFixed(1)}`} ` +
        `(${formatNumber(entry.power)} puissance, ${formatNumber(entry.resources)} ressources)`,
    );
  }
  lines.push('');
  if (meta.days < 30) {
    lines.push('Verdict : non jugé (moins de 30 jours simulés).');
  } else if (signals.healthy) {
    lines.push(
      'Verdict : monde vivant (expansions, guerres, pertes, tensions économiques, énergie positive).',
    );
  } else {
    lines.push(
      'Verdict : monde plat, à corriger — ' +
        [
          totals.colonies === 0 ? 'aucune colonie' : null,
          totals.warsDeclared === 0 ? 'aucune guerre' : null,
          totals.combats === 0 ? 'aucun combat' : null,
          totals.shipsDestroyed === 0 ? 'aucune perte' : null,
          shortages === 0 ? 'aucune tension économique' : null,
          energyDeficitsFinal > 0 ? `${energyDeficitsFinal} planètes en déficit d'énergie` : null,
        ]
          .filter((value): value is string => value !== null)
          .join(', ') +
        '.',
    );
  }

  return {
    meta: {
      seed: meta.seed,
      days: meta.days,
      empires: world.empires.length,
      hash: meta.hash,
      catalogVersion: cat.version,
      nowMs: world.nowMs,
    },
    totals,
    planetsChangedHands: [],
    notes,
    empires,
    wars,
    colonies,
    milestones: world.milestones,
    signals,
    yearly,
    text: lines.join('\n'),
  };
}
