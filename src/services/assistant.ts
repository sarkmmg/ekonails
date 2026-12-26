import {
  AiCmsDraft,
  AssistantAction,
  AssistantContextSnapshot,
  AssistantMessage,
  ChatAttachment,
} from '../types';
import {
  buildAssistantSystemPrompt,
  formatGeminiErrorKa,
  parseGeminiAssistantReply,
  resolveActiveGeminiApiKeys,
} from '../utils/assistantContext';
import { extractDataUrlParts } from '../utils/chatAttachments';
import {
  DEFAULT_GEMINI_FALLBACK_DELAY_MS,
  GEMINI_PROXY_TIMEOUT_MS,
  GEMINI_REQUEST_TIMEOUT_MS,
  GeminiContentPart,
  appendPartsToLastUserContent,
  fetchWithTimeout,
  isTimeoutError,
  loadStoredGeminiModel,
  resolveGeminiModelChain,
  runWithGeminiModelFallback,
  sanitizeGeminiContents,
} from '../utils/geminiFallback';
import { isNativePlatformSafe } from '../utils/platform';

export interface AssistantChatResponse {
  reply: string;
  action: AssistantAction | null;
  actions: AssistantAction[];
  cmsDraft?: AiCmsDraft | null;
}

interface GeminiRestResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
    finishReason?: string;
  }>;
  error?: {
    code?: number;
    message?: string;
    status?: string;
  };
}

async function callGeminiDirectRest(params: {
  apiKey: string;
  model: string;
  message: string;
  history: AssistantMessage[];
  context: AssistantContextSnapshot;
  attachments?: ChatAttachment[];
}): Promise<
  | { ok: true; data: AssistantChatResponse }
  | { ok: false; status: number | null; detail: string; code?: string }
