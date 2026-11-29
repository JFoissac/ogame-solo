import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const password = 'crash-test-password';
const port = 8792;
const dataDir = mkdtempSync(join(tmpdir(), 'ogame-crash-'));
const env = {
  ...process.env,
  GAME_PASSWORD: password,
  PORT: String(port),
  DATA_DIR: dataDir,
  GAME_TIME_SCALE: '1',
};
const tsx = join(process.cwd(), 'node_modules/tsx/dist/cli.mjs');
let child: ChildProcess | null = null;

function start(): Promise<void> {
  child = spawn(process.execPath, [tsx, 'apps/server/src/main.ts'], {
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('serveur non prêt')), 20_000);
    child?.stdout?.on('data', (chunk: Buffer) => {
      if (chunk.toString().includes('écoute sur')) {
        clearTimeout(timer);
        resolve();
      }
    });
    child?.stderr?.on('data', (chunk: Buffer) => process.stderr.write(chunk));
    child?.on('exit', (code) => {
      if (code !== null && code !== 0) reject(new Error(`serveur sorti ${code}`));
    });
  });
}

async function stopHard(): Promise<void> {
  if (child === null) return;
  const exited = new Promise<void>((resolve) => child?.once('exit', () => resolve()));
  child.kill('SIGKILL');
  await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 2_000))]);
  child = null;
}

async function login(): Promise<string> {
  const response = await fetch(`http://127.0.0.1:${port}/api/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  if (!response.ok) throw new Error(`login ${response.status}`);
  return response.headers.get('set-cookie')?.split(';')[0] ?? '';
}

async function world(cookie: string): Promise<{ seq: number; hash: string }> {
  const response = await fetch(`http://127.0.0.1:${port}/api/world`, {
    headers: { Cookie: cookie },
  });
  if (!response.ok) throw new Error(`world ${response.status}`);
  return (await response.json()) as { seq: number; hash: string };
}

await start();
const cookie = await login();
const before = await world(cookie);
const command = await fetch(`http://127.0.0.1:${port}/api/command`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Cookie: cookie },
  body: JSON.stringify({
    commandId: '99999999-9999-4999-8999-999999999999',
    command: { type: 'enqueueBuilding', planetId: 1, buildingId: 'metalMine' },
  }),
});
if (!command.ok) throw new Error(`commande ${command.status} ${await command.text()}`);
const afterCommand = await world(cookie);
await stopHard();
await start();
const restartedCookie = await login();
const afterRestart = await world(restartedCookie);
console.log(JSON.stringify({ before, afterCommand, afterRestart }, null, 2));
if (afterRestart.seq !== afterCommand.seq) {
  throw new Error('séquence perdue après kill -9');
}
// Le monde a rattrapé le temps écoulé : le hash courant peut différer. La
// preuve d'idempotence est le doublon de commandId, qui ne doit pas rejouer.
const duplicate = await fetch(`http://127.0.0.1:${port}/api/command`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Cookie: restartedCookie },
  body: JSON.stringify({
    commandId: '99999999-9999-4999-8999-999999999999',
    command: { type: 'enqueueBuilding', planetId: 1, buildingId: 'metalMine' },
  }),
});
const duplicateBody = (await duplicate.json()) as { ok: boolean; seq: number };
if (!duplicate.ok || duplicateBody.seq !== afterCommand.seq) {
  throw new Error('commande rejouée après kill -9');
}
await stopHard();
console.log('kill -9 : commande validée conservée');
