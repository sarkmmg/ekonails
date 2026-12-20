import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GEMINI_MODEL_FALLBACK_CHAIN,
  runWithGeminiModelFallback,
} from './geminiFallback';

test('uses gemini-3.5-flash-lite as primary model with exact 3-model fallback chain', () => {
  assert.deepEqual([...GEMINI_MODEL_FALLBACK_CHAIN], [
    'gemini-3.5-flash-lite',
    'gemini-3.5-flash',
    'gemini-2.5-flash',
  ]);
});

test('falls back through all models on HTTP 404 until one succeeds', async () => {
  const attempted: string[] = [];
  const res = await runWithGeminiModelFallback(async (model) => {
    attempted.push(model);
    if (model !== 'gemini-2.5-flash') {
      return { ok: false, status: 404, detail: `${model} not found` };
    }
    return { ok: true, data: `ok:${model}` };
  });

  assert.deepEqual(attempted, [
    'gemini-3.5-flash-lite',
    'gemini-3.5-flash',
    'gemini-2.5-flash',
  ]);
  assert.deepEqual(res, { ok: true, data: 'ok:gemini-2.5-flash' });
});

test('stops immediately on non-404 errors (e.g. 401/429) without pointless retries', async () => {
  const attempted: string[] = [];
  const res = await runWithGeminiModelFallback(async (model) => {
    attempted.push(model);
    return { ok: false, status: 429, detail: 'RESOURCE_EXHAUSTED' };
  });

  assert.deepEqual(attempted, ['gemini-3.5-flash-lite']);
  assert.deepEqual(res, { ok: false, status: 429, detail: 'RESOURCE_EXHAUSTED' });
});

test('returns last 404 failure when all models return 404', async () => {
  const attempted: string[] = [];
  const res = await runWithGeminiModelFallback(async (model) => {
    attempted.push(model);
    return { ok: false, status: 404, detail: `404 for ${model}` };
  });

  assert.equal(attempted.length, 3);
  assert.deepEqual(res, { ok: false, status: 404, detail: '404 for gemini-2.5-flash' });
});
