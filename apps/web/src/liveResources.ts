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
  if (hidden) return clamp(anchor.value, 0, anchor.capacity);
  const elapsed = Math.max(0, nowMs - anchor.anchorMs);
  return clamp(anchor.value + (anchor.ratePerHour * elapsed) / 3_600_000, 0, anchor.capacity);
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
