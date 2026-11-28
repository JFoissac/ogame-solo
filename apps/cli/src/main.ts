import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { catalog } from '@ogame/data';
import { buildReport, simulate } from '@ogame/sim';

interface CliOptions {
  seed: number;
  days: number;
  empires: number;
  out: string;
  quiet: boolean;
  player: number | null;
  aiPerception: 'estimated' | 'full';
  aiDirector: boolean;
}

function parseNumber(name: string, raw: string | undefined, fallback: number, min: number, max: number): number {
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`--${name} doit être un entier entre ${min} et ${max} (reçu ${raw})`);
  }
  return value;
}

function parseCli(): CliOptions {
  const { values } = parseArgs({
    options: {
      seed: { type: 'string', short: 's' },
      days: { type: 'string', short: 'd' },
      empires: { type: 'string', short: 'e' },
      out: { type: 'string', short: 'o' },
      player: { type: 'string', short: 'p' },
      'ai-perception': { type: 'string' },
      'no-director': { type: 'boolean', default: false },
      quiet: { type: 'boolean', short: 'q', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
    allowPositionals: false,
  });
  if (values.help === true) {
    printHelp();
    process.exit(0);
  }
  const seed = parseNumber('seed', values.seed, 42, 0, 2_147_483_647);
  const days = parseNumber('days', values.days, 365, 1, 3650);
  const empires = parseNumber('empires', values.empires, 10, 1, 10);
  let player: number | null = null;
  if (values.player !== undefined) {
    player = parseNumber('player', values.player, 0, 0, empires - 1);
  }
  const perceptionRaw = values['ai-perception'] ?? 'estimated';
  if (perceptionRaw !== 'estimated' && perceptionRaw !== 'full') {
    throw new Error('--ai-perception doit valoir estimated ou full');
  }
  const out = values.out ?? `out/run-${seed}.json`;
  return {
    seed,
    days,
    empires,
    out,
    quiet: values.quiet === true,
    player,
    aiPerception: perceptionRaw,
    aiDirector: values['no-director'] !== true,
  };
}

function printHelp(): void {
  process.stdout.write(
    [
      'Usage : pnpm sim -- --seed 42 --days 365 --empires 10 --out out/run-42.json',
      '',
      '  --seed     graine entière (défaut 42)',
      '  --days     jours simulés (défaut 365)',
      '  --empires  nombre d’empires IA, 1 à 10 (défaut 10)',
      '  --player   id de l’empire joueur, 0 à empires-1 (défaut aucun)',
      '  --ai-perception estimated|full  perception IA (full = debug A/B)',
      '  --no-director  désactive le directeur anti-stagnation',
      '  --out      fichier JSON de sortie (défaut out/run-<seed>.json)',
      '  --quiet    n’affiche pas le rapport, écrit seulement le fichier',
      '',
    ].join('\n'),
  );
}

async function main(): Promise<void> {
  const options = parseCli();
  const started = performance.now();
  const run = simulate({
    seed: options.seed,
    days: options.days,
    empires: options.empires,
    humanEmpireId: options.player,
    aiPerception: options.aiPerception,
    aiDirector: options.aiDirector,
  });
  const simulated = performance.now();
  const report = buildReport(run.world, catalog, run.series, {
    seed: options.seed,
    days: options.days,
    hash: run.hash,
  });
  const reported = performance.now();

  const output = {
    meta: report.meta,
    signals: report.signals,
    totals: report.totals,
    notes: report.notes,
    planetsChangedHands: report.planetsChangedHands,
    empires: report.empires,
    series: run.series,
    yearly: report.yearly,
    wars: report.wars,
    colonies: report.colonies,
    milestones: report.milestones,
    journal: run.world.journal,
    combats: run.world.combats,
    finalState: { ...run.world, journal: [] },
  };
  const path = resolve(options.out);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(output, null, 2), 'utf8');
  const written = performance.now();

  if (!options.quiet) {
    process.stdout.write(`${report.text}\n\n`);
    process.stdout.write(
      [
        `Temps : simulation ${(simulated - started).toFixed(0)} ms, rapport ${(reported - simulated).toFixed(0)} ms, écriture ${(written - reported).toFixed(0)} ms.`,
        `Sortie : ${path}`,
        `Hash : ${run.hash}`,
        '',
      ].join('\n'),
    );
  } else {
    process.stdout.write(`${run.hash}\n`);
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`Erreur : ${message}\n`);
  process.exit(1);
});
