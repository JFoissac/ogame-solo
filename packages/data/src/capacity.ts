/**
 * Tables figées du catalogue.
 *
 * Aucune fonction mathématique n'est appelée à l'exécution : les valeurs sont
 * calculées hors runtime, puis écrites en dur et verrouillées par les tests.
 * C'est l'exigence D4 (déterminisme au hash près, pas de `Math.exp`/`Math.pow`).
 */

/**
 * Capacité de stockage par niveau, niveaux 0 à 40.
 *
 * `floor(2,5 × e^(20L/33)) × 5000` (DATA-ITEMS §2, MECANIQUES §2.6).
 * La mention « 24,5 M » du doc pour le niveau 15 est une coquille (Q1) : la
 * formule donne 110 925 000, valeur retenue ici.
 *
 * Généré une fois avec une exponentielle en précision décimale (60 chiffres),
 * puis arrondi vers le bas avant multiplication par 5000.
 */
export const storageCapacity: readonly number[] = [
  10_000, // 0
  20_000, // 1
  40_000, // 2
  75_000, // 3
  140_000, // 4
  255_000, // 5
  470_000, // 6
  865_000, // 7
  1_590_000, // 8
  2_920_000, // 9
  5_355_000, // 10
  9_820_000, // 11
  18_005_000, // 12
  33_005_000, // 13
  60_510_000, // 14
  110_925_000, // 15
  203_350_000, // 16
  372_785_000, // 17
  683_385_000, // 18
  1_252_785_000, // 19
  2_296_600_000, // 20
  4_210_115_000, // 21
  7_717_970_000, // 22
  14_148_545_000, // 23
  25_937_050_000, // 24
  47_547_690_000, // 25
  87_164_210_000, // 26
  159_789_040_000, // 27
  292_924_545_000, // 28
  536_987_950_000, // 29
  984_403_885_000, // 30
  1_804_604_750_000, // 31
  3_308_193_270_000, // 32
  6_064_564_940_000, // 33
  11_117_533_015_000, // 34
  20_380_611_235_000, // 35
  37_361_644_330_000, // 36
  68_491_197_375_000, // 37
  125_557_753_210_000, // 38
  230_171_905_210_000, // 39
  421_950_095_435_000, // 40
];

/** Ancrage documenté : position → (champs min, champs max). */
export interface PositionAnchor {
  readonly position: number;
  readonly min: number;
  readonly max: number;
}

/**
 * Ancrages de champs (MECANIQUES §9.2). Les positions intermédiaires sont
 * interpolées linéairement entre ces bornes (D16, hypothèse `TODO(source)`).
 */
export const PLANET_FIELDS_ANCHORS: readonly PositionAnchor[] = [
  { position: 1, min: 96, max: 172 },
  { position: 8, min: 156, max: 252 },
  { position: 15, min: 90, max: 164 },
];

/**
 * Ancrages de température (MECANIQUES §9.2), en °C. Interpolation linéaire
 * entre ancrages, valeurs entières arrondies au plus proche.
 */
export const PLANET_TEMP_ANCHORS: readonly PositionAnchor[] = [
  { position: 1, min: 220, max: 260 },
  { position: 8, min: 30, max: 70 },
  { position: 15, min: -130, max: -90 },
];

const interpolate = (
  anchors: readonly PositionAnchor[],
  position: number,
): { min: number; max: number } => {
  const low = anchors[0];
  const mid = anchors[1];
  const high = anchors[2];
  if (low === undefined || mid === undefined || high === undefined) {
    throw new Error('Ancrages de position incomplets');
  }
  const ascending = position <= mid.position;
  const from = ascending ? low : mid;
  const to = ascending ? mid : high;
  const ratio = (position - from.position) / (to.position - from.position);
  return {
    min: Math.round(from.min + (to.min - from.min) * ratio),
    max: Math.round(from.max + (to.max - from.max) * ratio),
  };
};

/**
 * Champs min/max par position 1 à 15. Index 0 inutilisé, fixé à {0, 0}.
 *
 * Interpolation linéaire entre les ancrages 1, 8 et 15 (D16/Q8) :
 * `champs(pos) = round(anchorMin + (anchorMax − anchorMin) × (pos − anchorPos) / 7)`.
 */
export const planetFieldsByPosition: readonly { readonly min: number; readonly max: number }[] = [
  { min: 0, max: 0 }, // index 0 inutilisé
  ...Array.from({ length: 15 }, (_, index) => interpolate(PLANET_FIELDS_ANCHORS, index + 1)),
];

/**
 * Températures min/max par position 1 à 15. Index 0 inutilisé, fixé à {0, 0}.
 * Mêmes règles d'interpolation que les champs ; températures entières.
 */
export const planetTempByPosition: readonly { readonly min: number; readonly max: number }[] = [
  { min: 0, max: 0 }, // index 0 inutilisé
  ...Array.from({ length: 15 }, (_, index) => interpolate(PLANET_TEMP_ANCHORS, index + 1)),
];
