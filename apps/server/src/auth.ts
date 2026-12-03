import {
  createHash,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto';
import type { IncomingMessage } from 'node:http';

const SESSION_COOKIE = 'ogame_session';
const SESSION_TTL_MS = 30 * 86_400_000;
const LOGIN_WINDOW_MS = 60_000;
const LOGIN_MAX_ATTEMPTS = 5;

interface Session {
  expiresAt: number;
}

interface Attempt {
  count: number;
  windowStart: number;
  blockedUntil: number;
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function parseCookies(header: string | undefined): Record<string, string> {
  if (header === undefined) return {};
  const result: Record<string, string> = {};
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (key.length === 0) continue;
    // Un cookie malformé (`%` seul) ne doit pas faire tomber la requête :
    // la valeur est ignorée, comme un cookie absent.
    try {
      result[key] = decodeURIComponent(value);
    } catch {
      continue;
    }
  }
  return result;
}

export interface SessionStore {
  /** Sessions non expirées, chargées au démarrage (survit aux redéploiements). */
  list(now: number): { key: string; expiresAt: number }[];
  put(key: string, expiresAt: number): void;
  remove(key: string): void;
}

export class Auth {
  private readonly salt: Buffer;
  private readonly passwordHash: Buffer;
  private readonly sessions = new Map<string, Session>();
  private readonly attempts = new Map<string, Attempt>();
  private readonly secureCookie: boolean;
  private readonly store: SessionStore | null;

  constructor(password: string, secureCookie: boolean, store?: SessionStore) {
    this.salt = randomBytes(16);
    this.passwordHash = scryptSync(password, this.salt, 64);
    this.secureCookie = secureCookie;
    this.store = store ?? null;
    if (store !== undefined) {
      for (const row of store.list(Date.now())) {
        this.sessions.set(row.key, { expiresAt: row.expiresAt });
      }
    }
  }

  /** Vérifie le mot de passe en temps constant et applique le rate limit. */
  login(password: string, ip: string, now = Date.now()): string | null {
    const attempt = this.attempt(ip, now);
    if (attempt.blockedUntil > now) return null;
    if (attempt.count >= LOGIN_MAX_ATTEMPTS) {
      attempt.blockedUntil = now + LOGIN_WINDOW_MS;
      return null;
    }
    attempt.count += 1;
    const candidate = scryptSync(password, this.salt, 64);
    if (!timingSafeEqual(candidate, this.passwordHash)) return null;
    attempt.count = 0;
    const token = randomBytes(32).toString('base64url');
    const expiresAt = now + SESSION_TTL_MS;
    const key = hashToken(token);
    this.sessions.set(key, { expiresAt });
    this.store?.put(key, expiresAt);
    return token;
  }

  authenticate(req: IncomingMessage, now = Date.now()): boolean {
    const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
    if (token === undefined) return false;
    const key = hashToken(token);
    const session = this.sessions.get(key);
    if (session === undefined) return false;
    if (session.expiresAt <= now) {
      this.sessions.delete(key);
      this.store?.remove(key);
      return false;
    }
    return true;
  }

  logout(req: IncomingMessage): void {
    const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
    if (token !== undefined) {
      const key = hashToken(token);
      this.sessions.delete(key);
      this.store?.remove(key);
    }
  }

  cookie(token: string): string {
    const secure = this.secureCookie ? '; Secure' : '';
    return `${SESSION_COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${Math.floor(
      SESSION_TTL_MS / 1000,
    )}${secure}`;
  }

  clearCookie(): string {
    return `${SESSION_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${
      this.secureCookie ? '; Secure' : ''
    }`;
  }

  private attempt(ip: string, now: number): Attempt {
    if (this.attempts.size >= 2_048) {
      for (const [key, entry] of this.attempts) {
        if (now - entry.windowStart > LOGIN_WINDOW_MS && entry.blockedUntil <= now) {
          this.attempts.delete(key);
        }
      }
    }
    let attempt = this.attempts.get(ip);
    if (attempt === undefined) {
      attempt = { count: 0, windowStart: now, blockedUntil: 0 };
      this.attempts.set(ip, attempt);
    }
    if (now - attempt.windowStart > LOGIN_WINDOW_MS) {
      attempt.count = 0;
      attempt.windowStart = now;
    }
    return attempt;
  }
}

export { SESSION_COOKIE };
