import {
  PublicAiBookingDraft,
  PublicAiConfig,
  PublicAiMessage,
  PublicPost,
  PublicSiteSettings,
} from '../types';
import { getLocalIsoDate } from '../data/sampleData';
import { normalizeGeorgianPhone } from '../utils/cmsUtils';
import {
  fetchWithTimeout,
  GEMINI_PROXY_TIMEOUT_MS,
  GEMINI_REQUEST_TIMEOUT_MS,
  GEORGIAN_TRANSLIT_SYSTEM_RULE,
  isTimeoutError,
  loadStoredGeminiModel,
  resolveGeminiModelChain,
  runWithGeminiModelFallback,
  sanitizeGeminiContents,
} from '../utils/geminiFallback';
import { PublicServiceCatalogItem } from './publicSiteFirebase';

export interface PublicAiConsultantResponse {
  reply: string;
  bookingDraft: PublicAiBookingDraft | null;
}

export interface PublicAiDiagnosticInfo {
  code: string;
  status: number | null;
  model?: string;
  reason: string;
}

export class PublicAiConsultantError extends Error {
  readonly userMessage: string;
  readonly diagnostic: PublicAiDiagnosticInfo;

  constructor(userMessage: string, diagnostic: PublicAiDiagnosticInfo) {
    super(userMessage);
    this.name = 'PublicAiConsultantError';
    this.userMessage = userMessage;
    this.diagnostic = diagnostic;
  }
}

function summarizeDiagnosticReason(raw: string | undefined | null): string {
  const cleaned = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'უცნობი მიზეზი';
  return cleaned.slice(0, 180);
}

function formatShortHttpTag(status: number | null, code: string): string {
  if (typeof status === 'number' && status >= 100 && status <= 599) {
    return ` (HTTP ${status})`;
  }
  const cleanCode = String(code || '').trim();
  return cleanCode ? ` (${cleanCode})` : '';
}

function buildFriendlyUserMessage(status: number | null, code: string): string {
  const tag = formatShortHttpTag(status, code);
  if (code === 'TIMEOUT' || status === 408) {
    return `AI კონსულტანტმა დროულად პასუხი ვერ დააბრუნა${tag}. გთხოვთ სცადოთ კიდევ ერთხელ.`;
  }
  if (status === 402) {
    return `AI კონსულტანტი დროებით მიუწვდომელია (სერვისის ლიმიტი ამოიწურა)${tag}. შეგიძლიათ გადახვიდეთ „ეკოსთან ჩატი“ ტაბზე და პირდაპირ მიწეროთ ეკოს.`;
  }
  if (status === 429) {
    return `AI კონსულტანტი ამ წუთას გადატვირთულია${tag}. გთხოვთ სცადოთ რამდენიმე წამში.`;
  }
  if (status === 401 || status === 403) {
    return `AI კონსულტანტი დროებით მიუწვდომელია (წვდომის შეზღუდვა)${tag}. სცადეთ მოგვიანებით ან მოგვწერეთ პირდაპირ.`;
  }
  if (status === 400) {
    return `მოთხოვნის დამუშავება ვერ მოხერხდა${tag}. სცადეთ მოკლე შეკითხვის თავიდან გაგზავნა.`;
  }
  return `AI კონსულტანტთან დაკავშირება დროებით ვერ მოხერხდა${tag}. გთხოვთ სცადოთ კიდევ ერთხელ.`;
}

export function formatAdminDiagnosticLine(diag: PublicAiDiagnosticInfo): string {
  const parts = [diag.code, diag.model ? `model: ${diag.model}` : '', diag.reason].filter(Boolean);
  return parts.join(' · ');
}

export interface PublicAiVisitorPrefill {
  isSignedIn?: boolean;
  name?: string;
  phone?: string;
  email?: string;
  city?: string;
  district?: string;
  address?: string;
}

