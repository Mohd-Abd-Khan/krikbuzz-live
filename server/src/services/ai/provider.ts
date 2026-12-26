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

export function resolveAiProvider(): ActiveProviderConfig {
  const apiKey = env.GEMINI_API_KEY?.trim() ?? '';
  if (!apiKey) {
    return { provider: 'none', apiKey: '', model: '' };
  }

  return {
    provider: 'gemini',
    apiKey,
    model: env.GEMINI_MODEL || 'gemini-2.0-flash',
  };
}

export function isLiveAiConfigured(): boolean {
  return resolveAiProvider().provider === 'gemini';
}

export async function generateWithAi(params: {
  systemPrompt: string;
  userPrompt: string;
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
}): Promise<LlmResponse | null> {
  const config = resolveAiProvider();
  if (config.provider === 'none' || !config.apiKey) {
    return null;
  }

  const controller = new AbortController();
  const timeoutMs = params.timeoutMs ?? env.AI_TIMEOUT_MS;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(config.model)}:generateContent?key=${encodeURIComponent(config.apiKey)}`;
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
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
      logger.warn('Gemini API returned non-OK status; falling back to deterministic mode', {
        status: response.status,
      });
      return null;
    }

    const data = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    if (!text) return null;
    return { text, provider: 'gemini', model: config.model };
  } catch (err) {
    logger.warn('Gemini API call failed or timed out; falling back to deterministic mode', {
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  } finally {
    clearTimeout(timer);
  }
}
