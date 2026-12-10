import { timingSafeEqual } from 'node:crypto';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { basename, extname, join, normalize } from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import { isValidEmpireId, isValidSeed } from '@ogame/sim';
import { AdminAuth } from './admin/auth.ts';
import { handleAdminRoute } from './admin/routes.ts';
import { AdminStore } from './admin/store.ts';
import { Auth, parseCookies, SESSION_COOKIE } from './auth.ts';
import type { ServerConfig } from './config.ts';
import type { GameService } from './game.ts';
import { clientFingerprint, log } from './log.ts';
import { type TickFrame, validCommandId, validatePlayerCommand } from './protocol.ts';
import { clearPlayerCookie, normalizePseudo, PLAYER_COOKIE, playerCookie } from './players.ts';
import { WorldManager } from './worlds.ts';

const MAX_BODY_BYTES = 32 * 1024;
const BROADCAST_COALESCE_MS = 250;
// shortcut: après purge, une commande de plus de 7 jours n'a plus de résultat rejouable (idempotence
// perdue), à allonger si un client réessaie au-delà ; le retry réseau réel dure quelques secondes.
const COMMAND_RETENTION_MS = 7 * 24 * 3600 * 1000;
const COMMAND_PRUNE_INTERVAL_MS = 24 * 3600 * 1000;
const API_RATE_WINDOW_MS = 60_000;
const API_RATE_MAX = 300;
/** Entrées de pseudo : 6/min et 40/h par IP, en plus du plafond global. */
const ENTER_RATE_MINUTE = 6;
const ENTER_RATE_HOUR = 40;
const REPLACE_INTERVAL_MS = 60_000;
const WS_MAX_PAYLOAD_BYTES = 4096;
const WS_MAX_PER_IP = 4;
const WS_MAX_TOTAL = 200;
const WS_RESYNC_INTERVAL_MS = 1_000;
const STATIC_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

function securityHeaders(res: ServerResponse): void {
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self' ws: wss:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
  );
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  // Ignoré en HTTP, appliqué par le navigateur sur l'origine HTTPS de Caddy.
  res.setHeader('Strict-Transport-Security', 'max-age=31536000');
}

function sendJson(res: ServerResponse, status: number, value: unknown): void {
  const body = JSON.stringify(value);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  securityHeaders(res);
  res.end(body);
}

function readJson(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0;
    let tooLarge = false;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        tooLarge = true;
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooLarge) {
        reject(new Error('BODY_TOO_LARGE'));
        return;
      }
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(JSON.parse(text));
      } catch {
        reject(new Error('JSON_INVALID'));
      }
    });
    req.on('error', reject);
  });
}

function isLoopback(address: string | undefined): boolean {
  return (
    address === '127.0.0.1' ||
    address === '::1' ||
    address === '::ffff:127.0.0.1' ||
    address === undefined
  );
}

/** Adresses privées d'un proxy local : loopback et ponts Docker. */
function isTrustedProxy(address: string | undefined): boolean {
  if (address === undefined || isLoopback(address)) return true;
  const ipv4 = address.startsWith('::ffff:') ? address.slice(7) : address;
  const parts = ipv4.split('.').map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return address.startsWith('fc') || address.startsWith('fd') || address.startsWith('fe80:');
  }
  if (parts[0] === 10) return true;
  if (parts[0] === 172 && (parts[1] ?? 0) >= 16 && (parts[1] ?? 0) <= 31) return true;
  if (parts[0] === 192 && parts[1] === 168) return true;
  if (parts[0] === 169 && parts[1] === 254) return true;
  return false;
}

/**
 * Derrière Caddy, `remoteAddress` est une adresse privée (pont Docker), et le
 * serveur n'est publié que sur 127.0.0.1 côté hôte. On ne lit donc
 * `X-Forwarded-For` que depuis un proxy local : un client Internet ne peut pas
 * forger cet en-tête. Le premier élément est l'adresse réelle du client.
 */
function clientIp(req: IncomingMessage): string {
  const remote = req.socket.remoteAddress;
  if (!isTrustedProxy(remote)) return remote ?? 'unknown';
  const forwarded = req.headers['x-forwarded-for'];
  const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0]?.trim();
  return first !== undefined && first.length > 0 ? first : (remote ?? 'unknown');
}

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function isAllowedOrigin(origin: string | undefined, config: ServerConfig): boolean {
  if (origin === undefined) return false;
  return config.allowedOrigins.includes(origin);
}

function originOf(value: string | undefined): string | undefined {
  if (value === undefined || value.length === 0) return undefined;
  try {
    return new URL(value).origin;
  } catch {
    return undefined;
  }
}

/**
 * Protection CSRF des routes mutantes. Les navigateurs envoient `Origin` sur
 * les POST ; on le refuse s'il n'est pas dans la liste blanche. Un simple POST
 * cross-site (`text/plain`, `application/x-www-form-urlencoded`, multipart) ne
 * déclenche pas de préflight CORS : exiger `application/json` sur les routes
 * qui lisent un corps bloque donc aussi ce vecteur. `Sec-Fetch-Site` couvre les
 * navigateurs récents même sans `Origin`.
 */
