export const GEMINI_MODEL_FALLBACK_CHAIN = [
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
  'gemini-2.5-flash',
] as const;

export type GeminiModelAttemptResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; detail: string };

/**
 * Tries Gemini models in priority order and automatically falls back to the next
 * model whenever a model returns HTTP 404 (not found / unavailable).
 */
export async function runWithGeminiModelFallback<T>(
  attempt: (model: string) => Promise<GeminiModelAttemptResult<T>>,
  models: readonly string[] = GEMINI_MODEL_FALLBACK_CHAIN
): Promise<GeminiModelAttemptResult<T>> {
  let lastFailure: { ok: false; status: number; detail: string } = {
    ok: false,
    status: 404,
    detail: 'ხელმისაწვდომი Gemini მოდელი ვერ მოიძებნა',
  };

  for (const model of models) {
    const result = await attempt(model);
    if (result.ok) {
      return result;
    }
    lastFailure = result;
    if (result.status !== 404) {
      return result;
    }
  }

  return lastFailure;
}
