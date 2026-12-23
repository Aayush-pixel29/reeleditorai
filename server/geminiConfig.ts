import { GoogleGenAI } from '@google/genai';

/**
 * Centralized Gemini model configuration (AGENTS.md Phase 2).
 * - Model names come from `.env` (`GEMINI_MODEL`, `GEMINI_FALLBACK_MODEL`).
 * - Provides exponential backoff on HTTP 429, then falls back to Flash-Lite.
 * - Verifies configured model availability at server startup without inventing success.
 */

export function getConfiguredModels(): {
  primary: string;
  fallback: string;
  image: string;
  all: string[];
} {
  const primary = (process.env.GEMINI_MODEL || '').trim() || 'gemini-3.5-flash-lite';
  const fallback = (process.env.GEMINI_FALLBACK_MODEL || '').trim() || 'gemini-3.5-flash-lite';
  const image = (process.env.GEMINI_IMAGE_MODEL || '').trim() || 'gemini-2.5-flash-image';
  return {
    primary,
    fallback,
    image,
    all: Array.from(new Set([primary, fallback])),
  };
}

export function getGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({ apiKey });
}

export async function verifyConfiguredGeminiModels(): Promise<{
  ok: boolean;
  configured: { primary: string; fallback: string };
  availableCount: number;
  error?: string;
}> {
  const { primary, fallback } = getConfiguredModels();
  const ai = getGeminiClient();
  if (!ai) {
    return {
      ok: false,
      configured: { primary, fallback },
      availableCount: 0,
      error: 'GEMINI_API_KEY is not set in .env.',
    };
  }

  try {
    const pager = await ai.models.list();
    const names = new Set<string>();
    for await (const m of pager) {
      if (m.name) {
        names.add(m.name.replace(/^models\//, ''));
      }
      if (names.size >= 200) break;
    }

    const hasPrimary = names.has(primary);
    const hasFallback = names.has(fallback);
    if (!hasPrimary && !hasFallback) {
      const sample = Array.from(names).filter((n) => n.includes('gemini')).slice(0, 8).join(', ');
      return {
        ok: false,
        configured: { primary, fallback },
        availableCount: names.size,
        error: `Configured GEMINI_MODEL "${primary}" (fallback "${fallback}") not found in available models. Available examples: ${sample}`,
      };
    }

    if (!hasPrimary && hasFallback) {
      console.warn(
        `[Gemini] Configured GEMINI_MODEL "${primary}" not listed; fallback "${fallback}" IS available.`
      );
    } else {
      console.log(
        `[Gemini] Verified model "${primary}" (fallback "${fallback}") among ${names.size} available models.`
      );
    }

    return {
      ok: true,
      configured: { primary, fallback },
      availableCount: names.size,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`[Gemini] Startup model list check skipped: ${msg.slice(0, 140)}`);
    return {
      ok: false,
      configured: { primary, fallback },
      availableCount: 0,
      error: msg,
    };
  }
}

export function isRateLimitError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msg.toLowerCase().includes('rate limit');
}

export function isTransientError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return isRateLimitError(err) || msg.includes('503') || msg.includes('UNAVAILABLE');
}

/**
 * Runs a Gemini call with exponential backoff on HTTP 429 / 503,
 * then falls back to `GEMINI_FALLBACK_MODEL`.
 */
export async function runWithGeminiBackoff<T>(
  fn: (model: string) => Promise<T>,
  options?: { models?: string[]; maxBackoffAttempts?: number }
): Promise<{ result: T; modelUsed: string }> {
  const models = Array.from(new Set(options?.models || getConfiguredModels().all));
  const maxAttempts = options?.maxBackoffAttempts ?? 3;
  let lastError: unknown = null;

  for (const model of models) {
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      try {
        const result = await fn(model);
        return { result, modelUsed: model };
      } catch (err) {
        lastError = err;
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('404') || msg.includes('NOT_FOUND')) {
          break;
        }
        if (isTransientError(err) && attempt < maxAttempts - 1) {
          const delayMs = 1000 * Math.pow(2, attempt); // 1s -> 2s -> 4s
          console.warn(
            `[Gemini] ${model} hit ${isRateLimitError(err) ? '429' : '503'} (attempt ${attempt + 1}/${maxAttempts}); backing off ${delayMs}ms...`
          );
          await new Promise((r) => setTimeout(r, delayMs));
          continue;
        }
        break;
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error(String(lastError || 'Gemini call failed across all configured models.'));
}
