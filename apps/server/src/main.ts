import { loadConfig } from './config.ts';
import { log } from './log.ts';
import { createGameServer } from './server.ts';

const config = loadConfig();
const game = createGameServer(config);
let stopping = false;

async function stop(exitCode = 0): Promise<void> {
  if (stopping) return;
  stopping = true;
  try {
    await game.close();
    log('info', 'server.stop', { exitCode, message: 'arrêt propre, monde sauvegardé' });
    process.exit(exitCode);
  } catch (error) {
    log('error', 'server.stop_failed', {
      message: error instanceof Error ? error.message : String(error),
    });
    process.exit(1);
  }
}

process.on('SIGTERM', () => void stop());
process.on('SIGINT', () => void stop());
process.on('uncaughtException', (error) => {
  log('error', 'process.uncaught_exception', { message: error.message, stack: error.stack });
  void stop(1);
});
process.on('unhandledRejection', (reason) => {
  log('error', 'process.unhandled_rejection', {
    message: reason instanceof Error ? reason.message : String(reason),
  });
});

const port = await game.listen();
log('info', 'server.ready', {
  port,
  dbPath: config.dbPath,
  defaultPseudo: config.defaultPlayerPseudo ?? 'jeff',
  maxOpenWorlds: config.maxOpenWorlds ?? 12,
  message: `écoute sur http://${config.host}:${port}`,
});
log('info', 'server.health_url', {
  message: `santé http://${config.host}:${port}/api/health`,
});
