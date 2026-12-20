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
import {
  GEMINI_MODEL_FALLBACK_CHAIN,
  runWithGeminiModelFallback,
} from '../utils/geminiFallback';

export interface AssistantChatResponse {
  reply: string;
  action: AssistantAction | null;
  actions: AssistantAction[];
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
}): Promise<
  | { ok: true; data: AssistantChatResponse }
  | { ok: false; status: number | null; detail: string }
> {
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
    return {
      ok: false,
      status: null,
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

  const result = await runWithGeminiModelFallback(
    (model) =>
      callGeminiDirectRest({
        apiKey: clientApiKey,
        model,
        message,
        history,
        context,
      }),
    GEMINI_MODEL_FALLBACK_CHAIN
  );

  if (result.ok) {
    return result.data;
  }

  throw new Error(formatGeminiErrorKa(result.status, result.detail));
}
