import { createHash } from 'node:crypto';
import type { AdminStore } from './store.ts';

const SENSITIVE = /pass|token|secret|authorization|cookie|apikey|api_key/i;
const MAX_DEPTH = 4;
const MAX_ARRAY = 20;

/** Masque les valeurs sensibles avant écriture dans l'audit. */
export function redact(value: unknown, depth = 0): unknown {
  if (typeof value !== 'object' || value === null) return value;
  // Au-delà de la profondeur max, on coupe plutôt que de risquer une fuite.
  if (depth >= MAX_DEPTH) return '…';
  if (Array.isArray(value)) return value.slice(0, MAX_ARRAY).map((item) => redact(item, depth + 1));
  const result: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    result[key] = SENSITIVE.test(key) ? '***' : redact(item, depth + 1);
  }
  return result;
}

export function hashIp(ip: string): string {
  return createHash('sha256').update(ip).digest('hex').slice(0, 16);
}

export function auditWrite(
  store: AdminStore,
  entry: {
    actor: 'cookie' | 'token';
    action: string;
    world?: string | null;
    payload?: unknown;
    result: 'ok' | 'refused' | 'error';
    ip?: string | null;
  },
): void {
  store.auditInsert({
    atMs: Date.now(),
    actor: entry.actor,
    action: entry.action,
    world: entry.world ?? null,
    payloadJson: JSON.stringify(redact(entry.payload ?? null)) ?? 'null',
    result: entry.result,
    ipHash: entry.ip === null || entry.ip === undefined ? null : hashIp(entry.ip),
  });
}
