import type { LlmStrategyOption } from '@ogame/sim';

export type LlmProviderName = 'deepseek' | 'gemini';
export type LlmJobKind = 'strategy' | 'diplomacy_message' | 'world_news' | 'world_event_text';
export type LlmJobStatus = 'pending' | 'inflight' | 'done' | 'failed' | 'skipped';

export interface LlmStrategyPayload {
  kind: 'strategy';
  empireId: number;
  empireName: string;
  slot: number;
  options: LlmStrategyOption[];
  fallbackOptionId: string;
  contextFacts: string[];
}

export interface LlmDiplomacyPayload {
  kind: 'diplomacy_message';
  empireId: number;
  otherId: number | null;
  eventKind: string;
  eventText: string;
  fallback: string;
}

export interface LlmNewsPayload {
  kind: 'world_news';
  day: number;
  entries: string[];
  fallback: string[];
}

export interface LlmWorldEventPayload {
  kind: 'world_event_text';
  /** Identifiant de l'événement de monde (`we-<n>`) : clé de jointure côté client. */
  eventId: string;
  eventKind: string;
  /** Faits réels du site, fournis au modèle : il ne peut rien inventer. */
  site: { galaxy: number; system: number; position: number };
  /** Dommages réellement appliqués (vide si l'événement n'est pas destructif). */
  damage: { planetId?: number; ships?: Record<string, number>; building?: { id: string; levels: number }; fleetId?: number; combatId?: number };
  /** Débris réellement présents au site, en unités (0 si aucun). */
  debris: { metal: number; crystal: number };
  /** Options déjà chiffrées, résumées en texte pour le modèle (jamais de nombres inventés). */
  options: { id: string; cost: string; gain: string }[];
  fallback: { title: string; description: string; optionLabels: Record<string, string> };
}

export type LlmJobPayload = LlmStrategyPayload | LlmDiplomacyPayload | LlmNewsPayload | LlmWorldEventPayload;

export interface LlmStrategyResult {
  optionId: string;
  confidence: number;
  message: string;
}

export interface LlmDiplomacyResult {
  message: string;
  stance: 'neutral' | 'friendly' | 'hostile';
}

export interface LlmNewsResult {
  headlines: string[];
}

export interface LlmWorldEventResult {
  title: string;
  description: string;
  optionLabels: Record<string, string>;
}

export type LlmResult = LlmStrategyResult | LlmDiplomacyResult | LlmNewsResult | LlmWorldEventResult;

export interface LlmJob {
  decisionKey: string;
  kind: LlmJobKind;
  empireId: number | null;
  atGameMs: number;
  status: LlmJobStatus;
  payloadJson: string;
  resultJson: string | null;
  attempts: number;
  nextAttemptWallMs: number;
  lastError: string | null;
  provider: string | null;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  cacheHit: boolean;
  createdWallMs: number;
  updatedWallMs: number;
}

export interface LlmMessageRow {
  decisionKey: string;
  kind: LlmJobKind;
  empireId: number | null;
  otherId: number | null;
  atGameMs: number;
  text: string;
  source: 'llm' | 'fallback';
  provider: string | null;
  createdWallMs: number;
}

export interface LlmUsageSummary {
  calls: number;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  invalid: number;
}
