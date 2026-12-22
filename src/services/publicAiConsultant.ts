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
  DEFAULT_GEMINI_FALLBACK_DELAY_MS,
  GEORGIAN_TRANSLIT_SYSTEM_RULE,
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

export interface PublicAiVisitorPrefill {
  name?: string;
  phone?: string;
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

/**
 * Validates and normalizes an AI-proposed booking draft.
 * Strictly requires a non-empty customer name and a valid Georgian mobile phone (5XX XX XX XX)
 * before a confirmation card can be rendered.
 */
export function sanitizePublicAiBookingDraft(
  raw: RawBookingDraft | null | undefined,
  services: PublicServiceCatalogItem[],
  allowChatBooking: boolean
): PublicAiBookingDraft | null {
  if (!allowChatBooking || !raw || typeof raw !== 'object') return null;
  if (raw.readyToConfirm === false) return null;

  const customerName = typeof raw.customerName === 'string' ? raw.customerName.trim().slice(0, 120) : '';
  const phoneCheck = normalizeGeorgianPhone(
    typeof raw.customerPhone === 'string' ? raw.customerPhone : ''
  );
  if (!customerName || !phoneCheck.valid) {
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

  const city =
    typeof raw.city === 'string' && raw.city.trim() ? raw.city.trim().slice(0, 80) : 'თბილისი';
  const district = typeof raw.district === 'string' ? raw.district.trim().slice(0, 80) : '';
  const address = typeof raw.address === 'string' ? raw.address.trim().slice(0, 220) : '';
  const note = typeof raw.note === 'string' ? raw.note.trim().slice(0, 420) : '';

  return {
    customerName,
    customerPhone: phoneCheck.formatted,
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
    visitorPrefill,
    preferredModel,
  } = params;
  const showPrices = siteSettings.showPricesOnPublicSite === true;
  const todayIso = getLocalIsoDate(0);
  const resolvedPreferredModel = preferredModel ?? loadStoredGeminiModel();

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
      workingHours: '09:00–21:00',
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

  const systemText = [
    'შენ ხარ „ეკოს კონსულტანტი“ — ეკოNail-ის (მანიკური და პედიკური გამოძახებით თბილისსა და რეგიონებში) საჯარო AI კონსულტანტი.',
    'უპასუხე ბუნებრივი, თბილი, ზრდილობიანი და ლაკონური ქართულით (3–5 მოკლე წინადადება). ყოველთვის გამოიყენე „მომხმარებელი“ და არასოდეს „კლიენტი“.',
    GEORGIAN_TRANSLIT_SYSTEM_RULE,
    showPrices
      ? 'ფასების ჩვენება ჩართულია: შეგიძლია დაასახელო ქვემოთ მოცემული სერვისების ფასები ლარში (₾).'
      : 'ფასების ჩვენება გამორთულია: არ დაასახელო ფასები ლარში! უთხარი, რომ ფასს ეკო ზუსტად დაუდასტურებს დაკავშირებისას.',
    allowChatBooking
      ? `როცა მომხმარებელს სურს ჩაწერა ან ზარის მოთხოვნა, შეაგროვე: 1) სახელი (სავალდებულო), 2) ტელეფონი 5XX XX XX XX (სავალდებულო), 3) სასურველი პროცედურა (ან „ჯერ არ ვიცი“), 4) უბანი/მისამართი და თარიღი/დრო (დღეს: ${ctx.todayIso}). როგორც კი გაქვს სახელი და სწორი 5XX XX XX XX ნომერი, დააბრუნე bookingDraft readyToConfirm: true.`
      : 'ჩატით ჩაწერა გამორთულია: დააბრუნე bookingDraft: null.',
    ctx.bookingRules ? `ადმინისტრატორის ინსტრუქცია:\n${ctx.bookingRules}` : '',
    `სამუშაო საათები: ${ctx.workingHours}`,
    `სერვისები: ${JSON.stringify(ctx.services)}`,
    ctx.posts.length > 0 ? `სიახლეები: ${JSON.stringify(ctx.posts)}` : '',
    ctx.visitorPrefill ? `მომხმარებლის საკუთარი პროფილი: ${JSON.stringify(ctx.visitorPrefill)}` : '',
    'უპასუხე მხოლოდ ვალიდური JSON ფორმატით: {"reply":"...","bookingDraft":null | {"readyToConfirm":true,"customerName":"...","customerPhone":"5XX XX XX XX","serviceId":"","serviceName":"...","city":"თბილისი","district":"","address":"","date":"YYYY-MM-DD ან ცარიელი","time":"HH:MM ან ცარიელი","timeUnknown":true,"note":""}}',
  ]
    .filter(Boolean)
    .join('\n\n');

  const contents = sanitizeGeminiContents(payload.history, payload.message, {
    maxMessages: 10,
    maxCharsPerMessage: 800,
    welcomeText: ctx.welcomeMessage,
  });

  const result = await runWithGeminiModelFallback(async (model) => {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;

    let response: Response;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemText }] },
          contents,
          generationConfig: {
            temperature: 0.35,
            responseMimeType: 'application/json',
          },
        }),
      });
    } catch (err) {
      return {
        ok: false as const,
        status: null,
        detail: err instanceof Error ? err.message : 'ქსელის შეცდომა',
      };
    }

    const rawBody = (await response.json().catch(() => null)) as GeminiRestResponse | null;
    if (!response.ok) {
      return {
        ok: false as const,
        status: response.status,
        detail: rawBody?.error?.message || response.statusText || 'უცნობი შეცდომა',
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
        status: response.status,
        detail: 'მოდელმა ცარიელი პასუხი დააბრუნა',
      };
    }

    return {
      ok: true as const,
      data: {
        reply,
        bookingDraft: sanitizePublicAiBookingDraft(
          parsed?.bookingDraft,
          services,
          allowChatBooking
        ),
      },
    };
  }, resolveGeminiModelChain(payload.preferredModel), {
    retryDelayMs: DEFAULT_GEMINI_FALLBACK_DELAY_MS,
    logPrefix: 'PublicAiDirect',
  });

  if (result.ok) return result.data;
  throw new Error('AI კონსულტანტი დროებით გადატვირთულია. სცადეთ რამდენიმე წამში.');
}

