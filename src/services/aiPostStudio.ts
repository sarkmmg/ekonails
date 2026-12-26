import { AiPostMode } from '../types';
import { formatGeminiErrorKa, resolveGeminiClientApiKey } from '../utils/assistantContext';
import {
  GEMINI_REQUEST_TIMEOUT_MS,
  fetchWithTimeout,
  isTimeoutError,
  loadStoredGeminiModel,
  resolveGeminiModelChain,
  runWithGeminiModelFallback,
} from '../utils/geminiFallback';

export interface AiPostDraftResult {
  title: string;
  body: string;
  mode: AiPostMode;
}

interface GeminiRestResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
  }>;
  error?: {
    code?: number;
    message?: string;
    status?: string;
  };
}

function buildPostStudioPrompt(params: {
  mode: AiPostMode;
  rawText: string;
  rawTitle?: string;
}): { systemInstruction: string; userPrompt: string } {
  const { mode, rawText, rawTitle } = params;

  if (mode === 'fix_syntax') {
    return {
      systemInstruction: [
        'შენ ხარ ქართული ენის კორექტორი ეკოNail საიტისთვის.',
        'რეჟიმი: მხოლოდ სინტაქსის და ორთოგრაფიის გასწორება.',
        'მკაცრი წესი: შეინარჩუნე ავტორის ზუსტი აზრი, სტილი და სიტყვები — არ გადაწერო ტექსტი თავიდან და არ დაამატო გამოგონილი ინფორმაცია!',
        'გაასწორე მხოლოდ მცირე ორთოგრაფიული, პუნქტუაციური და გრამატიკული შეცდომები.',
        'თუ სათაური ცარიელია, მოკლე და ბუნებრივი ქართული სათაური შესთავაზე ტექსტიდან გამომდინარე.',
        'უპასუხე მხოლოდ JSON ფორმატში: {"title":"...","body":"..."}',
      ].join('\n'),
      userPrompt: `სათაური (არსებული): ${rawTitle?.trim() || '(ცარიელი)'}\nტექსტი:\n${rawText.trim()}`,
    };
  }

  return {
    systemInstruction: [
      'შენ ხარ ეკოNail-ის (მანიკური და პედიკური გამოძახებით — თბილისი და რეგიონები) სოციალური მედიისა და ბლოგის რედაქტორი.',
      'რეჟიმი: ახალი დახვეწილი ქართული პოსტის შექმნა მომხმარებლის იდეის მიხედვით.',
      'დაწერე თბილი, ელეგანტური, სანდო და ბუნებრივი ქართული ტექსტი (2-4 მოკლე აბზაცი ან მკაფიო განცხადება).',
      'არ გამოიყენო ინგლისური კალკები ან ზედმეტი სპამ-ემოჯები. ყოველთვის გამოიყენე სიტყვა "მომხმარებელი" (და არასდროს "კლიენტი").',
      'უპასუხე მხოლოდ JSON ფორმატში: {"title":"...","body":"..."}',
    ].join('\n'),
    userPrompt: `იდეა / შენიშვნა:\n${rawTitle?.trim() ? `სათაურის იდეა: ${rawTitle.trim()}\n` : ''}${rawText.trim()}`,
  };
}

function parsePostDraftJson(rawText: string, mode: AiPostMode): AiPostDraftResult | null {
  const cleaned = rawText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  if (!cleaned) return null;

  try {
    const parsed = JSON.parse(cleaned) as { title?: unknown; body?: unknown };
    const title = typeof parsed.title === 'string' ? parsed.title.trim() : '';
    const body = typeof parsed.body === 'string' ? parsed.body.trim() : '';
    if (!body) return null;
    return {
      title: title || 'ეკოNail სიახლე',
      body,
      mode,
    };
  } catch {
    return null;
  }
}

export async function generateAiPostDraft(params: {
  mode: AiPostMode;
  rawText: string;
  rawTitle?: string;
  customGeminiApiKey?: string;
  preferredModel?: string;
}): Promise<AiPostDraftResult> {
  const apiKey = resolveGeminiClientApiKey(
    params.customGeminiApiKey,
    import.meta.env.VITE_GEMINI_API_KEY as string | undefined
  );
  if (!apiKey) {
    throw new Error(formatGeminiErrorKa(0));
  }

  const { systemInstruction, userPrompt } = buildPostStudioPrompt(params);
  const modelChain = resolveGeminiModelChain(params.preferredModel ?? loadStoredGeminiModel());

  const result = await runWithGeminiModelFallback(async (model) => {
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
            systemInstruction: { parts: [{ text: systemInstruction }] },
            contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
            generationConfig: {
              temperature: params.mode === 'fix_syntax' ? 0.15 : 0.6,
              responseMimeType: 'application/json',
            },
          }),
        },
        GEMINI_REQUEST_TIMEOUT_MS
      );
    } catch (err) {
      const timedOut = isTimeoutError(err);
      return {
        ok: false as const,
        status: timedOut ? 408 : null,
        code: timedOut ? 'TIMEOUT' : 'NETWORK',
        detail: err instanceof Error ? err.message : 'ქსელის შეცდომა',
      };
    }

    const rawBody = (await response.json().catch(() => null)) as GeminiRestResponse | null;
    if (!response.ok) {
      return {
        ok: false as const,
        status: response.status,
        detail:
          rawBody?.error?.message ||
          rawBody?.error?.status ||
          response.statusText ||
          'უცნობი შეცდომა',
      };
    }

    const text = (rawBody?.candidates?.[0]?.content?.parts || [])
      .map((p) => (typeof p?.text === 'string' ? p.text : ''))
      .join('')
      .trim();

    const parsed = parsePostDraftJson(text, params.mode);
    if (!parsed) {
      return {
        ok: false as const,
        status: response.status,
        detail: 'მოდელმა ვერ დააბრუნა პოსტის ტექსტი',
      };
    }

    return { ok: true as const, data: parsed };
  }, modelChain, { logPrefix: 'AiPostStudio', apiKey });

  if (result.ok) {
    return result.data;
  }
  throw new Error(formatGeminiErrorKa(result.status, result.detail));
}
