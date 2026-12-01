import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { GameService } from '../apps/server/src/game.ts';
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

const engineOk = hashes.size === 1 && median <= 6_000;

// ---------------------------------------------------------------------------
// Rattrapage serveur : 30 jours en un tick (seuil S1-C2, hors pnpm test).
// ---------------------------------------------------------------------------
function catchupOnce(): number {
  const dbPath = join(tmpdir(), `bench-catchup-${randomUUID()}.db`);
  let now = 1_000_000;
  const warm = new GameService({ dbPath, seed: 42, humanEmpireId: 0, now: () => now });
  warm.tick(now + 5 * 86_400_000);
  warm.close();
  rmSync(dbPath, { force: true });

  const db2 = join(tmpdir(), `bench-catchup-${randomUUID()}.db`);
  const service = new GameService({ dbPath: db2, seed: 42, humanEmpireId: 0, now: () => now });
  now += 30 * 86_400_000;
  const started = performance.now();
  service.tick(now);
  const ms = performance.now() - started;
  service.close();
  rmSync(db2, { force: true });
  return ms;
}

const catchups = [catchupOnce(), catchupOnce(), catchupOnce()].sort((a, b) => a - b);
const catchupMedian = catchups[1] ?? 0;
process.stdout.write(
  [
    'Rattrapage serveur — 30 jours en un tick',
    `Mesures (ms) : ${catchups.map((value) => value.toFixed(0)).join(', ')}`,
    `Médiane      : ${catchupMedian.toFixed(0)} ms (plafond 2000 ms)`,
    '',
  ].join('\n'),
);
const catchupOk = catchupMedian <= 2_000;
if (hashes.size !== 1) {
  process.stderr.write('Échec : les trois exécutions ne produisent pas le même hash.\n');
}
if (!engineOk) {
  process.stderr.write(`Échec : médiane moteur ${median.toFixed(0)} ms > plafond 6000 ms.\n`);
}
if (!catchupOk) {
  process.stderr.write(
    `Échec : rattrapage médian ${catchupMedian.toFixed(0)} ms > plafond 2000 ms.\n`,
  );
}
if (!engineOk || !catchupOk) process.exit(1);