function unsafeRequestError(
  req: IncomingMessage,
  config: ServerConfig,
  bodyRoute: boolean,
): string | null {
  const method = req.method ?? 'GET';
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return null;
  const origin = req.headers.origin;
  if (typeof origin === 'string' && !isAllowedOrigin(origin, config)) return 'ORIGIN';
  const referer = originOf(req.headers.referer);
  if (origin === undefined && referer !== undefined && !config.allowedOrigins.includes(referer)) {
    return 'ORIGIN';
  }
  const fetchSite = req.headers['sec-fetch-site'];
  if (fetchSite === 'cross-site' || fetchSite === 'same-site') return 'ORIGIN';
  if (bodyRoute) {
    const contentType = req.headers['content-type'];
    const value = Array.isArray(contentType) ? contentType[0] : contentType;
    if (value === undefined || !/^application\/json\b/i.test(value)) return 'CONTENT_TYPE';
  }
  return null;
}

export interface GameServer {
  service: GameService;
  manager: WorldManager;
  close(): Promise<void>;
  listen(): Promise<number>;
}

export function createGameServer(config: ServerConfig): GameServer {
  const defaultSlug = config.defaultPlayerPseudo ?? 'jeff';
  const service = (): GameService => manager.getDefault();
  const configuredDist = process.env['STATIC_DIR']?.trim();
  const distDir =
    configuredDist !== undefined && configuredDist.length > 0
      ? configuredDist
      : ([join(process.cwd(), 'apps/web/dist'), join(process.cwd(), '../../apps/web/dist')].find(
          (candidate) => existsSync(join(candidate, 'index.html')),
        ) ?? join(process.cwd(), 'apps/web/dist'));
  const wss = new WebSocketServer({ noServer: true, maxPayload: WS_MAX_PAYLOAD_BYTES });
  let ticker: ReturnType<typeof setInterval> | null = null;
  const pendingPushes = new Map<string, ReturnType<typeof setTimeout>>();
  let broadcasting = false;
  const socketWorlds = new Map<WebSocket, string>();
  const socketIps = new Map<WebSocket, string>();
  const activeWorldSlugs = (): Set<string> => new Set(socketWorlds.values());
  const apiAttempts = new Map<string, { windowStart: number; count: number }>();
  const pruneAttempts = (
    map: Map<string, { windowStart: number; count: number }>,
    windowMs: number,
  ): void => {
    if (map.size < 2_048) return;
    const now = Date.now();
    for (const [key, value] of map) {
      if (now - value.windowStart >= windowMs) map.delete(key);
    }
  };
  const allowApi = (ip: string): boolean => {
    const now = Date.now();
    pruneAttempts(apiAttempts, API_RATE_WINDOW_MS);
    const current = apiAttempts.get(ip);
    if (current === undefined || now - current.windowStart >= API_RATE_WINDOW_MS) {
      apiAttempts.set(ip, { windowStart: now, count: 1 });
      return true;
    }
    if (current.count >= API_RATE_MAX) return false;
    current.count += 1;
    return true;
  };
  const enterMinute = new Map<string, { windowStart: number; count: number }>();
  const enterHour = new Map<string, { windowStart: number; count: number }>();
  /** Renvoie 0 si l'entrée est permise, sinon le délai Retry-After (secondes). */
  const allowPlayerEnter = (ip: string): number => {
    const now = Date.now();
    pruneAttempts(enterMinute, 60_000);
    pruneAttempts(enterHour, 3_600_000);
    const minute = enterMinute.get(ip);
    if (minute !== undefined && now - minute.windowStart < 60_000) {
      if (minute.count >= ENTER_RATE_MINUTE) {
        return Math.max(1, Math.ceil((60_000 - (now - minute.windowStart)) / 1000));
      }
    }
    const hour = enterHour.get(ip);
    if (hour !== undefined && now - hour.windowStart < 3_600_000) {
      if (hour.count >= ENTER_RATE_HOUR) {
        return Math.max(1, Math.ceil((3_600_000 - (now - hour.windowStart)) / 1000));
      }
    }
    return 0;
  };
  const notePlayerEnter = (ip: string): void => {
    const now = Date.now();
    const minute = enterMinute.get(ip);
    if (minute === undefined || now - minute.windowStart >= 60_000) {
      enterMinute.set(ip, { windowStart: now, count: 1 });
    } else {
      minute.count += 1;
    }
    const hour = enterHour.get(ip);
    if (hour === undefined || now - hour.windowStart >= 3_600_000) {
      enterHour.set(ip, { windowStart: now, count: 1 });
    } else {
      hour.count += 1;
    }
  };
  /** Dernier remplacement par monde : chacun écrit une copie complète de la base. */
  const lastReplaceMs = new Map<string, number>();
  const commandAttempts = new Map<string, { windowStart: number; count: number }>();
  const allowCommand = (ip: string): boolean => {
    const now = Date.now();
    pruneAttempts(commandAttempts, 60_000);
    const current = commandAttempts.get(ip);
    if (current === undefined || now - current.windowStart >= 60_000) {
      commandAttempts.set(ip, { windowStart: now, count: 1 });
      return true;
    }
    if (current.count >= 120) return false;
    current.count += 1;
    return true;
  };

  const pushState = (socket: WebSocket, slug: string): void => {
    const world = manager.getExisting(slug);
    if (world === null) {
      socket.close();
      return;
    }
    socket.send(JSON.stringify({ type: 'state', ...world.snapshot() }));
  };

  /** Pousse l'état complet : tout de suite si `force`, sinon coalescé. */
  const broadcast = (slug: string, force = false): void => {
    // `snapshot()` peut notifier un événement consommé, déjà inclus dans l'état
    // en cours d'envoi ; sans ce garde, le listener rappellerait `broadcast`.
    if (broadcasting) return;
    const pending = pendingPushes.get(slug);
    if (!force) {
      if (pending !== undefined) return;
      const timer = setTimeout(() => {
        try {
          broadcast(slug, true);
        } catch (error) {
          log('error', 'ws.broadcast_failed', {
            message: error instanceof Error ? error.message : String(error),
          });
        }
      }, BROADCAST_COALESCE_MS);
      pendingPushes.set(slug, timer);
      return;
    }
    clearTimeout(pending);
    pendingPushes.delete(slug);
    const targets = [...socketWorlds.entries()].filter(
      ([socket, clientSlug]) => clientSlug === slug && socket.readyState === 1,
    );
    if (targets.length === 0) return;
    const world = manager.getExisting(slug);
    if (world === null) return;
    broadcasting = true;
    try {
      const snapshot = world.snapshot();
      const payload = JSON.stringify({ type: 'state', ...snapshot });
      for (const [client] of targets) {
        if (client.readyState === 1) client.send(payload);
      }
    } finally {
      broadcasting = false;
    }
  };

  /** Horloge légère : une trame `tick` par socket, sans état du monde. */
  const heartbeat = (): void => {
    for (const [socket, slug] of socketWorlds) {
      if (socket.readyState !== 1) continue;
      try {
        // Monde supprimé (admin) pendant que la socket vit : ne pas le recréer.
        const world = manager.getExisting(slug);
        if (world === null) {
          socket.close();
          continue;
        }
        const { gameMs, seq } = world.health();
        const frame: TickFrame = { type: 'tick', gameMs, seq };
        socket.send(JSON.stringify(frame));
      } catch (error) {
        log('error', 'ws.heartbeat_failed', {
          message: error instanceof Error ? error.message : String(error),
        });
      }
    }
  };

  const wallNow = (): number => config.now?.() ?? Date.now();
  const pruneCommands = (world: GameService): void => {
    try {
      const rows = world.store.pruneCommands(wallNow() - COMMAND_RETENTION_MS);
      if (rows > 0) log('info', 'command.pruned', { rows });
    } catch (error) {
      world.recordError('command.prune_failed', error);
    }
  };
  let lastPruneMs = wallNow();

  const manager = new WorldManager(
    {
      dataDir: config.dataDir,
      legacyDbPath: config.dbPath,
      defaultSlug,
      maxOpen: config.maxOpenWorlds,
      timeScale: config.timeScale,
      llm: config.llm,
      ...(config.now === undefined ? {} : { now: config.now }),
    },
    (slug, world) => {
      // Démarrage (monde par défaut) et mondes ouverts à la demande.
      pruneCommands(world);
      world.subscribe((immediate) => broadcast(slug, immediate));
    },
  );
  const auth = new Auth(config.password, config.secureCookie, {
    list: (now) => service().store.sessionList(now),
    put: (key, expiresAt) => service().store.sessionPut(key, expiresAt),
    remove: (key) => service().store.sessionRemove(key),
  });
  // La base par défaut doit exister dès le démarrage : /api/health, les
  // sessions historiques et les tests s'appuient sur ses compteurs.
  manager.getDefault();
  // Une base admin corrompue (integrity_check) lève ici : le serveur refuse de démarrer.
  const adminStore = config.admin?.enabled === true ? new AdminStore(join(config.dataDir, 'admin.sqlite')) : null;
  const adminRuntime =
    config.admin?.enabled === true && adminStore !== null
      ? {
          store: adminStore,
          auth: new AdminAuth({
            password: config.admin.password,
            apiToken: config.admin.apiToken,
            secureCookie: config.secureCookie,
            ttlMs: config.admin.sessionTtlMs,
            store: adminStore,
          }),
          config: config.admin,
        }
      : null;

  const httpServer = createServer((req, res) => {
    void (async () => {
      securityHeaders(res);
      const url = new URL(req.url ?? '/', 'http://localhost');
      const ip = clientIp(req);
      if (url.pathname.startsWith('/api/') && !allowApi(ip)) {
        res.setHeader('Retry-After', '60');
        log('warn', 'http.rate_limited', { path: url.pathname, ip: clientFingerprint(ip) });
        sendJson(res, 429, {
          ok: false,
          code: 'RATE_LIMIT',
          message: 'Trop de requêtes ; réessayez dans une minute.',
        });
        return;
      }
      const bodyRoute =
        url.pathname === '/api/login' ||
        url.pathname === '/api/player/enter' ||
        url.pathname === '/api/changelog/seen' ||
        url.pathname === '/api/replace' ||
        url.pathname === '/api/newgame' ||
        url.pathname === '/api/command' ||
        url.pathname.startsWith('/api/admin/') ||
        url.pathname === '/api/admin';
      const unsafeError =
        url.pathname.startsWith('/api/') && url.pathname !== '/api/logout'
          ? unsafeRequestError(req, config, bodyRoute)
          : null;
      if (unsafeError !== null) {
        log('warn', 'http.csrf_blocked', { path: url.pathname, reason: unsafeError });
        sendJson(res, unsafeError === 'CONTENT_TYPE' ? 415 : 403, {
          ok: false,
          code: unsafeError === 'CONTENT_TYPE' ? 'CONTENT_TYPE' : 'ORIGIN',
          message:
            unsafeError === 'CONTENT_TYPE'
              ? 'Content-Type application/json requis.'
              : 'Origine de la requête refusée.',
        });
        return;
      }
      if (url.pathname === '/api/health') {
        const health = service().health();
        // Route publique : aucun pseudo (ils suffisent à ouvrir une partie).
        const { open, maxOpen, timeScale } = manager.stats();
        sendJson(res, 200, {
          ...health,
          version: '0.1.0',
          uptimeMs: process.uptime() * 1000,
          worlds: { open, maxOpen, timeScale },
        });
        return;
      }
      if (url.pathname === '/api/metrics') {
        const token = config.opsToken;
        if (token === undefined || token.length === 0) {
          sendJson(res, 404, { ok: false, code: 'NOT_FOUND', message: 'Ressource inconnue.' });
          return;
        }
        const provided = req.headers['x-ops-token'];
        const value = Array.isArray(provided) ? provided[0] : provided;
        if (value === undefined || !safeEqual(value, token)) {
          log('warn', 'metrics.unauthorized', { ip: clientFingerprint(ip) });
          sendJson(res, 401, { ok: false, code: 'AUTH', message: 'Jeton d’exploitation requis.' });
          return;
        }
        sendJson(res, 200, { ok: true, ...service().metrics(), worlds: manager.stats() });
        return;
      }
      if (url.pathname.startsWith('/api/admin/') || url.pathname === '/api/admin') {
        const handled = await handleAdminRoute({
          req,
          res,
          url,
          ip,
          config,
          manager,
          admin: adminRuntime,
          readJson,
          sendJson,
        });
        if (handled) return;
      }
      if (url.pathname === '/api/login') {
        if (req.method !== 'POST') {
          sendJson(res, 405, { ok: false, code: 'METHOD', message: 'Méthode non autorisée.' });
          return;
        }
        try {
          const body = await readJson(req);
          const password =
            typeof body === 'object' && body !== null && 'password' in body
              ? (body as { password?: unknown }).password
              : undefined;
          if (typeof password !== 'string') {
            sendJson(res, 400, { ok: false, code: 'AUTH', message: 'Identifiants invalides.' });
            return;
          }
          const token = auth.login(password, ip);
          if (token === null) {
            log('warn', 'auth.login_failed', { ip: clientFingerprint(ip) });
            sendJson(res, 401, { ok: false, code: 'AUTH', message: 'Identifiants invalides.' });
            return;
          }
          log('info', 'auth.login_ok', { ip: clientFingerprint(ip) });
          res.setHeader('Set-Cookie', auth.cookie(token));
          sendJson(res, 200, { ok: true });
          return;
        } catch (error) {
          const code = error instanceof Error ? error.message : 'JSON_INVALID';
          sendJson(res, code === 'BODY_TOO_LARGE' ? 413 : 400, {
            ok: false,
            code,
            message: 'Requête invalide.',
          });
          return;
        }
      }
      if (url.pathname === '/api/logout') {
        auth.logout(req);
        res.setHeader('Set-Cookie', auth.clearCookie());
        sendJson(res, 200, { ok: true });
        return;
      }
      const cookiePlayer = normalizePseudo(parseCookies(req.headers.cookie)[PLAYER_COOKIE]);
      if (url.pathname === '/api/player/me') {
        sendJson(res, 200, {
          pseudo: cookiePlayer,
          isDefault: cookiePlayer === defaultSlug,
        });
        return;
      }
      if (url.pathname === '/api/player/enter') {
        if (req.method !== 'POST') {
          sendJson(res, 405, { ok: false, code: 'METHOD', message: 'Méthode non autorisée.' });
          return;
        }
        const retryAfter = allowPlayerEnter(ip);
        if (retryAfter > 0) {
          res.setHeader('Retry-After', String(retryAfter));
          log('warn', 'player.enter_limited', { ip: clientFingerprint(ip), retryAfter });
          sendJson(res, 429, {
            ok: false,
            code: 'RATE_LIMIT',
            message: 'Trop d’entrées de pseudo ; réessayez plus tard.',
          });
          return;
        }
        notePlayerEnter(ip);
        try {
          const body = await readJson(req);
          const rawPseudo =
            typeof body === 'object' && body !== null && 'pseudo' in body
              ? (body as { pseudo?: unknown }).pseudo
              : undefined;
          const slug = normalizePseudo(rawPseudo);
          if (slug === null) {
            sendJson(res, 400, {
              ok: false,
              code: 'PSEUDO_INVALID',
              message:
                'Pseudo invalide : 2 à 24 caractères, lettres non accentuées, chiffres, tiret ou souligné.',
            });
            return;
          }
          // `has` lit le disque : un monde créé plus tôt par ce processus
          // reste « existant » et n'est jamais bloqué par le plafond.
          const existed = manager.has(slug);
          const fresh = !existed;
          const maxWorlds = config.maxWorlds ?? 300;
          if (fresh && manager.countStoredWorlds() >= maxWorlds) {
            log('warn', 'player.worlds_full', {
              pseudo: slug,
              count: manager.countStoredWorlds(),
              maxWorlds,
            });
            sendJson(res, 503, {
              ok: false,
              code: 'WORLDS_FULL',
              message:
                'Le serveur a atteint son nombre maximal de mondes. Réessayez plus tard ou contactez l’administrateur.',
            });
            return;
          }
          const world = manager.get(slug);
          if (fresh && !world.isStarted()) {
            world.newGame({ seed: 42, empireId: 0 });
          }
          res.setHeader('Set-Cookie', playerCookie(slug, config.secureCookie));
          const snapshot = world.snapshot();
          log('info', 'player.enter', {
            pseudo: slug,
            existing: existed,
            ip: clientFingerprint(ip),
          });
          sendJson(res, 200, {
            ok: true,
            pseudo: slug,
            existing: existed,
            isDefault: slug === defaultSlug,
            ...snapshot,
          });
          broadcast(slug, true);
          return;
        } catch (error) {
          const code = error instanceof Error ? error.message : 'UNKNOWN';
          const status = code === 'BODY_TOO_LARGE' ? 413 : code === 'JSON_INVALID' ? 400 : 500;
          sendJson(res, status, {
            ok: false,
            code,
            message:
              code === 'JSON_INVALID'
                ? 'JSON invalide.'
                : 'Entrée dans le monde impossible ; réessayez.',
          });
          return;
        }
      }
      if (url.pathname === '/api/changelog/seen') {
        if (req.method !== 'POST') {
          sendJson(res, 405, { ok: false, code: 'METHOD', message: 'Méthode non autorisée.' });
          return;
        }
        if (cookiePlayer === null || !manager.has(cookiePlayer)) {
          sendJson(res, 401, {
            ok: false,
            code: 'PLAYER_REQUIRED',
            message: 'Choisissez un pseudo pour continuer.',
          });
          return;
        }
        try {
          const body = await readJson(req);
          const version =
            typeof body === 'object' && body !== null && 'version' in body
              ? (body as { version?: unknown }).version
              : undefined;
          if (
            typeof version !== 'string' ||
            version.length > 40 ||
            !/^\d{4}-\d{2}-\d{2}(\.\d+)?$/.test(version)
          ) {
            sendJson(res, 400, {
              ok: false,
              code: 'VERSION_INVALID',
              message: 'Version de changelog invalide.',
            });
            return;
          }
          // Le monde a pu être supprimé pendant la lecture du corps : ne pas le recréer.
          const world = manager.getExisting(cookiePlayer);
          if (world === null) {
            sendJson(res, 401, {
              ok: false,
              code: 'PLAYER_REQUIRED',
              message: 'Choisissez un pseudo pour continuer.',
            });
            return;
          }
          world.store.setMeta('changelog_seen', version);
          log('info', 'player.changelog_seen', { pseudo: cookiePlayer, version });
          sendJson(res, 200, { ok: true });
          return;
        } catch (error) {
          const code = error instanceof Error ? error.message : 'UNKNOWN';
          sendJson(res, code === 'BODY_TOO_LARGE' ? 413 : code === 'JSON_INVALID' ? 400 : 500, {
            ok: false,
            code,
            message: code === 'JSON_INVALID' ? 'JSON invalide.' : 'Enregistrement impossible.',
          });
          return;
        }
      }
      if (url.pathname === '/api/player/logout') {
        if (req.method !== 'POST') {
          sendJson(res, 405, { ok: false, code: 'METHOD', message: 'Méthode non autorisée.' });
          return;
        }
        res.setHeader('Set-Cookie', clearPlayerCookie(config.secureCookie));
        if (cookiePlayer !== null) {
          for (const [socket, slug] of socketWorlds) {
            if (slug === cookiePlayer) socket.close();
          }
        }
        sendJson(res, 200, { ok: true });
        return;
      }
      const sessionPlayer = auth.authenticate(req) ? defaultSlug : null;
      const playerSlug = cookiePlayer ?? sessionPlayer;
      // Seul /api/player/enter crée un monde : un cookie sans base n'ouvre rien.
      if (url.pathname.startsWith('/api/') && (playerSlug === null || !manager.has(playerSlug))) {
        sendJson(res, 401, {
          ok: false,
          code: 'PLAYER_REQUIRED',
          message: 'Choisissez un pseudo pour entrer dans votre monde.',
        });
        return;
      }
      const apiSlug = playerSlug ?? defaultSlug;
      const activeService = url.pathname.startsWith('/api/') ? manager.get(apiSlug) : null;
      if (activeService !== null) {
        manager.evictIdle(new Set([apiSlug, ...activeWorldSlugs()]));
      }
      const currentService = (): GameService => {
        if (activeService === null) throw new Error('Service joueur indisponible hors API.');
        return activeService;
      };
      if (url.pathname === '/api/account/export') {
        if (req.method !== 'GET') {
          sendJson(res, 405, { ok: false, code: 'METHOD', message: 'Méthode non autorisée.' });
          return;
        }
        if (cookiePlayer === null) {
          sendJson(res, 401, {
            ok: false,
            code: 'PLAYER_REQUIRED',
            message: 'Choisissez un pseudo pour exporter vos données.',
          });
          return;
        }
        const wallNow = config.now?.() ?? Date.now();
        const data = currentService().accountExport();
        const world = data.world;
        const humanEmpireId = world.humanEmpireId ?? 0;
        const selectedPlanetId =
          world.planets.find((planet) => planet.ownerId === humanEmpireId)?.id ?? 0;
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="heritage-stellaire-${cookiePlayer}-donnees.json"`,
        );
        sendJson(res, 200, {
          schemaVersion: 1,
          exportedAtWallMs: wallNow,
          player: { pseudo: cookiePlayer },
          save: {
            schemaVersion: 1,
            savedAtWallMs: wallNow,
            gameEpochWallMs: wallNow - world.nowMs,
            world,
            humanEmpireId,
            lastSeenAtGameMs: 0,
            selectedPlanetId,
            timeScale: 1,
            commandLog: [],
          },
          commands: data.commands,
          llm: { messages: data.llmMessages, usage: data.llmUsage },
        });
        return;
      }
      if (url.pathname === '/api/account/delete') {
        if (req.method !== 'POST') {
          sendJson(res, 405, { ok: false, code: 'METHOD', message: 'Méthode non autorisée.' });
          return;
        }
        if (cookiePlayer === null) {
          sendJson(res, 401, {
            ok: false,
            code: 'PLAYER_REQUIRED',
            message: 'Choisissez un pseudo pour supprimer votre compte.',
          });
          return;
        }
        // Le cookie n'est pas une preuve d'identité : le monde historique ne se supprime que côté exploitation.
        if (cookiePlayer === defaultSlug) {
          log('warn', 'player.account_delete_refused', { pseudo: cookiePlayer });
          sendJson(res, 403, {
            ok: false,
            code: 'DEFAULT_WORLD',
            message: 'Le monde principal ne peut pas être supprimé ici ; contactez l’administrateur.',
          });
          return;
        }
        if (!allowCommand(ip)) {
          sendJson(res, 429, { ok: false, code: 'RATE_LIMIT', message: 'Trop de requêtes.' });
          return;
        }
        try {
          const body = await readJson(req);
          const confirm =
            typeof body === 'object' && body !== null && 'confirm' in body
              ? (body as { confirm?: unknown }).confirm
              : undefined;
          if (confirm !== 'SUPPRIMER') {
            sendJson(res, 400, {
              ok: false,
              code: 'CONFIRM_REQUIRED',
              message: 'Tapez SUPPRIMER pour confirmer la suppression définitive.',
            });
            return;
          }
          for (const [socket, slug] of socketWorlds) {
            if (slug === cookiePlayer) socket.close();
          }
          manager.remove(cookiePlayer);
          res.setHeader('Set-Cookie', clearPlayerCookie(config.secureCookie));
          log('info', 'player.account_deleted', { pseudo: cookiePlayer });
          sendJson(res, 200, { ok: true });
          return;
        } catch (error) {
          const code = error instanceof Error ? error.message : 'UNKNOWN';
          const status = code === 'BODY_TOO_LARGE' || code === 'JSON_INVALID' ? 400 : 500;
          sendJson(res, status, {
            ok: false,
            code: status === 400 ? 'BAD_BODY' : 'DELETE_FAILED',
            message: 'Suppression impossible ; réessayez.',
          });
          return;
        }
      }
      if (url.pathname === '/api/world') {
        sendJson(res, 200, currentService().snapshot());
        return;
      }
      const replayMatch = /^\/api\/combats\/([0-9]{1,9})\/replay$/.exec(url.pathname);
      if (replayMatch !== null) {
        const id = Number(replayMatch[1]);
        const replay = currentService().combatReplay(id);
        if (replay === null) {
          sendJson(res, 404, { ok: false, code: 'NOT_FOUND', message: 'Rejeu indisponible.' });
          return;
        }
        sendJson(res, 200, { id, replayLog: replay });
        return;
      }
      if (url.pathname === '/api/export') {
        currentService().snapshot();
        // Le fichier exporté garde les journaux de rejeu, contrairement au snapshot.
        const world = currentService().getWorld();
        const humanEmpireId = world.humanEmpireId ?? 0;
        const selectedPlanetId =
          world.planets.find((planet) => planet.ownerId === humanEmpireId)?.id ?? 0;
        // Même enveloppe que le client local, pour que le fichier exporté soit
        // inspectable et validable sans code spécifique au serveur.
        sendJson(res, 200, {
          schemaVersion: 1,
          savedAtWallMs: Date.now(),
          gameEpochWallMs: Date.now() - world.nowMs,
          world,
          humanEmpireId,
          lastSeenAtGameMs: 0,
          selectedPlanetId,
          timeScale: 1,
          commandLog: [],
        });
        return;
      }
      if (url.pathname === '/api/replace') {
        if (req.method !== 'POST') {
          sendJson(res, 405, { ok: false, code: 'METHOD', message: 'Méthode non autorisée.' });
          return;
        }
        if (!allowCommand(ip)) {
          sendJson(res, 429, { ok: false, code: 'RATE_LIMIT', message: 'Trop de requêtes.' });
          return;
        }
        try {
          const body = await readJson(req);
          const confirm =
            typeof body === 'object' && body !== null && 'confirm' in body
              ? (body as { confirm?: unknown }).confirm
              : undefined;
          if (confirm !== 'replace') {
            sendJson(res, 400, {
              ok: false,
              code: 'CONFIRM_REQUIRED',
              message: 'Remplacement non confirmé.',
            });
            return;
          }
          const waitMs = REPLACE_INTERVAL_MS - (wallNow() - (lastReplaceMs.get(apiSlug) ?? -Infinity));
          if (waitMs > 0) {
            res.setHeader('Retry-After', String(Math.ceil(waitMs / 1000)));
            sendJson(res, 429, {
              ok: false,
              code: 'RATE_LIMIT',
              message: 'Un seul remplacement par minute ; réessayez dans un instant.',
            });
            return;
          }
          const result = currentService().resetToWaiting(Date.now());
          lastReplaceMs.set(apiSlug, wallNow());
          sendJson(res, 200, {
            ok: true,
            backup: basename(result.backup),
            ...result.snapshot,
          });
          broadcast(apiSlug, true);
          return;
        } catch (error) {
          const code = error instanceof Error ? error.message : 'UNKNOWN';
          const status = code === 'BODY_TOO_LARGE' ? 413 : code === 'JSON_INVALID' ? 400 : 500;
          sendJson(res, status, {
            ok: false,
            code,
            message:
              code === 'JSON_INVALID'
                ? 'JSON invalide.'
                : 'Remplacement refusé ; la partie actuelle est conservée.',
          });
          return;
        }
      }
      if (url.pathname === '/api/newgame') {
        if (req.method !== 'POST') {
          sendJson(res, 405, { ok: false, code: 'METHOD', message: 'Méthode non autorisée.' });
          return;
        }
        if (!allowCommand(ip)) {
          sendJson(res, 429, { ok: false, code: 'RATE_LIMIT', message: 'Trop de requêtes.' });
          return;
        }
        try {
          const body = await readJson(req);
          const record =
            typeof body === 'object' && body !== null
              ? (body as { seed?: unknown; empireId?: unknown })
              : {};
          if (!isValidSeed(record.seed)) {
            sendJson(res, 400, {
              ok: false,
              code: 'BAD_SEED',
              message: 'Graine entière attendue entre 0 et 2 147 483 647.',
            });
            return;
          }
          if (!isValidEmpireId(record.empireId)) {
            sendJson(res, 400, {
              ok: false,
              code: 'BAD_EMPIRE',
              message: 'Empire inconnu pour cette graine.',
            });
            return;
          }
          if (currentService().isStarted()) {
            sendJson(res, 409, {
              ok: false,
              code: 'GAME_EXISTS',
              message: 'Une partie existe déjà ; le remplacement est une action explicite hors périmètre.',
            });
            return;
          }
          const snapshot = currentService().newGame({
            seed: record.seed,
            empireId: record.empireId,
          });
          sendJson(res, 200, { ok: true, ...snapshot });
          broadcast(apiSlug, true);
          return;
        } catch (error) {
          const code = error instanceof Error ? error.message : 'UNKNOWN';
          const status = code === 'BODY_TOO_LARGE' ? 413 : 400;
          sendJson(res, status, {
            ok: false,
            code: code === 'BODY_TOO_LARGE' ? 'BODY_TOO_LARGE' : 'BAD_REQUEST',
            message: 'Nouvelle partie refusée.',
          });
          return;
        }
      }
      if (url.pathname === '/api/command') {
        if (req.method !== 'POST') {
          sendJson(res, 405, { ok: false, code: 'METHOD', message: 'Méthode non autorisée.' });
          return;
        }
        if (!allowCommand(ip)) {
          sendJson(res, 429, { ok: false, code: 'RATE_LIMIT', message: 'Trop de commandes.' });
          return;
        }
        try {
          const body = await readJson(req);
          if (typeof body !== 'object' || body === null) {
            sendJson(res, 400, { ok: false, code: 'BAD_COMMAND', message: 'Corps invalide.' });
            return;
          }
          const record = body as { commandId?: unknown; command?: unknown; baseSeq?: unknown };
          if (!validCommandId(record.commandId)) {
            sendJson(res, 400, { ok: false, code: 'BAD_ID', message: 'commandId invalide.' });
            return;
          }
          const command = validatePlayerCommand(record.command);
          if (command === null) {
            sendJson(res, 400, { ok: false, code: 'BAD_COMMAND', message: 'Commande invalide.' });
            return;
          }
          const baseSeq =
            typeof record.baseSeq === 'number' && Number.isInteger(record.baseSeq)
              ? record.baseSeq
              : undefined;
          const result = currentService().command(
            record.commandId,
            command,
            config.now?.() ?? Date.now(),
            baseSeq,
          );
          log(result.ok ? 'info' : 'warn', result.ok ? 'command.accepted' : 'command.refused', {
            type: command.type,
            seq: result.seq,
            ...(result.code === undefined ? {} : { code: result.code }),
          });
          sendJson(res, result.ok ? 200 : result.code === 'STALE_SEQ' ? 409 : 400, result);
          return;
        } catch (error) {
          const code = error instanceof Error ? error.message : 'UNKNOWN';
          const status = code === 'BODY_TOO_LARGE' ? 413 : code === 'JSON_INVALID' ? 400 : 500;
          sendJson(res, status, {
            ok: false,
            code,
            message: code === 'JSON_INVALID' ? 'JSON invalide.' : 'Erreur serveur.',
          });
          return;
        }
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        sendJson(res, 404, { ok: false, code: 'NOT_FOUND', message: 'Ressource inconnue.' });
        return;
      }
      // SPA statique en production ; en développement Vite sert le client.
      let pathname: string;
      try {
        pathname = decodeURIComponent(url.pathname);
      } catch {
        sendJson(res, 400, { ok: false, code: 'BAD_PATH', message: 'Chemin invalide.' });
        return;
      }
      // Console admin (MPA) : toute route /admin sans extension sert admin.html.
      const adminPage =
        pathname === '/admin' || (pathname.startsWith('/admin/') && extname(pathname) === '');
      if (adminPage) pathname = '/admin.html';
      if (pathname === '/') pathname = '/index.html';
      const safePath = normalize(pathname).replace(/^(\.\.[/\\])+/, '');
      let filePath = join(distDir, safePath);
      if (!filePath.startsWith(distDir)) {
        sendJson(res, 403, { ok: false, code: 'FORBIDDEN', message: 'Accès refusé.' });
        return;
      }
      if (!existsSync(filePath) || !statSync(filePath).isFile()) {
        // Une route applicative sans extension retombe sur la SPA. Une
        // ressource statique manquante (favicon, script, image) doit répondre
        // 404 : renvoyer index.html avec un content-type HTML masquerait
        // l'absence et casserait les icônes ou les imports.
        if (extname(pathname) !== '') {
          sendJson(res, 404, { ok: false, code: 'NOT_FOUND', message: 'Ressource inconnue.' });
          return;
        }
        filePath = join(distDir, 'index.html');
      }
      if (!existsSync(filePath)) {
        sendJson(res, 404, { ok: false, code: 'NOT_FOUND', message: 'Client non construit.' });
        return;
      }
      res.statusCode = 200;
      res.setHeader('Content-Type', STATIC_TYPES[extname(filePath)] ?? 'application/octet-stream');
      res.setHeader(
        'Cache-Control',
        filePath.endsWith('index.html') || adminPage ? 'no-store' : 'public, max-age=3600',
      );
      if (adminPage) res.setHeader('X-Robots-Tag', 'noindex');
      securityHeaders(res);
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      createReadStream(filePath).pipe(res);
    })().catch((error: unknown) => {
      // Le détail reste dans le log ; le client ne reçoit qu'un message générique.
      log('error', 'http.error', {
        message: error instanceof Error ? error.message : String(error),
      });
      if (!res.headersSent) {
        sendJson(res, 500, {
          ok: false,
          code: 'INTERNAL',
          message: 'Erreur interne du serveur.',
        });
      } else {
        res.destroy();
      }
    });
  });

  httpServer.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname !== '/ws') {
      socket.destroy();
      return;
    }
    const origin = req.headers.origin;
    const cookiePlayer = normalizePseudo(parseCookies(req.headers.cookie)[PLAYER_COOKIE]);
    const sessionPlayer = auth.authenticate(req) ? defaultSlug : null;
    const wsSlug = cookiePlayer ?? sessionPlayer;
    if (!isAllowedOrigin(origin, config) || wsSlug === null || !manager.has(wsSlug)) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }
    const ip = clientIp(req);
    const fromIp = [...socketIps.values()].filter((value) => value === ip).length;
    if (fromIp >= WS_MAX_PER_IP || socketIps.size >= WS_MAX_TOTAL) {
      log('warn', 'ws.limited', { ip: clientFingerprint(ip), fromIp, total: socketIps.size });
      socket.on('error', () => undefined);
      socket.write('HTTP/1.1 429 Too Many Requests\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      socketWorlds.set(ws, wsSlug);
      socketIps.set(ws, ip);
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (socket) => {
    // Posés avant tout : sans écouteur `error`, un message trop gros (1009) tue le process.
    socket.on('error', (error) => log('warn', 'ws.socket_error', { message: error.message }));
    socket.on('close', () => {
      socketWorlds.delete(socket);
      socketIps.delete(socket);
    });
    // Une exception ici (base illisible, catalogue ou version incompatible) arrêtait tout le process.
    try {
      const slug = socketWorlds.get(socket);
      if (slug === undefined) {
        socket.close();
        return;
      }
      const world = manager.getExisting(slug);
      if (world === null) {
        socket.close();
        return;
      }
      socket.send(
        JSON.stringify({
          type: 'hello',
          seq: world.getSeq(),
          saveVersion: world.getWorld().saveVersion,
        }),
      );
      pushState(socket, slug);
      let lastResyncMs = 0;
      socket.on('message', (raw: Buffer) => {
        try {
          const message: unknown = JSON.parse(raw.toString('utf8'));
          if (
            typeof message === 'object' &&
            message !== null &&
            'type' in message &&
            message.type === 'resync' &&
            Date.now() - lastResyncMs >= WS_RESYNC_INTERVAL_MS
          ) {
            lastResyncMs = Date.now();
            pushState(socket, slug);
          }
        } catch {
          // message invalide ignoré
        }
      });
    } catch (error) {
      log('error', 'ws.connection_failed', {
        pseudo: socketWorlds.get(socket),
        message: error instanceof Error ? error.message : String(error),
      });
      socket.close(1011);
    }
  });

  return {
    get service() {
      return manager.getDefault();
    },
    manager,
    async listen(): Promise<number> {
      await new Promise<void>((resolve) => {
        httpServer.listen(config.port, config.host, () => resolve());
      });
      ticker = setInterval(() => {
        manager.tickAll();
        heartbeat();
        if (wallNow() - lastPruneMs >= COMMAND_PRUNE_INTERVAL_MS) {
          lastPruneMs = wallNow();
          for (const slug of manager.openSlugs()) pruneCommands(manager.get(slug));
        }
      }, 1_000);
      const address = httpServer.address();
      const port = typeof address === 'object' && address !== null ? address.port : config.port;
      log('info', 'server.listen', {
        port,
        host: config.host,
        openAccess: config.openAccess === true,
        llm: config.llm?.enabled === true,
        defaultPseudo: defaultSlug,
      });
      return port;
    },
    async close(): Promise<void> {
      if (ticker !== null) clearInterval(ticker);
      for (const timer of pendingPushes.values()) clearTimeout(timer);
      // Avant l'attente réseau : un client lent ne doit pas retarder la
      // sauvegarde au-delà du délai d'arrêt du conteneur.
      for (const slug of manager.openSlugs()) {
        const world = manager.get(slug);
        try {
          world.saveNow();
        } catch (error) {
          world.recordError('save.failed', error);
        }
      }
      for (const client of wss.clients) client.close();
      wss.close();
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
      const lastSeq = manager.getDefault().getSeq();
      manager.closeAll();
      adminRuntime?.store.close();
      log('info', 'server.closed', { seq: lastSeq });
    },
  };
}

export { SESSION_COOKIE, parseCookies };
