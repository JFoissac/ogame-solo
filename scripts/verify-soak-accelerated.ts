import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hashWorld } from '@ogame/sim';
import { GameService } from '../apps/server/src/game.ts';

const DAY = 86_400_000;
const dir = mkdtempSync(join(tmpdir(), 'ogame-soak-'));
const dbPath = join(dir, 'world.sqlite');
let clock = Date.UTC(2026, 0, 1);
const now = (): number => clock;

const serviceConfig = () => ({ dbPath, seed: 42, humanEmpireId: 0, now, timeScale: 1 });
let service = new GameService(serviceConfig());
service.newGame({ seed: 42, empireId: 0 }, clock);

const capital = service
  .getWorld()
  .planets.find((planet) => planet.ownerId === 0 && !planet.isMoon);
if (capital === undefined) throw new Error('Capitale absente');
// Setup de test : ressources et stockage confortables, sans toucher aux règles.
capital.resources = { metal: 5_000_000_000, crystal: 5_000_000_000, deuterium: 5_000_000_000 };
capital.buildings.metalStorage = 12;
capital.buildings.crystalStorage = 12;
capital.buildings.deuteriumTank = 12;
// Setup de test, comme les helpers E2E : infrastructure minimale pour tester
// une recherche et une flotte en 7 jours. Aucune règle du moteur n'est modifiée.
capital.buildings.roboticsFactory = 2;
capital.buildings.shipyard = 1;
capital.buildings.researchLab = 1;

const results: { id: string; type: string; ok: boolean; seq: number; message?: string }[] = [];
const send = (id: string, command: Parameters<GameService['command']>[1]): boolean => {
  const result = service.command(id, command, clock);
  results.push({
    id,
    type: command.type,
    ok: result.ok,
    seq: result.seq,
    ...(result.message === undefined ? {} : { message: result.message }),
  });
  return result.ok;
};
const advanceDay = (): void => {
  clock += DAY;
  service.tick(clock);
};

// Jour 1 : recherche Énergie, puis Moteur à combustion au jour 2.
send('research-energy', { type: 'enqueueResearch', researchId: 'energyTechnology' });
advanceDay();
send('research-combustion', { type: 'enqueueResearch', researchId: 'combustionDrive' });
advanceDay();

// Jour 3 : construction d'un chasseur léger.
send('unit-day3', { type: 'enqueueUnit', planetId: capital.id, unitId: 'lightFighter', count: 2 });
advanceDay();

// Jour 4 : une flotte part ; redémarrage serveur juste après le départ.
const foreign = service
  .getWorld()
  .planets.find((planet) => planet.ownerId !== 0 && !planet.isMoon);
let fleetLaunched = false;
if (foreign !== undefined) {
  fleetLaunched = send('fleet-day4', {
    type: 'launchFleet',
    planetId: capital.id,
    mission: 'attack',
    target: { planetId: foreign.id, coord: foreign.coord },
    ships: { lightFighter: 1 },
    cargo: { metal: 0, crystal: 0, deuterium: 0 },
    speedPercent: 100,
  });
}
advanceDay();
const beforeRestart = { hash: service.getHash(), seq: service.getSeq(), nowMs: service.getWorld().nowMs };
const replay = results.find((entry) => entry.ok);
service.close();
service = new GameService(serviceConfig());
const afterRestart = { hash: service.getHash(), seq: service.getSeq(), nowMs: service.getWorld().nowMs };
if (beforeRestart.hash !== afterRestart.hash || beforeRestart.seq !== afterRestart.seq) {
  throw new Error(
    `Redémarrage incohérent : ${JSON.stringify(beforeRestart)} ≠ ${JSON.stringify(afterRestart)}`,
  );
}
let replayOk = false;
if (replay !== undefined) {
  const replayed = service.command(replay.id, { type: 'claimDailyGift' }, clock);
  replayOk = replayed.seq === replay.seq;
}

// Jours 5 et 6 : absence, aucun geste du joueur.
advanceDay();
advanceDay();

// Jour 7 : retour après trois jours manqués, cadeau et pack de retour.
send('gift-day7', { type: 'claimDailyGift' });
send('pack-day7', { type: 'claimReturnPack' });
send('decree-day7', { type: 'chooseDecree', buff: 'production' });
advanceDay();

const world = service.getWorld();
const hash = service.getHash();
if (hashWorld(world) !== hash) throw new Error('Hash mémoire différent du hash calculé');
const acceptedClaims = results.filter(
  (entry) =>
    entry.ok &&
    ['claimDailyGift', 'claimReturnPack', 'claimOrder', 'claimEvent', 'raidPirateNest'].includes(
      entry.type,
    ),
).length;
const retention = world.retention?.['0'];
const totalClaims = retention?.totalClaims ?? 0;

const accepted = results.filter((entry) => entry.ok).length;
const rejected = results.filter((entry) => !entry.ok);
console.log(
  `Refus: ${rejected.length === 0 ? 'aucun' : rejected.map((entry) => `${entry.type} (${entry.message ?? 'sans message'})`).join(' | ')}`,
);
const corruption: string[] = [];
for (const planet of world.planets) {
  for (const [name, value] of Object.entries(planet.resources)) {
    if (!Number.isFinite(value) || value < 0) corruption.push(`ressource ${name} invalide sur ${planet.id}`);
  }
}
if (world.saveVersion !== 7) corruption.push(`saveVersion ${world.saveVersion}`);
if (totalClaims !== acceptedClaims) {
  corruption.push(`double récompense possible : totalClaims ${totalClaims} ≠ ${acceptedClaims} réclamations acceptées`);
}
if (!service.isStarted()) corruption.push('started=false après soak');
if (world.journal.length > 10_000) corruption.push(`journal non borné : ${world.journal.length}`);
if (!fleetLaunched) corruption.push('aucune flotte lancée pendant le soak');
if (!replayOk) corruption.push('rejeu de commandId non idempotent après redémarrage');

console.log(`Dossier: ${dir}`);
console.log(`Jours simulés: 7 + retour (horloge ${(clock - Date.UTC(2026, 0, 1)) / DAY} j)`);
console.log(`Commandes acceptées: ${accepted}, refusées: ${rejected.length}`);
console.log(`Redémarrage au jour 4: hash ${beforeRestart.hash} → ${afterRestart.hash}, seq ${afterRestart.seq}`);
console.log(`Idempotence du rejeu: ${replayOk ? 'OK' : 'ÉCHEC'}`);
console.log(`totalClaims=${totalClaims}, réclamations acceptées=${acceptedClaims}`);
console.log(`Hash final: ${hash}, seq=${service.getSeq()}, jour=${(world.nowMs / DAY).toFixed(2)}`);
console.log(`Corruption détectée: ${corruption.length === 0 ? 'aucune' : corruption.join(' | ')}`);
const fleetStates = world.fleets.map((item) => `${item.id}:${item.status}`);
console.log(`Flotte lancée: ${fleetLaunched ? 'oui' : 'non'} ; flottes restantes: ${fleetStates.length === 0 ? 'aucune' : fleetStates.join(', ')}`);

service.close();
rmSync(dir, { recursive: true, force: true });
if (corruption.length > 0) {
  console.error(`FAIL: ${corruption.length} problème(s)`);
  process.exit(1);
}
console.log('PASS: 7 jours simulés, redémarrage propre, aucune double récompense, état sain.');
