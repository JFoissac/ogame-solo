/**
 * Nombre de moteurs 3D montés. L'application s'y abonne pour démonter le fond
 * animé pendant qu'une scène tourne : un seul contexte WebGL à la fois.
 */
let active = 0;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

export function sceneMounted(): void {
  active += 1;
  emit();
}

export function sceneUnmounted(): void {
  active = Math.max(0, active - 1);
  emit();
}

export function subscribeActiveScenes(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function hasActiveScene(): boolean {
  return active > 0;
}
