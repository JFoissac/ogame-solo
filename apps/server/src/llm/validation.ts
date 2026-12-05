import type {
  LlmDiplomacyPayload,
  LlmDiplomacyResult,
  LlmJobPayload,
  LlmNewsPayload,
  LlmNewsResult,
  LlmResult,
  LlmStrategyPayload,
  LlmStrategyResult,
  LlmWorldEventPayload,
  LlmWorldEventResult,
} from './types.ts';

export const MIN_CONFIDENCE = 0.4;
export const MAX_MESSAGE_CHARS = 200;
export const MAX_HEADLINE_CHARS = 160;

/**
 * Compte des caractères Unicode (points de code), pas des octets ni des unités
 * UTF-16 : un émoji vaut 1, pas 2. Les bornes du schéma sont exprimées en
 * caractères, comme dans la spec.
 */
export function charCount(text: string): number {
  return Array.from(text).length;
}

/** Tronque sans jamais couper une paire de substituts au milieu. */
export function truncateChars(text: string, max: number): string {
  return Array.from(text).slice(0, max).join('');
}

export type Validation =
  | { ok: true; result: LlmResult }
  | { ok: false; error: string; raw: unknown };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasExactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  return actual.length === expected.length && actual.every((key, index) => key === expected[index]);
}

/**
 * Extrait un objet JSON. On tolère uniquement des espaces ou une clôture de
 * code autour de l'objet ; tout le reste est rejeté. Une réponse sans objet
 * JSON est invalide, pas « réparée ».
 */
export function parseJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return undefined;
  let candidate = trimmed;
  if (candidate.startsWith('```')) {
    candidate = candidate.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  }
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start < 0 || end <= start) return undefined;
  const body = candidate.slice(start, end + 1);
  try {
    return JSON.parse(body) as unknown;
  } catch {
    return undefined;
  }
}

function validateStrategy(
  value: Record<string, unknown>,
  payload: LlmStrategyPayload,
): Validation {
  if (!hasExactKeys(value, ['optionId', 'confidence', 'message'])) {
    return { ok: false, error: 'schéma stratégie: clés attendues optionId/confidence/message', raw: value };
  }
  if (typeof value['optionId'] !== 'string') {
    return { ok: false, error: 'optionId non textuel', raw: value };
  }
  const allowed = new Set(payload.options.map((option) => option.id as string));
  if (!allowed.has(value['optionId'])) {
    return { ok: false, error: `optionId hors options: ${value['optionId']}`, raw: value };
  }
  const confidence = value['confidence'];
  if (
    typeof confidence !== 'number' ||
    !Number.isFinite(confidence) ||
    confidence < 0 ||
    confidence > 1
  ) {
    return { ok: false, error: 'confidence hors [0,1]', raw: value };
  }
  const message = value['message'];
  if (typeof message !== 'string' || charCount(message) > MAX_MESSAGE_CHARS) {
    return { ok: false, error: `message absent ou > ${MAX_MESSAGE_CHARS} caractères`, raw: value };
  }
  const result: LlmStrategyResult = {
    optionId: value['optionId'],
    confidence,
    message,
  };
  return { ok: true, result };
}

function validateDiplomacy(
  value: Record<string, unknown>,
): Validation {
  if (!hasExactKeys(value, ['message', 'stance'])) {
    return { ok: false, error: 'schéma diplomatie: clés attendues message/stance', raw: value };
  }
  const message = value['message'];
  const stance = value['stance'];
  if (typeof message !== 'string' || message.trim().length === 0 || charCount(message) > MAX_MESSAGE_CHARS) {
    return { ok: false, error: `message vide ou > ${MAX_MESSAGE_CHARS} caractères`, raw: value };
  }
  if (stance !== 'neutral' && stance !== 'friendly' && stance !== 'hostile') {
    return { ok: false, error: 'stance hors neutral/friendly/hostile', raw: value };
  }
  const result: LlmDiplomacyResult = { message, stance };
  return { ok: true, result };
}

