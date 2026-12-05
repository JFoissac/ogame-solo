import type { AdminEvent, GameMs, GlobalModifierKind } from './types.ts';

export const ADMIN_EVENT_MAX = 20; // événements actifs simultanés
export const ADMIN_EVENT_STORED_MAX = 40; // événements conservés au total
export const ADMIN_GIFT_MAX = 20; // cadeaux non réclamés

const MODIFIER_KINDS: readonly GlobalModifierKind[] = [
  'metalBoost',
  'crystalBoost',
  'deuteriumBoost',
  'energyBoost',
  'expeditionLootBoost',
  'buildSpeedBoost',
];

const MODIFIER_SUM_MAX = 5000;

/** Vrai si l'événement couvre `atMs` (borne de début incluse, de fin exclue). */
export function eventActiveAt(event: AdminEvent, atMs: GameMs): boolean {
  return event.startsAtMs <= atMs && atMs < event.endsAtMs;
}

/** Somme des `modifierPct` des événements actifs de ce modificateur à `atMs` (0 si aucun). */
export function modifierPctAt(
  events: readonly AdminEvent[] | undefined,
  kind: GlobalModifierKind,
  atMs: GameMs,
): number {
  if (events === undefined) return 0;
  let sum = 0;
  for (const event of events) {
    if (event.kind !== 'globalModifier' || event.modifierKind !== kind) continue;
    const pct = event.modifierPct;
    if (pct === undefined || !Number.isInteger(pct) || !eventActiveAt(event, atMs)) continue;
    sum += pct;
  }
  return Math.min(MODIFIER_SUM_MAX, Math.max(0, sum));
}

/** Signature compacte et stable des modificateurs actifs, `''` si aucun. Sert de clé de cache. */
export function modifierSignatureAt(events: readonly AdminEvent[] | undefined, atMs: GameMs): string {
  if (events === undefined || events.length === 0) return '';
  let key = '';
  let any = false;
  for (const kind of MODIFIER_KINDS) {
    const pct = modifierPctAt(events, kind, atMs);
    if (pct !== 0) any = true;
    key += `${kind}:${pct};`;
  }
  return any ? key : '';
}
