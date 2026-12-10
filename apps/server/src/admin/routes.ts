import { createReadStream, existsSync, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { basename } from 'node:path';
import { catalog } from '@ogame/data';
import {
  applyAdminAction,
  availableFields,
  computePlanetEconomy,
  fleetInvariantViolations,
  planetCapacity,
  runDirector,
  runOps,
  runStrategy,
  TUNING_SPECS,
  type AdminAction,
  type AdminEvent,
  type AdminGift,
  type World,
} from '@ogame/sim';
import type { AdminConfig, ServerConfig } from '../config.ts';
import { backupTimestamp, type GameService } from '../game.ts';
import { log } from '../log.ts';
import { normalizePseudo } from '../players.ts';
import { validatePlayerCommand } from '../protocol.ts';
import type { WorldManager } from '../worlds.ts';
import { auditWrite, hashIp } from './audit.ts';
import type { AdminAuth } from './auth.ts';
import type { AdminStore } from './store.ts';

export interface AdminRuntime {
  store: AdminStore;
  auth: AdminAuth;
  config: AdminConfig;
}

export interface AdminContext {
  req: IncomingMessage;
  res: ServerResponse;
  url: URL;
  ip: string;
  config: ServerConfig;
  manager: WorldManager;
  /** null quand ADMIN_ENABLED n'est pas actif. */
  admin: AdminRuntime | null;
  readJson: (req: IncomingMessage) => Promise<unknown>;
  sendJson: (res: ServerResponse, status: number, value: unknown) => void;
  now?: () => number;
}

type Actor = 'cookie' | 'token';
type AuditResult = 'ok' | 'refused' | 'error';
type Body = Record<string, unknown>;

interface PendingWrite {
  actor: Actor;
  action: string;
  world: string | null;
  payload: unknown;
  done: boolean;
}

const PREFIX = '/api/admin/';
const NOT_FOUND = { ok: false, code: 'NOT_FOUND', message: 'Ressource inconnue.' };
const WORLD_NOT_FOUND = { ok: false, code: 'WORLD_NOT_FOUND', message: 'Monde inconnu.' };
const PROD_FORBIDDEN = {
  ok: false,
  code: 'FORBIDDEN_IN_PRODUCTION',
  message: 'Action interdite en production.',
};

/** Sous-routes d'un monde : méthodes permises et action d'audit des écritures. */
const WORLD_ROUTES: Record<string, { methods: string[]; action?: string }> = {
  '': { methods: ['GET'] },
  commands: { methods: ['GET'] },
  llm: { methods: ['GET', 'POST'], action: 'setWorldLlm' },
  'llm/drain': { methods: ['POST'], action: 'llmDrain' },
  'ai/empires': { methods: ['GET'] },
  'ai/trigger': { methods: ['POST'], action: 'aiTrigger' },
  tuning: { methods: ['GET', 'POST'], action: 'updateTuning' },
  events: { methods: ['GET', 'POST'], action: 'createEvent' },
  'events/:id': { methods: ['DELETE'], action: 'cancelEvent' },
  gifts: { methods: ['GET', 'POST'], action: 'sendGift' },
  reset: { methods: ['POST'], action: 'resetWorld' },
  summary: { methods: ['GET'] },
  invariants: { methods: ['GET'] },
  backups: { methods: ['GET'] },
  backup: { methods: ['POST'], action: 'backup' },
  grant: { methods: ['POST'], action: 'grant' },
  delete: { methods: ['DELETE'], action: 'deleteWorld' },
  command: { methods: ['POST'], action: 'adminCommand' },
  'command/batch': { methods: ['POST'], action: 'adminCommandBatch' },
  inspect: { methods: ['GET'] },
};

const isRecord = (value: unknown): value is Body =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const optNumber = (value: unknown): value is number | undefined =>
  value === undefined || (typeof value === 'number' && Number.isFinite(value));
const intIn = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;

function boundedInt(raw: string | null, fallback: number, min: number, max: number): number {
  const value = raw === null ? fallback : Number.parseInt(raw, 10);
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

/** true si la requête était une route admin (traitée), false sinon. */
export async function handleAdminRoute(ctx: AdminContext): Promise<boolean> {
  const { pathname } = ctx.url;
  if (!pathname.startsWith(PREFIX) && pathname !== '/api/admin') return false;
  if (ctx.admin === null) {
    ctx.sendJson(ctx.res, 404, NOT_FOUND);
    return true;
  }
  ctx.res.setHeader('X-Robots-Tag', 'noindex');
  const state: { write: PendingWrite | null } = { write: null };
  try {
    await route(ctx, ctx.admin, state);
  } catch (error) {
    log('error', 'admin.error', {
      path: pathname,
      message: error instanceof Error ? error.message : String(error),
    });
    const write = state.write;
    if (write !== null && !write.done) {
      try {
        auditWrite(ctx.admin.store, { ...write, result: 'error', ip: ctx.ip });
      } catch (auditError) {
        log('error', 'admin.audit_failed', {
          message: auditError instanceof Error ? auditError.message : String(auditError),
        });
      }
    }
    if (!ctx.res.headersSent) {
      ctx.sendJson(ctx.res, 500, { ok: false, code: 'INTERNAL', message: 'Erreur interne du serveur.' });
    } else {
      ctx.res.destroy();
    }
  }
  return true;
}

async function route(
  ctx: AdminContext,
  admin: AdminRuntime,
  state: { write: PendingWrite | null },
): Promise<void> {
  const { req, res, manager, ip } = ctx;
  const now = ctx.now ?? (() => Date.now());
  const method = req.method ?? 'GET';
  const path = ctx.url.pathname.slice(PREFIX.length).replace(/\/+$/, '');
  const send = (status: number, body: unknown): void => ctx.sendJson(res, status, body);
  const fail = (status: number, code: string, message: string): void =>
    send(status, { ok: false, code, message });
  const methodNotAllowed = (): void => fail(405, 'METHOD', 'Méthode non autorisée.');

  const startWrite = (actor: Actor, action: string, world: string | null): PendingWrite => {
    state.write = { actor, action, world, payload: {}, done: false };
    return state.write;
  };
  const setPayload = (payload: unknown): void => {
    if (state.write !== null) state.write.payload = payload;
  };
  /** Écrit la ligne d'audit de l'écriture en cours, puis seulement répond. */
  const finish = (result: AuditResult, status: number, body: unknown): void => {
    const write = state.write;
    if (write === null) throw new Error('Écriture admin sans audit');
    auditWrite(admin.store, { ...write, result, ip });
    write.done = true;
    send(status, body);
  };
  const readBody = async (): Promise<Body | null> => {
    try {
      const value = await ctx.readJson(req);
      if (isRecord(value)) return value;
    } catch (error) {
      if (error instanceof Error && error.message === 'BODY_TOO_LARGE') {
        finish('refused', 413, { ok: false, code: 'BODY_TOO_LARGE', message: 'Corps trop volumineux.' });
        return null;
      }
    }
    finish('refused', 400, { ok: false, code: 'BAD_REQUEST', message: 'Corps JSON invalide.' });
    return null;
  };

  if (path === 'login') {
    if (method !== 'POST') return methodNotAllowed();
    startWrite('cookie', 'adminLogin', null);
    const body = await readBody();
    if (body === null) return;
    const password = body['password'];
    if (typeof password !== 'string') {
      return finish('refused', 400, { ok: false, code: 'BAD_REQUEST', message: 'Mot de passe attendu.' });
    }
    const userAgent = req.headers['user-agent'] ?? null;
    const result = admin.auth.login(password, ip, { userAgent, ipHash: hashIp(ip) });
    if (result.status === 'ok') {
      res.setHeader('Set-Cookie', admin.auth.cookie(result.token, result.expiresAtMs));
      return finish('ok', 200, { ok: true, expiresAtMs: result.expiresAtMs });
    }
    if (result.status === 'rate_limited') {
      res.setHeader('Retry-After', String(result.retryAfterSeconds));
      return finish('refused', 429, {
        ok: false,
        code: 'RATE_LIMIT',
        message: 'Trop de tentatives ; réessayez plus tard.',
      });
    }
    return finish('refused', 401, {
      ok: false,
      code: 'ADMIN_REQUIRED',
      message: 'Authentification admin requise.',
    });
  }

  const me = admin.auth.me(req);
  if (me === null) return fail(401, 'ADMIN_REQUIRED', 'Authentification admin requise.');
  const actor = me.actor;
  const production = admin.config.production;

  if (path === 'logout') {
    if (method !== 'POST') return methodNotAllowed();
    startWrite(actor, 'adminLogout', null);
    admin.auth.logout(req);
    res.setHeader('Set-Cookie', admin.auth.clearCookie());
    return finish('ok', 200, { ok: true });
  }
  if (path === 'me') {
    if (method !== 'GET') return methodNotAllowed();
    let expiresAtMs = me.expiresAtMs;
    if (actor === 'cookie') {
      // Cookie « 24 h renouvelées à l'usage » : même jeton, nouvelle expiration.
      const renewed = admin.auth.renew(req);
      if (renewed !== null) {
        res.setHeader('Set-Cookie', admin.auth.cookie(renewed.token, renewed.expiresAtMs));
        expiresAtMs = renewed.expiresAtMs;
      }
    }
    return send(200, {
      ok: true,
      actor,
      adminEnabled: true,
      production,
      appEnv: admin.config.appEnv,
      expiresAtMs,
    });
  }
  if (path === 'health') {
    if (method !== 'GET') return methodNotAllowed();
    const memory = process.memoryUsage();
    const counts = admin.store.counts();
    return send(200, {
      ok: true,
      version: '0.1.0',
      uptimeMs: process.uptime() * 1000,
      env: production ? 'production' : 'development',
      production,
      appEnv: admin.config.appEnv,
      worlds: manager.stats(),
      memory: { rssBytes: memory.rss, heapUsedBytes: memory.heapUsed },
      admin: { sessions: counts.sessions, auditRows: counts.audit },
      flags: admin.store.flags(),
      allowTimeWarp: admin.config.allowTimeWarp,
      allowWorldDelete: admin.config.allowWorldDelete,
      allowAdminCommands: admin.config.allowAdminCommands,
      timeScale: manager.stats().timeScale,
    });
  }
  if (path === 'worlds') {
    if (method !== 'GET') return methodNotAllowed();
    const open = new Set(manager.openSlugs());
    const worlds = manager.listStoredWorlds().map((info) => {
      const base = {
        slug: info.slug,
        legacy: info.legacy,
        sizeBytes: info.sizeBytes,
        mtimeMs: info.mtimeMs,
        open: open.has(info.slug),
      };
      if (open.has(info.slug)) {
        // Monde déjà en cache : `get` ne fait que le retrouver, sans ouverture.
        const service = manager.get(info.slug);
        const health = service.health();
        return {
          ...base,
          started: service.isStarted(),
          saveVersion: service.getWorld().saveVersion,
          hash: health.hash,
          gameMs: health.gameMs,
          seq: health.seq,
        };
      }
      const meta = manager.readWorldMeta(info.path);
      return {
        ...base,
        started: meta?.started ?? null,
        saveVersion: meta?.saveVersion ?? null,
        hash: meta?.hash ?? null,
        gameMs: meta?.gameMs ?? null,
        seq: meta?.seq ?? null,
      };
    });
    return send(200, { ok: true, worlds });
  }
  if (path === 'sessions') {
    if (method === 'GET') {
      return send(200, {
        ok: true,
        // Les clés de session (hash du cookie) restent côté serveur.
        adminSessions: admin.store.sessionList(now()).map((session) => ({
          createdAtMs: session.createdAtMs,
          expiresAtMs: session.expiresAtMs,
          lastSeenAtMs: session.lastSeenAtMs,
          userAgent: session.userAgent,
          ipHash: session.ipHash,
        })),
        playerSessions: manager.getDefault().store.sessionList(now()).map(({ expiresAt }) => ({ expiresAt })),
      });
    }
    if (method !== 'DELETE') return methodNotAllowed();
    startWrite(actor, 'revokeSessions', null);
    const adminRevoked = admin.store.sessionsRevokeAll();
    const playerStore = manager.getDefault().store;
    const players = playerStore.sessionList(now());
    for (const session of players) playerStore.sessionRemove(session.key);
    const revoked = { admin: adminRevoked, players: players.length };
    setPayload(revoked);
    return finish('ok', 200, { ok: true, revoked });
  }
  if (path === 'audit') {
    if (method !== 'GET') return methodNotAllowed();
    const params = ctx.url.searchParams;
    return send(200, {
      ok: true,
      entries: admin.store.auditList({
        limit: boundedInt(params.get('limit'), 50, 1, 200),
        world: params.get('world') || null,
        action: params.get('action') || null,
      }),
    });
  }
  if (path.startsWith('backups/')) {
    if (method !== 'GET') return methodNotAllowed();
    const file = path.slice('backups/'.length);
    const download = startWrite(actor, 'backupDownload', null);
    download.payload = { file };
    const entry = file.includes('/') || file.includes('\\') || file.includes('..') ||
      file.startsWith('.') || file !== basename(file)
      ? undefined
      : backupWhitelist(manager).get(file);
    if (entry === undefined) return finish('refused', 404, NOT_FOUND);
    auditWrite(admin.store, { ...download, result: 'ok', ip });
    download.done = true;
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${file}"`);
    res.setHeader('Content-Length', String(statSync(entry).size));
    res.setHeader('Cache-Control', 'no-store');
    createReadStream(entry).on('error', () => res.destroy()).pipe(res);
    return;
  }
  if (path === 'dev/advance') {
    if (method !== 'POST') return methodNotAllowed();
    const advance = startWrite(actor, 'devAdvance', null);
    if (production && !admin.config.allowTimeWarp) return finish('refused', 403, PROD_FORBIDDEN);
    const body = await readBody();
    if (body === null) return;
    const minutes = body['minutes'];
    const slug = normalizePseudo(body['slug'] ?? manager.defaultSlug);
    advance.payload = { minutes, slug };
    advance.world = slug;
    if (!intIn(minutes, 1, 43_200)) {
      return finish('refused', 400, {
        ok: false,
        code: 'BAD_REQUEST',
        message: 'minutes : entier de 1 à 43 200 attendu.',
      });
    }
    if (slug === null || !manager.has(slug)) return finish('refused', 404, WORLD_NOT_FOUND);
    const result = manager.get(slug).advanceGameMs(minutes * 60_000);
    return finish('ok', 200, { ok: true, ...result });
  }
  if (path === 'dev/time-scale') {
    if (method !== 'POST') return methodNotAllowed();
    startWrite(actor, 'timeScale', null);
    if (production && !admin.config.allowTimeWarp) return finish('refused', 403, PROD_FORBIDDEN);
    const body = await readBody();
    if (body === null) return;
    setPayload({ scale: body['scale'] });
    if (!intIn(body['scale'], 1, 1_000)) {
      return finish('refused', 400, {
        ok: false,
        code: 'BAD_REQUEST',
        message: 'scale : entier de 1 à 1 000 attendu.',
      });
    }
    manager.setTimeScale(body['scale']);
    return finish('ok', 200, { ok: true, scale: body['scale'] });
  }

  const worldMatch = /^worlds\/([^/]+)(?:\/(.+))?$/.exec(path);
  if (worldMatch === null) return send(404, NOT_FOUND);
  const rawSlug = worldMatch[1] ?? '';
  const rawSub = worldMatch[2] ?? '';
  const eventId = /^events\/([^/]+)$/.exec(rawSub)?.[1] ?? null;
  const sub = eventId === null ? rawSub : 'events/:id';
  const spec = WORLD_ROUTES[sub];
  if (spec === undefined) return send(404, NOT_FOUND);
  if (!spec.methods.includes(method)) return methodNotAllowed();
  const slug = normalizePseudo(rawSlug);
  const isWrite = method !== 'GET' && spec.action !== undefined;
  if (isWrite) startWrite(actor, spec.action ?? '', slug ?? rawSlug.slice(0, 64));
  // Vérification disque AVANT toute ouverture : un pseudo inconnu ne crée rien.
  if (slug === null || !manager.has(slug)) {
    return isWrite ? finish('refused', 404, WORLD_NOT_FOUND) : send(404, WORLD_NOT_FOUND);
  }

  if (sub === 'delete' || sub === 'reset') {
    if (production && !admin.config.allowWorldDelete) return finish('refused', 403, PROD_FORBIDDEN);
    const body = await readBody();
    if (body === null) return;
    setPayload({ confirm: body['confirm'] });
    if (body['confirm'] !== slug) {
      return finish('refused', 400, {
        ok: false,
        code: 'BAD_REQUEST',
        message: 'Confirmation invalide : renvoyez le slug exact.',
      });
    }
    if (sub === 'reset') {
      // resetToWaiting fait un VACUUM INTO avant de recréer le monde.
      // Supprimé pendant la lecture du corps : ne pas le recréer (404, un 401 déconnecterait l'admin).
      const target = manager.getExisting(slug);
      if (target === null) return finish('refused', 404, WORLD_NOT_FOUND);
      const { backup } = target.resetToWaiting(now());
      setPayload({ confirm: slug, backup: basename(backup) });
      return finish('ok', 200, { ok: true, backup: basename(backup) });
    }
    if (slug === manager.defaultSlug) {
      return finish('refused', 403, {
        ok: false,
        code: 'FORBIDDEN',
        message: 'Le monde par défaut ne peut pas être supprimé.',
      });
    }
    const { removed } = manager.remove(slug);
    return finish('ok', 200, { ok: true, removed });
  }
  if (sub === 'backups') return send(200, { ok: true, backups: manager.backupFiles(slug).map(publicBackup) });
  if (sub === 'grant' && production && !admin.config.devGrant) {
    return finish('refused', 403, PROD_FORBIDDEN);
  }
  if (sub === 'ai/trigger' && production && !admin.config.allowTimeWarp) {
    return finish('refused', 403, PROD_FORBIDDEN);
  }
  if ((sub === 'command' || sub === 'command/batch') && production && !admin.config.allowAdminCommands) {
    return finish('refused', 403, PROD_FORBIDDEN);
  }

  // Seul endroit qui ouvre un monde (rattrapage du temps inclus).
  const service = manager.get(slug);
  const world = service.getWorld();
  const humanRetention =
    world.humanEmpireId === null ? undefined : world.retention[String(world.humanEmpireId)];

  switch (sub) {
    case '':
      return send(200, {
        ok: true,
        world: {
          slug,
          started: service.isStarted(),
          saveVersion: world.saveVersion,
          seq: service.getSeq(),
          hash: service.getHash(),
          gameMs: world.nowMs,
          planets: world.planets.length,
          empires: world.empires.length,
          tuning: world.tuning,
          llmActif: world.ai.llm ?? false,
          adminEvents: world.adminEvents,
          cadeauxNonReclames: (humanRetention?.adminGifts ?? []).filter((gift) => gift.claimedAtMs === null)
            .length,
        },
        note: 'ouvrir un monde le rattrape et peut fermer un autre monde du cache',
      });
    case 'commands':
      return send(200, {
        ok: true,
        commands: service.commands(boundedInt(ctx.url.searchParams.get('limit'), 50, 1, 200)),
      });
    case 'llm': {
      if (method === 'POST') {
        const body = await readBody();
        if (body === null) return;
        const enabled = body['enabled'];
        setPayload({ enabled });
        if (typeof enabled !== 'boolean') {
          return finish('refused', 400, { ok: false, code: 'BAD_REQUEST', message: 'enabled : booléen attendu.' });
        }
        service.tick();
        const result = applyAdminAction(world, catalog, { type: 'setWorldLlm', enabled });
        if (!result.ok) return finish('refused', 400, { ok: false, code: 'BAD_REQUEST', message: result.reason });
        service.commitAdminChange(now());
        return finish('ok', 200, { ok: true, enabled });
      }
      return send(200, {
        ok: true,
        metrics: service.metrics(),
        llmEnabledMeta: service.store.getMeta('llm_enabled'),
        worldLlm: world.ai.llm ?? null,
        usage24h: service.store.llmUsageSummary(now() - 86_400_000),
        pendingJobs: service.store.llmPendingJobs(now(), 20),
        messages: service.store.llmListMessages(20),
        state: service.snapshot().llm ?? null,
      });
    }
    case 'llm/drain': {
      const summary = await service.drainLlmOnce();
      if (summary === null) {
        return finish('error', 501, {
          ok: false,
          code: 'NOT_IMPLEMENTED',
          message: 'Aucun service LLM configuré sur ce serveur.',
        });
      }
      setPayload({ summary });
      return finish('ok', 200, { ok: true, summary });
    }
    case 'ai/empires':
      return send(200, { ok: true, empires: empiresView(service) });
    case 'ai/trigger': {
      const body = await readBody();
      if (body === null) return;
      const { empireId, cycle } = body;
      setPayload({ empireId, cycle });
      if (cycle !== 'strategy' && cycle !== 'ops' && cycle !== 'director') {
        return finish('refused', 400, {
          ok: false,
          code: 'BAD_REQUEST',
          message: 'cycle : strategy, ops ou director attendu.',
        });
      }
      const empire = world.empires.find((item) => item.id === empireId);
      if (empire === undefined || !empire.alive) return finish('refused', 404, NOT_FOUND);
      service.tick(); // tick → action → saveNow (D128).
      if (cycle === 'director') runDirector(world);
      else if (cycle === 'strategy') runStrategy(world, catalog, empire);
      else runOps(world, catalog, empire);
      service.commitAdminChange(now());
      return finish('ok', 200, { ok: true, cycle, empireId });
    }
    case 'summary':
      return send(200, summaryView(service));
    case 'invariants':
      return send(200, { ok: true, violations: invariantViolations(world) });
    case 'tuning': {
      if (method === 'GET') return send(200, { ok: true, tuning: world.tuning, specs: TUNING_SPECS });
      const body = await readBody();
      if (body === null) return;
      const patch = isRecord(body['patch']) ? body['patch'] : isRecord(body['preset']) ? body['preset'] : null;
      setPayload({ patch });
      if (patch === null) {
        return finish('refused', 400, {
          ok: false,
          code: 'BAD_REQUEST',
          message: 'Objet `patch` ou `preset` attendu.',
        });
      }
      // Ordre des écritures (phase 5 incluse) : tick → applyAdminAction → saveNow (D128, pas de rétroactif).
      service.tick();
      // clampTuning (sim) borne et filtre chaque clé reçue.
      const result = applyAdminAction(world, catalog, {
        type: 'updateTuning',
        patch: patch,
      });
      if (!result.ok) return finish('refused', 400, { ok: false, code: 'BAD_REQUEST', message: result.reason });
      service.commitAdminChange(now());
      return result.type === 'updateTuning'
        ? finish('ok', 200, { ok: true, before: result.before, after: result.after })
        : finish('error', 500, { ok: false, code: 'INTERNAL', message: 'Erreur interne du serveur.' });
    }
    case 'events': {
      if (method === 'GET') return send(200, { ok: true, events: world.adminEvents });
      const body = await readBody();
      if (body === null) return;
      const event = body['event'];
      setPayload({ event });
      if (!isRecord(event) || (event['targetCoord'] !== undefined && !isRecord(event['targetCoord']))) {
        return finish('refused', 400, { ok: false, code: 'BAD_REQUEST', message: 'Objet `event` attendu.' });
      }
      service.tick();
      // L'horloge de jeu avance pendant que l'opérateur remplit le formulaire :
      // un début « maintenant » arrive donc déjà passé. On tolère une minute de
      // retard, recollée à l'instant présent en conservant la durée voulue ;
      // au-delà, le moteur refuse (aucun rétroactif).
      const tolerated = 60_000;
      const rawStart = event['startsAtMs'];
      const rawEnd = event['endsAtMs'];
      if (typeof rawStart === 'number' && typeof rawEnd === 'number') {
        const lateBy = world.nowMs - rawStart;
        if (lateBy > 0 && lateBy <= tolerated) {
          event['startsAtMs'] = world.nowMs;
          event['endsAtMs'] = rawEnd + lateBy;
          setPayload({ event, recaleMs: lateBy });
        }
      }
      // Le moteur valide chaque champ (dates, titre, type, coordonnées).
      const result = applyAdminAction(world, catalog, {
        type: 'createEvent',
        event: event as unknown as Omit<AdminEvent, 'id' | 'spawned'>,
      });
      if (!result.ok) return finish('refused', 400, { ok: false, code: 'BAD_REQUEST', message: result.reason });
      service.commitAdminChange(now());
      return result.type === 'createEvent'
        ? finish('ok', 200, { ok: true, event: result.event })
        : finish('error', 500, { ok: false, code: 'INTERNAL', message: 'Erreur interne du serveur.' });
    }
    case 'events/:id': {
      const id = decodeURIComponent(eventId ?? '');
      setPayload({ eventId: id });
      service.tick();
      const result = applyAdminAction(world, catalog, { type: 'cancelEvent', eventId: id });
      if (!result.ok) return finish('refused', 404, NOT_FOUND);
      service.commitAdminChange(now());
      return result.type === 'cancelEvent'
        ? finish('ok', 200, { ok: true, eventId: result.eventId, wasActive: result.wasActive })
        : finish('error', 500, { ok: false, code: 'INTERNAL', message: 'Erreur interne du serveur.' });
    }
    case 'gifts': {
      if (method === 'GET') return send(200, { ok: true, gifts: humanRetention?.adminGifts ?? [] });
      const body = await readBody();
      if (body === null) return;
      const gift = body['gift'];
      setPayload({ gift });
      const giftPayload = isRecord(gift) ? gift['payload'] : undefined;
      if (
        !isRecord(gift) ||
        (giftPayload !== undefined && !isRecord(giftPayload)) ||
        (isRecord(giftPayload) && giftPayload['items'] !== undefined && !Array.isArray(giftPayload['items']))
      ) {
        return finish('refused', 400, { ok: false, code: 'BAD_REQUEST', message: 'Objet `gift` attendu.' });
      }
      service.tick();
      const result = applyAdminAction(world, catalog, {
        type: 'sendGift',
        gift: gift as unknown as Omit<AdminGift, 'id' | 'createdAtMs' | 'claimedAtMs'>,
      });
      if (!result.ok) return finish('refused', 400, { ok: false, code: 'BAD_REQUEST', message: result.reason });
      service.commitAdminChange(now());
      return result.type === 'sendGift'
        ? finish('ok', 200, { ok: true, gift: result.gift })
        : finish('error', 500, { ok: false, code: 'INTERNAL', message: 'Erreur interne du serveur.' });
    }
    case 'backup': {
      const target = service.store.backup(backupTimestamp(now()));
      if (!existsSync(target)) {
        return finish('error', 500, { ok: false, code: 'INTERNAL', message: 'Erreur interne du serveur.' });
      }
      const sizeBytes = statSync(target).size;
      setPayload({ file: basename(target), sizeBytes });
      return finish('ok', 200, { ok: true, file: basename(target), sizeBytes });
    }
    case 'grant': {
      const body = await readBody();
      if (body === null) return;
      setPayload(body);
      const action = parseGrant(body);
      if (action === null) {
        return finish('refused', 400, { ok: false, code: 'BAD_REQUEST', message: 'Corps de grant invalide.' });
      }
      service.tick(); // tick → applyAdminAction → saveNow (D128).
      const result = applyAdminAction(world, catalog, action);
      if (!result.ok) return finish('refused', 400, { ok: false, code: 'BAD_REQUEST', message: result.reason });
      service.commitAdminChange(now());
      const credited = result.type === 'grant' ? result.credited : null;
      setPayload({ request: body, credited });
      return finish('ok', 200, { ok: true, credited });
    }
    case 'command': {
      const body = await readBody();
      if (body === null) return;
      setPayload({ command: body['command'] });
      const command = validatePlayerCommand(body['command']);
      if (command === null) {
        return finish('refused', 400, { ok: false, code: 'BAD_COMMAND', message: 'Commande invalide.' });
      }
      service.tick(now());
      const response = service.command(crypto.randomUUID(), command, now());
      return finish(response.ok ? 'ok' : 'refused', 200, response);
    }
    case 'command/batch': {
      const body = await readBody();
      if (body === null) return;
      const commands = body['commands'];
      if (!Array.isArray(commands) || commands.length < 1 || commands.length > 50) {
        setPayload({ count: Array.isArray(commands) ? commands.length : null, stoppedAt: null });
        return finish('refused', 400, {
          ok: false,
          code: 'BAD_REQUEST',
          message: 'commands : tableau de 1 à 50 commandes attendu.',
        });
      }
      const stopOnError = body['stopOnError'] !== false;
      const results: { index: number; ok: boolean; code?: string; message?: string; seq: number }[] = [];
      let stoppedAt: number | null = null;
      service.tick(now());
      for (const [index, raw] of commands.entries()) {
        const command = validatePlayerCommand(raw);
        const response =
          command === null
            ? { ok: false, code: 'BAD_COMMAND', message: 'Commande invalide.', seq: service.getSeq() }
            : service.command(crypto.randomUUID(), command, now());
        results.push({
          index,
          ok: response.ok,
          ...(response.code === undefined ? {} : { code: response.code }),
          ...(response.message === undefined ? {} : { message: response.message }),
          seq: response.seq,
        });
        if (!response.ok && stopOnError) {
          stoppedAt = index;
          break;
        }
      }
      setPayload({ count: commands.length, stoppedAt });
      return finish('ok', 200, { ok: true, results, stoppedAt });
    }
    case 'inspect':
      return inspect(ctx.url.searchParams, service, now(), send);
    default:
      return send(404, NOT_FOUND);
  }
}

function inspect(
  params: URLSearchParams,
  service: GameService,
  nowMs: number,
  send: (status: number, body: unknown) => void,
): void {
  const world = service.getWorld();
  const bad = (message: string): void => send(400, { ok: false, code: 'BAD_REQUEST', message });
  switch (params.get('what')) {
    case 'planet': {
      const raw = params.get('planetId');
      if (raw === null || !/^\d+$/.test(raw)) return bad('planetId : entier attendu.');
      const planet = world.planets.find((item) => item.id === Number(raw));
      if (planet === undefined) return send(404, NOT_FOUND);
      const empire = world.empires.find((item) => item.id === planet.ownerId);
      return send(200, {
        ok: true,
        planet: {
          id: planet.id,
          name: planet.name,
          coord: planet.coord,
          ownerId: planet.ownerId,
          resources: units(planet.resources),
          buildings: planet.buildings,
          buildingsExtra: planet.buildingsExtra ?? {},
          ships: planet.ships,
          defenses: planet.defenses,
          buildingQueue: planet.buildingQueue,
          economy:
            empire === undefined
              ? null
              : computePlanetEconomy(catalog, planet, empire.research, world.nowMs, world.tuning, world.adminEvents),
          freeFields: availableFields(planet),
        },
      });
    }
    case 'galaxy': {
      const systems = new Map<string, { system: string; planets: unknown[] }>();
      for (const planet of world.planets) {
        const key = `${planet.coord.galaxy}:${planet.coord.system}`;
        let entry = systems.get(key);
        if (entry === undefined) {
          if (systems.size >= 80) continue;
          entry = { system: key, planets: [] };
          systems.set(key, entry);
        }
        entry.planets.push({
          position: planet.coord.position,
          planetId: planet.id,
          ownerId: planet.ownerId,
          ownerName: world.empires.find((item) => item.id === planet.ownerId)?.name ?? null,
        });
      }
      return send(200, { ok: true, systems: [...systems.values()] });
    }
    case 'ai_empires':
      return send(200, { ok: true, empires: empiresView(service) });
    case 'reports':
      return send(200, {
        ok: true,
        reports: world.missionReports.slice(-5).map((report) => ({
          id: report.id,
          kind: report.mission,
          at: report.at,
          target: report.targetCoord,
          result: report.outcome,
        })),
      });
    case 'llm_usage':
      return send(200, {
        ok: true,
        usage24h: service.store.llmUsageSummary(nowMs - DAY_MS),
        messages: service.store.llmListMessages(20),
      });
    case 'tuning':
      return send(200, { ok: true, tuning: world.tuning, specs: TUNING_SPECS });
    default:
      return bad('what : planet, galaxy, ai_empires, reports, llm_usage ou tuning attendu.');
  }
}

function publicBackup(entry: { name: string; sizeBytes: number; mtimeMs: number }): {
  name: string;
  sizeBytes: number;
  mtimeMs: number;
} {
  // Le chemin absolu reste côté serveur.
  return { name: entry.name, sizeBytes: entry.sizeBytes, mtimeMs: entry.mtimeMs };
}

/** Liste blanche des sauvegardes téléchargeables : nom de base → chemin absolu. */
function backupWhitelist(manager: WorldManager): Map<string, string> {
  const result = new Map<string, string>();
  for (const info of manager.listStoredWorlds()) {
    try {
      for (const file of manager.backupFiles(info.slug)) result.set(file.name, file.path);
    } catch {
      // Base au nom non normalisable : aucune sauvegarde exposée.
    }
  }
  return result;
}

function parseGrant(body: Body): Extract<AdminAction, { type: 'grant' }> | null {
  const { planetId, resources, tokens, items, relics, fragments } = body;
  if (!optNumber(planetId) || !optNumber(tokens) || !optNumber(relics) || !optNumber(fragments)) return null;
  if (
    resources !== undefined &&
    (!isRecord(resources) ||
      !optNumber(resources['metal']) ||
      !optNumber(resources['crystal']) ||
      !optNumber(resources['deuterium']))
  ) {
    return null;
  }
  if (
    items !== undefined &&
    (!Array.isArray(items) ||
      !items.every(
        (item) => isRecord(item) && typeof item['itemId'] === 'string' && typeof item['count'] === 'number',
      ))
  ) {
    return null;
  }
  return {
    type: 'grant',
    ...(planetId === undefined ? {} : { planetId }),
    ...(resources === undefined
      ? {}
      : { resources: resources }),
    ...(tokens === undefined ? {} : { tokens }),
    ...(items === undefined ? {} : { items: items as { itemId: string; count: number }[] }),
    ...(relics === undefined ? {} : { relics }),
    ...(fragments === undefined ? {} : { fragments }),
  };
}

const DAY_MS = 86_400_000;
const units = (milli: { metal: number; crystal: number; deuterium: number }) => ({
  metal: Math.floor(milli.metal / 1000),
  crystal: Math.floor(milli.crystal / 1000),
  deuterium: Math.floor(milli.deuterium / 1000),
});

function summaryView(service: GameService): Record<string, unknown> {
  const world = service.getWorld();
  const human = world.humanEmpireId;
  const empire = human === null ? undefined : world.empires[human];
  const retention = human === null ? undefined : world.retention[String(human)];
  const ownedIds = new Set(world.planets.filter((planet) => planet.ownerId === human).map((planet) => planet.id));
  const planets = world.planets
    .filter((planet) => ownedIds.has(planet.id))
    .map((planet) => ({
      id: planet.id,
      coord: planet.coord,
      name: planet.name,
      resources: units(planet.resources),
      ratesPerHour:
        empire === undefined
          ? null
          : units(
              computePlanetEconomy(catalog, planet, empire.research, world.nowMs, world.tuning, world.adminEvents)
                .ratesMilli,
            ),
      buildingQueue: planet.buildingQueue,
    }));
  return {
    ok: true,
    day: Math.floor(world.nowMs / DAY_MS),
    gameMs: world.nowMs,
    started: service.isStarted(),
    seq: service.getSeq(),
    hash: service.getHash(),
    saveVersion: world.saveVersion,
    planets,
    fleetsEnVol: world.fleets.filter((fleet) => fleet.ownerId === human).length,
    attaquesEntrantes: world.fleets.filter(
      (fleet) =>
        fleet.ownerId !== human &&
        fleet.mission === 'attack' &&
        fleet.targetPlanetId !== null &&
        ownedIds.has(fleet.targetPlanetId),
    ).length,
    retention: {
      jour: retention?.day ?? null,
      cadeauxNonReclames: (retention?.adminGifts ?? []).filter((gift) => gift.claimedAtMs === null).length,
      evenementDuJour: retention?.event ?? null,
    },
    tuning: world.tuning,
  };
}

/** Contrôles en lecture seule : invariants de flotte + trois contrôles maison. */
function invariantViolations(world: World): string[] {
  const violations = [...fleetInvariantViolations(world)];
  for (const planet of world.planets) {
    const capacity = planetCapacity(catalog, planet);
    for (const key of ['metal', 'crystal', 'deuterium'] as const) {
      const value = planet.resources[key];
      if (value < 0) violations.push(`planète ${planet.id} : ${key} négatif (${value})`);
      // Sans propriétaire, rien ne borne le stock (débris, butin) : contrôle limité aux planètes possédées.
      if (planet.ownerId !== null && value > capacity[key]) {
        violations.push(`planète ${planet.id} : ${key} au-delà de la capacité (${value} > ${capacity[key]})`);
      }
    }
    let previousFinish = -Infinity;
    for (const order of planet.buildingQueue) {
      if (order.startedAt > order.finishAt || order.startedAt < previousFinish) {
        violations.push(`planète ${planet.id} : file de bâtiment non croissante (ordre ${order.id})`);
      }
      previousFinish = order.finishAt;
    }
  }
  return violations;
}

function empiresView(service: GameService): unknown[] {
  const world = service.getWorld();
  return world.empires.map((empire) => {
    const owned = world.planets.filter((planet) => planet.ownerId === empire.id);
    const resources = { metal: 0, crystal: 0, deuterium: 0 };
    for (const planet of owned) {
      resources.metal += planet.resources.metal;
      resources.crystal += planet.resources.crystal;
      resources.deuterium += planet.resources.deuterium;
    }
    return {
      id: empire.id,
      name: empire.name,
      alive: empire.alive,
      personality: empire.personality ?? null,
      posture: empire.posture,
      plan: empire.plan ?? null,
      power: empire.lastPower,
      planets: owned.length,
      resourcesMilli: resources,
      fleets: world.fleets.filter((fleet) => fleet.ownerId === empire.id).length,
      researchOrder: empire.researchOrder,
      memory: empire.memory.slice(-5),
    };
  });
}
