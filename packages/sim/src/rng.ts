/**
 * Générateur pseudo-aléatoire déterministe.
 *
 * `mulberry32` : 32 bits, rapide, état = un entier. Aucun aléa système.
 * Les flux sont dérivés de `(seed, streamId, counter)` : deux exécutions avec
 * la même graine produisent exactement la même suite, et un combat peut être
 * rejoué isolément.
 */

export interface RngState {
  /** État courant, entier non signé 32 bits. */
  s: number;
}

/** Mélange 32 bits déterministe de trois entiers. */
export function mix32(a: number, b: number, c: number): number {
  let h = (a ^ Math.imul(b | 0, 0x9e3779b1) ^ Math.imul(c | 0, 0x85ebca77)) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

export function createRng(seed: number): RngState {
  return { s: mix32(seed, 0x9e3779b9, 0x243f6a88) };
}

/** Convertit un identifiant textuel de flux en entier 32 bits déterministe (FNV-1a). */
export function streamIdFromTag(tag: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < tag.length; i += 1) {
    h ^= tag.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h | 0;
}

/** Dérive un flux indépendant. Même triplet = même flux. */
export function deriveRng(seed: number, streamId: number | string, counter: number): RngState {
  const numericStream = typeof streamId === 'number' ? streamId : streamIdFromTag(streamId);
  return { s: mix32(seed, numericStream, counter) };
}

/** Prochain entier 32 bits non signé. */
export function nextU32(rng: RngState): number {
  rng.s = (rng.s + 0x6d2b79f5) | 0;
  let t = rng.s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return (t ^ (t >>> 14)) >>> 0;
}

/** Entier dans `[0, maxExclusive)`. Lève si la borne est invalide. */
export function nextInt(rng: RngState, maxExclusive: number): number {
  if (!Number.isInteger(maxExclusive) || maxExclusive <= 0) {
    throw new Error(`nextInt: borne invalide ${maxExclusive}`);
  }
  return Math.floor((nextU32(rng) / 4_294_967_296) * maxExclusive);
}

/** Entier dans `[min, max]` inclus. */
export function nextRange(rng: RngState, min: number, max: number): number {
  if (!Number.isInteger(min) || !Number.isInteger(max) || max < min) {
    throw new Error(`nextRange: intervalle invalide ${min}..${max}`);
  }
  return min + nextInt(rng, max - min + 1);
}

/** Vrai avec la probabilité `p` (0 à 1). */
export function chance(rng: RngState, p: number): boolean {
  if (p <= 0) return false;
  if (p >= 1) return true;
  return nextU32(rng) / 4_294_967_296 < p;
}

/** Choix pondéré : renvoie l'index, ou -1 si tous les poids sont nuls. */
export function weightedIndex(rng: RngState, weights: readonly number[]): number {
  let total = 0;
  for (const w of weights) {
    if (w < 0 || !Number.isFinite(w)) throw new Error(`weightedIndex: poids invalide ${w}`);
    total += w;
  }
  if (total <= 0) return -1;
  let roll = (nextU32(rng) / 4_294_967_296) * total;
  for (let i = 0; i < weights.length; i += 1) {
    const w = weights[i] ?? 0;
    if (w === 0) continue;
    roll -= w;
    if (roll < 0) return i;
  }
  for (let i = weights.length - 1; i >= 0; i -= 1) {
    if ((weights[i] ?? 0) > 0) return i;
  }
  return -1;
}
