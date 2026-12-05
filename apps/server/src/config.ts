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
  /** Panneau admin ; absent tant que ADMIN_ENABLED n'est pas `1`. */
  admin?: AdminConfig;
  /** Horloge injectable (tests et vérification de restauration). */
  now?: () => number;
}

export interface AdminConfig {
  enabled: boolean;
  /** Jamais renvoyé ni journalisé. */
  password: string;
  /** Jeton du mode MCP live, facultatif ; jamais journalisé. */
  apiToken: string | null;
  /** true si NODE_ENV=production (déduit de l'env, jamais d'une URL). */
  production: boolean;
  /** Étiquette affichée (APP_ENV) ; n'influence aucune garde. */
  appEnv: 'production' | 'staging' | 'development';
  /** ALLOW_WORLD_DELETE=1 : reset/suppression de monde autorisés en production. */
  allowWorldDelete: boolean;
  /** ALLOW_TIME_WARP=1 : avance de temps autorisée même en production. */
  allowTimeWarp: boolean;
  /** ALLOW_DEV_GRANT=1 : `grant` autorisé même en production. */
  devGrant: boolean;
  /** ALLOW_ADMIN_COMMANDS=1 : commandes joueur via l'admin autorisées en production. */
  allowAdminCommands: boolean;
  /** Durée de vie d'une session admin (24 h, renouvelée à l'usage). */
  sessionTtlMs: number;
}

function loadAdminConfig(env: NodeJS.ProcessEnv, gamePassword: string): AdminConfig | null {
  if (env['ADMIN_ENABLED'] !== '1') return null;
  const password = env['ADMIN_PASSWORD'];
  if (password === undefined || password.trim().length === 0) {
    throw new Error('Configuration serveur invalide : ADMIN_PASSWORD est obligatoire quand ADMIN_ENABLED=1');
  }
  if (password === gamePassword) {
    throw new Error(
      'Configuration serveur invalide : le mot de passe admin doit différer du mot de passe du jeu',
    );
  }
  const production = env['NODE_ENV'] === 'production';
  const rawEnv = env['APP_ENV']?.trim().toLowerCase();
  let appEnv: AdminConfig['appEnv'];
  if (rawEnv === undefined || rawEnv === '') appEnv = production ? 'production' : 'development';
  else if (rawEnv === 'production' || rawEnv === 'staging' || rawEnv === 'development') appEnv = rawEnv;
  else throw new Error('Configuration serveur invalide : APP_ENV doit valoir staging, production ou development');
  return {
    enabled: true,
    password,
    apiToken: env['ADMIN_API_TOKEN']?.trim() || null,
    production,
    appEnv,
    allowWorldDelete: env['ALLOW_WORLD_DELETE'] === '1',
    allowTimeWarp: env['ALLOW_TIME_WARP'] === '1',
    devGrant: env['ALLOW_DEV_GRANT'] === '1',
    allowAdminCommands: env['ALLOW_ADMIN_COMMANDS'] === '1',
    sessionTtlMs: 24 * 3_600_000,
  };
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
  const admin = loadAdminConfig(env, password);
  const maxOpenWorlds =integer(env, 'MAX_OPEN_WORLDS', 12);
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
    ...(admin === null ? {} : { admin }),
  };
}
