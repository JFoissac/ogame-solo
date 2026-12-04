/**
 * Arithmétique exacte du moteur.
 *
 * Tout calcul de jeu passe par ces primitives : aucune puissance, racine ou
 * exponentielle flottante n'entre dans l'état. Les résultats sont identiques
 * sur toute plateforme JS, ce qui rend le hash de sauvegarde fiable.
 */
import { divPctFloor } from './tuning.ts';

const MS_PER_HOUR = 3_600_000;

/** `floor(base × num^exp / den^exp)`, exact. `exp = 0` renvoie `base`. */
export function powRatFloor(base: number, num: number, den: number, exp: number): number {
  return powRatFloorScaled(base, num, den, exp, 1, 1);
}

const powCache = new Map<string, number>();

/**
 * `floor(base × num^exp / den^exp × mulNum / mulDen)` en une seule fraction,
 * pour éviter les pertes d'arrondi intermédiaires. Mémoïsé : les mêmes
 * combinaisons reviennent des milliers de fois (niveaux, températures).
 */
export function powRatFloorScaled(
  base: number,
  num: number,
  den: number,
  exp: number,
  mulNum: number,
  mulDen: number,
): number {
  const key = `${base}|${num}|${den}|${exp}|${mulNum}|${mulDen}`;
  const cached = powCache.get(key);
  if (cached !== undefined) return cached;
  if (!Number.isFinite(base) || base < 0) throw new Error(`powRatFloor: base invalide ${base}`);
  if (!Number.isInteger(exp) || exp < 0) throw new Error(`powRatFloor: exposant invalide ${exp}`);
  if (num <= 0 || den <= 0) throw new Error(`powRatFloor: rationnel invalide ${num}/${den}`);
  if (mulDen === 0) throw new Error(`powRatFloor: multiplicateur invalide`);
  if (base === 0 || mulNum === 0) return 0;
  const n = BigInt(num) ** BigInt(exp);
  const d = BigInt(den) ** BigInt(exp);
  const value = (BigInt(base) * n * BigInt(mulNum)) / (d * BigInt(mulDen));
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error(`powRatFloor: dépassement (${base} × ${num}^${exp} / ${den}^${exp})`);
  }
  const result = Number(value);
  if (powCache.size > 100_000) powCache.clear();
  powCache.set(key, result);
  return result;
}

/** Racine carrée entière exacte : plus grand `r` tel que `r² <= n`. */
export function isqrt(n: bigint): bigint {
  if (n < 0n) throw new Error('isqrt: entrée négative');
  if (n < 2n) return n;
  const bits = n.toString(2).length;
  let x = 1n << BigInt(Math.ceil(bits / 2));
  let previous = x + 1n;
  while (x < previous) {
    previous = x;
    x = (x + n / x) / 2n;
  }
  let r = previous;
  while (r * r > n) r -= 1n;
  while ((r + 1n) * (r + 1n) <= n) r += 1n;
  return r;
}

/** Arrondi demi-supérieur de `num / den` pour des entiers positifs. */
export function roundHalfUp(num: bigint, den: bigint): bigint {
  if (den <= 0n) throw new Error('roundHalfUp: dénominateur invalide');
  return (2n * num + den) / (2n * den);
}

/** Division entière plancher pour des entiers positifs. */
export function floorDiv(num: bigint, den: bigint): bigint {
  if (den <= 0n) throw new Error('floorDiv: dénominateur invalide');
  return num / den;
}

/** Convertit un BigInt en nombre sûr, sinon lève. */
export function toSafeNumber(value: bigint): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new Error(`toSafeNumber: dépassement ${value.toString()}`);
  }
  return Number(value);
}

/**
 * Accumulation exacte : `trunc((rate × elapsed + remainder) / 3 600 000)`.
 * `rate` peut être négatif (consommation) ; le reste conserve le signe et rend
 * l'opération additive : découper l'intervalle ne change pas le total.
 */
export function accrue(
  rateMilliPerHour: number,
  elapsedMs: number,
  remainder: number,
): { gain: number; remainder: number } {
  if (!Number.isInteger(rateMilliPerHour) || !Number.isInteger(elapsedMs) || !Number.isInteger(remainder)) {
    throw new Error(`accrue: entiers requis (${rateMilliPerHour}, ${elapsedMs}, ${remainder})`);
  }
  if (elapsedMs < 0 || Math.abs(remainder) >= 3_600_000) {
    throw new Error(`accrue: entrée invalide (${elapsedMs}, ${remainder})`);
  }
  const total = BigInt(rateMilliPerHour) * BigInt(elapsedMs) + BigInt(remainder);
  const gain = total / BigInt(MS_PER_HOUR);
  const rest = total % BigInt(MS_PER_HOUR);
  return { gain: toSafeNumber(gain), remainder: Number(rest) };
}

