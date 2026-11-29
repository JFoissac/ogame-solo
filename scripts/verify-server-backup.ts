import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { GameService } from '../apps/server/src/game.ts';

const dir = mkdtempSync(join(tmpdir(), 'ogame-backup-'));
const dbPath = join(dir, 'world.sqlite');
const backupPath = join(dir, 'backup.sqlite');
const service = new GameService({ dbPath, seed: 42, humanEmpireId: 0, now: () => 1_000 });
service.command('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', {
  type: 'enqueueBuilding',
  planetId: 1,
  buildingId: 'metalMine',
});
service.close();

const db = new DatabaseSync(dbPath);
db.exec(`VACUUM INTO '${backupPath.replaceAll("'", "''")}'`);
db.close();

copyFileSync(backupPath, dbPath);
const restored = new GameService({ dbPath, seed: 42, humanEmpireId: 0, now: () => 1_000 });
if (restored.getSeq() !== 1) throw new Error(`séquence restaurée ${restored.getSeq()}`);
restored.close();
console.log('sauvegarde VACUUM INTO + restauration : seq 1 conservée');
