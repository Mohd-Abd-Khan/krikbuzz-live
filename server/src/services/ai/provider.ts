import { env } from '../../config/env.js';
import { logger } from '../../utils/logger.js';

export type ResolvedAiProvider = 'groq' | 'none';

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
  retryAfterMs?: number;
}

export const GROQ_CHAT_COMPLETIONS_URL = 'https://api.groq.com/openai/v1/chat/completions';
export const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-120b';

// Sliding-window free-tier throttle + 429 cooldown to prevent retry storms
const requestTimestamps: number[] = [];
let cooldownUntilMs = 0;

export function resetAiThrottleState(): void {
  requestTimestamps.length = 0;
  cooldownUntilMs = 0;
}

function canIssueGroqRequest(): { allowed: boolean; reason?: string } {
  const now = Date.now();
  if (now < cooldownUntilMs) {
    return { allowed: false, reason: 'rate_limit_cooldown' };
  }

  const windowStart = now - 60_000;
  while (requestTimestamps.length > 0 && requestTimestamps[0] <= windowStart) {
    requestTimestamps.shift();
  }

  const maxRpm = Number(process.env.AI_MAX_REQUESTS_PER_MINUTE ?? env.AI_MAX_REQUESTS_PER_MINUTE);
  if (Number.isFinite(maxRpm) && maxRpm > 0 && requestTimestamps.length >= maxRpm) {
    return { allowed: false, reason: 'local_throttle_rpm' };
  }

  requestTimestamps.push(now);
  return { allowed: true };
}

function parseRetryAfterMs(headerVal: string | null): number | undefined {
  if (!headerVal) return undefined;
  const seconds = Number(headerVal);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(60_000, Math.round(seconds * 1000));
  }
  const dateMs = Date.parse(headerVal);
  if (Number.isFinite(dateMs)) {
    return Math.min(60_000, Math.max(0, dateMs - Date.now()));
  }
  return undefined;
}

function sleepWithJitter(baseMs: number, attempt: number): Promise<void> {
  const exp = baseMs * Math.pow(2, attempt);
  const jitter = Math.floor(Math.random() * Math.max(25, exp * 0.3));
  return new Promise((resolve) => setTimeout(resolve, Math.min(10_000, exp + jitter)));
}

export function resolveAiProvider(): ActiveProviderConfig {
  // Read live process.env first so automated tests can safely override with ''
  const apiKey = (process.env.GROQ_API_KEY ?? env.GROQ_API_KEY ?? '').trim();
  if (!apiKey) {
    return { provider: 'none', apiKey: '', model: '' };
  }

  const model =
    (process.env.GROQ_MODEL ?? env.GROQ_MODEL ?? DEFAULT_GROQ_MODEL).trim() ||
    DEFAULT_GROQ_MODEL;

  return {
    provider: 'groq',
    apiKey,
    model,
  };
}

export function isLiveAiConfigured(): boolean {
  return resolveAiProvider().provider === 'groq';
}

export async function generateWithAiDetailed(params: {
  systemPrompt: string;
  userPrompt: string;
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
  maxRetries?: number;
  retryDelayMs?: number;
  skipThrottle?: boolean;
}): Promise<AiCallResult> {
  const config = resolveAiProvider();
  if (config.provider === 'none' || !config.apiKey) {
    return { response: null, retryable: false, errorReason: 'unconfigured' };
  }

  const maxRetries = params.maxRetries ?? 1;
  const retryDelayMs = params.retryDelayMs ?? 300;
  let lastResult: AiCallResult = { response: null, retryable: false, errorReason: 'unknown' };

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (!params.skipThrottle) {
      const gate = canIssueGroqRequest();
      if (!gate.allowed) {
        logger.debug('Groq request skipped by free-tier throttle', { reason: gate.reason });
        return { response: null, retryable: false, errorReason: gate.reason };
      }
    }

    const controller = new AbortController();
    const timeoutMs = params.timeoutMs ?? env.AI_TIMEOUT_MS;
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const requestBody: Record<string, unknown> = {
        model: config.model,
        messages: [
          { role: 'system', content: params.systemPrompt },
          { role: 'user', content: params.userPrompt },
        ],
        max_tokens: params.maxTokens ?? 160,
        temperature: params.temperature ?? 0.2,
      };
      // Confirmed supported by GroqCloud for openai/gpt-oss-120b only
      if (config.model === 'openai/gpt-oss-120b') {
        requestBody.reasoning_effort = 'low';
      }

      const response = await fetch(GROQ_CHAT_COMPLETIONS_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.apiKey}`,
        },
        signal: controller.signal,
        body: JSON.stringify(requestBody),
      });

      if (!response.ok) {
        const retryAfterMs =
          response.status === 429 ? parseRetryAfterMs(response.headers.get('retry-after')) : undefined;

        if (response.status === 429) {
          cooldownUntilMs = Date.now() + Math.max(retryAfterMs ?? 15_000, 1000);
        }

        const retryable = response.status === 429 || response.status >= 500;
        logger.warn('Groq API returned non-OK status', {
          status: response.status,
          model: config.model,
          retryable,
          ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
        });

        lastResult = {
          response: null,
          retryable,
          errorReason: `http_${response.status}`,
          ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
        };

        // Do not retry-storm on 429 cooldown when retry-after exceeds quick retry budget
        if (!retryable || (response.status === 429 && (retryAfterMs ?? 15_000) > 2000)) {
          return lastResult;
        }
      } else {
        const data = (await response.json().catch(() => null)) as {
          choices?: Array<{
            finish_reason?: string | null;
            message?: { content?: string };
          }>;
          usage?: {
            completion_tokens?: number;
            completion_tokens_details?: { reasoning_tokens?: number };
          };
        } | null;
        const text = data?.choices?.[0]?.message?.content?.trim();
        if (!text) {
          logger.warn('Groq API returned empty or invalid response payload', {
            model: config.model,
            httpStatus: response.status,
            finishReason: data?.choices?.[0]?.finish_reason ?? null,
            reasoningTokens: data?.usage?.completion_tokens_details?.reasoning_tokens ?? null,
            completionTokens: data?.usage?.completion_tokens ?? null,
          });
          return { response: null, retryable: false, errorReason: 'invalid_response' };
        }
        return {
          response: { text, provider: 'groq', model: config.model },
          retryable: false,
        };
      }
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      logger.warn('Groq API call failed or timed out', {
        model: config.model,
        timeout: isAbort,
        error: err instanceof Error ? err.message : String(err),
      });
      lastResult = {
        response: null,
        retryable: true,
        errorReason: isAbort ? 'timeout' : 'network_error',
      };
    } finally {
      clearTimeout(timer);
    }

    if (attempt < maxRetries && lastResult.retryable) {
      await sleepWithJitter(retryDelayMs, attempt);
    }
  }

  return lastResult;
}

export async function generateWithAi(params: {
  systemPrompt: string;
  userPrompt: string;
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
  maxRetries?: number;
  retryDelayMs?: number;
  skipThrottle?: boolean;
}): Promise<LlmResponse | null> {
  const result = await generateWithAiDetailed(params);
  return result.response;
}
