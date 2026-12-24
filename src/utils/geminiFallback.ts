export const GEMINI_FALLBACK_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-helium',
] as const;

export const GEMINI_MODEL_AUTO = 'auto' as const;

export const GEMINI_MODEL_PRESETS = [
  GEMINI_MODEL_AUTO,
  ...GEMINI_FALLBACK_MODELS,
] as const;

export const GEMINI_MODEL_STORAGE_KEY = 'ekonails_gemini_model_v1';

export const DEFAULT_GEMINI_FALLBACK_DELAY_MS = 1000;

export const GEMINI_REQUEST_TIMEOUT_MS = 25_000;
export const GEMINI_PROXY_TIMEOUT_MS = 45_000;

export async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs = GEMINI_REQUEST_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const externalSignal = init.signal;
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  let timedOut = false;
  const timerId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, Math.max(1000, timeoutMs));

  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } catch (err) {
    if (timedOut) {
      const timeoutErr = new Error(`მოთხოვნის დრო ამოიწურა (${Math.round(timeoutMs / 1000)} წმ)`);
      timeoutErr.name = 'TimeoutError';
      throw timeoutErr;
    }
    throw err;
  } finally {
    clearTimeout(timerId);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export function isTimeoutError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; message?: string };
  return (
    e.name === 'TimeoutError' ||
    e.name === 'AbortError' ||
    /timeout|aborted|დრო ამოიწურა/i.test(String(e.message || ''))
  );
}

const VALID_GEMINI_MODEL_ID_RE = /^[a-zA-Z0-9._-]{1,80}$/;
const RETIRED_GEMINI_VERSION_RE = /^gemini-(?:1(?:\.\d+)?|2(?:\.\d+)?)(?:-|$)/i;

export function isDeprecatedGeminiModelId(model: string): boolean {
  const normalized = model.trim().replace(/^models\//i, '').toLowerCase();
  if (!normalized) return false;
  return RETIRED_GEMINI_VERSION_RE.test(normalized) || normalized === 'gemini-pro';
}

/**
 * Sanitizes a remote/local Gemini model selection.
 * Empty values, `'auto'`, invalid characters, or retired legacy model IDs resolve to `'auto'`.
 */
export function sanitizeGeminiModelSelection(raw: unknown): string {
  if (typeof raw !== 'string') return GEMINI_MODEL_AUTO;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase() === GEMINI_MODEL_AUTO) {
    return GEMINI_MODEL_AUTO;
  }
  if (!VALID_GEMINI_MODEL_ID_RE.test(trimmed)) {
    return GEMINI_MODEL_AUTO;
  }
  if (isDeprecatedGeminiModelId(trimmed)) {
    return GEMINI_MODEL_AUTO;
  }
  return trimmed;
}

/**
 * Resolves the active ordered fallback chain for a given preferred Gemini model.
 * - `'auto'` / empty -> `GEMINI_FALLBACK_MODELS` (`['gemini-3.5-flash-lite', 'gemini-helium']`)
 * - Specific or custom model -> tried first, followed by remaining models from `GEMINI_FALLBACK_MODELS`.
 */
export function resolveGeminiModelChain(preferredModel?: string | null): string[] {
  const clean = sanitizeGeminiModelSelection(preferredModel);
  if (clean === GEMINI_MODEL_AUTO) {
    return [...GEMINI_FALLBACK_MODELS];
  }
  return [clean, ...GEMINI_FALLBACK_MODELS.filter((m) => m !== clean)];
}

export function loadStoredGeminiModel(): string {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return GEMINI_MODEL_AUTO;
    }
    const raw = window.localStorage.getItem(GEMINI_MODEL_STORAGE_KEY);
    return sanitizeGeminiModelSelection(raw);
  } catch {
    return GEMINI_MODEL_AUTO;
  }
}

export function saveStoredGeminiModel(model: unknown): string {
  const clean = sanitizeGeminiModelSelection(model);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(GEMINI_MODEL_STORAGE_KEY, clean);
    }
  } catch {
    // Ignore storage errors (private browsing / restricted storage)
  }
  return clean;
}

