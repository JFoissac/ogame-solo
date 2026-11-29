import { catalog } from '@ogame/data';
import {
  activeFleetCount,
  createWorld,
  DAY_MS,
  DEFAULT_CONFIG,
  fleetSlots,
  hashWorld,
  maybeCreateMoon,
  Simulation,
  type World,
} from '../packages/sim/src/index.ts';

const DAYS = 30;
const SEED = 7;

function forceMoon(world: World, planetId: number): void {
  const planet = world.planets.find((item) => item.id === planetId);
  if (planet === undefined) return;
  for (let combatId = 1; combatId < 5_000; combatId += 1) {
    if (maybeCreateMoon(world, planet, 2_000_000, 0, combatId) !== null) return;
  }
  throw new Error('verify-moons: impossible de créer une lune');
}

function checkWorld(world: World, tag: string, failures: string[]): void {
  const planetIds = new Set(world.planets.map((planet) => planet.id));
  if (planetIds.size !== world.planets.length) failures.push(`${tag}: planetes dupliquées`);
  const fleetIds = new Set(world.fleets.map((fleet) => fleet.id));
  if (fleetIds.size !== world.fleets.length) failures.push(`${tag}: flottes dupliquées`);
  for (const planet of world.planets) {
    if (world.empires[planet.ownerId] === undefined) {
      failures.push(`${tag}: planète ${planet.id} sans empire`);
    }
  }
  for (const fleet of world.fleets) {
    if (world.empires[fleet.ownerId] === undefined) {
      failures.push(`${tag}: flotte ${fleet.id} sans empire`);
    }
    if (!planetIds.has(fleet.originPlanetId)) {
      failures.push(`${tag}: flotte ${fleet.id} d’origine orpheline ${fleet.originPlanetId}`);
    }
    if (fleet.targetPlanetId !== null && !planetIds.has(fleet.targetPlanetId)) {
      failures.push(`${tag}: flotte ${fleet.id} de cible orpheline ${fleet.targetPlanetId}`);
    }
  }
  for (const event of world.queue) {
    switch (event.kind) {
      case 'buildingDone':
      case 'shipyardDone':
        if (!planetIds.has(event.planetId)) failures.push(`${tag}: événement ${event.kind} orphelin`);
        break;
      case 'fleetArrive':
      case 'fleetReturn':
        if (!fleetIds.has(event.fleetId)) failures.push(`${tag}: événement ${event.kind} orphelin`);
        break;
      case 'researchDone':
      case 'aiOps':
      case 'aiStrategy':
      case 'aiDiplomacy':
        if (world.empires[event.empireId] === undefined) {
          failures.push(`${tag}: événement ${event.kind} orphelin`);
        }
        break;
      case 'director':
        break;
    }
  }
  for (const empire of world.empires) {
    if (activeFleetCount(world, empire.id) > fleetSlots(empire)) {
      failures.push(`${tag}: slot perdu pour ${empire.name}`);
    }
  }
}

function run(): { hash: string; combats: number; moons: number } {
  const world = createWorld({ ...DEFAULT_CONFIG, seed: SEED, empireCount: 10 }, catalog);
  world.plannedEndMs = DAYS * DAY_MS;
  // Garantit des lunes dans le scénario sans attendre un jet de chance.
  for (const empire of world.empires) {
    if (empire.id % 2 !== 0) continue;
    const home = world.planets.find((planet) => planet.ownerId === empire.id && !planet.isMoon);
    if (home !== undefined) forceMoon(world, home.id);
  }
  const sim = new Simulation(world, catalog);
  const failures: string[] = [];
  for (let day = 1; day <= DAYS; day += 1) {
    sim.advanceTo(day * DAY_MS);
    checkWorld(world, `J${day}`, failures);
  }
  if (failures.length > 0) {
    process.stdout.write(`${failures.slice(0, 20).join('\n')}\n`);
    process.exit(1);
  }
  if (world.combats.length === 0) {
    process.stderr.write('verify-moons: aucun combat en 30 jours\n');
    process.exit(1);
  }
  const moons = world.planets.filter((planet) => planet.isMoon).length;
  if (moons === 0) {
    process.stderr.write('verify-moons: aucune lune\n');
    process.exit(1);
  }
  return { hash: hashWorld(world), combats: world.stats.combats, moons };
}

const first = run();
const second = run();
const failures: string[] = [];
if (first.hash !== second.hash) {
  failures.push(`hash instable ${first.hash} ≠ ${second.hash}`);
}
process.stdout.write(
  [
    'Vérification lunes — 10 empires, 30 jours',
    `Run 1 : ${first.combats} combats, ${first.moons} lune(s), hash ${first.hash}`,
    `Run 2 : ${second.combats} combats, ${second.moons} lune(s), hash ${second.hash}`,
    failures.length === 0
      ? '30 jours avec lunes et combats : PASS (aucun slot perdu, aucun événement orphelin)'
      : `30 jours : FAIL (${failures.join(' ; ')})`,
    '',
  ].join('\n'),
);
if (failures.length > 0) process.exit(1);