interface RawBookingDraft {
  readyToConfirm?: unknown;
  customerName?: unknown;
  customerPhone?: unknown;
  serviceId?: unknown;
  serviceName?: unknown;
  city?: unknown;
  district?: unknown;
  address?: unknown;
  date?: unknown;
  time?: unknown;
  timeUnknown?: unknown;
  note?: unknown;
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

interface GeminiInteractionsResponse {
  output_text?: string;
  outputs?: Array<{
    type?: string;
    text?: string;
    content?: Array<{ type?: string; text?: string }>;
  }>;
  steps?: Array<{
    type?: string;
    content?: Array<{ type?: string; text?: string }>;
  }>;
  error?: {
    code?: number;
    message?: string;
    status?: string;
  };
}

function extractTextFromInteractionsResponse(
  raw: GeminiInteractionsResponse | null | undefined
): string {
  if (!raw || typeof raw !== 'object') return '';

  if (Array.isArray(raw.steps) && raw.steps.length > 0) {
    const parts: string[] = [];
    for (const step of raw.steps) {
      if (step?.type === 'model_output' && Array.isArray(step.content)) {
        for (const item of step.content) {
          if (item?.type === 'text' && typeof item.text === 'string' && item.text) {
            parts.push(item.text);
          }
        }
      }
    }
    const combined = parts.join('').trim();
    if (combined) return combined;
  }

  if (Array.isArray(raw.outputs) && raw.outputs.length > 0) {
    const parts: string[] = [];
    for (const output of raw.outputs) {
      if (typeof output?.text === 'string' && output.text) {
        parts.push(output.text);
      } else if (Array.isArray(output?.content)) {
        for (const item of output.content) {
          if (item?.type === 'text' && typeof item.text === 'string' && item.text) {
            parts.push(item.text);
          }
        }
      }
    }
    const combined = parts.join('').trim();
    if (combined) return combined;
  }

  return typeof raw.output_text === 'string' ? raw.output_text.trim() : '';
}

/**
 * Validates and normalizes an AI-proposed booking draft.
 * Strictly requires a non-empty customer name and a valid Georgian mobile phone (5XX XX XX XX)
 * before a confirmation card can be rendered.
 * For signed-in customers, prefills city/district/address from their saved profile and
 * protects their saved account name & phone from being overwritten by free chat text.
 */
export function sanitizePublicAiBookingDraft(
  raw: RawBookingDraft | null | undefined,
  services: PublicServiceCatalogItem[],
  allowChatBooking: boolean,
  visitorPrefill?: PublicAiVisitorPrefill | null
): PublicAiBookingDraft | null {
  if (!allowChatBooking || !raw || typeof raw !== 'object') return null;
  if (raw.readyToConfirm === false) return null;

  const isSignedIn = Boolean(visitorPrefill?.isSignedIn);
  const savedName = isSignedIn ? String(visitorPrefill?.name || '').trim().slice(0, 120) : '';
  const savedPhoneCheck = isSignedIn
    ? normalizeGeorgianPhone(String(visitorPrefill?.phone || ''))
    : { valid: false, formatted: '' };
  const savedCity = isSignedIn ? String(visitorPrefill?.city || '').trim().slice(0, 80) : '';
  const savedDistrict = isSignedIn ? String(visitorPrefill?.district || '').trim().slice(0, 80) : '';
  const savedAddress = isSignedIn ? String(visitorPrefill?.address || '').trim().slice(0, 220) : '';

  const aiName = typeof raw.customerName === 'string' ? raw.customerName.trim().slice(0, 120) : '';
  const aiPhoneCheck = normalizeGeorgianPhone(
    typeof raw.customerPhone === 'string' ? raw.customerPhone : ''
  );

  // Protect signed-in user's real saved name & phone from AI free-text overwrites
  const customerName = savedName || aiName;
  const effectivePhone = savedPhoneCheck.valid ? savedPhoneCheck : aiPhoneCheck;
  if (!customerName || !effectivePhone.valid) {
    return null;
  }

  const rawServiceId = typeof raw.serviceId === 'string' ? raw.serviceId.trim() : '';
  const rawServiceName = typeof raw.serviceName === 'string' ? raw.serviceName.trim() : '';

  const matchedService =
    services.find((s) => rawServiceId && s.id === rawServiceId) ||
    services.find(
      (s) =>
        rawServiceName &&
        (s.name.toLowerCase() === rawServiceName.toLowerCase() ||
          s.name.toLowerCase().includes(rawServiceName.toLowerCase()) ||
          rawServiceName.toLowerCase().includes(s.name.toLowerCase()))
    ) ||
    null;

  const rawDate = typeof raw.date === 'string' ? raw.date.trim() : '';
  const validDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : '';

  const rawTime = typeof raw.time === 'string' ? raw.time.trim() : '';
  const validTime = /^([01]\d|2[0-3]):[0-5]\d$/.test(rawTime) ? rawTime : '';
  const timeUnknown = raw.timeUnknown === true || !validTime;

  const aiCity = typeof raw.city === 'string' ? raw.city.trim().slice(0, 80) : '';
  const aiDistrict = typeof raw.district === 'string' ? raw.district.trim().slice(0, 80) : '';
  const aiAddress = typeof raw.address === 'string' ? raw.address.trim().slice(0, 220) : '';

  const city =
    (aiCity && aiCity !== 'თბილისი' ? aiCity : '') || savedCity || aiCity || 'თბილისი';
  const district = aiDistrict || savedDistrict;
  const address = aiAddress || savedAddress;
  const note = typeof raw.note === 'string' ? raw.note.trim().slice(0, 420) : '';

  return {
    customerName,
    customerPhone: effectivePhone.formatted,
    serviceId: matchedService ? matchedService.id : '',
    serviceName: matchedService
      ? matchedService.name
      : rawServiceName
        ? rawServiceName.slice(0, 140)
        : 'ჯერ არ ვიცი',
    servicePrice: matchedService ? matchedService.price : 0,
    city,
    district,
    address,
    date: validDate,
    time: timeUnknown ? '' : validTime,
    timeUnknown,
    note,
    status: 'pending',
  };
}

function parseJsonObjectLenient(rawText: string): {
  reply?: unknown;
  bookingDraft?: RawBookingDraft | null;
} | null {
  const cleaned = rawText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  if (!cleaned) return null;
  try {
    return JSON.parse(cleaned) as {
      reply?: unknown;
      bookingDraft?: RawBookingDraft | null;
    };
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1)) as {
          reply?: unknown;
          bookingDraft?: RawBookingDraft | null;
        };
      } catch {
        return null;
      }
    }
    return null;
  }
}

