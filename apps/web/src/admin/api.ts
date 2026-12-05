/** Client HTTP typé de l'API admin. Le jeton de session reste dans un cookie HttpOnly. */

export interface AdminApiError {
  status: number;
  code: string;
  message: string;
  retryAfterSeconds?: number;
}

/** Erreur levée par `adminFetch` : une vraie `Error` qui porte la forme `AdminApiError`. */
export class AdminRequestError extends Error implements AdminApiError {
  readonly status: number;
  readonly code: string;
  retryAfterSeconds?: number;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function isAdminApiError(value: unknown): value is AdminRequestError {
  return value instanceof AdminRequestError;
}

export interface AdminMe {
  ok: true;
  actor: 'cookie' | 'token';
  adminEnabled: boolean;
  production: boolean;
  /** Étiquette d'environnement déclarée (`APP_ENV`), indépendante de la garde production. */
  appEnv: 'production' | 'staging' | 'development';
  expiresAtMs: number | null;
}

export interface AdminHealth {
  ok: true;
  version: string;
  uptimeMs: number;
  env: string;
  production: boolean;
  appEnv: 'production' | 'staging' | 'development';
  worlds: { open: number; maxOpen: number; defaultPseudo: string; openSlugs: string[] };
  memory: { rssBytes: number; heapUsedBytes: number };
  admin: { sessions: number; auditRows: number };
  flags: unknown;
  allowTimeWarp: boolean;
  allowWorldDelete: boolean;
  allowAdminCommands: boolean;
  timeScale: number;
}

/** Garde production côté UI, miroir de `routes.ts` : `null` = autorisé, sinon le texte explicatif. */
export function prodGuard(health: AdminHealth, flag: 'allowTimeWarp' | 'allowWorldDelete'): string | null {
  if (!health.production || health[flag]) return null;
  return flag === 'allowTimeWarp'
    ? 'refusé en production (ALLOW_TIME_WARP=1 requis)'
    : 'Action refusée en production (ALLOW_WORLD_DELETE=1 requis).';
}

export interface AdminWorldRow {
  slug: string;
  legacy: boolean;
  sizeBytes: number;
  mtimeMs: number;
  open: boolean;
  started: boolean | null;
  saveVersion: number | null;
  hash: string | null;
  gameMs: number | null;
  seq: number | null;
}

export interface AdminWorldDetail {
  slug: string;
  started: boolean;
  saveVersion: number;
  seq: number;
  hash: string;
  gameMs: number;
  planets: number;
  empires: number;
  tuning: unknown;
  llmActif: unknown;
  adminEvents: unknown[];
  cadeauxNonReclames: number;
}

export interface AdminCommandRow {
  id: string;
  seq: number;
  appliedAtMs: number;
  gameMs: number;
  type: string | null;
  payload: unknown;
  result: unknown;
}

export interface AdminBackup {
  name: string;
  sizeBytes: number;
  mtimeMs: number;
}

export interface AdminAuditPage {
  ok: true;
  entries: {
    id: number;
    atMs: number;
    actor: string;
    action: string;
    world: string | null;
    payload: unknown;
    result: string;
    ipHash: string | null;
  }[];
}

export async function adminFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const body = init?.body;
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        ...(body !== undefined && body !== null ? { 'Content-Type': 'application/json' } : {}),
      },
    });
  } catch {
    throw new AdminRequestError(0, 'NETWORK', 'Serveur injoignable.');
  }
  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new AdminRequestError(response.status, 'BAD_RESPONSE', 'Réponse non JSON du serveur.');
  }
  if (response.status === 401) {
    throw new AdminRequestError(401, 'ADMIN_REQUIRED', 'Authentification admin requise.');
  }
  if (!response.ok) {
    const record = typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : {};
    const error = new AdminRequestError(
      response.status,
      typeof record['code'] === 'string' ? record['code'] : 'HTTP_ERROR',
      typeof record['message'] === 'string' ? record['message'] : `Erreur HTTP ${response.status}.`,
    );
    // Retry-After n'est pas dans le corps : le formulaire de login en a besoin.
    const retry = Number(response.headers.get('Retry-After'));
    if (Number.isFinite(retry) && retry > 0) error.retryAfterSeconds = retry;
    throw error;
  }
  return data as T;
}

