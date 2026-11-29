import { loadConfig } from './config.ts';
import { createGameServer } from './server.ts';

const config = loadConfig();
const game = createGameServer(config);
let stopping = false;

async function stop(): Promise<void> {
  if (stopping) return;
  stopping = true;
  try {
    await game.close();
    console.log('[serveur] arrêt propre, monde sauvegardé.');
    process.exit(0);
  } catch (error) {
    console.error('[serveur] arrêt en erreur :', error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

process.on('SIGTERM', () => void stop());
process.on('SIGINT', () => void stop());

const port = await game.listen();
console.log(`[serveur] écoute sur http://${config.host}:${port} (base ${config.dbPath})`);
console.log(`[serveur] santé http://${config.host}:${port}/api/health`);
