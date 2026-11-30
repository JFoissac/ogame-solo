import { createHash } from 'node:crypto';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export type LogFields = Record<string, unknown>;

/**
 * Journal structuré : une ligne JSON par événement, sur stdout pour info/debug
 * et stderr pour warn/error. Aucun cookie, mot de passe, jeton ou en-tête
 * d'authentification ne doit sortir : les clés sensibles sont remplacées avant
 * sérialisation, et les erreurs sont bornées en longueur.
 */
const REDACTED_KEYS = /pass(word)?|cookie|authorization|token|secret|api[_-]?key/i;
const MAX_STRING = 1_500;
const MAX_DEPTH = 4;

function sanitize(value: unknown, depth = 0): unknown {
  if (depth > MAX_DEPTH) return '[profondeur]';
  if (typeof value === 'string') {
    return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => sanitize(item, depth + 1));
  }
  if (value !== null && typeof value === 'object') {
    const result: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      result[key] = REDACTED_KEYS.test(key) ? '[masqué]' : sanitize(item, depth + 1);
    }
    return result;
  }
  return value;
}

/** Empreinte courte pour corréler un client sans journaliser son IP brute. */
export function clientFingerprint(ip: string): string {
  return createHash('sha256').update(ip).digest('hex').slice(0, 12);
}

export function log(level: LogLevel, event: string, fields: LogFields = {}): void {
  const entry = {
    ts: new Date().toISOString(),
    level,
    event,
    ...(sanitize(fields) as LogFields),
  };
  const line = `${JSON.stringify(entry)}\n`;
  if (level === 'warn' || level === 'error') process.stderr.write(line);
  else process.stdout.write(line);
}