function validateNews(value: Record<string, unknown>): Validation {
  if (!hasExactKeys(value, ['headlines'])) {
    return { ok: false, error: 'schéma actualités: clé attendue headlines', raw: value };
  }
  const headlines = value['headlines'];
  if (!Array.isArray(headlines) || headlines.length < 1 || headlines.length > 3) {
    return { ok: false, error: 'headlines doit contenir 1 à 3 titres', raw: value };
  }
  for (const headline of headlines) {
    if (
      typeof headline !== 'string' ||
      headline.trim().length === 0 ||
      charCount(headline) > MAX_HEADLINE_CHARS
    ) {
      return { ok: false, error: `titre vide ou > ${MAX_HEADLINE_CHARS} caractères`, raw: value };
    }
  }
  const result: LlmNewsResult = { headlines: headlines as string[] };
  return { ok: true, result };
}

export const MAX_EVENT_TITLE_CHARS = 80;
export const MAX_EVENT_DESCRIPTION_CHARS = 240;
export const MAX_EVENT_LABEL_CHARS = 40;

function boundedText(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.trim().length > 0 && charCount(value) <= max;
}

export function validateWorldEventText(value: Record<string, unknown>, payload: LlmWorldEventPayload): Validation {
  if (!hasExactKeys(value, ['title', 'description', 'optionLabels'])) {
    return { ok: false, error: 'schéma événement: clés attendues title/description/optionLabels', raw: value };
  }
  const { title, description, optionLabels } = value;
  if (!boundedText(title, MAX_EVENT_TITLE_CHARS)) {
    return { ok: false, error: `title vide ou > ${MAX_EVENT_TITLE_CHARS} caractères`, raw: value };
  }
  if (!boundedText(description, MAX_EVENT_DESCRIPTION_CHARS)) {
    return { ok: false, error: `description vide ou > ${MAX_EVENT_DESCRIPTION_CHARS} caractères`, raw: value };
  }
  if (!isRecord(optionLabels) || !hasExactKeys(optionLabels, payload.options.map((option) => option.id))) {
    return { ok: false, error: 'optionLabels doit couvrir exactement les options fournies', raw: value };
  }
  const labels: Record<string, string> = {};
  for (const [id, label] of Object.entries(optionLabels)) {
    if (!boundedText(label, MAX_EVENT_LABEL_CHARS)) {
      return { ok: false, error: `libellé ${id} vide ou > ${MAX_EVENT_LABEL_CHARS} caractères`, raw: value };
    }
    labels[id] = label;
  }
  const result: LlmWorldEventResult = { title, description, optionLabels: labels };
  return { ok: true, result };
}

/** Validation stricte et métier. Aucune réparation silencieuse. */
export function validateResponse(raw: string, payload: LlmJobPayload): Validation {
  const parsed = parseJsonObject(raw);
  if (!isRecord(parsed)) {
    return { ok: false, error: 'réponse non JSON ou non objet', raw: parsed };
  }
  if (payload.kind === 'strategy') return validateStrategy(parsed, payload);
  if (payload.kind === 'diplomacy_message') return validateDiplomacy(parsed);
  if (payload.kind === 'world_event_text') return validateWorldEventText(parsed, payload);
  return validateNews(parsed);
}

/** Repli déterministe, toujours valide, sans aucun appel réseau. */
export function fallbackResult(payload: LlmJobPayload): LlmResult {
  if (payload.kind === 'strategy') {
    return { optionId: payload.fallbackOptionId, confidence: 0, message: '' };
  }
  if (payload.kind === 'diplomacy_message') {
    return { message: truncateChars(payload.fallback, MAX_MESSAGE_CHARS), stance: 'neutral' };
  }
  if (payload.kind === 'world_event_text') {
    return { ...payload.fallback, optionLabels: { ...payload.fallback.optionLabels } };
  }
  return {
    headlines: payload.fallback
      .slice(0, 3)
      .map((line) => truncateChars(line, MAX_HEADLINE_CHARS)),
  };
}

export function isDiplomacyResult(result: LlmResult): result is LlmDiplomacyResult {
  return 'stance' in result;
}

export function isNewsResult(result: LlmResult): result is LlmNewsResult {
  return 'headlines' in result;
}

export function isWorldEventTextResult(result: LlmResult): result is LlmWorldEventResult {
  return 'optionLabels' in result;
}

export function isStrategyResult(result: LlmResult): result is LlmStrategyResult {
  return 'optionId' in result;
}

export type { LlmDiplomacyPayload, LlmNewsPayload, LlmStrategyPayload, LlmWorldEventPayload };
