import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { catalog } from '@ogame/data';
import {
  buildReport,
  createSimulation,
  DAY_MS,
  hashWorld,
  snapshotDay,
  type DaySnapshot,
  type SimulationReport,
  type World,
} from '../packages/sim/src/index.ts';

interface Baseline {
  seed7: { overflowUnits: number };
  seed42: { overflowUnits: number };
}

interface AllianceSpan {
  pair: string;
  startDay: number;
  endDay: number;
}

interface SeedResult {
  seed: number;
  hash: string;
  ms: number;
  series: DaySnapshot[];
  world: World;
  report: SimulationReport;
  alliances: AllianceSpan[];
}

function readBaseline(): Baseline {
  return JSON.parse(readFileSync('scripts/decade-baseline.json', 'utf8')) as Baseline;
}

function runSeed(seed: number, director = true): SeedResult {
  const started = performance.now();
  const { sim, world } = createSimulation({ seed, days: 3650, empires: 10, aiDirector: director });
  world.plannedEndMs = 3650 * DAY_MS;
  const series: DaySnapshot[] = [snapshotDay(world, catalog, 0)];
  const alliances = new Map<string, AllianceSpan>();
  sim.advanceTo(0);
  for (let day = 1; day <= 3650; day += 1) {
    sim.advanceTo(day * DAY_MS);
    series.push(snapshotDay(world, catalog, day));
    for (const empire of world.empires) {
      for (const [otherId, relation] of Object.entries(empire.relations)) {
        const pair = [empire.id, Number(otherId)].sort((a, b) => a - b).join('-');
        const active = relation.state === 'alliance';
        const current = alliances.get(pair);
        if (active && current === undefined) {
          alliances.set(pair, { pair, startDay: day, endDay: day });
        } else if (active && current !== undefined) {
          current.endDay = day;
        } else if (!active && current !== undefined && current.endDay < day - 1) {
          // fermée : conservée comme span
        }
      }
    }
  }
  const hash = hashWorld(world);
  const report = buildReport(world, catalog, series, { seed, days: 3650, hash });
  return {
    seed,
    hash,
    ms: performance.now() - started,
    series,
    world,
    report,
    alliances: [...alliances.values()],
  };
}

function maxCombatGapDays(series: DaySnapshot[], afterDay = 365): number {
  let last = afterDay;
  let maxGap = 0;
  let previous = series[afterDay]?.combats ?? 0;
  for (let day = afterDay + 1; day < series.length; day += 1) {
    const snapshot = series[day];
    if (snapshot === undefined) continue;
    if (snapshot.combats > previous) {
      maxGap = Math.max(maxGap, day - last);
      last = day;
    }
    previous = snapshot.combats;
  }
  return Math.max(maxGap, series.length - 1 - last);
}

