import { useEffect, useRef, useState } from 'react';
import type { FC } from 'react';

export interface FloatingPop {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly text: string;
  readonly tone: 'metal' | 'crystal' | 'deut' | 'amber' | 'cyan';
}

type Listener = (pop: Omit<FloatingPop, 'id'>) => void;
const listeners = new Set<Listener>();
let nextId = 1;

/** Émet un nombre flottant à une position écran sans re-render du shell parent. */
export function emitFloatingPop(pop: Omit<FloatingPop, 'id'>): void {
  for (const fn of listeners) fn(pop);
}

export interface ScreenPoint {
  readonly x: number;
  readonly y: number;
}

/** Capture les coordonnées écran de façon synchrone avant toute promesse React. */
export function captureEventPoint(event: {
  currentTarget: HTMLElement | null;
  clientX: number;
  clientY: number;
}): ScreenPoint {
  if (event.clientX > 0 || event.clientY > 0) {
    return { x: event.clientX, y: event.clientY };
  }
  if (event.currentTarget !== null) {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }
  const fallbackX = typeof window !== 'undefined' ? window.innerWidth / 2 : 300;
  return { x: fallbackX, y: 200 };
}

/** Utilitaire pour émettre un flottant depuis un clic bouton (ou centre si clic clavier). */
export function emitFloatingPopFromEvent(
  event: { currentTarget: HTMLElement | null; clientX: number; clientY: number },
  text: string,
  tone: FloatingPop['tone'] = 'cyan',
): void {
  const point = captureEventPoint(event);
  emitFloatingPop({ x: point.x, y: point.y, text, tone });
}

const TONE_COLOR: Record<FloatingPop['tone'], string> = {
  metal: '#e2e8f0',
  crystal: '#7dd3fc',
  deut: '#6ee7b7',
  amber: '#ffb547',
  cyan: '#4fd8ff',
};

/** Overlay global léger (pool borné à 24 éléments) monté une fois dans Shell. */
export const FloatingNumbers: FC = () => {
  const [pops, setPops] = useState<readonly FloatingPop[]>([]);
  const timersRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    const timers = timersRef.current;
    const onPop: Listener = (incoming) => {
      const id = nextId++;
      setPops((prev) => [...prev.slice(-23), { ...incoming, id }]);
      const timerId = window.setTimeout(() => {
        timers.delete(timerId);
        setPops((prev) => prev.filter((p) => p.id !== id));
      }, 950);
      timers.add(timerId);
    };
    listeners.add(onPop);
    return () => {
      listeners.delete(onPop);
      for (const timerId of timers) window.clearTimeout(timerId);
      timers.clear();
    };
  }, []);

  return (
    <div className="hs-float-layer" aria-hidden="true">
      {pops.map((p) => (
        <span
          key={p.id}
          className="hs-float-pop"
          style={{
            left: `${p.x}px`,
            top: `${p.y}px`,
            color: TONE_COLOR[p.tone],
          }}
        >
          {p.text}
        </span>
      ))}
    </div>
  );
};
