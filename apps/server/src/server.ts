import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { basename, extname, join, normalize } from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import { isValidEmpireId, isValidSeed } from '@ogame/sim';
import { Auth, parseCookies, SESSION_COOKIE } from './auth.ts';
import type { ServerConfig } from './config.ts';
import { GameService } from './game.ts';
import { validCommandId, validatePlayerCommand } from './protocol.ts';

const MAX_BODY_BYTES = 32 * 1024;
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

function clientIp(req: IncomingMessage): string {
  return req.socket.remoteAddress ?? 'unknown';
}

function isAllowedOrigin(origin: string | undefined, config: ServerConfig): boolean {
  if (origin === undefined) return false;
  return config.allowedOrigins.includes(origin);
}

export interface GameServer {
  service: GameService;
  close(): Promise<void>;
  listen(): Promise<number>;
}

export function createGameServer(config: ServerConfig): GameServer {
  const service = new GameService({
    dbPath: config.dbPath,
    timeScale: config.timeScale,
    llm: config.llm,
  });
  const auth = new Auth(config.password, config.secureCookie);
  const configuredDist = process.env['STATIC_DIR']?.trim();
  const distDir =
    configuredDist !== undefined && configuredDist.length > 0
      ? configuredDist
      : [join(process.cwd(), 'apps/web/dist'), join(process.cwd(), '../../apps/web/dist')].find(
          (candidate) => existsSync(join(candidate, 'index.html')),
        ) ?? join(process.cwd(), 'apps/web/dist');
  const wss = new WebSocketServer({ noServer: true });
  let ticker: ReturnType<typeof setInterval> | null = null;
  let lastPushHash = '';
  let lastPushAt = 0;
  let broadcasting = false;
  const commandAttempts = new Map<string, { windowStart: number; count: number }>();
  const allowCommand = (ip: string): boolean => {
    const now = Date.now();
    const current = commandAttempts.get(ip);
    if (current === undefined || now - current.windowStart >= 60_000) {
      commandAttempts.set(ip, { windowStart: now, count: 1 });
      return true;
    }
    if (current.count >= 120) return false;
    current.count += 1;
    return true;
  };

  const pushState = (socket: WebSocket): void => {
    const snapshot = service.snapshot();
    socket.send(JSON.stringify({ type: 'state', ...snapshot }));
  };

  const broadcast = (force = false): void => {
    // `snapshot()` peut notifier un changement d'horloge ; sans ce garde, le
    // listener ci-dessous rappellerait `broadcast` récursivement.
    if (broadcasting) return;
    broadcasting = true;
    try {
      const snapshot = service.snapshot();
      const now = Date.now();
      if (!force && (snapshot.hash === lastPushHash || now - lastPushAt < 1_000)) return;
      lastPushHash = snapshot.hash;
      lastPushAt = now;
      const payload = JSON.stringify({ type: 'state', ...snapshot });
      for (const client of wss.clients) {
        if (client.readyState === 1) client.send(payload);
      }
    } finally {
      broadcasting = false;
    }
  };

  // Un message LLM n'a pas besoin de changer le hash du monde pour être poussé.
  service.subscribe(() => broadcast(true));

  const httpServer = createServer((req, res) => {
    void (async () => {
      securityHeaders(res);
      const url = new URL(req.url ?? '/', 'http://localhost');
      if (url.pathname === '/api/health') {
        sendJson(res, 200, { ...service.health(), version: '0.1.0', uptimeMs: process.uptime() * 1000 });
        return;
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
          const token = auth.login(password, clientIp(req));
          if (token === null) {
            sendJson(res, 401, { ok: false, code: 'AUTH', message: 'Identifiants invalides.' });
            return;
          }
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
      if (!config.openAccess && !auth.authenticate(req) && url.pathname.startsWith('/api/')) {
        sendJson(res, 401, { ok: false, code: 'AUTH', message: 'Authentification requise.' });
        return;
      }
      if (url.pathname === '/api/world') {
        sendJson(res, 200, service.snapshot());
        return;
      }
      if (url.pathname === '/api/export') {
        const snapshot = service.snapshot();
        const world = snapshot.world;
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
        if (!allowCommand(clientIp(req))) {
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
          const result = service.resetToWaiting(Date.now());
          sendJson(res, 200, {
            ok: true,
            backup: basename(result.backup),
            ...result.snapshot,
          });
          broadcast(true);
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
        if (!allowCommand(clientIp(req))) {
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
          if (service.isStarted()) {
            sendJson(res, 409, {
              ok: false,
              code: 'GAME_EXISTS',
              message: 'Une partie existe déjà ; le remplacement est une action explicite hors périmètre.',
            });
            return;
          }
          const snapshot = service.newGame(
            { seed: record.seed, empireId: record.empireId },
            Date.now(),
          );
          sendJson(res, 200, { ok: true, ...snapshot });
          broadcast(true);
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
        if (!allowCommand(clientIp(req))) {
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
          const result = service.command(record.commandId, command, Date.now(), baseSeq);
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
      let pathname = decodeURIComponent(url.pathname);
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
      res.setHeader('Cache-Control', filePath.endsWith('index.html') ? 'no-store' : 'public, max-age=3600');
      securityHeaders(res);
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      createReadStream(filePath).pipe(res);
    })().catch((error: unknown) => {
      if (!res.headersSent) {
        sendJson(res, 500, {
          ok: false,
          code: 'INTERNAL',
          message: error instanceof Error ? error.message : 'Erreur interne.',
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
    if (!isAllowedOrigin(origin, config) || (!config.openAccess && !auth.authenticate(req))) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (socket) => {
    socket.send(
      JSON.stringify({ type: 'hello', seq: service.getSeq(), saveVersion: service.getWorld().saveVersion }),
    );
    pushState(socket);
    socket.on('message', (raw: Buffer) => {
      try {
        const message: unknown = JSON.parse(raw.toString('utf8'));
        if (
          typeof message === 'object' &&
          message !== null &&
          'type' in message &&
          message.type === 'resync'
        ) {
          pushState(socket);
        }
      } catch {
        // message invalide ignoré
      }
    });
  });

  return {
    service,
    async listen(): Promise<number> {
      await new Promise<void>((resolve) => {
        httpServer.listen(config.port, config.host, () => resolve());
      });
      service.startLlm();
      ticker = setInterval(() => {
        service.tick();
        broadcast();
      }, 1_000);
      const address = httpServer.address();
      return typeof address === 'object' && address !== null ? address.port : config.port;
    },
    async close(): Promise<void> {
      if (ticker !== null) clearInterval(ticker);
      for (const client of wss.clients) client.close();
      wss.close();
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
      service.close();
    },
  };
}

export { SESSION_COOKIE, parseCookies };
