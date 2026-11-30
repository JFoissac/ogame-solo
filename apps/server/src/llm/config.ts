export type LlmProviderName = 'deepseek' | 'gemini';

export interface LlmConfig {
  /** false : aucun appel, aucune requête, comportement identique à aujourd'hui. */
  enabled: boolean;
  keys: Record<LlmProviderName, string | null>;
  models: Record<LlmProviderName, string>;
  baseUrls: Record<LlmProviderName, string>;
  providerOrder: LlmProviderName[];
  timeoutMs: number;
  maxAttempts: number;
  baseBackoffMs: number;
  /** Budget d'entrée du prompt, en tokens estimés (chars / 4). */
  maxContextTokens: number;
  /** Plafond mensuel en USD ; null = désactivé (aucun prix inventé). */
  budgetUsdMonthly: number | null;
  /** Prix configurés par l'exploitant ; null = coût USD inconnu. */
  inputUsdPerMTok: number | null;
  outputUsdPerMTok: number | null;
  /** Plafond de sécurité d'appels par jour, indépendant du budget. */
  maxCallsPerDay: number;
}

function text(env: NodeJS.ProcessEnv, key: string): string | null {
  const value = env[key];
  if (value === undefined) return null;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

function positiveInt(env: NodeJS.ProcessEnv, key: string, fallback: number): number {
  const raw = text(env, key);
  if (raw === null) return fallback;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function positiveNumber(env: NodeJS.ProcessEnv, key: string): number | null {
  const raw = text(env, key);
  if (raw === null) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/**
 * Lit les clés et réglages LLM. Les clés restent en mémoire uniquement et ne
 * sont jamais journalisées ni renvoyées à l'UI. Sans clé, le worker est
 * désactivé : le jeu fonctionne exactement comme avant le Sprint 9.
 */
export function loadLlmConfig(env: NodeJS.ProcessEnv = process.env): LlmConfig {
  const deepseekKey = text(env, 'DEEPSEEK_API_KEY');
  const geminiKey = text(env, 'GEMINI_API_KEY');
  const hasKey = deepseekKey !== null || geminiKey !== null;
  const explicitlyDisabled = text(env, 'LLM_ENABLED') === '0';
  const explicitlyEnabled = text(env, 'LLM_ENABLED') === '1';
  const enabled = hasKey && (explicitlyEnabled || !explicitlyDisabled);

  const preferred = text(env, 'LLM_PROVIDER');
  const order: LlmProviderName[] =
    preferred === 'gemini' ? ['gemini', 'deepseek'] : ['deepseek', 'gemini'];
  const providerOrder = order.filter((name) =>
    name === 'deepseek' ? deepseekKey !== null : geminiKey !== null,
  );

  const budget = positiveNumber(env, 'LLM_MONTHLY_BUDGET_USD');
  const inputPrice = positiveNumber(env, 'LLM_INPUT_USD_PER_MTOK');
  const outputPrice = positiveNumber(env, 'LLM_OUTPUT_USD_PER_MTOK');
  // TODO(source) : aucun prix ni quota officiel dans les docs. Le budget n'est
  // appliqué que si l'exploitant fournit le plafond ET les deux prix.
  const budgetUsable = budget !== null && inputPrice !== null && outputPrice !== null;

  return {
    enabled,
    keys: { deepseek: deepseekKey, gemini: geminiKey },
    models: {
      deepseek: text(env, 'DEEPSEEK_MODEL') ?? 'deepseek-chat',
      gemini: text(env, 'GEMINI_MODEL') ?? 'gemini-2.0-flash',
    },
    baseUrls: {
      deepseek: text(env, 'DEEPSEEK_BASE_URL') ?? 'https://api.deepseek.com',
      gemini: text(env, 'GEMINI_BASE_URL') ?? 'https://generativelanguage.googleapis.com',
    },
    providerOrder,
    timeoutMs: positiveInt(env, 'LLM_TIMEOUT_MS', 8_000),
    maxAttempts: positiveInt(env, 'LLM_MAX_ATTEMPTS', 3),
    baseBackoffMs: positiveInt(env, 'LLM_BASE_BACKOFF_MS', 500),
    maxContextTokens: positiveInt(env, 'LLM_MAX_CONTEXT_TOKENS', 800),
    budgetUsdMonthly: budgetUsable ? budget : null,
    inputUsdPerMTok: budgetUsable ? inputPrice : null,
    outputUsdPerMTok: budgetUsable ? outputPrice : null,
    maxCallsPerDay: positiveInt(env, 'LLM_MAX_CALLS_PER_DAY', 120),
  };
}

/** Configuration sûre pour les tests et pour un serveur sans clé. */
export function disabledLlmConfig(): LlmConfig {
  return {
    enabled: false,
    keys: { deepseek: null, gemini: null },
    models: { deepseek: 'deepseek-chat', gemini: 'gemini-2.0-flash' },
    baseUrls: {
      deepseek: 'https://api.deepseek.com',
      gemini: 'https://generativelanguage.googleapis.com',
    },
    providerOrder: [],
    timeoutMs: 8_000,
    maxAttempts: 3,
    baseBackoffMs: 500,
    maxContextTokens: 800,
    budgetUsdMonthly: null,
    inputUsdPerMTok: null,
    outputUsdPerMTok: null,
    maxCallsPerDay: 120,
  };
}
