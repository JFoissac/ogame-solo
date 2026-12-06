export * from './types.ts';
export { Simulation, hashWorldState } from './engine.ts';
export { createSimulation, simulate, snapshotDay, DAY_MS } from './sim.ts';
export type { DaySnapshot, EmpireSnapshot, SimulationRun, SimulateOptions } from './sim.ts';
export { buildReport } from './report.ts';
export type { EmpireReport, ReportSignals, SimulationReport } from './report.ts';
export * from './state.ts';
export {
  activeDirective,
  buildStrategyOptions,
  directiveGoalAllowed,
  LLM_DIRECTIVE_HOLD_MS,
} from './ai/llm.ts';
export * from './migrate.ts';
export * from './invariants.ts';
export {
  ACHIEVEMENTS,
  DAY_START_OFFSET_MS,
  DECREE_LABELS,
  RETURN_BEACON_DURATION_MS,
  STORM_DEBRIS_POSITION,
  accruePlanetWithRetention,
  ITEMS,
  ORDER_LABELS,
  RELIC_FORGE_COSTS,
  STREAK_MILESTONES,
  achievementMet,
  achievementMetrics,
  activeDecree,
  activeProductionBonusBp,
  businessDay,
  claimAdminGift,
  claimDailyGift,
  claimEvent,
  claimOrder,
  claimReturnPack,
  chooseDecree,
  createRetentionState,
  ensureRetention,
  forgeFromRelics,
  grantItem,
  grantReward,
  initRetention,
  isProtected,
  nextBusinessDayStart,
  orderProgress,
  orientDailyEvent,
  productionForMinutes,
  raidPirateNest,
  refreshAchievements,
  replaceOrders,
  retentionOf,
  returnReport,
  settleRetention,
  useRetentionItem,
  zeroItems,
} from './retention.ts';
export type {
  AchievementDef,
  ClaimedGift,
  DailyGiftResult,
  ItemDef,
  OrderProgress,
  RelicForgeRecipe,
  ReturnReport,
} from './retention.ts';
export * from './exemplars.ts';
export * from './modules.ts';
export * from './rules.ts';
export * from './preorders.ts';
export * from './tokens.ts';
export * from './flight.ts';
export * from './formulas.ts';
export * from './economy.ts';
export * from './combat.ts';
export * from './moon.ts';
export * from './espionage.ts';
export * from './radar.ts';
export * from './playerDiplomacy.ts';
export { galacticTension, runDirector } from './ai/director.ts';
export { runStrategy } from './ai/index.ts';
export { runOps } from './ai/ops.ts';
export { hashString, hashWorld } from './hash.ts';
export { canonical } from './canonical.ts';
export * from './events.ts';
export * from './elimination.ts';
export * from './journal.ts';
export {
  accrue,
  distance,
  flightTimeMs,
  fuelCostMilli,
  isqrt,
  msForDeltaCeil,
  powRatFloor,
  powRatFloorScaled,
  roundHalfUp,
  sqrtScaled,
  toSafeNumber,
} from './math.ts';
export type { Coord } from './math.ts';
export {
  chance,
  createRng,
  deriveRng,
  mix32,
  nextInt,
  nextRange,
  nextU32,
  streamIdFromTag,
  weightedIndex,
} from './rng.ts';
export type { RngState } from './rng.ts';
export { applyCommand, mapCommandError } from './commands.ts';
export * from './newgame.ts';
export type { CommandErrorCode, CommandResult, PlayerCommand } from './commands.ts';

export * from './combat-log.ts';

export * from './combatReplay.ts';
export {
  DEFAULT_GAME_TUNING,
  TUNING_SPECS,
  clampTuning,
  divPctFloor,
  mulPctFloor,
} from './tuning.ts';
export type { GameTuning, TuningSpec } from './tuning.ts';
export { applyAdminAction } from './admin.ts';
export type { AdminAction, AdminGrantCredited, AdminResult } from './admin.ts';
export {
  ADMIN_EVENT_MAX,
  ADMIN_GIFT_MAX,
  eventActiveAt,
  modifierPctAt,
  modifierSignatureAt,
} from './liveops.ts';
export * from './worldEvents.ts';
