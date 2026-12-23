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
  DEFAULT_GEMINI_FALLBACK_DELAY_MS,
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
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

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

/**
 * Calls Google Gemini REST API directly from the frontend (works identically on Static Web & Android APK).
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

  const clientApiKey = resolveGeminiClientApiKey(
    customGeminiApiKey,
    import.meta.env.VITE_GEMINI_API_KEY as string | undefined
  );

  if (!clientApiKey) {
    throw new Error(formatGeminiErrorKa(0));
  }

  const modelChain = resolveGeminiModelChain(preferredModel ?? loadStoredGeminiModel());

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
    modelChain,
    {
      retryDelayMs: DEFAULT_GEMINI_FALLBACK_DELAY_MS,
      logPrefix: 'AdminAiDirect',
      apiKey: clientApiKey,
    }
  );

  if (result.ok) {
    return result.data;
  }

  throw new Error(formatGeminiErrorKa(result.status, result.detail));
}
