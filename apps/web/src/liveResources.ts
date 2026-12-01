import { useEffect, useRef, useState } from 'react';

/** Ancre d'un instantané serveur : valeur exacte, taux horaire, capacité. */
export interface ResourceAnchor {
  readonly value: number;
  readonly ratePerHour: number;
  readonly capacity: number;
  readonly anchorMs: number;
}

const TICK_MS = 250;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/**
 * Valeur interpolée entre deux instantanés, en milli-unités.
 * - plafonnée au stockage et jamais négative ;
 * - figée quand l'onglet est caché, recalculée à la réouverture ;
 * - resynchronisée dès que l'ancre change (nouvel instantané serveur).
 */
export function liveResourceValue(
  anchor: ResourceAnchor,
  nowMs: number,
  hidden = false,
): number {
  if (hidden) return clamp(Math.floor(anchor.value), 0, anchor.capacity);
  const elapsed = Math.max(0, nowMs - anchor.anchorMs);
  // Jamais au-dessus du stockage, jamais négatif, arrondi à l'unité basse.
  return clamp(
    Math.floor(anchor.value + (anchor.ratePerHour * elapsed) / 3_600_000),
    0,
    anchor.capacity,
  );
}

const NBSP = '\u202f';

function grouped(units: number): string {
  const chars = Math.floor(units).toString().split('');
  let out = '';
  for (let i = 0; i < chars.length; i += 1) {
    if (i > 0 && (chars.length - i) % 3 === 0) out += NBSP;
    out += chars[i];
  }
  return out;
}

function scaled(units: number, divisor: number, decimals: number): string {
  // Troncature : 999 999 ne doit jamais s'afficher « 1 000,0 k ».
  const factor = 10 ** decimals;
  const value = Math.floor((units / divisor) * factor) / factor;
  return value.toFixed(decimals).replace('.', ',');
}

/**
 * Format des compteurs vivants (ResourceBar uniquement) :
 * < 100 000 : entier exact groupé ; ensuite k (1-2 décimales selon le débit),
 * puis M à 2 décimales. `ratePerHour` est en milli-unités par heure.
 */
export function formatLiveResource(milli: number, ratePerHour = 0): string {
  const units = Math.max(0, milli) / 1000;
  if (units < 100_000) return grouped(units);
  if (units < 1_000_000) {
    return `${scaled(units, 1_000, ratePerHour < 36_000_000 ? 2 : 1)}${NBSP}k`;
  }
  return `${scaled(units, 1_000_000, 2)}${NBSP}M`;
}

/** Valeur vivante d'une ressource, rafraîchie toutes les 250 ms. */
export function useLiveResource(anchor: ResourceAnchor): number {
  const { value, ratePerHour, capacity } = anchor;
  // `anchorMs` peut être du temps de jeu : on ancre sur l'horloge cliente au
  // moment où l'instantané change, sinon l'écart serait absurde.
  const since = useRef(0);
  const [display, setDisplay] = useState(value);
  useEffect(() => {
    since.current = Date.now();
    const update = (): void => {
      setDisplay(
        liveResourceValue({ value, ratePerHour, capacity, anchorMs: since.current }, Date.now(), document.hidden),
      );
    };
    update();
    if (document.hidden) return;
    const timer = window.setInterval(update, TICK_MS);
    const onVisibility = (): void => update();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [value, ratePerHour, capacity]);
  return display;
}
