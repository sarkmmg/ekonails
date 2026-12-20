import {
  AssistantAction,
  AssistantContextSnapshot,
  AssistantMessage,
} from '../types';
import {
  buildAssistantSystemPrompt,
  formatGeminiErrorKa,
  parseGeminiAssistantReply,
  resolveGeminiClientApiKey,
  sanitizeAssistantActions,
} from '../utils/assistantContext';
import { isNativePlatformSafe } from '../utils/platform';

export interface AssistantChatResponse {
  reply: string;
  actions: AssistantAction[];
}

const PRIMARY_GEMINI_MODEL = 'gemini-2.5-flash';
const FALLBACK_GEMINI_MODEL = 'gemini-2.5-flash-lite';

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
}): Promise<{ ok: true; data: AssistantChatResponse } | { ok: false; status: number; detail: string }> {
  const { apiKey, model, message, history, context } = params;
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const contents = [
    ...history.slice(-8).map((m) => ({
      role: m.role === 'user' ? 'user' : 'model',
      parts: [{ text: m.text.slice(0, 600) }],
    })),
    {
      role: 'user',
      parts: [{ text: message }],
    },
  ];

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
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
    });
  } catch (err) {
    throw new Error(
      formatGeminiErrorKa(null, err instanceof Error ? err.message : 'ინტერნეტთან კავშირი გაწყდა')
    );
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

export async function sendAssistantMessage(params: {
  message: string;
  history: AssistantMessage[];
  context: AssistantContextSnapshot;
  customGeminiApiKey?: string;
}): Promise<AssistantChatResponse> {
  const { message, history, context, customGeminiApiKey } = params;

  const clientApiKey = resolveGeminiClientApiKey(
    customGeminiApiKey,
    import.meta.env.VITE_GEMINI_API_KEY as string | undefined
  );

  // Path 1: Direct Gemini REST API call (works in both Capacitor Android WebView & Render Web)
  if (clientApiKey) {
    const primaryRes = await callGeminiDirectRest({
      apiKey: clientApiKey,
      model: PRIMARY_GEMINI_MODEL,
      message,
      history,
      context,
    });

    if (primaryRes.ok) {
      return primaryRes.data;
    }

    if (primaryRes.status === 404) {
      const fallbackRes = await callGeminiDirectRest({
        apiKey: clientApiKey,
        model: FALLBACK_GEMINI_MODEL,
        message,
        history,
        context,
      });
      if (fallbackRes.ok) {
        return fallbackRes.data;
      }
      throw new Error(formatGeminiErrorKa(fallbackRes.status, fallbackRes.detail));
    }

    throw new Error(formatGeminiErrorKa(primaryRes.status, primaryRes.detail));
  }

  // On Native Android without VITE_GEMINI_API_KEY / custom key, report missing key explicitly
  if (isNativePlatformSafe()) {
    throw new Error(formatGeminiErrorKa(0));
  }

  // Path 2: Server-side proxy fallback (AI Studio preview / full-stack Node server with GEMINI_API_KEY)
  let response: Response;
  try {
    response = await fetch('/api/assistant/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message,
        history: history.slice(-8).map((m) => ({
          role: m.role,
          text: m.text,
        })),
        context,
      }),
    });
  } catch (err) {
    throw new Error(
      formatGeminiErrorKa(null, err instanceof Error ? err.message : 'სერვერთან კავშირი ვერ დამყარდა')
    );
  }

  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new Error(
      formatGeminiErrorKa(
        response.ok ? 0 : response.status,
        response.ok ? undefined : 'სერვერმა JSON პასუხი არ დააბრუნა'
      )
    );
  }

  const data = (await response.json().catch(() => ({}))) as {
    reply?: string;
    actions?: unknown;
    error?: string;
    status?: number;
  };

  if (!response.ok) {
    if (response.status === 503 && data.error?.includes('GEMINI_API_KEY')) {
      throw new Error(formatGeminiErrorKa(0));
    }
    throw new Error(formatGeminiErrorKa(data.status || response.status, data.error));
  }

  if (typeof data.reply !== 'string' || !data.reply.trim()) {
    throw new Error(formatGeminiErrorKa(502, 'ასისტენტმა ცარიელი პასუხი დააბრუნა'));
  }

  return {
    reply: data.reply.trim(),
    actions: sanitizeAssistantActions(data.actions),
  };
}
