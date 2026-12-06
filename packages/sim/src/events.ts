import type { GameMs, QueuedEvent, SimEvent, World } from './types.ts';

const DAY_MS = 86_400_000;
const DAY_START_OFFSET_MS = 4 * 3_600_000;

/** Prochain contrôle d'élimination : tous les jours à 04:00, heure de jeu. */
export function nextEliminationCheckAt(fromMs: GameMs): GameMs {
  const day = Math.floor(fromMs / DAY_MS);
  const today = day * DAY_MS + DAY_START_OFFSET_MS;
  return fromMs < today ? today : (day + 1) * DAY_MS + DAY_START_OFFSET_MS;
}

function before(a: QueuedEvent, b: QueuedEvent): boolean {
  return a.at < b.at || (a.at === b.at && a.seq < b.seq);
}

/** Planifie un événement. L'instant doit être >= maintenant. */
export function schedule(world: World, event: SimEvent, at: GameMs): QueuedEvent {
  if (!Number.isInteger(at)) throw new Error(`schedule: instant non entier ${at}`);
  if (at < world.nowMs) {
    throw new Error(`schedule: événement dans le passé (${at} < ${world.nowMs})`);
  }
  const queued: QueuedEvent = { ...event, at, seq: world.nextEventSeq };
  world.nextEventSeq += 1;
  heapPush(world.queue, queued);
  return queued;
}

export function peekEvent(world: World): QueuedEvent | undefined {
  return world.queue[0];
}

export function popEvent(world: World): QueuedEvent | undefined {
  const heap = world.queue;
  const top = heap[0];
  if (top === undefined) return undefined;
  const last = heap.pop();
  if (heap.length > 0 && last !== undefined) {
    heap[0] = last;
    siftDown(heap, 0);
  }
  return top;
}

/** Retire les événements visés ; un tableau trié est un tas valide. */
export function removeEvents(world: World, drop: (event: QueuedEvent) => boolean): number {
  const kept = world.queue.filter((event) => !drop(event));
  const removed = world.queue.length - kept.length;
  if (removed > 0) world.queue = kept.sort((a, b) => (before(a, b) ? -1 : before(b, a) ? 1 : 0));
  return removed;
}

export function queueSize(world: World): number {
  return world.queue.length;
}

function heapPush(heap: QueuedEvent[], value: QueuedEvent): void {
  heap.push(value);
  let index = heap.length - 1;
  while (index > 0) {
    const parent = (index - 1) >> 1;
    const parentValue = heap[parent];
    if (parentValue === undefined || !before(value, parentValue)) break;
    heap[index] = parentValue;
    index = parent;
  }
  heap[index] = value;
}

function siftDown(heap: QueuedEvent[], start: number): void {
  let index = start;
  const length = heap.length;
  for (;;) {
    const left = index * 2 + 1;
    if (left >= length) break;
    const right = left + 1;
    let best = left;
    const leftValue = heap[left];
    const rightValue = right < length ? heap[right] : undefined;
    if (rightValue !== undefined && leftValue !== undefined && before(rightValue, leftValue)) {
      best = right;
    }
    const bestValue = heap[best];
    const current = heap[index];
    if (bestValue === undefined || current === undefined || !before(bestValue, current)) break;
    heap[index] = bestValue;
    heap[best] = current;
    index = best;
  }
}
