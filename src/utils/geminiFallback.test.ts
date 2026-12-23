import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_GEMINI_FALLBACK_DELAY_MS,
  GEMINI_FALLBACK_MODELS,
  GEMINI_MODEL_AUTO,
  GEORGIAN_TRANSLIT_SYSTEM_RULE,
  appendPartsToLastUserContent,
  clearDiscoveredGeminiModelCache,
  isGeminiModelUnavailable,
  pickBestDiscoveredGeminiModel,
  resolveGeminiModelChain,
  runWithGeminiModelFallback,
  sanitizeGeminiContents,
  sanitizeGeminiModelSelection,
  shouldFallbackGeminiAttempt,
} from './geminiFallback';

test('uses gemini-3.8-flash -> gemini-3.5-flash-lite fallback chain and 1000ms default pause', () => {
  assert.deepEqual([...GEMINI_FALLBACK_MODELS], [
    'gemini-3.8-flash',
    'gemini-3.5-flash-lite',
  ]);
  assert.equal(DEFAULT_GEMINI_FALLBACK_DELAY_MS, 1000);
  assert.ok(GEORGIAN_TRANSLIT_SYSTEM_RULE.includes('gamarjoba'));
  assert.ok(GEORGIAN_TRANSLIT_SYSTEM_RULE.includes('ქართული ანბანით'));
});

test('resolveGeminiModelChain prioritizes selected/custom model, deduplicates, and blocks retired legacy models', () => {
  assert.deepEqual(resolveGeminiModelChain(GEMINI_MODEL_AUTO), [
    'gemini-3.8-flash',
    'gemini-3.5-flash-lite',
  ]);
  assert.deepEqual(resolveGeminiModelChain(''), [
    'gemini-3.8-flash',
    'gemini-3.5-flash-lite',
  ]);
  assert.deepEqual(resolveGeminiModelChain('gemini-3.5-flash-lite'), [
    'gemini-3.5-flash-lite',
    'gemini-3.8-flash',
  ]);
  assert.deepEqual(resolveGeminiModelChain('gemini-4-flash'), [
    'gemini-4-flash',
    'gemini-3.8-flash',
    'gemini-3.5-flash-lite',
  ]);

  const retiredV20 = `${'gemini-'}${'2'}.${'0'}-flash`;
  const retiredV25 = `${'gemini-'}${'2'}.${'5'}-flash`;
  const retiredV25Lite = `${'gemini-'}${'2'}.${'5'}-flash-lite`;
  assert.equal(sanitizeGeminiModelSelection(retiredV20), GEMINI_MODEL_AUTO);
  assert.equal(sanitizeGeminiModelSelection(retiredV25), GEMINI_MODEL_AUTO);
  assert.equal(sanitizeGeminiModelSelection(retiredV25Lite), GEMINI_MODEL_AUTO);
  assert.deepEqual(resolveGeminiModelChain(retiredV25), [
    'gemini-3.8-flash',
    'gemini-3.5-flash-lite',
  ]);
  assert.equal(sanitizeGeminiModelSelection('bad model with spaces!'), GEMINI_MODEL_AUTO);
});

test('shouldFallbackGeminiAttempt returns true for 503, 429, 402, 404, no-longer-available, 5xx, and network errors, false for 400/401/403', () => {
  assert.equal(shouldFallbackGeminiAttempt(503), true);
  assert.equal(shouldFallbackGeminiAttempt(429), true);
  assert.equal(shouldFallbackGeminiAttempt(402), true);
  assert.equal(shouldFallbackGeminiAttempt(404), true);
  assert.equal(shouldFallbackGeminiAttempt(400, 'This model is no longer available'), true);
  assert.equal(isGeminiModelUnavailable(404), true);
  assert.equal(isGeminiModelUnavailable(400, 'Model is no longer available'), true);
  assert.equal(shouldFallbackGeminiAttempt(500), true);
  assert.equal(shouldFallbackGeminiAttempt(null), true);
  assert.equal(shouldFallbackGeminiAttempt(400), false);
  assert.equal(shouldFallbackGeminiAttempt(401), false);
  assert.equal(shouldFallbackGeminiAttempt(403), false);
});

test('falls back silently on HTTP 503 -> succeeds on 2nd model', async () => {
  const attempted: string[] = [];
  const res = await runWithGeminiModelFallback(
    async (model) => {
      attempted.push(model);
      if (model === 'gemini-3.8-flash') {
        return { ok: false, status: 503, detail: 'Model overloaded' };
      }
      return { ok: true, data: `ok:${model}` };
    },
    GEMINI_FALLBACK_MODELS,
    { retryDelayMs: 0 }
  );

  assert.deepEqual(attempted, [
    'gemini-3.8-flash',
    'gemini-3.5-flash-lite',
  ]);
  assert.deepEqual(res, {
    ok: true,
    data: 'ok:gemini-3.5-flash-lite',
    model: 'gemini-3.5-flash-lite',
  });
});

