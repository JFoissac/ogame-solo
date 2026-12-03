/**
 * Identité de joueur solo : un pseudo sert de clé de monde, sans mot de passe.
 *
 * Le slug est la seule valeur écrite dans le cookie et dans le nom de fichier.
 * Il est strictement normalisé pour interdire toute traversée de chemin et
 * tout nom réservé par les routes du serveur.
 */

export const PLAYER_COOKIE = 'ogame_player';
export const PLAYER_COOKIE_TTL_MS = 30 * 86_400_000;
export const PSEUDO_MIN_LENGTH = 2;
export const PSEUDO_MAX_LENGTH = 24;

const RESERVED = new Set([
  'api',
  'admin',
  'root',
  'system',
  'support',
  'help',
  'www',
  'static',
  'assets',
  'favicon',
  'health',
  'metrics',
  'login',
  'logout',
  'player',
  'world',
  'command',
  'newgame',
  'replace',
  'export',
  'default',
  '__proto__',
  'constructor',
  'prototype',
]);

/**
 * Retourne le slug canonique, ou null si le pseudo est invalide.
 *
 * Les accents sont retirés avant la validation : « Jéff » devient « jeff ».
 * Les espaces, points, slashs et caractères spéciaux sont refusés.
 */
export function normalizePseudo(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const normalized = value
    .trim()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
  if (normalized.length < PSEUDO_MIN_LENGTH || normalized.length > PSEUDO_MAX_LENGTH) {
    return null;
  }
  if (!/^[a-z0-9_-]+$/.test(normalized)) return null;
  if (RESERVED.has(normalized)) return null;
  return normalized;
}

export function isReservedPseudo(value: string): boolean {
  return RESERVED.has(value);
}

export function playerCookie(slug: string, secure: boolean): string {
  return `${PLAYER_COOKIE}=${slug}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${Math.floor(
    PLAYER_COOKIE_TTL_MS / 1000,
  )}${secure ? '; Secure' : ''}`;
}

export function clearPlayerCookie(secure: boolean): string {
  return `${PLAYER_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure ? '; Secure' : ''}`;
}
