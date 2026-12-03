import { loadLlmConfig, type LlmConfig } from './llm/config.ts';
import { normalizePseudo } from './players.ts';

export interface ServerConfig {
  port: number;
  host: string;
  dataDir: string;
  dbPath: string;
  /** Pseudo rattaché à la base historique `world.sqlite`. */
  defaultPlayerPseudo?: string;
  /** Nombre maximal de bases ouvertes simultanément (cache LRU). */
  maxOpenWorlds?: number;
  /** Nombre maximal de bases de joueurs stockées sous <dataDir>/worlds. */
  maxWorlds?: number;
  password: string;
  /** GAME_OPEN_ACCESS=1 : acces public temporaire sans mot de passe (Donwar). */
  openAccess?: boolean;
  timeScale: number;
  /** Origines autorisées pour le WebSocket ; le développement Vite est inclus. */
  allowedOrigins: string[];
  secureCookie: boolean;
  /** LLM optionnel ; absent = worker désactivé (tests, local sans clé). */
  llm?: LlmConfig;
  /**
   * Jeton du endpoint d'exploitation `/api/metrics`. Absent = endpoint
   * désactivé, même en accès libre : les métriques ne sont jamais publiques
   * par accident.
   */
  opsToken?: string;
  /** Horloge injectable (tests et vérification de restauration). */
  now?: () => number;
}

function required(env: NodeJS.ProcessEnv, key: string): string {
  const value = env[key];
  if (value === undefined || value.trim().length === 0) {
    throw new Error(`Configuration serveur incomplète : ${key} est obligatoire`);
  }
  return value;
}

function integer(env: NodeJS.ProcessEnv, key: string, fallback: number): number {
  const raw = env[key];
  if (raw === undefined || raw.length === 0) return fallback;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`Configuration serveur invalide : ${key} doit être un entier positif`);
  }
  return parsed;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const password = required(env, 'GAME_PASSWORD');
  const openAccess = env['GAME_OPEN_ACCESS'] === '1';
  const port = integer(env, 'PORT', 8787);
  const dataDir = env['DATA_DIR']?.trim() || 'data';
  const dbPath = env['DB_PATH']?.trim() || `${dataDir}/world.sqlite`;
  const defaultPlayerPseudo = normalizePseudo(env['DEFAULT_PLAYER_PSEUDO']?.trim() || 'jeff');
  if (defaultPlayerPseudo === null) {
    throw new Error(
      'Configuration serveur invalide : DEFAULT_PLAYER_PSEUDO doit faire 2 à 24 caractères [a-z0-9_-].',
    );
  }
  const maxOpenWorlds = integer(env, 'MAX_OPEN_WORLDS', 12);
  const maxWorlds = integer(env, 'MAX_WORLDS', 300);
  const timeScale = integer(env, 'GAME_TIME_SCALE', 1);
  const origin = env['PUBLIC_ORIGIN']?.trim();
  const allowedOrigins = [
    ...(origin === undefined ? [] : [origin]),
    'http://127.0.0.1:8787',
    'http://localhost:8787',
    'http://127.0.0.1:5173',
    'http://localhost:5173',
    'http://127.0.0.1:5174',
    'http://localhost:5174',
  ];
  return {
    port,
    host: env['HOST']?.trim() || '127.0.0.1',
    dataDir,
    dbPath,
    defaultPlayerPseudo,
    maxOpenWorlds,
    maxWorlds,
    password,
    openAccess,
    timeScale,
    allowedOrigins,
    secureCookie:
      env['NODE_ENV'] === 'production' && (env['PUBLIC_ORIGIN'] ?? '').startsWith('https://'),
    llm: loadLlmConfig(env),
    ...(env['OPS_TOKEN']?.trim() ? { opsToken: env['OPS_TOKEN'].trim() } : {}),
  };
}