/**
 * Calls server-side `/api/public-ai/chat` first (keeping GEMINI_API_KEY strictly on the server),
 * with an automatic fallback only when deployed on static hosting without Express routes.
 */
export async function sendPublicAiConsultantMessage(params: {
  message: string;
  history: PublicAiMessage[];
  services: PublicServiceCatalogItem[];
  posts: PublicPost[];
  siteSettings: PublicSiteSettings;
  publicAiConfig: PublicAiConfig;
  visitorPrefill?: PublicAiVisitorPrefill | null;
  preferredModel?: string;
}): Promise<PublicAiConsultantResponse> {
  const payload = buildPublicPayload(params);

  try {
    const res = await fetch('/api/public-ai/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const json = (await res.json().catch(() => null)) as {
        reply?: unknown;
        bookingDraft?: RawBookingDraft | null;
        error?: string;
      } | null;

      if (res.ok && json && typeof json.reply === 'string' && json.reply.trim()) {
        return {
          reply: json.reply.trim(),
          bookingDraft: sanitizePublicAiBookingDraft(
            json.bookingDraft,
            params.services,
            params.publicAiConfig.allowChatBooking !== false
          ),
        };
      }

      if (res.status !== 404) {
        throw new Error(
          json?.error || 'AI კონსულტანტთან დაკავშირება ვერ მოხერხდა. სცადეთ კიდევ ერთხელ.'
        );
      }
    }
  } catch (err) {
    // If server returned a real JSON error message, rethrow unless static fallback key exists
    const staticKey = String(import.meta.env.VITE_GEMINI_API_KEY || '').trim();
    if (!staticKey || staticKey === 'MY_GEMINI_API_KEY') {
      throw err instanceof Error
        ? err
        : new Error('AI კონსულტანტთან დაკავშირება ვერ მოხერხდა. სცადეთ კიდევ ერთხელ.');
    }
    return callStaticDirectFallback({
      apiKey: staticKey,
      payload,
      services: params.services,
    });
  }

  const staticKey = String(import.meta.env.VITE_GEMINI_API_KEY || '').trim();
  if (staticKey && staticKey !== 'MY_GEMINI_API_KEY') {
    return callStaticDirectFallback({
      apiKey: staticKey,
      payload,
      services: params.services,
    });
  }

  throw new Error('AI კონსულტანტი დროებით მიუწვდომელია. სცადეთ რამდენიმე წამში.');
}
