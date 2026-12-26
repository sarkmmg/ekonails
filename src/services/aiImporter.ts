import { ParsedNoteItem } from '../types';
import { formatGeminiErrorKa, resolveGeminiClientApiKey } from '../utils/assistantContext';
import { buildImporterSystemPrompt, parseGeminiImporterItems } from '../utils/importerParser';
import {
  GEMINI_REQUEST_TIMEOUT_MS,
  fetchWithTimeout,
  isTimeoutError,
  loadStoredGeminiModel,
  resolveGeminiModelChain,
  runWithGeminiModelFallback,
} from '../utils/geminiFallback';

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

async function callImporterGeminiRest(params: {
  apiKey: string;
  model: string;
  text: string;
  todayIso: string;
  serviceCatalog: string[];
}): Promise<
  | { ok: true; data: ParsedNoteItem[] }
  | { ok: false; status: number | null; detail: string; code?: string }
> {
  const { apiKey, model, text, todayIso, serviceCatalog } = params;
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent`;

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
            parts: [{ text: buildImporterSystemPrompt(todayIso, serviceCatalog) }],
          },
          contents: [
            {
              role: 'user',
              parts: [{ text }],
            },
          ],
          generationConfig: {
            temperature: 0.2,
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

  if (!combinedText) {
    const finishReason = rawBody?.candidates?.[0]?.finishReason;
    return {
      ok: false,
      status: response.status,
      detail: finishReason
        ? `ცარიელი პასუხი (${finishReason})`
        : 'მოდელმა ცარიელი პასუხი დააბრუნა',
    };
  }

  const items = parseGeminiImporterItems(
    combinedText,
    serviceCatalog[0] || 'გელ-ლაქი + მოხსნა'
  );
  return { ok: true, data: items };
}

/**
 * Parses raw Georgian notes/messages into structured visits/clients by calling
 * Google Gemini REST API directly from the frontend (no Express backend needed).
 */
export async function parseNotesDirectWithGemini(params: {
  text: string;
  todayIso: string;
  serviceCatalog: string[];
  customGeminiApiKey?: string;
  preferredModel?: string;
}): Promise<ParsedNoteItem[]> {
  const { text, todayIso, serviceCatalog, customGeminiApiKey, preferredModel } = params;

  const apiKey = resolveGeminiClientApiKey(
    customGeminiApiKey,
    import.meta.env.VITE_GEMINI_API_KEY as string | undefined
  );

  if (!apiKey) {
    throw new Error(formatGeminiErrorKa(0));
  }

  const modelChain = resolveGeminiModelChain(preferredModel ?? loadStoredGeminiModel());

  const result = await runWithGeminiModelFallback(
    (model) =>
      callImporterGeminiRest({
        apiKey,
        model,
        text,
        todayIso,
        serviceCatalog,
      }),
    modelChain,
    { logPrefix: 'AiImporterDirect', apiKey }
  );

  if (result.ok) {
    return result.data;
  }

  throw new Error(formatGeminiErrorKa(result.status, result.detail));
}
