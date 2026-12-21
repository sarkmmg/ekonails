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
  resolveGeminiClientApiKey,
} from '../utils/assistantContext';
import { extractDataUrlParts } from '../utils/chatAttachments';
import {
  GEMINI_MODEL_FALLBACK_CHAIN,
  runWithGeminiModelFallback,
} from '../utils/geminiFallback';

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

type GeminiContentPart =
  | { text: string }
  | { inlineData: { mimeType: string; data: string } };

async function callGeminiDirectRest(params: {
  apiKey: string;
  model: string;
  message: string;
  history: AssistantMessage[];
  context: AssistantContextSnapshot;
  attachments?: ChatAttachment[];
}): Promise<
  | { ok: true; data: AssistantChatResponse }
  | { ok: false; status: number | null; detail: string }
> {
  const { apiKey, model, message, history, context, attachments = [] } = params;
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const userParts: GeminiContentPart[] = [{ text: message }];

  for (const att of attachments.slice(0, 4)) {
    if (att.kind === 'image' && att.dataUrl) {
      const parsed = extractDataUrlParts(att.dataUrl);
      if (parsed) {
        userParts.push({
          inlineData: {
            mimeType: parsed.mimeType,
            data: parsed.base64Data,
          },
        });
      }
    } else if (att.textContent) {
      userParts.push({
        text: `\n[მიმაგრებული ფაილი: ${att.name}]\n${att.textContent.slice(0, 6000)}`,
      });
    } else {
      userParts.push({
        text: `\n[მიმაგრებული ფაილი: ${att.name} (${att.mimeType})]`,
      });
    }
  }

  const contents = [
    ...history.slice(-8).map((m) => ({
      role: m.role === 'user' ? 'user' : 'model',
      parts: [{ text: m.text.slice(0, 600) }],
    })),
    {
      role: 'user',
      parts: userParts,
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
  attachments?: ChatAttachment[];
}): Promise<AssistantChatResponse> {
  const { message, history, context, customGeminiApiKey, attachments } = params;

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
        attachments,
      }),
    GEMINI_MODEL_FALLBACK_CHAIN
  );

  if (result.ok) {
    return result.data;
  }

  throw new Error(formatGeminiErrorKa(result.status, result.detail));
}
