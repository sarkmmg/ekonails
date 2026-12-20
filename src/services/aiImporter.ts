import { ParsedNoteItem } from '../types';
import { formatGeminiErrorKa, resolveGeminiClientApiKey } from '../utils/assistantContext';
import { buildImporterSystemPrompt, parseGeminiImporterItems } from '../utils/importerParser';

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

async function callImporterGeminiRest(params: {
  apiKey: string;
  model: string;
  text: string;
  todayIso: string;
  serviceCatalog: string[];
}): Promise<
  | { ok: true; items: ParsedNoteItem[] }
  | { ok: false; status: number; detail: string }
> {
  const { apiKey, model, text, todayIso, serviceCatalog } = params;
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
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
    });
  } catch (err) {
    throw new Error(
      formatGeminiErrorKa(
        null,
        err instanceof Error ? err.message : 'ინტერნეტთან კავშირი გაწყდა'
      )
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
  return { ok: true, items };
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
}): Promise<ParsedNoteItem[]> {
  const { text, todayIso, serviceCatalog, customGeminiApiKey } = params;

  const apiKey = resolveGeminiClientApiKey(
    customGeminiApiKey,
    import.meta.env.VITE_GEMINI_API_KEY as string | undefined
  );

  if (!apiKey) {
    throw new Error(formatGeminiErrorKa(0));
  }

  const primary = await callImporterGeminiRest({
    apiKey,
    model: PRIMARY_GEMINI_MODEL,
    text,
    todayIso,
    serviceCatalog,
  });

  if (primary.ok) {
    return primary.items;
  }

  if (primary.status === 404) {
    const fallback = await callImporterGeminiRest({
      apiKey,
      model: FALLBACK_GEMINI_MODEL,
      text,
      todayIso,
      serviceCatalog,
    });
    if (fallback.ok) {
      return fallback.items;
    }
    throw new Error(formatGeminiErrorKa(fallback.status, fallback.detail));
  }

  throw new Error(formatGeminiErrorKa(primary.status, primary.detail));
}