/**
 * Temps minimal pour combler `deltaMilli` milli-unités à un débit
 * `rateMilliPerHour`, arrondi au supérieur. Entiers uniquement, BigInt.
 */
export function msForDeltaCeil(deltaMilli: number, rateMilliPerHour: number): number {
  if (!Number.isInteger(deltaMilli) || !Number.isInteger(rateMilliPerHour)) {
    throw new Error(`msForDeltaCeil: entiers requis (${deltaMilli}, ${rateMilliPerHour})`);
  }
  if (deltaMilli <= 0) return 0;
  if (rateMilliPerHour <= 0) throw new Error('msForDeltaCeil: débit nul ou négatif');
  const num = BigInt(deltaMilli) * BigInt(MS_PER_HOUR);
  return toSafeNumber((num + BigInt(rateMilliPerHour) - 1n) / BigInt(rateMilliPerHour));
}

/**
 * Distance OGame (MECANIQUES §8.1) : entière, indépendante de l'ordre des
 * arguments.
 */
export interface Coord {
  readonly galaxy: number;
  readonly system: number;
  readonly position: number;
}

export function distance(a: Coord, b: Coord): number {
  if (a.galaxy !== b.galaxy) return 20_000 * Math.abs(a.galaxy - b.galaxy);
  if (a.system !== b.system) return 2_700 + 95 * Math.abs(a.system - b.system);
  if (a.position !== b.position) return 1_000 + 5 * Math.abs(a.position - b.position);
  return 5;
}

const SQRT_SCALE = 1_000_000n;

/**
 * `floor(sqrt(value) × 1e6)` en arithmétique entière.
 * `value` est un rationnel `num / den` positif.
 */
export function sqrtScaled(num: bigint, den: bigint): bigint {
  if (num < 0n || den <= 0n) throw new Error('sqrtScaled: entrée invalide');
  const scaled = (num * SQRT_SCALE * SQRT_SCALE) / den;
  return isqrt(scaled);
}

/**
 * Temps de vol en millisecondes (MECANIQUES §8.2).
 * `speedPercent` : 10 à 100. `slowestSpeed` : vitesse du vaisseau le plus lent.
 * Arrondi demi-supérieur, comme `Math.round` sur des valeurs positives.
 */
export function flightTimeMs(
  dist: number,
  slowestSpeed: number,
  speedPercent: number,
  universeSpeed = 1,
  speedPct = 100,
): number {
  if (dist <= 0) throw new Error(`flightTimeMs: distance invalide ${dist}`);
  if (slowestSpeed <= 0) throw new Error(`flightTimeMs: vitesse invalide ${slowestSpeed}`);
  if (speedPercent < 10 || speedPercent > 100) {
    throw new Error(`flightTimeMs: pourcentage invalide ${speedPercent}`);
  }
  const root = sqrtScaled(BigInt(dist * 10), BigInt(slowestSpeed));
  const den = BigInt(speedPercent) * SQRT_SCALE;
  // T_ms = 10 000 + 3500/p × √(D×10/V) × 1000, avec p = speedPercent/100.
  const num = BigInt(10_000) * den + BigInt(350_000_000) * root;
  const totalDen = den * BigInt(universeSpeed);
  return divPctFloor(toSafeNumber(roundHalfUp(num, totalDen)), speedPct);
}

/**
 * Carburant en milli-unités (MECANIQUES §8.3).
 * `ships` : effectif et carburant de base par type ; `fleetSpeed` = vitesse du
 * plus lent ; chaque `speed` est la vitesse effective du type.
 */
export function fuelCostMilli(
  ships: readonly { count: number; fuel: number; speed: number }[],
  fleetSpeed: number,
  dist: number,
  speedPercent: number,
): number {
  if (fleetSpeed <= 0) throw new Error('fuelCostMilli: vitesse de flotte invalide');
  let num = 0n;
  for (const ship of ships) {
    if (ship.count <= 0) continue;
    if (ship.fuel < 0 || ship.speed <= 0) throw new Error('fuelCostMilli: vaisseau invalide');
    const root = sqrtScaled(BigInt(fleetSpeed), BigInt(ship.speed));
    const inner = BigInt(speedPercent) * root + 100n * SQRT_SCALE;
    num +=
      BigInt(ship.count) *
      BigInt(ship.fuel) *
      BigInt(dist) *
      inner *
      inner;
  }
  const den = 35_000n * 100n * 100n * SQRT_SCALE * SQRT_SCALE;
  // floor(...) est en unités ; on convertit en milli-unités et on ajoute 1 unité.
  return toSafeNumber(num / den) * 1000 + 1_000;
}