test('auto-discovers active model once when all listed models return HTTP 404 or no longer available', async () => {
  clearDiscoveredGeminiModelCache();
  const attempted: string[] = [];
  let discoveryCalls = 0;

  const res = await runWithGeminiModelFallback(
    async (model) => {
      attempted.push(model);
      if (model === 'gemini-3.8-flash') {
        return { ok: false, status: 404, detail: 'Model not found' };
      }
      if (model === 'gemini-3.5-flash-lite') {
        return { ok: false, status: 404, detail: 'This model is no longer available' };
      }
      return { ok: true, data: `ok:${model}` };
    },
    GEMINI_FALLBACK_MODELS,
    {
      retryDelayMs: 0,
      discoverModel: async (exclude) => {
        discoveryCalls += 1;
        assert.ok(exclude.has('gemini-3.8-flash'));
        assert.ok(exclude.has('gemini-3.5-flash-lite'));
        return 'gemini-3-flash-preview';
      },
    }
  );

  assert.equal(discoveryCalls, 1);
  assert.deepEqual(attempted, [
    'gemini-3.8-flash',
    'gemini-3.5-flash-lite',
    'gemini-3-flash-preview',
  ]);
  assert.deepEqual(res, {
    ok: true,
    data: 'ok:gemini-3-flash-preview',
    model: 'gemini-3-flash-preview',
  });
});

test('pickBestDiscoveredGeminiModel prefers flash generateContent models and skips embeddings', () => {
  const best = pickBestDiscoveredGeminiModel([
    { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
    { name: 'models/gemini-3-pro', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-3-flash-preview', supportedGenerationMethods: ['generateContent'] },
  ]);
  assert.equal(best, 'gemini-3-flash-preview');
});

test('stops immediately on auth errors (401/403) without pointless retries', async () => {
  const attempted: string[] = [];
  const res = await runWithGeminiModelFallback(
    async (model) => {
      attempted.push(model);
      return { ok: false, status: 401, detail: 'API_KEY_INVALID' };
    },
    GEMINI_FALLBACK_MODELS,
    { retryDelayMs: 0 }
  );

  assert.deepEqual(attempted, ['gemini-3.8-flash']);
  assert.deepEqual(res, {
    ok: false,
    status: 401,
    detail: 'API_KEY_INVALID',
    model: 'gemini-3.8-flash',
    code: 'HTTP 401',
  });
});

test('returns last failure only after all listed models fail on 503', async () => {
  const attempted: string[] = [];
  const res = await runWithGeminiModelFallback(
    async (model) => {
      attempted.push(model);
      return { ok: false, status: 503, detail: `503 for ${model}` };
    },
    GEMINI_FALLBACK_MODELS,
    { retryDelayMs: 0 }
  );

  assert.equal(attempted.length, 2);
  assert.deepEqual(res, {
    ok: false,
    status: 503,
    detail: '503 for gemini-3.5-flash-lite',
    model: 'gemini-3.5-flash-lite',
    code: 'HTTP 503',
  });
});

test('sanitizeGeminiContents strips welcome/error bubbles, maps roles to user/model, drops leading model, and merges consecutive turns', () => {
  const contents = sanitizeGeminiContents(
    [
      { id: 'welcome-0', role: 'assistant', text: 'გამარჯობა! რით დაგეხმაროთ?' },
      { id: 'a-0', role: 'assistant', text: 'წინა მისალმება' },
      { id: 'u-1', role: 'user', text: '   ' },
      { id: 'u-2', role: 'user', text: 'gamarjoba' },
      { id: 'u-3', role: 'user', text: 'gel laqi minda' },
      { id: 'err-1', role: 'assistant', text: 'შეცდომა', isError: true },
      { id: 'a-1', role: 'assistant', text: 'გამარჯობა! სიამოვნებით დაგეხმარებით.' },
      { id: 'a-2', role: 'model', text: 'რა დღეს გირჩევნიათ?' },
    ],
    'xval 4 stze'
  );

  assert.equal(contents.length, 3);
  assert.equal(contents[0].role, 'user');
  assert.deepEqual(contents[0].parts, [{ text: 'gamarjoba\ngel laqi minda' }]);
  assert.equal(contents[1].role, 'model');
  assert.deepEqual(contents[1].parts, [
    { text: 'გამარჯობა! სიამოვნებით დაგეხმარებით.\nრა დღეს გირჩევნიათ?' },
  ]);
  assert.equal(contents[2].role, 'user');
  assert.deepEqual(contents[2].parts, [{ text: 'xval 4 stze' }]);
});

test('sanitizeGeminiContents keeps at most 10 messages and ensures contents[0] is user after slicing', () => {
  const history = [];
  for (let i = 1; i <= 8; i++) {
    history.push({ id: `u-${i}`, role: 'user', text: `user ${i}` });
    history.push({ id: `a-${i}`, role: 'assistant', text: `model ${i}` });
  }
  const contents = sanitizeGeminiContents(history, 'latest user');
  assert.ok(contents.length <= 10);
  assert.equal(contents[0].role, 'user');
  assert.equal(contents[contents.length - 1].role, 'user');
  assert.deepEqual(contents[contents.length - 1].parts, [{ text: 'latest user' }]);
  for (let i = 1; i < contents.length; i++) {
    assert.notEqual(contents[i].role, contents[i - 1].role);
  }
});

test('appendPartsToLastUserContent appends multimodal parts to existing last user message', () => {
  const base = sanitizeGeminiContents([], 'შემიქმენი პოსტი');
  const withImg = appendPartsToLastUserContent(base, [
    { inlineData: { mimeType: 'image/jpeg', data: 'abc123' } },
  ]);
  assert.equal(withImg.length, 1);
  assert.equal(withImg[0].role, 'user');
  assert.equal(withImg[0].parts.length, 2);
});
