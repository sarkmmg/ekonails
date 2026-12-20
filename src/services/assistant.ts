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
} from '../utils/assistantContext';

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

/**
 * Calls Google Gemini REST API directly from the frontend (works identically on Static Web & Android APK).
 */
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

  if (!clientApiKey) {
    throw new Error(formatGeminiErrorKa(0));
  }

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