function buildPublicPayload(params: {
  message: string;
  history: PublicAiMessage[];
  services: PublicServiceCatalogItem[];
  posts: PublicPost[];
  siteSettings: PublicSiteSettings;
  publicAiConfig: PublicAiConfig;
  workingHours?: string;
  visitorPrefill?: PublicAiVisitorPrefill | null;
  preferredModel?: string;
}) {
  const {
    message,
    history,
    services,
    posts,
    siteSettings,
    publicAiConfig,
    workingHours,
    visitorPrefill,
    preferredModel,
  } = params;
  const showPrices = siteSettings.showPricesOnPublicSite === true;
  const todayIso = getLocalIsoDate(0);
  const resolvedPreferredModel = preferredModel ?? loadStoredGeminiModel();
  const resolvedWorkingHours =
    (typeof workingHours === 'string' && workingHours.trim()) ||
    (siteSettings.workStart && siteSettings.workEnd
      ? `${siteSettings.workStart}–${siteSettings.workEnd}`
      : '09:00–23:00');

  // STRICT PRIVACY ISOLATION: only public catalog, published posts, and admin's public AI rules.
  // Prices are completely stripped when showPricesOnPublicSite is false.
  const sanitizedHistory = sanitizeGeminiContents(history, undefined, {
    maxMessages: 10,
    maxCharsPerMessage: 600,
    welcomeText: publicAiConfig.welcomeMessage,
  }).map((entry) => ({
    role: entry.role,
    text: entry.parts
      .map((p) => ('text' in p ? p.text : ''))
      .join('\n')
      .trim(),
  }));

  return {
    message: message.trim().slice(0, 1200),
    history: sanitizedHistory,
    preferredModel: resolvedPreferredModel,
    publicContext: {
      todayIso,
      workingHours: resolvedWorkingHours,
      showPricesOnPublicSite: showPrices,
      allowChatBooking: publicAiConfig.allowChatBooking !== false,
      bookingRules: publicAiConfig.bookingRules,
      welcomeMessage: publicAiConfig.welcomeMessage,
      services: services.slice(0, 40).map((s) => ({
        id: s.id,
        name: s.name,
        durationMinutes: s.durationMinutes,
        ...(showPrices ? { price: s.price } : {}),
      })),
      posts: posts
        .filter((p) => p.published)
        .slice(0, 8)
        .map((p) => ({
          title: p.title,
          body: p.body.slice(0, 500),
          createdAt: p.createdAt,
        })),
      visitorPrefill: visitorPrefill || null,
    },
  };
}

