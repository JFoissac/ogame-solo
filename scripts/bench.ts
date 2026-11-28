import os from 'node:os';
import { simulate } from '../packages/sim/src/index.ts';

const DAYS = 365;
const EMPIRES = 10;

function run(): { hash: string; ms: number } {
  const started = performance.now();
  const result = simulate({ seed: 42, days: DAYS, empires: EMPIRES, snapshots: false });
  return { hash: result.hash, ms: performance.now() - started };
}

// Warm-up : JIT, caches de formules, allocations.
simulate({ seed: 42, days: 30, empires: EMPIRES, snapshots: false });

const runs = [run(), run(), run()];
const times = runs.map((entry) => entry.ms).sort((a, b) => a - b);
const median = times[1] ?? 0;
const hashes = new Set(runs.map((entry) => entry.hash));
const cpus = os.cpus();

process.stdout.write(
  [
    'Benchmark moteur — 365 jours, 10 empires',
    `CPU          : ${cpus[0]?.model ?? 'inconnu'} (${cpus.length} cœurs)`,
    `RAM          : ${(os.totalmem() / 1024 ** 3).toFixed(1)} Go`,
    `Node         : ${process.version}`,
    `Mesures (ms) : ${runs.map((entry) => entry.ms.toFixed(0)).join(', ')}`,
    `Médiane      : ${median.toFixed(0)} ms`,
    `Hash         : ${[...hashes].join(', ')}`,
    '',
  ].join('\n'),
);

if (hashes.size !== 1) {
  process.stderr.write('Échec : les trois exécutions ne produisent pas le même hash.\n');
  process.exit(1);
}
if (median > 6_000) {
  process.stderr.write(`Échec : médiane ${median.toFixed(0)} ms > plafond 6000 ms.\n`);
  process.exit(1);
}
