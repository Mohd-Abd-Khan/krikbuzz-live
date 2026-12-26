import { env } from '../../config/env.js';
import { logger } from '../../utils/logger.js';

export type ResolvedAiProvider = 'gemini' | 'groq' | 'openrouter' | 'none';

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
  const mode = env.AI_PROVIDER;

  if (mode === 'none') {
    return { provider: 'none', apiKey: '', model: '' };
  }

  const pickGemini = (): ActiveProviderConfig | null =>
    env.GEMINI_API_KEY?.trim()
      ? {
          provider: 'gemini',
          apiKey: env.GEMINI_API_KEY.trim(),
          model: env.AI_MODEL?.trim() || 'gemini-2.0-flash',
        }
      : null;

  const pickGroq = (): ActiveProviderConfig | null =>
    env.GROQ_API_KEY?.trim()
      ? {
          provider: 'groq',
          apiKey: env.GROQ_API_KEY.trim(),
          model: env.AI_MODEL?.trim() || 'llama-3.1-8b-instant',
        }
      : null;

  const pickOpenRouter = (): ActiveProviderConfig | null =>
    env.OPENROUTER_API_KEY?.trim()
      ? {
          provider: 'openrouter',
          apiKey: env.OPENROUTER_API_KEY.trim(),
          model: env.AI_MODEL?.trim() || 'meta-llama/llama-3.1-8b-instruct:free',
        }
      : null;

  if (mode === 'gemini') return pickGemini() ?? { provider: 'none', apiKey: '', model: '' };
  if (mode === 'groq') return pickGroq() ?? { provider: 'none', apiKey: '', model: '' };
  if (mode === 'openrouter') return pickOpenRouter() ?? { provider: 'none', apiKey: '', model: '' };

  // auto mode: first provider with a configured API key
  return (
    pickGemini() ??
    pickGroq() ??
    pickOpenRouter() ?? {
      provider: 'none',
      apiKey: '',
      model: '',
    }
  );
}

export function isLiveAiConfigured(): boolean {
  return resolveAiProvider().provider !== 'none';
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
    if (config.provider === 'gemini') {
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
        logger.warn('Gemini API error', { status: response.status });
        return null;
      }

      const data = (await response.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      if (!text) return null;
      return { text, provider: config.provider, model: config.model };
    }

    // Groq and OpenRouter share the OpenAI-compatible Chat Completions schema
    const endpoint =
      config.provider === 'groq'
        ? 'https://api.groq.com/openai/v1/chat/completions'
        : 'https://openrouter.ai/api/v1/chat/completions';

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey}`,
    };
    if (config.provider === 'openrouter') {
      headers['X-Title'] = 'Krikbuzz Live';
    }

    const response = await fetch(endpoint, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        model: config.model,
        messages: [
          { role: 'system', content: params.systemPrompt },
          { role: 'user', content: params.userPrompt },
        ],
        max_tokens: params.maxTokens ?? 180,
        temperature: params.temperature ?? 0.2,
      }),
    });

    if (!response.ok) {
      logger.warn(`${config.provider} API error`, { status: response.status });
      return null;
    }

    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = data.choices?.[0]?.message?.content?.trim();
    if (!text) return null;
    return { text, provider: config.provider, model: config.model };
  } catch (err) {
    logger.warn('AI provider call failed or timed out', {
      provider: config.provider,
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  } finally {
    clearTimeout(timer);
  }
}
