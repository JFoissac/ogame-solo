import type { LlmConfig, LlmProviderName } from './config.ts';

export interface ProviderRequest {
  system: string;
  user: string;
  signal: AbortSignal;
}

export interface ProviderResponse {
  text: string;
  tokensIn: number;
  tokensOut: number;
  provider: LlmProviderName;
  model: string;
}

export interface LlmProvider {
  readonly name: LlmProviderName;
  complete(request: ProviderRequest): Promise<ProviderResponse>;
}

export class ProviderError extends Error {
  readonly status: number | null;

  constructor(message: string, status: number | null = null) {
    super(message);
    this.name = 'ProviderError';
    this.status = status;
  }
}

function usageNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

export class DeepSeekProvider implements LlmProvider {
  readonly name = 'deepseek' as const;
  private readonly config: LlmConfig;
  private readonly fetchImpl: typeof fetch;

  constructor(config: LlmConfig, fetchImpl: typeof fetch = fetch) {
    this.config = config;
    this.fetchImpl = fetchImpl;
  }

  async complete(request: ProviderRequest): Promise<ProviderResponse> {
    const key = this.config.keys.deepseek;
    if (key === null) throw new ProviderError('clé DeepSeek absente');
    const response = await this.fetchImpl(
      `${this.config.baseUrls.deepseek.replace(/\/$/, '')}/chat/completions`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify({
          model: this.config.models.deepseek,
          messages: [
            { role: 'system', content: request.system },
            { role: 'user', content: request.user },
          ],
          response_format: { type: 'json_object' },
          temperature: 0.4,
          max_tokens: 220,
          stream: false,
        }),
        signal: request.signal,
      },
    );
    if (!response.ok) {
      throw new ProviderError(`DeepSeek HTTP ${response.status}`, response.status);
    }
    const body = (await response.json()) as {
      choices?: { message?: { content?: unknown } }[];
      usage?: { prompt_tokens?: unknown; completion_tokens?: unknown };
    };
    const text = body.choices?.[0]?.message?.content;
    if (typeof text !== 'string') throw new ProviderError('DeepSeek: contenu absent');
    return {
      text,
      tokensIn: usageNumber(body.usage?.prompt_tokens),
      tokensOut: usageNumber(body.usage?.completion_tokens),
      provider: 'deepseek',
      model: this.config.models.deepseek,
    };
  }
}

export class GeminiProvider implements LlmProvider {
  readonly name = 'gemini' as const;
  private readonly config: LlmConfig;
  private readonly fetchImpl: typeof fetch;

  constructor(config: LlmConfig, fetchImpl: typeof fetch = fetch) {
    this.config = config;
    this.fetchImpl = fetchImpl;
  }

  async complete(request: ProviderRequest): Promise<ProviderResponse> {
    const key = this.config.keys.gemini;
    if (key === null) throw new ProviderError('clé Gemini absente');
    const base = this.config.baseUrls.gemini.replace(/\/$/, '');
    const model = this.config.models.gemini;
    const response = await this.fetchImpl(`${base}/v1beta/models/${model}:generateContent?key=${key}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: request.system }] },
        contents: [{ role: 'user', parts: [{ text: request.user }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.4,
          maxOutputTokens: 220,
        },
      }),
      signal: request.signal,
    });
    if (!response.ok) {
      throw new ProviderError(`Gemini HTTP ${response.status}`, response.status);
    }
    const body = (await response.json()) as {
      candidates?: { content?: { parts?: { text?: unknown }[] } }[];
      usageMetadata?: { promptTokenCount?: unknown; candidatesTokenCount?: unknown };
    };
    const parts = body.candidates?.[0]?.content?.parts ?? [];
    const text = parts
      .map((part) => (typeof part.text === 'string' ? part.text : ''))
      .join('')
      .trim();
    if (text.length === 0) throw new ProviderError('Gemini: contenu absent');
    return {
      text,
      tokensIn: usageNumber(body.usageMetadata?.promptTokenCount),
      tokensOut: usageNumber(body.usageMetadata?.candidatesTokenCount),
      provider: 'gemini',
      model,
    };
  }
}

/**
 * Fournisseur principal puis secours. Un échec de transport ou HTTP passe au
 * suivant sans attendre le nombre maximal de tentatives du worker.
 */
export class RoutingProvider implements LlmProvider {
  readonly name: LlmProviderName;
  private readonly providers: LlmProvider[];

  constructor(providers: LlmProvider[]) {
    if (providers.length === 0) throw new ProviderError('aucun fournisseur LLM configuré');
    this.providers = providers;
    this.name = providers[0]?.name ?? 'deepseek';
  }

  async complete(request: ProviderRequest): Promise<ProviderResponse> {
    let lastError: unknown = null;
    for (const provider of this.providers) {
      try {
        return await provider.complete(request);
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError instanceof Error ? lastError : new ProviderError('tous les fournisseurs ont échoué');
  }
}

export function createProvider(config: LlmConfig, fetchImpl: typeof fetch = fetch): LlmProvider {
  const providers: LlmProvider[] = [];
  for (const name of config.providerOrder) {
    if (name === 'deepseek' && config.keys.deepseek !== null) {
      providers.push(new DeepSeekProvider(config, fetchImpl));
    }
    if (name === 'gemini' && config.keys.gemini !== null) {
      providers.push(new GeminiProvider(config, fetchImpl));
    }
  }
  return new RoutingProvider(providers);
}
