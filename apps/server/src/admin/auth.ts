import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { parseCookies } from '../auth.ts';
import type { AdminStore } from './store.ts';

export const ADMIN_COOKIE = 'ogame_admin';
const LOGIN_WINDOW_MS = 15 * 60_000;
const LOGIN_MAX_FAILURES = 5;
const MAX_TRACKED_IPS = 2_048;

export interface AdminAuthOptions {
  password: string;
  apiToken: string | null;
  secureCookie: boolean;
  ttlMs: number;
  store: AdminStore;
  now?: () => number;
}

export type AdminLoginResult =
  | { status: 'ok'; token: string; expiresAtMs: number }
  | { status: 'bad' }
  | { status: 'rate_limited'; retryAfterSeconds: number };

interface Failures {
  count: number;
  windowStart: number;
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * Authentification admin : mot de passe (scrypt, sel par instance) → cookie de
 * session dont seul le sha256 est stocké ; ou en-tête X-Admin-Token (mode MCP).
 * Rien de secret n'est journalisé ici.
 */
export class AdminAuth {
  private readonly salt = randomBytes(16);
  private readonly passwordHash: Buffer;
  private readonly apiToken: Buffer | null;
  private readonly secureCookie: boolean;
  private readonly ttlMs: number;
  private readonly store: AdminStore;
  private readonly now: () => number;
  private readonly failures = new Map<string, Failures>();

  constructor(options: AdminAuthOptions) {
    this.passwordHash = scryptSync(options.password, this.salt, 64);
    this.apiToken = options.apiToken === null ? null : Buffer.from(options.apiToken, 'utf8');
    this.secureCookie = options.secureCookie;
    this.ttlMs = options.ttlMs;
    this.store = options.store;
    this.now = options.now ?? (() => Date.now());
  }

  login(
    password: string,
    ip: string,
    meta?: { userAgent?: string | null; ipHash?: string | null },
  ): AdminLoginResult {
    const now = this.now();
    const entry = this.failuresFor(ip, now);
    if (entry !== undefined && entry.count >= LOGIN_MAX_FAILURES) {
      return {
        status: 'rate_limited',
        retryAfterSeconds: Math.max(1, Math.ceil((entry.windowStart + LOGIN_WINDOW_MS - now) / 1000)),
      };
    }
    let ok = false;
    try {
      ok =
        typeof password === 'string' &&
        timingSafeEqual(scryptSync(password, this.salt, 64), this.passwordHash);
    } catch {
      ok = false;
    }
    if (!ok) {
      if (entry === undefined) this.failures.set(ip, { count: 1, windowStart: now });
      else entry.count += 1;
      return { status: 'bad' };
    }
    this.failures.delete(ip);
    const token = randomBytes(32).toString('base64url');
    const expiresAtMs = now + this.ttlMs;
    this.store.sessionPut(hashToken(token), expiresAtMs, meta);
    return { status: 'ok', token, expiresAtMs };
  }

  /** 'cookie' si le cookie de session est valide (et renouvelé), 'token' si X-Admin-Token est correct, sinon null. */
  actor(req: IncomingMessage): 'cookie' | 'token' | null {
    return this.me(req)?.actor ?? null;
  }

  me(req: IncomingMessage): { actor: 'cookie' | 'token'; expiresAtMs: number | null } | null {
    const token = parseCookies(req.headers.cookie)[ADMIN_COOKIE];
    if (token !== undefined && token.length > 0) {
      const now = this.now();
      const key = hashToken(token);
      if (this.store.sessionGet(key, now) !== null) {
        this.store.sessionTouch(key, now, this.ttlMs);
        return { actor: 'cookie', expiresAtMs: now + this.ttlMs };
      }
    }
    if (this.apiTokenMatches(req.headers['x-admin-token'])) return { actor: 'token', expiresAtMs: null };
    return null;
  }

  /** Prolonge la session du cookie et renvoie son jeton pour le réémettre ; null sans session valide. */
  renew(req: IncomingMessage): { token: string; expiresAtMs: number } | null {
    const token = parseCookies(req.headers.cookie)[ADMIN_COOKIE];
    if (token === undefined || token.length === 0) return null;
    const now = this.now();
    const key = hashToken(token);
    if (this.store.sessionGet(key, now) === null) return null;
    this.store.sessionTouch(key, now, this.ttlMs);
    return { token, expiresAtMs: now + this.ttlMs };
  }

  logout(req: IncomingMessage): void {
    const token = parseCookies(req.headers.cookie)[ADMIN_COOKIE];
    if (token !== undefined) this.store.sessionRemove(hashToken(token));
  }

  cookie(token: string, expiresAtMs: number): string {
    void expiresAtMs; // Max-Age suit la TTL configurée, renouvelée à l'usage.
    return `${ADMIN_COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${Math.floor(
      this.ttlMs / 1000,
    )}${this.secureCookie ? '; Secure' : ''}`;
  }

  clearCookie(): string {
    return `${ADMIN_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${
      this.secureCookie ? '; Secure' : ''
    }`;
  }

  private apiTokenMatches(header: string | string[] | undefined): boolean {
    if (this.apiToken === null || typeof header !== 'string') return false;
    const candidate = Buffer.from(header, 'utf8');
    return candidate.length === this.apiToken.length && timingSafeEqual(candidate, this.apiToken);
  }

  /** Échecs en cours pour l'IP ; la fenêtre expirée est oubliée. */
  private failuresFor(ip: string, now: number): Failures | undefined {
    if (this.failures.size > MAX_TRACKED_IPS) {
      for (const [key, value] of this.failures) {
        if (now - value.windowStart >= LOGIN_WINDOW_MS) this.failures.delete(key);
      }
      // shortcut: si toutes les fenêtres sont actives, on vide tout ; à revoir si attaque distribuée.
      if (this.failures.size > MAX_TRACKED_IPS) this.failures.clear();
    }
    const entry = this.failures.get(ip);
    if (entry !== undefined && now - entry.windowStart >= LOGIN_WINDOW_MS) {
      this.failures.delete(ip);
      return undefined;
    }
    return entry;
  }
}
