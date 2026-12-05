/**
 * Réglages admin à chaud, stockés dans `world.tuning` (D127/D128).
 * Entiers uniquement ; à la valeur par défaut, chaque branchement est l'identité.
 */
export interface GameTuning {
  economyPct: number;
  buildSpeedPct: number;
  researchSpeedPct: number;
  shipyardSpeedPct: number;
  fleetSpeedPct: number;
  tokenProdPct: number;
  aiRaidCooldownPct: number;
  aiScoutRatePct: number;
  aiRaidCargoPct: number;
  directorIncidentCooldownDays: number;
  aiBluffTolerancePct: number;
  // TODO phase 2 : non branché (risque de distribution), voir D131.
  calmDayProbPct: number;
  expeditionAmbushPct: number;
  rareDropChancePct: number;
  dailyRewardMultPct: number;
}

export interface TuningSpec {
  min: number;
  max: number;
  step: number;
  unit: 'pct' | 'days';
  label: string;
}

export const DEFAULT_GAME_TUNING: Readonly<GameTuning> = Object.freeze({
  economyPct: 100,
  buildSpeedPct: 100,
  researchSpeedPct: 100,
  shipyardSpeedPct: 100,
  fleetSpeedPct: 100,
  tokenProdPct: 100,
  aiRaidCooldownPct: 100,
  aiScoutRatePct: 100,
  aiRaidCargoPct: 100,
  directorIncidentCooldownDays: 5,
  aiBluffTolerancePct: 35,
  // TODO phase 2 : non branché (risque de distribution), voir D131.
  calmDayProbPct: 12,
  expeditionAmbushPct: 13,
  rareDropChancePct: 10,
  dailyRewardMultPct: 100,
});

export const TUNING_SPECS: Readonly<Record<keyof GameTuning, Readonly<TuningSpec>>> = Object.freeze({
  economyPct: { min: 50, max: 500, step: 1, unit: 'pct', label: 'Production des mines' },
  buildSpeedPct: { min: 50, max: 400, step: 1, unit: 'pct', label: 'Vitesse de construction' },
  researchSpeedPct: { min: 50, max: 400, step: 1, unit: 'pct', label: 'Vitesse de recherche' },
  shipyardSpeedPct: { min: 50, max: 400, step: 1, unit: 'pct', label: 'Vitesse du chantier spatial' },
  fleetSpeedPct: { min: 50, max: 300, step: 1, unit: 'pct', label: 'Vitesse des flottes' },
  tokenProdPct: { min: 50, max: 300, step: 1, unit: 'pct', label: 'Production de Tokens' },
  aiRaidCooldownPct: { min: 25, max: 300, step: 5, unit: 'pct', label: 'Délai entre raids IA' },
  aiScoutRatePct: { min: 25, max: 300, step: 5, unit: 'pct', label: "Fréquence d'espionnage IA" },
  aiRaidCargoPct: { min: 25, max: 300, step: 5, unit: 'pct', label: 'Soute des raids IA' },
  directorIncidentCooldownDays: {
    min: 2,
    max: 14,
    step: 1,
    unit: 'days',
    label: 'Délai entre incidents du Directeur',
  },
  aiBluffTolerancePct: { min: 0, max: 100, step: 1, unit: 'pct', label: 'Tolérance au bluff IA' },
  // TODO phase 2 : non branché (risque de distribution), voir D131.
  calmDayProbPct: { min: 0, max: 60, step: 1, unit: 'pct', label: 'Probabilité de journée calme' },
  expeditionAmbushPct: { min: 0, max: 40, step: 1, unit: 'pct', label: "Risque d'embuscade en expédition" },
  rareDropChancePct: { min: 5, max: 50, step: 1, unit: 'pct', label: 'Chance de butin rare' },
  dailyRewardMultPct: { min: 50, max: 300, step: 1, unit: 'pct', label: 'Multiplicateur de récompense quotidienne' },
});

const TUNING_KEYS = Object.keys(DEFAULT_GAME_TUNING) as (keyof GameTuning)[];

/** Applique un patch borné ; clés inconnues ignorées, valeurs non finies = base. */
export function clampTuning(patch: Partial<GameTuning>, base: GameTuning): GameTuning {
  const out: GameTuning = { ...DEFAULT_GAME_TUNING };
  for (const key of TUNING_KEYS) {
    const spec = TUNING_SPECS[key];
    const fallback = Number.isFinite(base[key]) ? Math.trunc(base[key]) : DEFAULT_GAME_TUNING[key];
    const raw: unknown = Object.prototype.hasOwnProperty.call(patch, key) ? patch[key] : undefined;
    const value = typeof raw === 'number' && Number.isFinite(raw) ? Math.trunc(raw) : fallback;
    out[key] = Math.min(spec.max, Math.max(spec.min, value));
  }
  return out;
}

/** floor(value × pct / 100) ; exact pour pct = 100. */
export function mulPctFloor(value: number, pct: number): number {
  return pct === 100 ? value : Math.floor((value * pct) / 100);
}

/** floor(value × 100 / pct) ; exact pour pct = 100. */
export function divPctFloor(value: number, pct: number): number {
  return pct === 100 ? value : Math.floor((value * 100) / pct);
}
