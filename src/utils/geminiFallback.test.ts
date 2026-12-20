import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_GEMINI_FALLBACK_DELAY_MS,
  GEMINI_MODEL_FALLBACK_CHAIN,
  runWithGeminiModelFallback,
  shouldFallbackGeminiAttempt,
} from './geminiFallback';

test('uses gemini-3.5-flash-lite as primary model with exact 3-model fallback chain and 350ms default pause', () => {
  assert.deepEqual([...GEMINI_MODEL_FALLBACK_CHAIN], [
    'gemini-3.5-flash-lite',
    'gemini-3.5-flash',
    'gemini-2.5-flash',
  ]);
  assert.equal(DEFAULT_GEMINI_FALLBACK_DELAY_MS, 350);
});

test('shouldFallbackGeminiAttempt returns true for 503, 429, 404, and network errors, false for 400/401/403', () => {
  assert.equal(shouldFallbackGeminiAttempt(503), true);
  assert.equal(shouldFallbackGeminiAttempt(429), true);
  assert.equal(shouldFallbackGeminiAttempt(404), true);
  assert.equal(shouldFallbackGeminiAttempt(null), true);
  assert.equal(shouldFallbackGeminiAttempt(400), false);
  assert.equal(shouldFallbackGeminiAttempt(401), false);
  assert.equal(shouldFallbackGeminiAttempt(403), false);
});

test('falls back silently on HTTP 503 -> HTTP 429 -> succeeds on 3rd model', async () => {
  const attempted: string[] = [];
  const res = await runWithGeminiModelFallback(
    async (model) => {
      attempted.push(model);
      if (model === 'gemini-3.5-flash-lite') {
        return { ok: false, status: 503, detail: 'Model overloaded' };
      }
      if (model === 'gemini-3.5-flash') {
        return { ok: false, status: 429, detail: 'RESOURCE_EXHAUSTED' };
      }
      return { ok: true, data: `ok:${model}` };
    },
    GEMINI_MODEL_FALLBACK_CHAIN,
    { retryDelayMs: 0 }
  );

  assert.deepEqual(attempted, [
    'gemini-3.5-flash-lite',
    'gemini-3.5-flash',
    'gemini-2.5-flash',
  ]);
  assert.deepEqual(res, { ok: true, data: 'ok:gemini-2.5-flash' });
});

test('falls back through all models on HTTP 404 and transient thrown network errors until one succeeds', async () => {
  const attempted: string[] = [];
  const res = await runWithGeminiModelFallback(
    async (model) => {
      attempted.push(model);
      if (model === 'gemini-3.5-flash-lite') {
        throw new Error('Failed to fetch');
      }
      if (model === 'gemini-3.5-flash') {
        return { ok: false, status: 404, detail: 'not found' };
      }
      return { ok: true, data: `ok:${model}` };
    },
    GEMINI_MODEL_FALLBACK_CHAIN,
    { retryDelayMs: 0 }
  );

  assert.deepEqual(attempted, [
    'gemini-3.5-flash-lite',
    'gemini-3.5-flash',
    'gemini-2.5-flash',
  ]);
  assert.deepEqual(res, { ok: true, data: 'ok:gemini-2.5-flash' });
});

test('stops immediately on auth errors (401/403) without pointless retries', async () => {
  const attempted: string[] = [];
  const res = await runWithGeminiModelFallback(
    async (model) => {
      attempted.push(model);
      return { ok: false, status: 401, detail: 'API_KEY_INVALID' };
    },
    GEMINI_MODEL_FALLBACK_CHAIN,
    { retryDelayMs: 0 }
  );

  assert.deepEqual(attempted, ['gemini-3.5-flash-lite']);
  assert.deepEqual(res, { ok: false, status: 401, detail: 'API_KEY_INVALID' });
});

test('returns last failure only after all 3 models fail on 503', async () => {
  const attempted: string[] = [];
  const res = await runWithGeminiModelFallback(
    async (model) => {
      attempted.push(model);
      return { ok: false, status: 503, detail: `503 for ${model}` };
    },
    GEMINI_MODEL_FALLBACK_CHAIN,
    { retryDelayMs: 0 }
  );

  assert.equal(attempted.length, 3);
  assert.deepEqual(res, { ok: false, status: 503, detail: '503 for gemini-2.5-flash' });
});
