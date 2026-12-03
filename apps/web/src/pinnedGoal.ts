import { useCallback, useSyncExternalStore } from 'react';

/**
 * Objectif technologique épinglé dans l'en-tête, persisté en localStorage par
 * joueur (pseudo) et par empire.
 */

const KEY_PREFIX = 'hs-pinned-goal-v1';
export const PINNED_GOAL_EVENT = 'hs:pinned-goal-changed';

const memoryFallback = new Map<string, string>();

export function pinnedGoalStorageKey(
  scope: string | null,
  seed: number,
  empireId: number,
): string {
  const player = scope === null || scope.length === 0 ? 'local' : scope;
  return `${KEY_PREFIX}-${player}-${seed}-${empireId}`;
}

export function loadPinnedGoal(
  scope: string | null,
  seed: number,
  empireId: number,
): string | null {
  const storageKey = pinnedGoalStorageKey(scope, seed, empireId);
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw === null) return memoryFallback.get(storageKey) ?? null;
    const parsed = JSON.parse(raw) as { key?: unknown };
    return typeof parsed.key === 'string' && parsed.key.length > 0 ? parsed.key : null;
  } catch {
    return memoryFallback.get(storageKey) ?? null;
  }
}

export function savePinnedGoal(
  scope: string | null,
  seed: number,
  empireId: number,
  nodeKey: string | null,
): void {
  const storageKey = pinnedGoalStorageKey(scope, seed, empireId);
  if (nodeKey === null) {
    memoryFallback.delete(storageKey);
  } else {
    memoryFallback.set(storageKey, nodeKey);
  }
  try {
    if (nodeKey === null) {
      localStorage.removeItem(storageKey);
    } else {
      localStorage.setItem(
        storageKey,
        JSON.stringify({ key: nodeKey, pinnedAt: Date.now() }),
      );
    }
  } catch {
    /* stockage indisponible : le repli mémoire garde l'objectif pour l'onglet */
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(PINNED_GOAL_EVENT, { detail: { storageKey, key: nodeKey } }),
    );
  }
}

function subscribePinnedGoal(onStoreChange: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  window.addEventListener(PINNED_GOAL_EVENT, onStoreChange);
  window.addEventListener('storage', onStoreChange);
  return () => {
    window.removeEventListener(PINNED_GOAL_EVENT, onStoreChange);
    window.removeEventListener('storage', onStoreChange);
  };
}

export function usePinnedGoal(
  scope: string | null,
  seed: number,
  empireId: number,
): string | null {
  const getSnapshot = useCallback(
    () => loadPinnedGoal(scope, seed, empireId),
    [scope, seed, empireId],
  );
  return useSyncExternalStore(subscribePinnedGoal, getSnapshot, () => null);
}
