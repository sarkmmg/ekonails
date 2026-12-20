export const GEMINI_MODEL_FALLBACK_CHAIN = [
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
  'gemini-2.5-flash',
] as const;

export const DEFAULT_GEMINI_FALLBACK_DELAY_MS = 350;

const RETRYABLE_HTTP_STATUSES = new Set([404, 429, 502, 503, 504]);

export type GeminiModelAttemptResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number | null; detail: string };

export function shouldFallbackGeminiAttempt(status: number | null): boolean {
  if (status === null || status === 0) return true; // transient network error
  return RETRYABLE_HTTP_STATUSES.has(status);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Tries Gemini models in priority order and silently falls back to the next model
 * (after a short pause) on HTTP 503, 429, 404, transient 5xx, or network errors.
 */
export async function runWithGeminiModelFallback<T>(
  attempt: (model: string) => Promise<GeminiModelAttemptResult<T>>,
  models: readonly string[] = GEMINI_MODEL_FALLBACK_CHAIN,
  options?: { retryDelayMs?: number }
): Promise<GeminiModelAttemptResult<T>> {
  const retryDelayMs =
    typeof options?.retryDelayMs === 'number'
      ? Math.max(0, options.retryDelayMs)
      : DEFAULT_GEMINI_FALLBACK_DELAY_MS;

  let lastFailure: { ok: false; status: number | null; detail: string } = {
    ok: false,
    status: 503,
    detail: 'ხელმისაწვდომი Gemini მოდელი ვერ მოიძებნა',
  };

  for (let idx = 0; idx < models.length; idx++) {
    const model = models[idx];
    let result: GeminiModelAttemptResult<T>;

    try {
      result = await attempt(model);
    } catch (err) {
      result = {
        ok: false,
        status: null,
        detail: err instanceof Error ? err.message : 'ინტერნეტთან კავშირი გაწყდა',
      };
    }

    if (result.ok) {
      return result;
    }

    lastFailure = result;
    const hasMoreModels = idx < models.length - 1;
    if (!shouldFallbackGeminiAttempt(result.status)) {
      return result;
    }

    if (hasMoreModels && retryDelayMs > 0) {
      await sleep(retryDelayMs);
    }
  }

  return lastFailure;
}