export const GEORGIAN_TRANSLIT_SYSTEM_RULE = [
  'ქართული ტრანსლიტერაციის (ინგლისური/ლათინური ასოებით დაწერილი ქართულის) წესი:',
  'მომხმარებლებმა შეიძლება მოგწერონ ქართული სიტყვები ლათინური კლავიატურით (მაგ.: "gamarjoba", "xval chawera minda", "saburtaloze gel laqi", "pedikuri ramdenia", "chemi nomeria 599...", "dges 4 stze", "manikuri gamodzaxebit", სადაც w=წ, ch=ჭ/ჩ, sh=შ, gh=ღ, kh/x=ხ, ts/c=ც/წ, dz=ძ, t=თ/ტ, k=ქ/კ, p=ფ/პ, j=ჯ, zh=ჟ).',
  'ყოველთვის ზუსტად და თავისუფლად გაიგე ლათინური ასოებით დაწერილი ქართული შეტყობინებები — არასოდეს დაიბნე და არასოდეს სთხოვო მომხმარებელს კლავიატურის ან შრიფტის შეცვლა!',
  'ლათინური ქართულით (translit) მოწერილ შეტყობინებებზე ყოველთვის უპასუხე ბუნებრივი, გამართული ქართული ანბანით (ქართულად).',
  'თუ მომხმარებელი ნამდვილად წერს ინგლისურ ან რუსულ ენაზე (და არა ქართულ ტრანსლიტზე), ზრდილობიანად უპასუხე იმავე ენაზე.',
].join('\n');

const RETRYABLE_HTTP_STATUSES = new Set([402, 404, 408, 429, 500, 502, 503, 504]);

export type GeminiModelAttemptResult<T> =
  | { ok: true; data: T; model?: string }
  | { ok: false; status: number | null; detail: string; model?: string; code?: string };

export interface RawGeminiHistoryMessage {
  id?: string;
  role?: string;
  text?: string;
  isWelcome?: boolean;
  isError?: boolean;
}

export type GeminiContentPart =
  | { text: string }
  | { inlineData: { mimeType: string; data: string } };

export interface SanitizedGeminiContent {
  role: 'user' | 'model';
  parts: GeminiContentPart[];
}

export function isGeminiModelUnavailable(status: number | null, detail?: string): boolean {
  if (status === 404) return true;
  const text = String(detail || '');
  return /no longer available|not found|is not supported for generatecontent/i.test(text);
}

export function isGeminiBillingDepleted(status: number | null, detail?: string): boolean {
  if (status !== 402) return false;
  const text = String(detail || '');
  return /prepayment|credits|billing/i.test(text);
}

export function shouldFallbackGeminiAttempt(status: number | null, detail?: string): boolean {
  if (isGeminiBillingDepleted(status, detail)) return false;
  if (isGeminiModelUnavailable(status, detail)) return true;
  if (status === null || status === 0) return true; // transient network error
  if (status >= 500 && status <= 599) return true;
  return RETRYABLE_HTTP_STATUSES.has(status);
}

export interface RawGeminiModelInfo {
  name?: string;
  supportedGenerationMethods?: string[];
}

const NON_CHAT_GEMINI_MODEL_RE =
  /embedding|imagen|veo|lyria|aqa|tts|-audio(?:-|$)|-image(?:-|$)|robotics|computer-use|learnlm/i;

const discoveredGeminiModelCache = new Map<string, string>();

export function clearDiscoveredGeminiModelCache(): void {
  discoveredGeminiModelCache.clear();
}

export function getCachedDiscoveredGeminiModel(apiKey?: string | null): string | null {
  const cleanKey = typeof apiKey === 'string' ? apiKey.trim() : '';
  if (!cleanKey) return null;
  return discoveredGeminiModelCache.get(cleanKey) || null;
}

