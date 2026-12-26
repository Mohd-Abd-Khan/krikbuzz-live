import { env } from '../../config/env.js';
import { logger } from '../../utils/logger.js';

export type ResolvedAiProvider = 'gemini' | 'none';

export interface ActiveProviderConfig {
  provider: ResolvedAiProvider;
  apiKey: string;
  model: string;
}

export interface LlmResponse {
  text: string;
  provider: ResolvedAiProvider;
  model: string;
}

export interface AiCallResult {
  response: LlmResponse | null;
  retryable: boolean;
  errorReason?: string;
}

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

export function resolveAiProvider(): ActiveProviderConfig {
  // Read live env first so runtime config/tests reflect changes accurately
  const apiKey = (process.env.GEMINI_API_KEY ?? env.GEMINI_API_KEY ?? '').trim();
  if (!apiKey) {
    return { provider: 'none', apiKey: '', model: '' };
  }

  const model =
    (process.env.GEMINI_MODEL ?? env.GEMINI_MODEL ?? DEFAULT_GEMINI_MODEL).trim() ||
    DEFAULT_GEMINI_MODEL;

  return {
    provider: 'gemini',
    apiKey,
    model,
  };
}

export function isLiveAiConfigured(): boolean {
  return resolveAiProvider().provider === 'gemini';
}

export async function generateWithAiDetailed(params: {
  systemPrompt: string;
  userPrompt: string;
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
}): Promise<AiCallResult> {
  const config = resolveAiProvider();
  if (config.provider === 'none' || !config.apiKey) {
    return { response: null, retryable: false, errorReason: 'unconfigured' };
  }

  const controller = new AbortController();
  const timeoutMs = params.timeoutMs ?? env.AI_TIMEOUT_MS;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    // Pass API key via x-goog-api-key header rather than query string to avoid leaking in URL/proxy logs
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(config.model)}:generateContent`;
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': config.apiKey,
      },
      signal: controller.signal,
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: params.systemPrompt }],
        },
        contents: [
          {
            role: 'user',
            parts: [{ text: params.userPrompt }],
          },
        ],
        generationConfig: {
          maxOutputTokens: params.maxTokens ?? 180,
          temperature: params.temperature ?? 0.2,
        },
      }),
    });

    if (!response.ok) {
      const retryable = response.status === 429 || response.status >= 500;
      logger.warn('Gemini API returned non-OK status', {
        status: response.status,
        model: config.model,
        retryable,
      });
      return { response: null, retryable, errorReason: `http_${response.status}` };
    }

    const data = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    if (!text) {
      logger.warn('Gemini API returned empty candidate payload', { model: config.model });
      return { response: null, retryable: false, errorReason: 'empty_response' };
    }
    return {
      response: { text, provider: 'gemini', model: config.model },
      retryable: false,
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    logger.warn('Gemini API call failed or timed out', {
      model: config.model,
      timeout: isAbort,
      error: err instanceof Error ? err.message : String(err),
    });
    return { response: null, retryable: true, errorReason: isAbort ? 'timeout' : 'network_error' };
  } finally {
    clearTimeout(timer);
  }
}

export async function generateWithAi(params: {
  systemPrompt: string;
  userPrompt: string;
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
}): Promise<LlmResponse | null> {
  const result = await generateWithAiDetailed(params);
  return result.response;
}