> {
  const { apiKey, model, message, history, context, attachments = [] } = params;
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent`;

  const attachmentParts: GeminiContentPart[] = [];

  for (const att of attachments.slice(0, 4)) {
    if (att.kind === 'image' && att.dataUrl) {
      const parsed = extractDataUrlParts(att.dataUrl);
      if (parsed) {
        attachmentParts.push({
          inlineData: {
            mimeType: parsed.mimeType,
            data: parsed.base64Data,
          },
        });
      }
    } else if (att.textContent) {
      attachmentParts.push({
        text: `\n[მიმაგრებული ფაილი: ${att.name}]\n${att.textContent.slice(0, 6000)}`,
      });
    } else {
      attachmentParts.push({
        text: `\n[მიმაგრებული ფაილი: ${att.name} (${att.mimeType})]`,
      });
    }
  }

  const baseContents = sanitizeGeminiContents(history, message, {
    maxMessages: 10,
    maxCharsPerMessage: 800,
  });
  const contents = appendPartsToLastUserContent(baseContents, attachmentParts);

  let response: Response;
  try {
    response = await fetchWithTimeout(
      endpoint,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: buildAssistantSystemPrompt(context) }],
          },
          contents,
          generationConfig: {
            temperature: 0.3,
            responseMimeType: 'application/json',
          },
        }),
      },
      GEMINI_REQUEST_TIMEOUT_MS
    );
  } catch (err) {
    const timedOut = isTimeoutError(err);
    return {
      ok: false,
      status: timedOut ? 408 : null,
      code: timedOut ? 'TIMEOUT' : 'NETWORK',
      detail: err instanceof Error ? err.message : 'ინტერნეტთან კავშირი გაწყდა',
    };
  }

  const rawBody = (await response.json().catch(() => null)) as GeminiRestResponse | null;
  if (!response.ok) {
    const detail =
      rawBody?.error?.message ||
      rawBody?.error?.status ||
      response.statusText ||
      'უცნობი პასუხი';
    return { ok: false, status: response.status, detail };
  }

  const parts = rawBody?.candidates?.[0]?.content?.parts || [];
  const combinedText = parts
    .map((p) => (typeof p?.text === 'string' ? p.text : ''))
    .join('')
    .trim();

  const parsed = parseGeminiAssistantReply(combinedText);
  if (!parsed) {
    const finishReason = rawBody?.candidates?.[0]?.finishReason;
    return {
      ok: false,
      status: response.status,
      detail: finishReason
        ? `ცარიელი პასუხი (${finishReason})`
        : 'მოდელმა ცარიელი პასუხი დააბრუნა',
    };
  }

  return { ok: true, data: parsed };
}

const DEFAULT_ASSISTANT_SERVER_ORIGIN = 'https://ekonails.onrender.com';

function getAssistantProxyUrls(): string[] {
  const path = '/api/assistant/chat';
  const envBase = (
    (import.meta.env.VITE_API_BASE_URL as string | undefined) ||
    ''
  )
    .trim()
    .replace(/\/+$/, '');
  const remoteBase = envBase || DEFAULT_ASSISTANT_SERVER_ORIGIN;

  if (isNativePlatformSafe()) {
    return [`${remoteBase}${path}`];
  }

  const urls: string[] = [path];
  if (typeof window !== 'undefined') {
    const origin = window.location.origin.replace(/\/+$/, '');
    if (remoteBase && remoteBase !== origin) {
      urls.push(`${remoteBase}${path}`);
    }
  } else if (remoteBase) {
    urls.push(`${remoteBase}${path}`);
  }
  return urls;
}

async function tryServerAssistantRoute(params: {
  message: string;
  history: AssistantMessage[];
  context: AssistantContextSnapshot;
  preferredModel?: string;
}): Promise<
  | { ok: true; data: AssistantChatResponse }
  | { ok: false; status: number | null; detail: string }
> {
  const urls = getAssistantProxyUrls();
  let idToken: string | null = null;
  try {
    const { getCurrentFirebaseIdToken } = await import('./firebase');
    idToken = await getCurrentFirebaseIdToken();
  } catch {
    idToken = null;
  }

  let lastFailure: { status: number | null; detail: string } = {
    status: null,
    detail: 'AI სერვერთან დაკავშირება ვერ მოხერხდა',
  };

  for (const url of urls) {
    try {
      const res = await fetchWithTimeout(
        url,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
          },
          body: JSON.stringify({
            message: params.message,
            history: params.history,
            context: params.context,
            preferredModel: params.preferredModel,
          }),
        },
        GEMINI_PROXY_TIMEOUT_MS
      );
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (!contentType.includes('application/json')) {
        lastFailure = { status: res.status, detail: `HTTP ${res.status}` };
        continue;
      }
      const json = (await res.json().catch(() => null)) as {
        reply?: unknown;
        actions?: unknown;
        error?: unknown;
      } | null;
      if (!res.ok) {
        lastFailure = {
          status: res.status,
          detail: typeof json?.error === 'string' && json.error.trim() ? json.error.trim() : `HTTP ${res.status}`,
        };
        if (res.status === 401 || res.status === 403 || res.status === 429) {
          return { ok: false, ...lastFailure };
        }
        continue;
      }
      if (!json || typeof json.reply !== 'string' || !json.reply.trim()) {
        lastFailure = { status: 502, detail: 'სერვერმა ცარიელი პასუხი დააბრუნა' };
        continue;
      }
      const parsed = parseGeminiAssistantReply(
        JSON.stringify({ reply: json.reply, actions: Array.isArray(json.actions) ? json.actions : [] })
      );
      return {
        ok: true,
        data: parsed || { reply: json.reply.trim(), action: null, actions: [] },
      };
    } catch (err) {
      const timedOut = isTimeoutError(err);
      lastFailure = {
        status: timedOut ? 408 : null,
        detail: err instanceof Error ? err.message : 'ქსელური შეცდომა',
      };
    }
  }

  return { ok: false, ...lastFailure };
}

/**
 * Calls server-side `/api/assistant/chat` (including from Android APK via
 * `https://ekonails.onrender.com/api/assistant/chat` with Firebase Admin ID Token),
 * falling back to optional `customGeminiApiKey` direct Gemini REST when needed
 * (e.g. image attachments or if server proxy is unavailable).
 */
export async function sendAssistantMessage(params: {
  message: string;
  history: AssistantMessage[];
  context: AssistantContextSnapshot;
  customGeminiApiKey?: string;
  preferredModel?: string;
  attachments?: ChatAttachment[];
}): Promise<AssistantChatResponse> {
  const { message, history, context, customGeminiApiKey, preferredModel, attachments } = params;

  const activeModel = preferredModel ?? loadStoredGeminiModel();
  const hasImageAttachments = Boolean(
    attachments?.some((a) => a.kind === 'image' && Boolean(a.dataUrl))
  );

  let lastFailure: { status: number | null; detail: string } | null = null;

  // 1. Primary path (Web & Android APK): authenticated server proxy (keeps GEMINI_API_KEY strictly server-side)
  if (!hasImageAttachments) {
    const serverRes = await tryServerAssistantRoute({
      message,
      history,
      context,
      preferredModel: activeModel,
    });
    if (serverRes.ok) {
      return serverRes.data;
    }
    lastFailure = { status: serverRes.status, detail: serverRes.detail };
  }

  // 2. Optional fallback: customGeminiApiKey from Admin Settings (or direct REST for image attachments)
  const candidateKeys = resolveActiveGeminiApiKeys(
    import.meta.env.VITE_GEMINI_API_KEY as string | undefined,
    customGeminiApiKey
  );
  const modelChain = resolveGeminiModelChain(activeModel);

  for (let i = 0; i < candidateKeys.length; i++) {
    const apiKey = candidateKeys[i];
    const result = await runWithGeminiModelFallback(
      (model) =>
        callGeminiDirectRest({
          apiKey,
          model,
          message,
          history,
          context,
          attachments,
        }),
      modelChain,
      {
        retryDelayMs: DEFAULT_GEMINI_FALLBACK_DELAY_MS,
        logPrefix: 'AdminAiDirect',
        apiKey,
      }
    );

    if (result.ok) {
      return result.data;
    }

    lastFailure = { status: result.status, detail: result.detail };
    const isKeyLevelError =
      result.status === 401 ||
      result.status === 402 ||
      result.status === 403 ||
      result.status === 429;
    if (!isKeyLevelError) {
      break;
    }
  }

  if (!lastFailure) {
    throw new Error(formatGeminiErrorKa(0));
  }

  throw new Error(formatGeminiErrorKa(lastFailure.status, lastFailure.detail));
}
