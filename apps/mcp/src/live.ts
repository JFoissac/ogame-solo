/** Client HTTP du serveur admin (mode live). Le jeton n'apparaît jamais dans un message. */

export const WORLD_SLUG = /^[a-z0-9_-]{2,24}$/;

export interface LiveOptions {
  baseUrl: string;
  token: string;
  world: string;
  fetchImpl?: typeof fetch;
}

export interface AdminHealth {
  ok: boolean;
  appEnv?: string;
  production: boolean;
  timeScale?: number;
  [key: string]: unknown;
}

export interface AdminWorldInfo {
  slug: string;
  [key: string]: unknown;
}

export class AdminHttpError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'AdminHttpError';
    this.status = status;
    this.code = code;
    // Pas de stack : l'erreur peut remonter telle quelle à l'agent.
    this.stack = undefined;
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export class LiveClient {
  readonly world: string;
  readonly #base: string;
  readonly #token: string;
  readonly #fetch: typeof fetch;

  constructor(options: LiveOptions) {
    if (!WORLD_SLUG.test(options.world)) throw new Error('MCP_WORLD invalide (attendu : [a-z0-9_-]{2,24})');
    let url: URL;
    try {
      url = new URL(options.baseUrl);
    } catch {
      throw new Error('MCP_SERVER_URL invalide');
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('MCP_SERVER_URL : http(s) attendu');
    if (options.token.trim() === '') throw new Error('MCP_ADMIN_TOKEN vide');
    this.world = options.world;
    this.#base = `${url.origin}${url.pathname.replace(/\/+$/, '')}/api/admin`;
    this.#token = options.token;
    this.#fetch = options.fetchImpl ?? fetch;
  }

  /** Préfixe `/worlds/<slug>` du monde ciblé. */
  get worldPath(): string {
    return `/worlds/${this.world}`;
  }

  health(): Promise<AdminHealth> {
    return this.get<AdminHealth>('/health');
  }

  get<T>(path: string): Promise<T> {
    return this.#request<T>('GET', path, undefined);
  }

  post<T>(path: string, body: unknown): Promise<T> {
    return this.#request<T>('POST', path, body);
  }

  del<T>(path: string, body: unknown): Promise<T> {
    return this.#request<T>('DELETE', path, body);
  }

  async #request<T>(method: string, path: string, body: unknown): Promise<T> {
    const headers: Record<string, string> = { 'X-Admin-Token': this.#token, Accept: 'application/json' };
    const write = method !== 'GET';
    if (write) headers['Content-Type'] = 'application/json';
    let res: Response;
    try {
      res = await this.#fetch(`${this.#base}${path}`, {
        method,
        headers,
        credentials: 'omit',
        ...(write ? { body: JSON.stringify(body ?? {}) } : {}),
      });
    } catch {
      // Le message natif de fetch n'est pas relayé (il peut citer la requête).
      throw new AdminHttpError(0, 'NETWORK', 'serveur admin injoignable');
    }
    let data: unknown = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    if (res.ok) return data as T;
    const code = isRecord(data) && typeof data['code'] === 'string' ? data['code'] : `HTTP_${res.status}`;
    const message = isRecord(data) && typeof data['message'] === 'string' ? data['message'] : `HTTP ${res.status}`;
    const safe = (text: string) => text.split(this.#token).join('***').split('\n')[0] ?? '';
    if (res.status === 401) throw new AdminHttpError(401, 'ADMIN_REQUIRED', 'jeton admin refusé');
    if (res.status === 429) {
      const delay = res.headers.get('Retry-After') ?? '?';
      throw new AdminHttpError(429, code, `trop de requêtes ; réessayer dans ${safe(delay)} s`);
    }
    if (res.status === 404 && code === 'WORLD_NOT_FOUND') {
      throw new AdminHttpError(404, 'WORLD_NOT_FOUND', `monde inconnu : ${this.world}`);
    }
    throw new AdminHttpError(res.status, safe(code), safe(message));
  }
}

/** Variables d'environnement du mode live ; lève une erreur explicite si l'une manque. */
export function readLiveEnv(env: Record<string, string | undefined>): Omit<LiveOptions, 'fetchImpl'> {
  const missing = ['MCP_SERVER_URL', 'MCP_ADMIN_TOKEN', 'MCP_WORLD'].filter(
    (name) => (env[name] ?? '').trim() === '',
  );
  if (missing.length > 0) throw new Error(`mode live : variable(s) manquante(s) ${missing.join(', ')}`);
  if (env['MCP_LIVE_CONFIRM'] !== '1') {
    throw new Error('mode live : MCP_LIVE_CONFIRM=1 requis (le mode live écrit dans un vrai monde)');
  }
  return { baseUrl: env['MCP_SERVER_URL'] ?? '', token: env['MCP_ADMIN_TOKEN'] ?? '', world: env['MCP_WORLD'] ?? '' };
}

/** Refuse la production (selon `appEnv`, pas `env`) et un monde absent. */
export function assertLiveTarget(health: AdminHealth, worlds: AdminWorldInfo[], world: string): void {
  if (typeof health.appEnv !== 'string' || health.appEnv === '') {
    throw new Error('refus : le serveur ne déclare pas appEnv (version trop ancienne ?)');
  }
  if (health.appEnv === 'production') throw new Error('refus : cible en production (appEnv=production)');
  const slugs = worlds.map((item) => item.slug);
  if (!slugs.includes(world)) {
    const shown = slugs.slice(0, 10).join(', ') || 'aucun';
    throw new Error(`refus : monde « ${world} » introuvable ; disponibles : ${shown}`);
  }
}

/**
 * Garde complète du démarrage live. Renvoie le client, ou null après avoir
 * écrit la raison via `log` (stderr dans main.ts).
 */
export async function bootLive(
  env: Record<string, string | undefined>,
  log: (message: string) => void,
  fetchImpl?: typeof fetch,
): Promise<LiveClient | null> {
  try {
    const client = new LiveClient({ ...readLiveEnv(env), ...(fetchImpl ? { fetchImpl } : {}) });
    // La garde d'environnement passe AVANT toute autre requête : on ne veut
    // même pas lister les mondes d'une cible de production.
    const health = await client.health();
    if (health.appEnv === 'production') {
      log('refus : cible en production (appEnv=production)');
      return null;
    }
    if (health.appEnv === undefined) {
      log('refus : /api/admin/health ne déclare pas appEnv (serveur trop ancien)');
      return null;
    }
    const listed = await client.get<{ worlds?: unknown }>('/worlds');
    const worlds = Array.isArray(listed?.worlds) ? (listed.worlds as AdminWorldInfo[]) : [];
    assertLiveTarget(health, worlds, client.world);
    log(`live prêt : monde ${client.world}, appEnv=${health.appEnv ?? '?'}`);
    return client;
  } catch (error) {
    log(error instanceof Error ? error.message : 'erreur inconnue');
    return null;
  }
}