/** Écriture admin : JSON toujours envoyé (les `DELETE` du serveur exigent un corps), mêmes erreurs que `adminFetch`. */
export async function adminMutate<T>(path: string, method: 'POST' | 'DELETE', body?: unknown): Promise<T> {
  return adminFetch<T>(path, { method, body: JSON.stringify(body ?? {}) });
}

/** Formes de `routes.ts` (tuning, events, gifts) et des types `AdminEvent`/`AdminGift` du moteur. */
export type AdminEventKind = 'globalModifier' | 'sectorDebris' | 'sectorPirateNest' | 'sectorConvoy';
export type AdminModifierKind =
  | 'metalBoost'
  | 'crystalBoost'
  | 'deuteriumBoost'
  | 'energyBoost'
  | 'expeditionLootBoost'
  | 'buildSpeedBoost';
export interface AdminCoord {
  galaxy: number;
  system: number;
  position: number;
}
export interface AdminEventInput {
  kind: AdminEventKind;
  title: string;
  description: string;
  startsAtMs: number;
  endsAtMs: number;
  modifierKind?: AdminModifierKind;
  modifierPct?: number;
  targetCoord?: AdminCoord;
  journal: boolean;
}
export interface AdminEventView extends AdminEventInput {
  id: string;
  spawned?: boolean;
}
export interface AdminGiftPayload {
  resources?: { metal?: number; crystal?: number; deuterium?: number };
  hoursOfProduction?: number;
  tokens?: number;
  items?: { itemId: string; count: number }[];
  relics?: number;
  fragments?: number;
}
export interface AdminGiftInput {
  title: string;
  message: string;
  payload: AdminGiftPayload;
}
export interface AdminGiftView extends AdminGiftInput {
  id: string;
  createdAtMs: number;
  claimedAtMs: number | null;
}
export interface AdminTuningResponse {
  ok: true;
  before: Record<string, number>;
  after: Record<string, number>;
}
export interface AdminCreateEventResponse {
  ok: true;
  event: AdminEventView;
}
export interface AdminCancelEventResponse {
  ok: true;
  eventId: string;
  wasActive: boolean;
}
export interface AdminSendGiftResponse {
  ok: true;
  gift: AdminGiftView;
}

/** Message d'échec d'une écriture : 403 = garde production, 400 = message métier du serveur. */
export function mutationErrorMessage(error: unknown): string {
  if (!isAdminApiError(error)) return 'Erreur inconnue.';
  if (error.status === 403) return 'Action refusée en production.';
  if (error.status === 0) return 'Serveur injoignable ; réessayez.';
  if (error.status === 501) return 'Aucun service LLM configuré sur ce serveur.';
  return error.message;
}

const DASH = '—';
const intFormat = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });

export function formatInt(value: number | null | undefined): string {
  return value === null || value === undefined || !Number.isFinite(value) ? DASH : intFormat.format(value);
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return DASH;
  const units = ['o', 'Ko', 'Mo', 'Go'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toLocaleString('fr-FR', { maximumFractionDigits: unit === 0 ? 0 : 1 })} ${units[unit]}`;
}

export function formatDurationMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return DASH;
  const total = Math.floor(ms / 1000);
  const d = Math.floor(total / 86_400);
  const h = Math.floor((total % 86_400) / 3_600);
  const m = Math.floor((total % 3_600) / 60);
  const s = total % 60;
  if (d > 0) return `${d} j ${h} h`;
  if (h > 0) return `${h} h ${m} min`;
  if (m > 0) return `${m} min ${s} s`;
  return `${s} s`;
}

/** Temps de jeu : jour (base 86 400 000 ms, à partir de J1) et heure. */
export function formatGameMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return DASH;
  const day = Math.floor(ms / 86_400_000) + 1;
  const rest = ms % 86_400_000;
  const h = String(Math.floor(rest / 3_600_000)).padStart(2, '0');
  const m = String(Math.floor((rest % 3_600_000) / 60_000)).padStart(2, '0');
  return `J${day} ${h}:${m}`;
}

export function formatDateMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return DASH;
  return new Date(ms).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
}

export function errorMessage(error: unknown): string {
  if (isAdminApiError(error)) return error.message;
  return error instanceof Error ? error.message : 'Erreur inconnue.';
}