async function callStaticDirectFallback(params: {
  apiKey: string;
  payload: ReturnType<typeof buildPublicPayload>;
  services: PublicServiceCatalogItem[];
}): Promise<PublicAiConsultantResponse> {
  const { apiKey, payload, services } = params;
  const ctx = payload.publicContext;
  const showPrices = ctx.showPricesOnPublicSite;
  const allowChatBooking = ctx.allowChatBooking;

  const vp = ctx.visitorPrefill;
  const signedInProfilePrompt = vp?.isSignedIn
    ? [
        `ავტორიზებული მომხმარებლის შენახული პროფილი („ჩემი კაბინეტი“): ${JSON.stringify({
          name: vp.name || '',
          phone: vp.phone || '',
          email: vp.email || '',
          city: vp.city || '',
          district: vp.district || '',
          address: vp.address || '',
        })}`,
        'მკაცრი წესი ავტორიზებული მომხმარებლისთვის:',
        '- არასოდეს ჰკითხო მომხმარებელს სახელი, ტელეფონი, ელფოსტა, ქალაქი, უბანი ან მისამართი, თუ ეს ველი უკვე შევსებულია მის პროფილში! გამოიყენე შენახული მონაცემები პირდაპირ.',
        '- ჰკითხე მხოლოდ იმ დეტალებზე, რაც ნამდვილად აკლია (მაგ.: სასურველი პროცედურა, თარიღი/დრო, ან ქუჩის მისამართი/ტელეფონი მხოლოდ იმ შემთხვევაში, თუ პროფილში ცარიელია).',
        '- არასოდეს შეცვალო ავტორიზებული მომხმარებლის პროფილში შენახული სახელი (name) ან ტელეფონი (phone) ჩატში დაწერილი სხვა/სახუმარო ტექსტით — bookingDraft-ში ყოველთვის ჩაწერე პროფილის რეალური სახელი, ტელეფონი, ქალაქი, უბანი და მისამართი.',
      ].join('\n')
    : vp && (vp.name || vp.phone || vp.email || vp.city || vp.district || vp.address)
      ? `მომხმარებლის საკუთარი პროფილი: ${JSON.stringify(vp)}`
      : '';

  const systemText = [
    'შენ ხარ „ეკოს კონსულტანტი“ — ეკოNail-ის (მანიკური და პედიკური გამოძახებით თბილისსა და რეგიონებში) საჯარო AI კონსულტანტი.',
    'უპასუხე ბუნებრივი, თბილი, ზრდილობიანი და ლაკონური ქართულით (3–5 მოკლე წინადადება). ყოველთვის გამოიყენე „მომხმარებელი“ და არასოდეს „კლიენტი“.',
    GEORGIAN_TRANSLIT_SYSTEM_RULE,
    showPrices
      ? 'ფასების ჩვენება ჩართულია: შეგიძლია დაასახელო ქვემოთ მოცემული სერვისების ფასები ლარში (₾).'
      : 'ფასების ჩვენება გამორთულია: არ დაასახელო ფასები ლარში! უთხარი, რომ ფასს ეკო ზუსტად დაუდასტურებს დაკავშირებისას.',
    allowChatBooking
      ? `როცა მომხმარებელს სურს ჩაწერა ან ზარის მოთხოვნა, შეაგროვე მხოლოდ აკლია ინფორმაცია: 1) სახელი (სავალდებულო, თუ პროფილში არ აქვს), 2) ტელეფონი 5XX XX XX XX (სავალდებულო, თუ პროფილში არ აქვს), 3) სასურველი პროცედურა (ან „ჯერ არ ვიცი“), 4) უბანი/მისამართი (თუ პროფილში ცარიელია) და თარიღი/დრო (დღეს: ${ctx.todayIso}). როგორც კი გაქვს სახელი და სწორი 5XX XX XX XX ნომერი (პროფილიდან ან დიალოგიდან), დააბრუნე bookingDraft readyToConfirm: true.`
      : 'ჩატით ჩაწერა გამორთულია: დააბრუნე bookingDraft: null.',
    ctx.bookingRules ? `ადმინისტრატორის ინსტრუქცია:\n${ctx.bookingRules}` : '',
    `სამუშაო საათები: ${ctx.workingHours}`,
    `სერვისები: ${JSON.stringify(ctx.services)}`,
    ctx.posts.length > 0 ? `სიახლეები: ${JSON.stringify(ctx.posts)}` : '',
    signedInProfilePrompt,
    'უპასუხე მხოლოდ ვალიდური JSON ფორმატით: {"reply":"...","bookingDraft":null | {"readyToConfirm":true,"customerName":"...","customerPhone":"5XX XX XX XX","serviceId":"","serviceName":"...","city":"თბილისი","district":"","address":"","date":"YYYY-MM-DD ან ცარიელი","time":"HH:MM ან ცარიელი","timeUnknown":true,"note":""}}',
  ]
    .filter(Boolean)
    .join('\n\n');

  const contents = sanitizeGeminiContents(payload.history, payload.message, {
    maxMessages: 10,
    maxCharsPerMessage: 800,
    welcomeText: ctx.welcomeMessage,
  });

  if (contents.length === 0) {
    throw new PublicAiConsultantError('გთხოვთ დაწეროთ შეკითხვა.', {
      code: 'HTTP 400',
      status: 400,
      reason: 'ცარიელი შეტყობინება',
    });
  }

  const historyTranscript = contents
    .map((entry) => {
      const roleLabel = entry.role === 'model' ? 'ასისტენტი' : 'მომხმარებელი';
      const entryText = entry.parts
        .map((p) => ('text' in p ? p.text : ''))
        .join('\n')
        .trim();
      return entryText ? `${roleLabel}: ${entryText}` : '';
    })
    .filter(Boolean)
    .join('\n');

  const fullPrompt = `${systemText}\n\nდიალოგი:\n${historyTranscript}`;

  // Step 1: Try Gemini Interactions API directly from the browser (works on Render Static Site)
  const interactionsModel = 'gemini-4-hydrogen';
  let interactionsFatalStatus: number | null = null;
  let interactionsFatalReason = '';
  try {
    const interactionsRes = await fetchWithTimeout(
      'https://generativelanguage.googleapis.com/v1beta/interactions',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          model: interactionsModel,
          input: fullPrompt,
        }),
      },
      GEMINI_REQUEST_TIMEOUT_MS
    );

    const interactionsBody = (await interactionsRes
      .json()
      .catch(() => null)) as GeminiInteractionsResponse | null;

    if (interactionsRes.ok) {
      const text = extractTextFromInteractionsResponse(interactionsBody);
      const parsed = parseJsonObjectLenient(text);
      const reply =
        typeof parsed?.reply === 'string' && parsed.reply.trim()
          ? parsed.reply.trim()
          : text && !text.startsWith('{')
            ? text
            : '';

      if (reply) {
        return {
          reply,
          bookingDraft: sanitizePublicAiBookingDraft(
            parsed?.bookingDraft,
            services,
            allowChatBooking,
            ctx.visitorPrefill
          ),
        };
      }

      console.error('[PublicAiConsultant] Interactions API returned empty reply:', {
        status: interactionsRes.status,
        model: interactionsModel,
      });
    } else {
      const reason =
        interactionsBody?.error?.message ||
        interactionsBody?.error?.status ||
        interactionsRes.statusText ||
        'უცნობი API შეცდომა';
      console.error('[PublicAiConsultant] Interactions API HTTP error:', {
        status: interactionsRes.status,
        code: `HTTP ${interactionsRes.status}`,
        model: interactionsModel,
        reason,
      });
      if (interactionsRes.status === 401 || interactionsRes.status === 403 || interactionsRes.status === 402) {
        interactionsFatalStatus = interactionsRes.status;
        interactionsFatalReason = reason;
      }
    }
  } catch (err) {
    console.error('[PublicAiConsultant] Interactions API request failed:', {
      code: isTimeoutError(err) ? 'TIMEOUT' : 'NETWORK',
      model: interactionsModel,
      reason: err instanceof Error ? err.message : 'ქსელის შეცდომა',
    });
  }

  // Stop immediately on auth/billing errors instead of retrying failing models with the same key
  if (interactionsFatalStatus !== null) {
    const diag: PublicAiDiagnosticInfo = {
      code: `HTTP ${interactionsFatalStatus}`,
      status: interactionsFatalStatus,
      model: interactionsModel,
      reason: summarizeDiagnosticReason(interactionsFatalReason),
    };
    throw new PublicAiConsultantError(buildFriendlyUserMessage(diag.status, diag.code), diag);
  }

  // Step 2: Fast fallback to generateContent REST endpoint (API key sent ONLY in x-goog-api-key header)
  const modelChain = resolveGeminiModelChain(payload.preferredModel).filter(
    (m) => m !== interactionsModel
  );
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
            systemInstruction: { parts: [{ text: systemText }] },
            contents,
            generationConfig: {
              temperature: 0.35,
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
        model,
        detail: err instanceof Error ? err.message : 'ქსელის შეცდომა',
      };
    }

    const rawBody = (await response.json().catch(() => null)) as GeminiRestResponse | null;
    if (!response.ok) {
      const apiReason =
        rawBody?.error?.message ||
        rawBody?.error?.status ||
        response.statusText ||
        'უცნობი API შეცდომა';
      console.error('[PublicAiConsultant] generateContent HTTP error:', {
        status: response.status,
        code: `HTTP ${response.status}`,
        model,
        reason: apiReason,
      });
      return {
        ok: false as const,
        status: response.status,
        code: `HTTP ${response.status}`,
        model,
        detail: apiReason,
      };
    }

    const text = (rawBody?.candidates?.[0]?.content?.parts || [])
      .map((p) => (typeof p?.text === 'string' ? p.text : ''))
      .join('')
      .trim();

    const parsed = parseJsonObjectLenient(text);
    const reply =
      typeof parsed?.reply === 'string' && parsed.reply.trim()
        ? parsed.reply.trim()
        : text && !text.startsWith('{')
          ? text
          : '';
    if (!reply) {
      return {
        ok: false as const,
        status: 502,
        code: 'HTTP 502',
        model,
        detail: 'მოდელმა ცარიელი ან არასწორი JSON პასუხი დააბრუნა',
      };
    }

    return {
      ok: true as const,
      model,
      data: {
        reply,
        bookingDraft: sanitizePublicAiBookingDraft(
          parsed?.bookingDraft,
          services,
          allowChatBooking,
          ctx.visitorPrefill
        ),
      },
    };
  }, modelChain, {
    retryDelayMs: 0,
    logPrefix: 'PublicAiDirect',
    apiKey,
  });

  if (result.ok) return result.data;

  const diag: PublicAiDiagnosticInfo = {
    code: result.code || (result.status ? `HTTP ${result.status}` : 'NETWORK'),
    status: result.status,
    model: result.model,
    reason: summarizeDiagnosticReason(result.detail),
  };
  console.error('[PublicAiConsultant] Direct Gemini fallback failed:', diag);
  throw new PublicAiConsultantError(buildFriendlyUserMessage(diag.status, diag.code), diag);
}

