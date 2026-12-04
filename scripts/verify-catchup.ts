import { catalog } from '@ogame/data';
import {
  assertFleetInvariants,
  createWorld,
  DEFAULT_CONFIG,
  Simulation,
  DAY_MS,
} from '../packages/sim/src/index.ts';

type Mode = 'daily' | 'jump' | 'chunks';

function run(seed: number, empires: number, days: number, mode: Mode): string {
  const world = createWorld({ ...DEFAULT_CONFIG, seed, empireCount: empires }, catalog);
  world.plannedEndMs = days * DAY_MS;
  const sim = new Simulation(world, catalog);
  if (mode === 'daily') {
    for (let day = 1; day <= days; day += 1) sim.advanceTo(day * DAY_MS);
  } else if (mode === 'jump') {
    sim.advanceTo(days * DAY_MS);
  } else {
    let t = 0;
    let step = 3;
    while (t < days * DAY_MS) {
      t = Math.min(days * DAY_MS, t + step * DAY_MS);
      sim.advanceTo(t);
      step = (step * 5) % 17;
      if (step === 0) step = 4;
    }
  }
  // Invariant de flotte : aucune flotte avec vaisseaux ne reste sans suite
  // (retour planifié ou stationnement).
  assertFleetInvariants(world);
  return sim.hash();
}

let failures = 0;
for (const seed of [42, 7, 123]) {
  for (const empires of [6, 10]) {
    const days = 365;
    const daily = run(seed, empires, days, 'daily');
    const jump = run(seed, empires, days, 'jump');
    const chunks = run(seed, empires, days, 'chunks');
    const ok = daily === jump && daily === chunks;
    if (!ok) failures += 1;
    process.stdout.write(
      `seed=${seed} empires=${empires} days=${days} ${ok ? 'OK' : 'DIVERGE'} ${daily}\n`,
    );
  }
}
if (failures > 0) {
  process.stderr.write(`Échec : ${failures} divergence(s) de rattrapage.\n`);
  process.exit(1);
}
process.stdout.write('Rattrapage : 18/18 identiques.\n');