export function pickBestDiscoveredGeminiModel(
  rawModels: ReadonlyArray<RawGeminiModelInfo> | null | undefined,
  excludeModels?: ReadonlySet<string>
): string | null {
  if (!Array.isArray(rawModels) || rawModels.length === 0) return null;

  const candidates: string[] = [];
  const seen = new Set<string>();

  for (const item of rawModels) {
    if (!item || typeof item !== 'object') continue;
    const methods = Array.isArray(item.supportedGenerationMethods)
      ? item.supportedGenerationMethods
      : [];
    if (!methods.includes('generateContent')) continue;

    const id = String(item.name || '')
      .trim()
      .replace(/^models\//i, '');
    if (!id || !VALID_GEMINI_MODEL_ID_RE.test(id)) continue;
    if (seen.has(id) || excludeModels?.has(id)) continue;
    if (NON_CHAT_GEMINI_MODEL_RE.test(id)) continue;

    seen.add(id);
    candidates.push(id);
  }

  if (candidates.length === 0) return null;

  const scoreModel = (id: string): number => {
    const lower = id.toLowerCase();
    const isGemini = lower.startsWith('gemini');
    const isFlash = lower.includes('flash');
    const isDeprecated = isDeprecatedGeminiModelId(id);
    const isExp = lower.includes('-exp');
    let score = 0;
    if (isGemini) score += 100;
    if (isFlash) score += 50;
    if (!isDeprecated) score += 25;
    if (!isExp) score += 10;
    return score;
  };

  let best = candidates[0];
  let bestScore = scoreModel(best);
  for (let i = 1; i < candidates.length; i++) {
    const s = scoreModel(candidates[i]);
    if (s > bestScore) {
      best = candidates[i];
      bestScore = s;
    }
  }
  return best;
}

/**
 * Calls `GET https://generativelanguage.googleapis.com/v1beta/models?key=<API_KEY>` (15s timeout),
 * finds the first active model supporting `generateContent` (preferring `flash` models),
 * and caches it in memory for the rest of the session.
 */
export async function discoverActiveGeminiModel(
  apiKey: string,
  options?: {
    excludeModels?: ReadonlySet<string>;
    timeoutMs?: number;
    logPrefix?: string;
    bypassCache?: boolean;
  }
): Promise<string | null> {
  const trimmedKey = (apiKey || '').trim();
  if (!trimmedKey) return null;

  const excludeModels = options?.excludeModels;
  if (!options?.bypassCache) {
    const cached = discoveredGeminiModelCache.get(trimmedKey);
    if (cached && !excludeModels?.has(cached)) {
      return cached;
    }
  }

  const timeoutMs = options?.timeoutMs ?? GEMINI_REQUEST_TIMEOUT_MS;
  const logPrefix = options?.logPrefix || 'GeminiDiscovery';
  const url = 'https://generativelanguage.googleapis.com/v1beta/models';

  try {
    const response = await fetchWithTimeout(
      url,
      {
        method: 'GET',
        headers: {
          'x-goog-api-key': trimmedKey,
        },
      },
      timeoutMs
    );
    if (!response.ok) {
      console.error(`[${logPrefix}] Model discovery failed with HTTP ${response.status}`);
      return null;
    }
    const payload = (await response.json().catch(() => null)) as {
      models?: RawGeminiModelInfo[];
    } | null;
    const discovered = pickBestDiscoveredGeminiModel(payload?.models, excludeModels);
    if (discovered) {
      discoveredGeminiModelCache.set(trimmedKey, discovered);
      console.info(`[${logPrefix}] Auto-discovered active Gemini model: ${discovered}`);
    }
    return discovered;
  } catch (err) {
    console.error(
      `[${logPrefix}] Model discovery request failed:`,
      err instanceof Error ? err.message : String(err)
    );
    return null;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isStaticWelcomeOrErrorMessage(
  msg: RawGeminiHistoryMessage,
  welcomeTextNormalized?: string
): boolean {
  if (msg.isWelcome || msg.isError) return true;
  const idLower = typeof msg.id === 'string' ? msg.id.trim().toLowerCase() : '';
  if (
    idLower.startsWith('welcome') ||
    idLower.startsWith('greeting') ||
    idLower.startsWith('err') ||
    idLower.startsWith('error')
  ) {
    return true;
  }
  const text = typeof msg.text === 'string' ? msg.text.trim() : '';
  if (!text) return true;
  if (welcomeTextNormalized && msg.role !== 'user') {
    const normMsg = text.replace(/EkoNails|EkoNail/gi, 'ეკოNail');
    const normWelcome = welcomeTextNormalized.replace(/EkoNails|EkoNail/gi, 'ეკოNail');
    if (text === welcomeTextNormalized || normMsg === normWelcome) {
      return true;
    }
  }
  return false;
}

/**
 * Strictly sanitizes chat history + current user message for Gemini `contents`:
 * 1. Excludes static welcome/greeting bubbles and error bubbles;
 * 2. Maps roles strictly to `'user'` or `'model'` (never `'assistant'`);
 * 3. Skips empty/whitespace-only text parts;
 * 4. Merges consecutive same-role messages with `\n`;
 * 5. Drops any leading `'model'` message so `contents[0]` is ALWAYS `'user'`;
 * 6. Keeps only the last `maxMessages` (default 10) messages, ensuring `contents[0]` remains `'user'`.
 */
export function sanitizeGeminiContents(
  history: ReadonlyArray<RawGeminiHistoryMessage> | null | undefined,
  currentUserMessage?: string,
  options?: {
    maxMessages?: number;
    maxCharsPerMessage?: number;
    welcomeText?: string;
  }
): SanitizedGeminiContent[] {
  const maxMessages = Math.max(1, options?.maxMessages ?? 10);
  const maxChars = Math.max(100, options?.maxCharsPerMessage ?? 1200);
  const welcomeTextNormalized = (options?.welcomeText || '').trim();

  const normalized: Array<{ role: 'user' | 'model'; text: string }> = [];

  if (Array.isArray(history)) {
    for (const item of history) {
      if (!item || typeof item !== 'object') continue;
      if (isStaticWelcomeOrErrorMessage(item, welcomeTextNormalized)) continue;

      const rawRole = typeof item.role === 'string' ? item.role.trim().toLowerCase() : '';
      let mappedRole: 'user' | 'model' | null = null;
      if (rawRole === 'user') {
        mappedRole = 'user';
      } else if (rawRole === 'model' || rawRole === 'assistant') {
        mappedRole = 'model';
      }
      if (!mappedRole) continue;

      const cleanText = typeof item.text === 'string' ? item.text.trim().slice(0, maxChars) : '';
      if (!cleanText) continue;

      normalized.push({ role: mappedRole, text: cleanText });
    }
  }

  const trimmedCurrent =
    typeof currentUserMessage === 'string' ? currentUserMessage.trim().slice(0, maxChars) : '';
  if (trimmedCurrent) {
    normalized.push({ role: 'user', text: trimmedCurrent });
  }

  // Merge consecutive same-role messages with `\n`
  const merged: Array<{ role: 'user' | 'model'; text: string }> = [];
  for (const entry of normalized) {
    const prev = merged[merged.length - 1];
    if (prev && prev.role === entry.role) {
      prev.text = `${prev.text}\n${entry.text}`;
    } else {
      merged.push({ ...entry });
    }
  }

  // Keep only the last N messages
  let windowed = merged.slice(-maxMessages);

  // Drop any leading 'model' message so contents[0] is ALWAYS 'user'
  while (windowed.length > 0 && windowed[0].role !== 'user') {
    windowed = windowed.slice(1);
  }

  return windowed.map((entry) => ({
    role: entry.role,
    parts: [{ text: entry.text }],
  }));
}

/**
 * Appends extra multimodal parts (images / attached file text) to the final 'user' turn
 * without creating consecutive 'user' turns.
 */
export function appendPartsToLastUserContent(
  contents: SanitizedGeminiContent[],
  extraParts: GeminiContentPart[]
): SanitizedGeminiContent[] {
  if (!extraParts.length) return contents;
  if (contents.length === 0) {
    return [{ role: 'user', parts: [...extraParts] }];
  }
  const copy = contents.map((item) => ({
    role: item.role,
    parts: [...item.parts],
  }));
  const last = copy[copy.length - 1];
  if (last.role === 'user') {
    last.parts.push(...extraParts);
  } else {
    copy.push({ role: 'user', parts: [...extraParts] });
  }
  return copy;
}

/**
 * Tries Gemini models in priority order and silently falls back to the next model
 * on HTTP 429, 503, 404, 5xx, or network errors.
 * If all listed models fail with HTTP 404 or `'no longer available'`, automatically
 * discovers an active `generateContent` model via `GET /v1beta/models` (cached for the
 * session) and retries the request once.
 */
export async function runWithGeminiModelFallback<T>(
  attempt: (model: string) => Promise<GeminiModelAttemptResult<T>>,
  models: readonly string[] = GEMINI_FALLBACK_MODELS,
  options?: {
    retryDelayMs?: number;
    logPrefix?: string;
    apiKey?: string;
    discoverModel?: (excludeModels: ReadonlySet<string>) => Promise<string | null>;
  }
): Promise<GeminiModelAttemptResult<T>> {
  const retryDelayMs =
    typeof options?.retryDelayMs === 'number'
      ? Math.max(0, options.retryDelayMs)
      : DEFAULT_GEMINI_FALLBACK_DELAY_MS;
  const logPrefix = options?.logPrefix || 'GeminiFallback';

  const activeModels = Array.from(
    new Set(
      models
        .map((m) => (typeof m === 'string' ? m.trim() : ''))
        .filter((m) => Boolean(m) && !isDeprecatedGeminiModelId(m))
    )
  );
  const effectiveModels: readonly string[] =
    activeModels.length > 0 ? activeModels : GEMINI_FALLBACK_MODELS;

  const attemptedModels = new Set<string>();
  let allListedUnavailable = true;

  let lastFailure: { ok: false; status: number | null; detail: string; model?: string; code?: string } = {
    ok: false,
    status: 503,
    code: 'HTTP 503',
    detail: 'ხელმისაწვდომი Gemini მოდელი ვერ მოიძებნა',
  };

  for (let idx = 0; idx < effectiveModels.length; idx++) {
    const model = effectiveModels[idx];
    attemptedModels.add(model);
    let result: GeminiModelAttemptResult<T>;

    try {
      result = await attempt(model);
    } catch (err) {
      const timedOut = isTimeoutError(err);
      result = {
        ok: false,
        status: timedOut ? 408 : null,
        code: timedOut ? 'TIMEOUT' : 'NETWORK',
        model,
        detail: err instanceof Error ? err.message : 'ინტერნეტთან კავშირი გაწყდა',
      };
    }

    if (result.ok) {
      return { ...result, model: result.model || model };
    }

    const normalizedCode =
      result.code ||
      (result.status === 408
        ? 'TIMEOUT'
        : result.status
          ? `HTTP ${result.status}`
          : 'NETWORK');
    const annotatedFailure = {
      ...result,
      model: result.model || model,
      code: normalizedCode,
    };
    lastFailure = annotatedFailure;

    const modelUnavailable = isGeminiModelUnavailable(result.status, result.detail);
    if (!modelUnavailable) {
      allListedUnavailable = false;
    }

    const hasMoreModels = idx < effectiveModels.length - 1;
    const canFallback = shouldFallbackGeminiAttempt(result.status, result.detail);

    // Handled 402/429 upstream quota/billing limits are returned cleanly to callers
    // without emitting error-pattern log lines on every request.
    if (result.status !== 402 && result.status !== 429) {
      console.error(
        `[${logPrefix}] model=${model} failed (${normalizedCode}): ${result.detail}` +
          (canFallback && hasMoreModels ? ` -> trying next model` : '')
      );
    }

    if (!canFallback) {
      return annotatedFailure;
    }

    // Skip artificial sleep when a model returned 402 / 404 / no longer available for snappy fallback
    if (hasMoreModels && retryDelayMs > 0 && !modelUnavailable && result.status !== 402) {
      await sleep(retryDelayMs);
    }
  }

  // Live auto-discovery: if all listed models returned HTTP 404 or 'no longer available',
  // discover the first active generateContent model (preferring flash) and retry once.
  const canAutoDiscover =
    allListedUnavailable && Boolean(options?.discoverModel || (options?.apiKey || '').trim());

  if (canAutoDiscover) {
    const discoveredModel = options?.discoverModel
      ? await options.discoverModel(attemptedModels)
      : await discoverActiveGeminiModel(options!.apiKey!, {
          excludeModels: attemptedModels,
          logPrefix: `${logPrefix}:Discovery`,
        });

    if (discoveredModel && !attemptedModels.has(discoveredModel)) {
      attemptedModels.add(discoveredModel);
      let retryResult: GeminiModelAttemptResult<T>;
      try {
        retryResult = await attempt(discoveredModel);
      } catch (err) {
        const timedOut = isTimeoutError(err);
        retryResult = {
          ok: false,
          status: timedOut ? 408 : null,
          code: timedOut ? 'TIMEOUT' : 'NETWORK',
          model: discoveredModel,
          detail: err instanceof Error ? err.message : 'ინტერნეტთან კავშირი გაწყდა',
        };
      }

      if (retryResult.ok) {
        return { ...retryResult, model: retryResult.model || discoveredModel };
      }

      const trimmedKey = (options?.apiKey || '').trim();
      if (
        trimmedKey &&
        isGeminiModelUnavailable(retryResult.status, retryResult.detail) &&
        discoveredGeminiModelCache.get(trimmedKey) === discoveredModel
      ) {
        discoveredGeminiModelCache.delete(trimmedKey);
      }

      const normalizedCode =
        retryResult.code ||
        (retryResult.status === 408
          ? 'TIMEOUT'
          : retryResult.status
            ? `HTTP ${retryResult.status}`
            : 'NETWORK');

      if (retryResult.status !== 402 && retryResult.status !== 429) {
        console.error(
          `[${logPrefix}] discovered model=${discoveredModel} failed (${normalizedCode}): ${retryResult.detail}`
        );
      }

      return {
        ...retryResult,
        model: retryResult.model || discoveredModel,
        code: normalizedCode,
      };
    }
  }

  return lastFailure;
}