/**
 * Calls server-side `/api/public-ai/chat` first (keeping GEMINI_API_KEY strictly on the server).
 * On static hosting (e.g. Render Static Site) where `/api/public-ai/chat` returns 404, non-JSON
 * (including SPA HTML 200), or fails, immediately falls back to calling Gemini directly from
 * the browser via `VITE_GEMINI_API_KEY` (Interactions API `gemini-4-hydrogen` -> `generateContent`).
 */
export async function sendPublicAiConsultantMessage(params: {
  message: string;
  history: PublicAiMessage[];
  services: PublicServiceCatalogItem[];
  posts: PublicPost[];
  siteSettings: PublicSiteSettings;
  publicAiConfig: PublicAiConfig;
  workingHours?: string;
  visitorPrefill?: PublicAiVisitorPrefill | null;
  preferredModel?: string;
}): Promise<PublicAiConsultantResponse> {
  const payload = buildPublicPayload(params);
  const staticKey = String(import.meta.env.VITE_GEMINI_API_KEY || '').trim();
  const hasStaticKey = Boolean(staticKey && staticKey !== 'MY_GEMINI_API_KEY');

  let shouldTryStaticFallback = false;

  try {
    const res = await fetchWithTimeout(
      '/api/public-ai/chat',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      GEMINI_PROXY_TIMEOUT_MS
    );

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('application/json')) {
      const json = (await res.json().catch(() => null)) as {
        reply?: unknown;
        bookingDraft?: RawBookingDraft | null;
        error?: string;
        diagnostic?: {
          code?: string;
          status?: number | null;
          model?: string;
          reason?: string;
        };
      } | null;

      if (res.ok && json && typeof json.reply === 'string' && json.reply.trim()) {
        return {
          reply: json.reply.trim(),
          bookingDraft: sanitizePublicAiBookingDraft(
            json.bookingDraft,
            params.services,
            params.publicAiConfig.allowChatBooking !== false,
            params.visitorPrefill
          ),
        };
      }

      if (hasStaticKey && res.status !== 400) {
        console.error('[PublicAiConsultant] Server route unavailable, switching to direct browser Gemini:', {
          status: res.status,
          code: json?.diagnostic?.code || `HTTP ${res.status}`,
          reason: json?.diagnostic?.reason || json?.error || res.statusText,
        });
        shouldTryStaticFallback = true;
      } else {
        const diag: PublicAiDiagnosticInfo = {
          code: json?.diagnostic?.code || `HTTP ${res.status}`,
          status: json?.diagnostic?.status ?? res.status,
          model: json?.diagnostic?.model,
          reason: summarizeDiagnosticReason(
            json?.diagnostic?.reason || json?.error || res.statusText
          ),
        };
        console.error('[PublicAiConsultant] Server route error:', diag);
        throw new PublicAiConsultantError(
          buildFriendlyUserMessage(diag.status, diag.code),
          diag
        );
      }
    } else {
      // Non-JSON response (e.g. Render Static Site SPA index.html with 200 or 404)
      if (hasStaticKey) {
        shouldTryStaticFallback = true;
      } else {
        const diag: PublicAiDiagnosticInfo = {
          code: `HTTP ${res.status}`,
          status: res.status,
          reason: `სერვერმა დააბრუნა არასწორი ფორმატი (${contentType || 'HTML'})`,
        };
        console.error('[PublicAiConsultant] Unexpected non-JSON response:', diag);
        throw new PublicAiConsultantError(
          buildFriendlyUserMessage(diag.status, diag.code),
          diag
        );
      }
    }
  } catch (err) {
    if (err instanceof PublicAiConsultantError) {
      throw err;
    }
    const timedOut = isTimeoutError(err);
    if (hasStaticKey) {
      console.error('[PublicAiConsultant] Server route request failed, switching to direct browser Gemini:', {
        code: timedOut ? 'TIMEOUT' : 'NETWORK',
        reason: err instanceof Error ? err.message : 'ქსელის შეცდომა',
      });
      shouldTryStaticFallback = true;
    } else {
      const diag: PublicAiDiagnosticInfo = {
        code: timedOut ? 'TIMEOUT' : 'NETWORK',
        status: timedOut ? 408 : null,
        reason: summarizeDiagnosticReason(err instanceof Error ? err.message : 'ქსელის შეცდომა'),
      };
      console.error('[PublicAiConsultant] Request failed:', diag);
      throw new PublicAiConsultantError(buildFriendlyUserMessage(diag.status, diag.code), diag);
    }
  }

  if (shouldTryStaticFallback && hasStaticKey) {
    return callStaticDirectFallback({
      apiKey: staticKey,
      payload,
      services: params.services,
    });
  }

  const fallbackDiag: PublicAiDiagnosticInfo = {
    code: 'HTTP 503',
    status: 503,
    reason: 'GEMINI_API_KEY / VITE_GEMINI_API_KEY არ არის კონფიგურირებული',
  };
  console.error('[PublicAiConsultant] Unavailable:', fallbackDiag);
  throw new PublicAiConsultantError(
    buildFriendlyUserMessage(503, fallbackDiag.code),
    fallbackDiag
  );
}