function checkSeed(seed: number, result: SeedResult, baseline: Baseline): string[] {
  const failures: string[] = [];
  const yearly = result.report.yearly;
  const years4to10 = yearly.filter((year) => year.year >= 4);
  for (const year of years4to10) {
    if (year.combats < 20) failures.push(`seed ${seed} année ${year.year}: ${year.combats} combats < 20`);
  }
  const gap = maxCombatGapDays(result.series);
  if (gap > 180) failures.push(`seed ${seed}: ${gap} jours sans combat après J365`);

  const year5 = result.series.find((snapshot) => snapshot.day === 1825);
  const year10 = result.series.find((snapshot) => snapshot.day === 3650);
  if (year5 !== undefined) {
    const nanite = year5.empires.filter((empire) => empire.nanite >= 1).length;
    if (nanite < 5) failures.push(`seed ${seed} année 5: ${nanite}/10 Nanite/Terraformeur < 5`);
  }
  if (year10 !== undefined) {
    const nanite = year10.empires.filter((empire) => empire.nanite >= 1).length;
    if (nanite < 7) failures.push(`seed ${seed} année 10: ${nanite}/10 Nanite/Terraformeur < 7`);
    const planets = year10.empires.reduce((total, empire) => total + empire.planets, 0);
    const deficits = year10.empires.reduce(
      (total, empire) => total + empire.energyDeficitPlanets,
      0,
    );
    if (planets > 0 && deficits / planets >= 0.2) {
      failures.push(`seed ${seed} année 10: ${deficits}/${planets} planètes en déficit >= 20%`);
    }
    for (const empire of year10.empires) {
      if (empire.fieldsAvailable < 1 && empire.nanite === 0) {
        failures.push(`seed ${seed}: capitale de ${empire.name} à 0 champ sans Nanite`);
      }
      if (empire.negativeResources) {
        failures.push(`seed ${seed}: ressources négatives chez ${empire.name}`);
      }
    }
  }
  for (let day = 365; day < result.series.length; day += 365) {
    const snapshot = result.series[day];
    if (snapshot === undefined) continue;
    for (const empire of snapshot.empires) {
      if (
        empire.lastFleetAt === null ||
        snapshot.at - empire.lastFleetAt > 365 * DAY_MS
      ) {
        failures.push(`seed ${seed} J${day}: ${empire.name} n’a pas lancé de flotte depuis 1 an`);
      }
    }
  }
  const overflow =
    result.report.totals.overflowLost.metal +
    result.report.totals.overflowLost.crystal +
    result.report.totals.overflowLost.deuterium;
  const overflowUnits = overflow / 1000;
  const base = seed === 7 ? baseline.seed7.overflowUnits : baseline.seed42.overflowUnits;
  if (overflowUnits > base * 0.5) {
    failures.push(
      `seed ${seed}: overflow ${Math.round(overflowUnits)} > 50% baseline ${Math.round(base)}`,
    );
  }
  if (result.report.totals.aiDecisionErrors !== 0) {
    failures.push(`seed ${seed}: ${result.report.totals.aiDecisionErrors} erreurs IA`);
  }
  if (result.report.totals.warsDeclared / 10 < 1) {
    failures.push(`seed ${seed}: moins d’une guerre par an en moyenne`);
  }
  if (result.report.totals.peacesSigned / 10 < 1) {
    failures.push(`seed ${seed}: moins d’une paix par an en moyenne`);
  }
  const durable = result.alliances.some((span) => span.endDay - span.startDay >= 30);
  if (!durable) failures.push(`seed ${seed}: aucune alliance durable >= 30 jours`);
  if (result.ms > 90_000) failures.push(`seed ${seed}: ${Math.round(result.ms)} ms > 90 s`);
  return failures;
}

const baseline = readBaseline();
const results = [runSeed(7), runSeed(42)];
const failures: string[] = [];
for (const result of results) {
  failures.push(...checkSeed(result.seed, result, baseline));
}

// Déterminisme de la graine 7 : même hash sur un second run.
const replayStarted = performance.now();
const replay = runSeed(7);
if (replay.hash !== results[0]?.hash) {
  failures.push(`seed 7: hash instable ${results[0]?.hash} ≠ ${replay.hash}`);
}
if (performance.now() - replayStarted > 90_000) {
  failures.push(`seed 7 replay: ${Math.round(performance.now() - replayStarted)} ms > 90 s`);
}

// A/B directeur : le directeur doit produire plus de combats dans les années 4-10
// sur au moins une graine, sinon l'effet nul est documenté (pas maquillé).
const combatsYears4To10 = (result: SeedResult): number =>
  result.report.yearly
    .filter((year) => year.year >= 4)
    .reduce((total, year) => total + year.combats, 0);
const without7 = runSeed(7, false);
const without42 = runSeed(42, false);
const first = results[0];
const second = results[1];
if (first === undefined || second === undefined) throw new Error('résultats décennaux absents');
const directorEffects = {
  7: combatsYears4To10(first) - combatsYears4To10(without7),
  42: combatsYears4To10(second) - combatsYears4To10(without42),
} as const;

mkdirSync('out', { recursive: true });
for (const result of results) {
  writeFileSync(
    `out/decade-${result.seed}.json`,
    JSON.stringify(
      {
        seed: result.seed,
        hash: result.hash,
        ms: Math.round(result.ms),
        yearly: result.report.yearly,
        alliances: result.alliances.filter((span) => span.endDay - span.startDay >= 30),
        totals: result.report.totals,
        signals: result.report.signals,
        directorEffect: directorEffects[result.seed as 7 | 42],
      },
      null,
      2,
    ),
    'utf8',
  );
}

process.stdout.write(
  [
    'Vérification décennale — 10 empires, 3 650 jours',
    ...results.map(
      (result) =>
        `seed ${result.seed}: ${Math.round(result.ms)} ms, hash ${result.hash}, ` +
        `${result.report.totals.combats} combats, ${result.report.yearly.filter((y) => y.year >= 4).map((y) => y.combats).join('/')} combats années 4-10`,
    ),
    `A/B directeur (années 4-10): seed 7 delta ${directorEffects[7]}, seed 42 delta ${directorEffects[42]}`,
    failures.length === 0 ? 'Décennie : PASS' : `Décennie : FAIL (${failures.length})`,
    ...failures.map((failure) => `  - ${failure}`),
    '',
  ].join('\n'),
);

if (failures.length > 0) process.exit(1);
