import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  DEFAULT_GEMINI_FALLBACK_DELAY_MS,
  GEMINI_REQUEST_TIMEOUT_MS,
  GEORGIAN_TRANSLIT_SYSTEM_RULE,
  RawGeminiHistoryMessage,
  SanitizedGeminiContent,
  fetchWithTimeout,
  isTimeoutError,
  resolveGeminiModelChain,
  runWithGeminiModelFallback,
  sanitizeGeminiContents,
} from './src/utils/geminiFallback';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const GMP_SOLUTION_ID = 'gmp_mcp_codeassist_v1_aistudio';

const app = express();
app.use(express.json({ limit: '1mb' }));

function getServerGeminiApiKey(): string | null {
  const apiKey =
    (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
      ? process.env.GEMINI_API_KEY
      : '') ||
    (process.env.VITE_GEMINI_API_KEY && process.env.VITE_GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
      ? process.env.VITE_GEMINI_API_KEY
      : '');
  const trimmed = apiKey.trim();
  return trimmed || null;
}

interface ServerGeminiRestResponse {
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

async function callServerGeminiGenerateContent(params: {
  apiKey: string;
  model: string;
  systemInstruction: string;
  contents: SanitizedGeminiContent[];
  temperature: number;
  responseMimeType?: string;
}): Promise<
  | { ok: true; text: string }
  | { ok: false; status: number | null; code: string; model: string; detail: string }
> {
  const { apiKey, model, systemInstruction, contents, temperature, responseMimeType } = params;
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent`;

  const maxAttempts = 2;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const startedAt = Date.now();
    let response: Response;
    try {
      response = await fetchWithTimeout(
        endpoint,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
            'User-Agent': 'aistudio-build',
          },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemInstruction }] },
            contents,
            generationConfig: {
              temperature,
              ...(responseMimeType ? { responseMimeType } : {}),
            },
          }),
        },
        GEMINI_REQUEST_TIMEOUT_MS
      );
    } catch (err: unknown) {
      const timedOut = isTimeoutError(err);
      return {
        ok: false,
        status: timedOut ? 408 : null,
        code: timedOut ? 'TIMEOUT' : 'NETWORK',
        model,
        detail: err instanceof Error ? err.message : 'უცნობი შეცდომა',
      };
    }

    const rawBody = (await response.json().catch(() => null)) as ServerGeminiRestResponse | null;
    if (!response.ok) {
      const detail =
        rawBody?.error?.message ||
        rawBody?.error?.status ||
        response.statusText ||
        'უცნობი API შეცდომა';

      // Fast transient 503 high-demand spikes typically recover immediately on retry
      if (response.status === 503 && attempt < maxAttempts && Date.now() - startedAt < 6000) {
        await new Promise((resolve) => setTimeout(resolve, 500));
        continue;
      }

      return {
        ok: false,
        status: response.status,
        code: `HTTP ${response.status}`,
        model,
        detail,
      };
    }

    const text = (rawBody?.candidates?.[0]?.content?.parts || [])
      .map((p) => (typeof p?.text === 'string' ? p.text : ''))
      .join('')
      .trim();

    return { ok: true, text };
  }

  return {
    ok: false,
    status: 503,
    code: 'HTTP 503',
    model,
    detail: 'სერვისი დროებით გადატვირთულია',
  };
}

function getMapsApiKey(): string | null {
  const key = process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY || '';
  if (!key || key === 'MY_GOOGLE_MAPS_API_KEY') return null;
  return key;
}

/**
 * Check whether server-side Maps proxy has a configured API key.
 */
app.get('/api/maps/status', (_req, res) => {
  res.json({ configured: Boolean(getMapsApiKey()) });
});

/**
 * Server-side proxy for Google Maps Places API (New) Autocomplete.
 * Avoids browser CORS restrictions (CF1) and enforces field mask + solution attribution.
 */
app.post('/api/maps/autocomplete', async (req, res) => {
  const apiKey = getMapsApiKey();
  if (!apiKey) {
    return res.json({ configured: false, predictions: [] });
  }

  const { input, city, sessionToken, type } = req.body as {
    input?: string;
    city?: string;
    sessionToken?: string;
    type?: 'city' | 'district' | 'street';
  };

  const trimmed = (input || '').trim();
  if (trimmed.length < 2) {
    return res.json({ configured: true, predictions: [] });
  }

  const queryText =
    type === 'city'
      ? trimmed
      : city
        ? `${city}, ${trimmed}`
        : trimmed;

  const body: Record<string, unknown> = {
    input: queryText,
    languageCode: 'ka',
    regionCode: 'ge',
    includedRegionCodes: ['ge'],
  };

  if (sessionToken) {
    body.sessionToken = sessionToken;
  }
  if (type === 'city') {
    body.includedPrimaryTypes = ['(cities)'];
  }

  try {
    const upstream = await fetch('https://places.googleapis.com/v1/places:autocomplete', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-Maps-Solution-ID': GMP_SOLUTION_ID,
        'X-Goog-FieldMask':
          'suggestions.placePrediction.placeId,suggestions.placePrediction.text.text,suggestions.placePrediction.structuredFormat',
      },
      body: JSON.stringify(body),
    });

    if (!upstream.ok) {
      return res.status(upstream.status).json({
        configured: true,
        error: `Places API error: ${upstream.status}`,
        predictions: [],
      });
    }

    const data = (await upstream.json()) as {
      suggestions?: Array<{
        placePrediction?: {
          placeId?: string;
          text?: { text?: string };
          structuredFormat?: {
            mainText?: { text?: string };
            secondaryText?: { text?: string };
          };
        };
      }>;
    };

    const predictions = (data.suggestions || [])
      .filter((s) => s.placePrediction?.text?.text)
      .map((s) => ({
        placeId: s.placePrediction?.placeId || '',
        mainText: s.placePrediction?.structuredFormat?.mainText?.text || s.placePrediction?.text?.text || '',
        secondaryText: s.placePrediction?.structuredFormat?.secondaryText?.text || '',
        fullText: s.placePrediction?.text?.text || '',
      }));

    return res.json({ configured: true, predictions });
  } catch (err) {
    console.error('Places autocomplete proxy error:', err);
    return res.status(502).json({
      configured: true,
      error: 'Places API request failed',
      predictions: [],
    });
  }
});

/**
 * Server-side proxy for Google Maps Places API (New) Place Details.
 * Extracts street, city, district, and coordinates from a selected Place ID using the same sessionToken.
 */
app.post('/api/maps/place-details', async (req, res) => {
  const apiKey = getMapsApiKey();
  if (!apiKey) {
    return res.json({ configured: false, result: null });
  }

  const { placeId, sessionToken } = req.body as {
    placeId?: string;
    sessionToken?: string;
  };

  const cleanPlaceId = String(placeId || '').trim();
  if (!cleanPlaceId || cleanPlaceId.length > 256 || !/^[A-Za-z0-9_-]+$/.test(cleanPlaceId)) {
    return res.status(400).json({ configured: true, error: 'Invalid placeId', result: null });
  }

  const params = new URLSearchParams({ languageCode: 'ka' });
  if (sessionToken && typeof sessionToken === 'string' && sessionToken.trim()) {
    params.set('sessionToken', sessionToken.trim().slice(0, 128));
  }

  try {
    const upstream = await fetch(
      `https://places.googleapis.com/v1/places/${encodeURIComponent(cleanPlaceId)}?${params.toString()}`,
      {
        method: 'GET',
        headers: {
          'X-Goog-Api-Key': apiKey,
          'X-Goog-Maps-Solution-ID': GMP_SOLUTION_ID,
          'X-Goog-FieldMask': 'addressComponents,location,formattedAddress',
        },
      }
    );

    if (!upstream.ok) {
      return res.status(upstream.status).json({
        configured: true,
        error: `Places Details API error: ${upstream.status}`,
        result: null,
      });
    }

    const data = (await upstream.json()) as {
      formattedAddress?: string;
      location?: { latitude?: number; longitude?: number };
      addressComponents?: Array<{
        longText?: string;
        shortText?: string;
        types?: string[];
      }>;
    };

    const comps = data.addressComponents || [];
    const findComp = (type: string) =>
      comps.find((c) => Array.isArray(c.types) && c.types.includes(type))?.longText || '';

    const route = findComp('route');
    const streetNumber = findComp('street_number');
    const street = [route, streetNumber].filter(Boolean).join(' ');
    const city = findComp('locality') || findComp('administrative_area_level_1') || '';
    const district =
      findComp('sublocality_level_1') ||
      findComp('sublocality') ||
      findComp('neighborhood') ||
      findComp('administrative_area_level_2') ||
      '';

    return res.json({
      configured: true,
      result: {
        street: street.slice(0, 160),
        city: city.slice(0, 80),
        district: district.slice(0, 80),
        formattedAddress: String(data.formattedAddress || '').slice(0, 240),
        lat: typeof data.location?.latitude === 'number' ? data.location.latitude : undefined,
        lng: typeof data.location?.longitude === 'number' ? data.location.longitude : undefined,
      },
    });
  } catch (err) {
    console.error('Places details proxy error:', err);
    return res.status(502).json({
      configured: true,
      error: 'Places Details request failed',
      result: null,
    });
  }
});

/**
 * Server-side proxy for Google Maps Routes API (v2:computeRoutes).
 * Computes real-time traffic-aware driving or transit distance & duration.
 */
app.post('/api/maps/route', async (req, res) => {
  const apiKey = getMapsApiKey();
  if (!apiKey) {
    return res.json({ configured: false, route: null });
  }

  const { origin, destination, mode } = req.body as {
    origin?: { lat: number; lng: number };
    destination?: { lat: number; lng: number };
    mode?: 'car' | 'taxi' | 'transit';
  };

  if (
    !origin ||
    !destination ||
    typeof origin.lat !== 'number' ||
    typeof origin.lng !== 'number' ||
    typeof destination.lat !== 'number' ||
    typeof destination.lng !== 'number'
  ) {
    return res.status(400).json({ configured: true, error: 'Invalid coordinates', route: null });
  }

  const travelMode = mode === 'transit' ? 'TRANSIT' : 'DRIVE';
  const payload: Record<string, unknown> = {
    origin: {
      location: { latLng: { latitude: origin.lat, longitude: origin.lng } },
    },
    destination: {
      location: { latLng: { latitude: destination.lat, longitude: destination.lng } },
    },
    travelMode,
    languageCode: 'ka',
    units: 'METRIC',
  };

  if (travelMode === 'DRIVE') {
    payload.routingPreference = 'TRAFFIC_AWARE';
  }

  try {
    const upstream = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-Maps-Solution-ID': GMP_SOLUTION_ID,
        'X-Goog-FieldMask': 'routes.distanceMeters,routes.duration',
      },
      body: JSON.stringify(payload),
    });

    if (!upstream.ok) {
      return res.status(upstream.status).json({
        configured: true,
        error: `Routes API error: ${upstream.status}`,
        route: null,
      });
    }

    const data = (await upstream.json()) as {
      routes?: Array<{ distanceMeters?: number; duration?: string }>;
    };

    const first = data.routes?.[0];
    if (!first || typeof first.distanceMeters !== 'number') {
      return res.json({ configured: true, route: null });
    }

    const secondsMatch = String(first.duration || '0s').match(/^(\d+)s$/);
    const durationSeconds = secondsMatch ? Number(secondsMatch[1]) : 0;

    return res.json({
      configured: true,
      route: {
        distanceKm: Math.round((first.distanceMeters / 1000) * 10) / 10,
        durationMinutes: Math.max(3, Math.round(durationSeconds / 60)),
        source: 'live',
      },
    });
  } catch (err) {
    console.error('Routes proxy error:', err);
    return res.status(502).json({
      configured: true,
      error: 'Routes API request failed',
      route: null,
    });
  }
});

/**
 * Server-side proxy for Google Maps Reverse Geocoding (lat, lng -> Georgian address, district, city).
 */
app.post('/api/maps/reverse-geocode', async (req, res) => {
  const apiKey = getMapsApiKey();
  if (!apiKey) {
    return res.json({ configured: false, result: null });
  }

  const { lat, lng } = req.body as { lat?: number; lng?: number };
  if (
    typeof lat !== 'number' ||
    typeof lng !== 'number' ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    return res.status(400).json({ configured: true, error: 'Invalid coordinates', result: null });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const url = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${encodeURIComponent(
      `${lat},${lng}`
    )}&language=ka&key=${encodeURIComponent(apiKey)}`;
    const upstream = await fetch(url, { signal: controller.signal });
    if (!upstream.ok) {
      return res.status(upstream.status).json({
        configured: true,
        error: `Geocoding API error: ${upstream.status}`,
        result: null,
      });
    }
    const data = (await upstream.json()) as {
      status?: string;
      results?: Array<{
        formatted_address?: string;
        address_components?: Array<{ long_name: string; types: string[] }>;
      }>;
    };
    const top = data.results?.[0];
    if (data.status !== 'OK' || !top) {
      return res.json({ configured: true, result: null });
    }
    const comps = top.address_components || [];
    const findComp = (type: string) =>
      comps.find((c) => c.types.includes(type))?.long_name || '';
    const city = findComp('locality') || findComp('administrative_area_level_1') || '';
    const district =
      findComp('sublocality_level_1') ||
      findComp('sublocality') ||
      findComp('neighborhood') ||
      '';
    const route = findComp('route');
    const streetNum = findComp('street_number');
    const streetAddr = [route, streetNum].filter(Boolean).join(' ');
    return res.json({
      configured: true,
      result: {
        address: (streetAddr || top.formatted_address || '').slice(0, 240),
        city: city.slice(0, 80),
        district: district.slice(0, 80),
      },
    });
  } catch (err) {
    console.error('Reverse geocode proxy error:', err);
    return res.status(502).json({
      configured: true,
      error: 'Reverse geocode request failed',
      result: null,
    });
  } finally {
    clearTimeout(timer);
  }
});

/**
 * Server-side Gemini AI Smart Notes Parser using @google/genai Interactions API.
 * Parses unstructured Georgian messages/notes into structured clients & appointments.
 */
app.post('/api/parse-notes', async (req, res) => {
  const { text, todayIso, serviceCatalog, preferredModel } = req.body as {
    text?: string;
    todayIso?: string;
    serviceCatalog?: string[];
    preferredModel?: string;
  };

  const trimmed = (text || '').trim();
  if (!trimmed) {
    return res.status(400).json({ error: 'გთხოვთ შეიყვანოთ ტექსტი დამუშავებამდე.' });
  }

  const apiKey = getServerGeminiApiKey();
  if (!apiKey) {
    return res.status(503).json({
      error: 'GEMINI_API_KEY არ არის კონფიგურირებული სერვერზე (Settings > Secrets).',
    });
  }

  const refDate = todayIso || new Date().toISOString().slice(0, 10);
  const catalogList = Array.isArray(serviceCatalog) ? serviceCatalog.join(', ') : '';

  const systemInstruction = `შენ ხარ ეკოNail-ის (მობილური მანიკურისა და პედიკურის სპეციალისტი საქართველოში) ჭკვიანი ასისტენტი.
ამოიღე მოწოდებული ქართული ტექსტიდან თითოეული მომხმარებლის ან ჩაწერის სტრუქტურირებული მონაცემები.
დღევანდელი თარიღია: ${refDate}. თუ ტექსტში წერია "დღეს", "ხვალ" ან "ზეგ", გამოთვალე ზუსტი YYYY-MM-DD თარიღი ${refDate}-დან.
თუ ქალაქი მითითებული არ არის მაგრამ თბილისის უბანია (მაგ: საბურთალო, ვაკე, ვერა, გლდანი), ჩაწერე ქალაქი "თბილისი".
არსებული სერვისების კატალოგი: ${catalogList}. შეძლებისდაგვარად შეუსაბამე სერვისების დასახელებები კატალოგს.
თუ მომხმარებელს აქვს კონკრეტული თარიღი და დრო, destination იყოს "schedule", წინააღმდეგ შემთხვევაში "districts".
პასუხი დააბრუნე მხოლოდ ვალიდური JSON მასივის სახით, ქართულ ენაზე:
[{"clientName":"...","phone":"","city":"თბილისი","district":"","street":"","apartment":"","accessNotes":"","nailNotes":"","date":"YYYY-MM-DD ან ცარიელი","time":"HH:MM ან ცარიელი","services":["..."],"price":0,"destination":"schedule ან districts"}]`;

  const modelChain = resolveGeminiModelChain(preferredModel);

  const fallbackResult = await runWithGeminiModelFallback(
    async (model) => {
      const rest = await callServerGeminiGenerateContent({
        apiKey,
        model,
        systemInstruction,
        contents: [{ role: 'user', parts: [{ text: trimmed }] }],
        temperature: 0.2,
        responseMimeType: 'application/json',
      });
      if (!rest.ok) {
        return rest;
      }
      try {
        const raw = (rest.text || '[]')
          .replace(/^```json\s*/i, '')
          .replace(/^```\s*/i, '')
          .replace(/```\s*$/i, '')
          .trim();
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) {
          return {
            ok: false as const,
            status: 502,
            code: 'HTTP 502',
            model,
            detail: 'AI-მ არასწორი ფორმატის პასუხი დააბრუნა.',
          };
        }
        return { ok: true as const, model, data: parsed };
      } catch {
        return {
          ok: false as const,
          status: 502,
          code: 'HTTP 502',
          model,
          detail: 'AI-მ არასწორი JSON პასუხი დააბრუნა.',
        };
      }
    },
    modelChain,
    {
      retryDelayMs: DEFAULT_GEMINI_FALLBACK_DELAY_MS,
      logPrefix: 'ParseNotesServer',
      apiKey,
    }
  );

  if (fallbackResult.ok) {
    return res.json({ items: fallbackResult.data });
  }

  const httpStatus =
    fallbackResult.status && fallbackResult.status >= 400 && fallbackResult.status <= 599
      ? fallbackResult.status
      : 502;
  return res.status(httpStatus).json({
    error:
      fallbackResult.code === 'TIMEOUT' || httpStatus === 408
        ? 'მოთხოვნის დრო ამოიწურა (15 წმ). გთხოვთ სცადოთ კიდევ ერთხელ.'
        : httpStatus === 402
          ? 'Gemini API-ის კრედიტები ამოიწურა (HTTP 402). შეამოწმეთ API გასაღები და ბალანსი AI Studio-ში (Settings > Secrets).'
          : `Gemini API შეცდომა: ${fallbackResult.detail}`,
  });
});

function parseJsonObjectLenient(rawText: string): Record<string, unknown> | null {
  const cleaned = (rawText || '')
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  if (!cleaned) return null;
  try {
    const parsed = JSON.parse(cleaned);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        const parsed = JSON.parse(cleaned.slice(start, end + 1));
        return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
      } catch {
        return null;
      }
    }
    return null;
  }
}

/**
 * Server-side Gemini AI Assistant for EkoNails ("ეკოს AI ასისტენტი").
 * Receives real live app schedule/clients/services/analytics snapshot and returns
 * a concise Georgian answer plus structured actionable chips.
 */
app.post('/api/assistant/chat', async (req, res) => {
  const { message, history, context, preferredModel } = req.body as {
    message?: string;
    history?: RawGeminiHistoryMessage[];
    context?: Record<string, unknown>;
    preferredModel?: string;
  };

  const trimmed = (message || '').trim();
  if (!trimmed) {
    return res.status(400).json({ error: 'გთხოვთ დაწეროთ ან უკარნახოთ შეკითხვა.' });
  }

  const apiKey = getServerGeminiApiKey();
  if (!apiKey) {
    return res.status(503).json({
      error: 'GEMINI_API_KEY არ არის კონფიგურირებული სერვერზე.',
    });
  }

  const sanitizedContents = sanitizeGeminiContents(history, trimmed, {
    maxMessages: 10,
    maxCharsPerMessage: 800,
  });

  const contextJson = JSON.stringify(context ?? {}).slice(0, 22000);

  const systemInstruction = `შენ ხარ „ეკოს AI ასისტენტი“ — ეკოNail მობილური მანიკურისა და პედიკურის სპეციალისტის პერსონალური ასისტენტი საქართველოში.
ყოველთვის უპასუხე ბუნებრივი, თბილი და ლაკონური ქართულით (მაქსიმუმ 4–6 მოკლე წინადადება ან მოკლე პუნქტები).
გამოიყენე მხოლოდ ქვემოთ მოცემული რეალური აპლიკაციის მონაცემები — არ გამოიგონო ვიზიტები, მომხმარებლები ან ციფრები.
ყურადღება მიაქციე ზუსტ თბილისის თარიღსა და დროს (tbilisiDateTime), მიმდინარე თვეს (currentMonthYear), მომხმარებლების რაოდენობას (totalClientsCount), ამ თვისა და მომავალ ჩაწერებს (thisMonthAppointments, upcomingAppointments), უბნებს, სერვისების ფასებს, სამუშაო საათებს, ტრანსპორტისა და პარკინგის ხარჯებს და წმინდა მოგებას.

${GEORGIAN_TRANSLIT_SYSTEM_RULE}

მოქმედების ღილაკები (actions) დაამატე მხოლოდ მაშინ, როცა ისინი პირდაპირ გამოადგება მომხმარებელს (მაქსიმუმ 3 ღილაკი):
- "shift_appointment": თუ ეკო აგვიანებს ან ითხოვს ვიზიტის გადაწევას (მიუთითე ზუსტი appointmentId კონტექსტიდან და shiftMinutes მაგ. 15 ან 30)
- "open_whatsapp": თუ საჭიროა მომხმარებელთან დაკავშირება / შეტყობინების გაგზავნა (მიუთითე clientPhone ან clientName კონტექსტიდან და whatsappText ქართულად)
- "complete_appointment": თუ ეკო ამბობს რომ ვიზიტი დასრულდა (მიუთითე appointmentId)
- "cancel_appointment": თუ ეკო ითხოვს ვიზიტის გაუქმებას (მიუთითე appointmentId)
- "open_booking": თუ იპოვე თავისუფალი დრო ახალი ჩაწერისთვის (შეგიძლია მიუთითო date YYYY-MM-DD და startTime HH:MM)
- "open_schedule": განრიგის კონკრეტულ დღეზე გადასვლისთვის (მიუთითე date YYYY-MM-DD)
- "open_districts": მომხმარებლებისა და უბნების სანახავად

უპასუხე მხოლოდ ვალიდური JSON ობიექტით:
{"reply": "მკაფიო, ლაკონური პასუხი ქართულ ენაზე", "actions": []}

აპლიკაციის მიმდინარე რეალური მონაცემები (JSON):
${contextJson}`;

  const fallbackResult = await runWithGeminiModelFallback(
    async (model) => {
      const rest = await callServerGeminiGenerateContent({
        apiKey,
        model,
        systemInstruction,
        contents: sanitizedContents,
        temperature: 0.3,
        responseMimeType: 'application/json',
      });
      if (!rest.ok) {
        return rest;
      }
      const raw = rest.text;
      const parsed = parseJsonObjectLenient(raw);
      const replyText =
        typeof parsed?.reply === 'string' && parsed.reply.trim()
          ? parsed.reply.trim()
          : raw && !raw.startsWith('{')
            ? raw
            : '';
      if (!replyText) {
        return {
          ok: false as const,
          status: 502,
          code: 'HTTP 502',
          model,
          detail: 'მოდელმა ცარიელი პასუხი დააბრუნა',
        };
      }
      return {
        ok: true as const,
        model,
        data: {
          reply: replyText,
          actions: Array.isArray(parsed?.actions) ? parsed.actions.slice(0, 3) : [],
        },
      };
    },
    resolveGeminiModelChain(preferredModel),
    {
      retryDelayMs: DEFAULT_GEMINI_FALLBACK_DELAY_MS,
      logPrefix: 'AdminAiServer',
      apiKey,
    }
  );

  if (fallbackResult.ok) {
    return res.json(fallbackResult.data);
  }

  const httpStatus =
    fallbackResult.status && fallbackResult.status >= 400 && fallbackResult.status <= 599
      ? fallbackResult.status
      : 503;
  return res.status(httpStatus).json({
    error:
      fallbackResult.code === 'TIMEOUT' || httpStatus === 408
        ? 'AI ასისტენტმა 15 წამში პასუხი ვერ დააბრუნა. სცადეთ კიდევ ერთხელ.'
        : httpStatus === 402
          ? 'Gemini API-ის კრედიტები ამოიწურა (HTTP 402). გთხოვთ შეამოწმოთ ბალანსი ან API გასაღები AI Studio-ში (Settings > Secrets).'
          : `AI ასისტენტი დროებით გადატვირთულია (HTTP ${httpStatus}). სცადეთ რამდენიმე წამში.`,
  });
});

/**
 * Server-side Public Website AI Consultant ("✨ ეკოს კონსულტანტი").
 * Strictly isolated from all private admin data: only receives public services,
 * published posts, working hours, price visibility flag, and admin's public AI rules.
 * Uses sanitized contents and fallback chain: gemini-3.5-flash-lite -> gemini-helium (+ live auto-discovery).
 */
let publicAiBillingCooldownUntil = 0;

app.post('/api/public-ai/chat', async (req, res) => {
  const { message, history, publicContext, preferredModel } = req.body as {
    message?: string;
    history?: RawGeminiHistoryMessage[];
    preferredModel?: string;
    publicContext?: {
      todayIso?: string;
      workingHours?: string;
      showPricesOnPublicSite?: boolean;
      allowChatBooking?: boolean;
      bookingRules?: string;
      welcomeMessage?: string;
      services?: Array<{
        id: string;
        name: string;
        durationMinutes: number;
        price?: number | null;
      }>;
      posts?: Array<{
        title: string;
        body: string;
        createdAt?: string;
      }>;
      visitorPrefill?: {
        isSignedIn?: boolean;
        name?: string;
        phone?: string;
        email?: string;
        city?: string;
        district?: string;
        address?: string;
      } | null;
    };
  };

  const trimmed = (message || '').trim().slice(0, 1200);
  if (!trimmed) {
    return res.status(400).json({ error: 'გთხოვთ დაწეროთ შეკითხვა.' });
  }

  const apiKey = getServerGeminiApiKey();
  if (!apiKey) {
    return res.status(503).json({
      error: 'AI კონსულტანტი დროებით მიუწვდომელია (სერვერის გასაღები არ არის მითითებული).',
      diagnostic: {
        code: 'NO_SERVER_KEY',
        status: 503,
        reason: 'GEMINI_API_KEY არ არის მითითებული სერვერზე',
      },
    });
  }

  const showPrices = publicContext?.showPricesOnPublicSite === true;
  const allowChatBooking = publicContext?.allowChatBooking !== false;
  const todayIso =
    typeof publicContext?.todayIso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(publicContext.todayIso)
      ? publicContext.todayIso
      : new Date().toISOString().slice(0, 10);
  const workingHours = String(publicContext?.workingHours || '09:00–23:00').slice(0, 60);
  const adminRules = String(publicContext?.bookingRules || '').trim().slice(0, 4000);

  // Strip prices completely if showPricesOnPublicSite is false so prices can NEVER leak
  const safeServices = Array.isArray(publicContext?.services)
    ? publicContext.services.slice(0, 40).map((s) => ({
        id: String(s.id || '').slice(0, 80),
        name: String(s.name || '').slice(0, 120),
        durationMinutes: Number(s.durationMinutes) || 60,
        ...(showPrices && typeof s.price === 'number' && Number.isFinite(s.price)
          ? { priceGel: s.price }
          : {}),
      }))
    : [];

  const safePosts = Array.isArray(publicContext?.posts)
    ? publicContext.posts.slice(0, 8).map((p) => ({
        title: String(p.title || '').slice(0, 160),
        body: String(p.body || '').slice(0, 500),
        createdAt: String(p.createdAt || '').slice(0, 30),
      }))
    : [];

  const visitorPrefill = publicContext?.visitorPrefill
    ? {
        isSignedIn: publicContext.visitorPrefill.isSignedIn === true,
        name: String(publicContext.visitorPrefill.name || '').trim().slice(0, 100),
        phone: String(publicContext.visitorPrefill.phone || '').trim().slice(0, 30),
        email: String(publicContext.visitorPrefill.email || '').trim().slice(0, 160),
        city: String(publicContext.visitorPrefill.city || '').trim().slice(0, 60),
        district: String(publicContext.visitorPrefill.district || '').trim().slice(0, 60),
        address: String(publicContext.visitorPrefill.address || '').trim().slice(0, 180),
      }
    : null;

  const signedInProfilePrompt = visitorPrefill?.isSignedIn
    ? [
        `ავტორიზებული მომხმარებლის შენახული პროფილი („ჩემი კაბინეტი“, JSON): ${JSON.stringify({
          name: visitorPrefill.name,
          phone: visitorPrefill.phone,
          email: visitorPrefill.email,
          city: visitorPrefill.city,
          district: visitorPrefill.district,
          address: visitorPrefill.address,
        })}`,
        'მკაცრი წესი ავტორიზებული მომხმარებლისთვის:',
        '- არასოდეს ჰკითხო მომხმარებელს სახელი, ტელეფონი, ელფოსტა, ქალაქი, უბანი ან მისამართი, თუ ეს ველი უკვე შევსებულია მის პროფილში! გამოიყენე შენახული მონაცემები ავტომატურად.',
        '- ჰკითხე მხოლოდ იმ დეტალებზე, რაც ნამდვილად აკლია (მაგ.: სასურველი პროცედურა, თარიღი/დრო, ან უბანი/ქუჩის მისამართი/ტელეფონი მხოლოდ იმ შემთხვევაში, თუ პროფილში ცარიელია).',
        '- არასოდეს შეცვალო ავტორიზებული მომხმარებლის პროფილში შენახული სახელი (name) ან ტელეფონი (phone) ჩატში დაწერილი სხვა/სახუმარო ტექსტით — bookingDraft-ში ყოველთვის ჩაწერე პროფილის რეალური სახელი, ტელეფონი, ქალაქი, უბანი და მისამართი.',
      ].join('\n')
    : visitorPrefill &&
        (visitorPrefill.name ||
          visitorPrefill.phone ||
          visitorPrefill.email ||
          visitorPrefill.city ||
          visitorPrefill.district ||
          visitorPrefill.address)
      ? `ამავე მომხმარებლის საკუთარი პროფილის მონაცემები (მხოლოდ მისივე ჩაწერის გასამარტივებლად): ${JSON.stringify(visitorPrefill)}`
      : '';

  const sanitizedContents = sanitizeGeminiContents(history, trimmed, {
    maxMessages: 10,
    maxCharsPerMessage: 800,
    welcomeText: publicContext?.welcomeMessage,
  });

  const systemInstruction = [
    'შენ ხარ „ეკოს კონსულტანტი“ — ეკოNail-ის (მანიკური და პედიკური გამოძახებით თბილისსა და რეგიონებში) საჯარო AI კონსულტანტი.',
    'უპასუხე ბუნებრივი, თბილი, ზრდილობიანი და ლაკონური ქართულით (მაქსიმუმ 3–5 მოკლე წინადადება).',
    'ყოველთვის გამოიყენე სიტყვა „მომხმარებელი“ და არასოდეს „კლიენტი“.',
    GEORGIAN_TRANSLIT_SYSTEM_RULE,
    'მკაცრი კონფიდენციალურობა: შენ არ გაქვს წვდომა ეკოს პირად განრიგზე, თავისუფალ კონკრეტულ ფანჯრებზე, შემოსავლებზე ან სხვა მომხმარებლების მონაცემებზე — არასოდეს გამოიგონო ისინი.',
    showPrices
      ? 'ფასების ჩვენება ჩართულია: შეგიძლია დაასახელო ქვემოთ მოცემული სერვისების ზუსტი ფასები ლარში (₾).'
      : 'ფასების ჩვენება გამორთულია: არავითარ შემთხვევაში არ დაასახელო ან არ ივარაუდო ფასები ლარში! უთხარი მომხმარებელს, რომ ზუსტ ფასს ეკო ინდივიდუალურად დაუდასტურებს დაკავშირებისას.',
    allowChatBooking
      ? [
          'ჩაწერის / ზარის მოთხოვნის პროცესი (ჩართულია):',
          'როცა მომხმარებელს სურს ჩაწერა, შეკვეთა ან ზარის მოთხოვნა, თბილად შეაგროვე მხოლოდ ის ინფორმაცია, რაც ჯერ არ გაქვს:',
          '1) სახელი (სავალდებულო — მხოლოდ თუ ავტორიზებულ პროფილში ცარიელია ან სტუმარია)',
          '2) ტელეფონის ნომერი ფორმატით 5XX XX XX XX (სავალდებულო — მხოლოდ თუ ავტორიზებულ პროფილში ცარიელია ან სტუმარია)',
          '3) სასურველი პროცედურა (ან „ჯერ არ ვიცი“)',
          '4) უბანი/მისამართი (მხოლოდ თუ პროფილში ცარიელია) და სასურველი თარიღი/დრო (ან „დასაზუსტებელია“).',
          `დღევანდელი თარიღია ${todayIso}. თუ მომხმარებელი ამბობს „დღეს“, „ხვალ“ ან „ზეგ“ (ან ლათინურად dges/xval/zeg), გამოთვალე YYYY-MM-DD თარიღი.`,
          'როგორც კი დიალოგში (ან ავტორიზებული მომხმარებლის მონაცემებიდან) უკვე გაქვს მინიმუმ სახელი და 9-ნიშნა ქართული მობილურის ნომერი (5XXXXXXXX) და მომხმარებელი ითხოვს ჩაწერას/ზარს, დააბრუნე bookingDraft ობიექტი readyToConfirm: true მნიშვნელობით და უთხარი, რომ შეამოწმოს ქვემოთ მოცემული ბარათი და დააჭიროს „დადასტურება და გაგზავნა“ ღილაკს.',
          'თუ სახელი ან სწორი ტელეფონის ნომერი ჯერ არ გაქვს (არც პროფილში და არც დიალოგში), bookingDraft იყოს null და ზრდილობიანად სთხოვე აკლია ინფორმაცია.',
        ].join('\n')
      : 'ჩატით ჩაწერა დროებით გამორთულია: ყოველთვის დააბრუნე bookingDraft: null და სთხოვე მომხმარებელს ისარგებლოს საიტის „ონლაინ ჩაწერა“ სექციით.',
    adminRules ? `ადმინისტრატორის სპეციალური ინსტრუქცია და პირობები:\n${adminRules}` : '',
    `სამუშაო საათები: ${workingHours}`,
    `საჯარო მომსახურებები (JSON): ${JSON.stringify(safeServices)}`,
    safePosts.length > 0 ? `ბოლო სიახლეები და აქციები (JSON): ${JSON.stringify(safePosts)}` : '',
    signedInProfilePrompt,
    'უპასუხე მხოლოდ ვალიდური JSON ფორმატით: {"reply":"...","bookingDraft":null | {"readyToConfirm":true,"customerName":"...","customerPhone":"5XX XX XX XX","serviceId":"","serviceName":"...","city":"თბილისი","district":"","address":"","date":"YYYY-MM-DD ან ცარიელი","time":"HH:MM ან ცარიელი","timeUnknown":true,"note":""}}',
  ]
    .filter(Boolean)
    .join('\n\n');

  const buildCatalogFallbackReply = () => {
    const lowerMsg = trimmed.toLowerCase();
    const asksServicesOrPrice =
      /მომსახურებ|სერვის|ფას|ღირს|მანიკურ|პედიკურ|გელ|დაგრძელ|momsaxureb|servis|fas|girs|manikur|pedikur|gel/i.test(
        lowerMsg
      );
    const asksHoursOrVisit =
      /საათ|დრო|გრაფიკ|გამოძახებ|მუშაობ|უბან|მისამართ|saat|dro|grafik|gamodzax|mushaob|uban/i.test(
        lowerMsg
      );
    const asksBooking =
      /ჩაწერ|შეკვეთ|ვიზიტ|დაჯავშნ|ზარ|chawer|shekvet|vizit|dajavshn/i.test(lowerMsg);

    const topServicesText = safeServices
      .slice(0, 6)
      .map((s) => {
        const pricePart =
          showPrices && typeof s.priceGel === 'number' && s.priceGel > 0 ? ` — ${s.priceGel} ₾` : '';
        return `• ${s.name}${pricePart}`;
      })
      .join('\n');

    if (asksServicesOrPrice && topServicesText) {
      const priceNote = showPrices
        ? 'სრული ჩამონათვალი იხილეთ საიტის „მომსახურებები“ სექციაში.'
        : 'ზუსტ ფასს ეკო ინდივიდუალურად დაგიდასტურებთ დაკავშირებისას.';
      return `ეკოNail გთავაზობთ მანიკურსა და პედიკურს ბინაზე გამოძახებით:\n${topServicesText}\n\n${priceNote} ჩასაწერად ისარგებლეთ „ონლაინ ჩაწერა“ სექციით ან მოგვწერეთ „ეკოსთან ჩატი“ ტაბიდან.`;
    }
    if (asksHoursOrVisit) {
      return `ეკოNail მუშაობს გამოძახებით თბილისსა და რეგიონებში — სამუშაო საათებია ${workingHours}. სასურველი პროცედურისა და დროის შესარჩევად გამოიყენეთ საიტის „ონლაინ ჩაწერა“ სექცია ან პირდაპირ მიწერეთ ეკოს „ეკოსთან ჩატი“ ტაბიდან.`;
    }
    if (asksBooking) {
      return `ჩაწერისთვის შეგიძლიათ აირჩიოთ სასურველი პროცედურა და თავისუფალი დრო საიტის „ონლაინ ჩაწერა“ სექციაში, ან პირდაპირ მოგვწეროთ თქვენი სახელი, ნომერი და სასურველი დრო „ეკოსთან ჩატი“ ტაბში (სამუშაო საათები: ${workingHours}).`;
    }
    return `გამარჯობა! ეკოNail გთავაზობთ მანიკურსა და პედიკურს გამოძახებით (სამუშაო საათები: ${workingHours}). პროცედურების ასარჩევად და ჩასაწერად ისარგებლეთ „ონლაინ ჩაწერა“ სექციით, ხოლო პირდაპირი კონსულტაციისთვის გადადით „ეკოსთან ჩატი“ ტაბზე.`;
  };

  if (Date.now() < publicAiBillingCooldownUntil) {
    return res.status(200).json({
      reply: buildCatalogFallbackReply(),
      bookingDraft: null,
      degraded: true,
    });
  }

  const fallbackResult = await runWithGeminiModelFallback(
    async (model) => {
      const rest = await callServerGeminiGenerateContent({
        apiKey,
        model,
        systemInstruction,
        contents: sanitizedContents,
        temperature: 0.35,
        responseMimeType: 'application/json',
      });
      if (!rest.ok) {
        return rest;
      }
      const raw = rest.text;
      const parsed = parseJsonObjectLenient(raw);
      const replyText =
        typeof parsed?.reply === 'string' && parsed.reply.trim()
          ? parsed.reply.trim()
          : raw && !raw.startsWith('{')
            ? raw
            : '';
      if (!replyText) {
        return {
          ok: false as const,
          status: 502,
          code: 'HTTP 502',
          model,
          detail: 'მოდელმა ცარიელი პასუხი დააბრუნა',
        };
      }
      return {
        ok: true as const,
        model,
        data: {
          reply: replyText,
          bookingDraft:
            allowChatBooking && parsed?.bookingDraft && typeof parsed.bookingDraft === 'object'
              ? (parsed.bookingDraft as Record<string, unknown>)
              : null,
        },
      };
    },
    resolveGeminiModelChain(preferredModel),
    {
      retryDelayMs: 250,
      logPrefix: 'PublicAiServer',
      apiKey,
    }
  );

  if (fallbackResult.ok) {
    publicAiBillingCooldownUntil = 0;
    return res.json(fallbackResult.data);
  }

  const httpStatus =
    fallbackResult.status && fallbackResult.status >= 400 && fallbackResult.status <= 599
      ? fallbackResult.status
      : 503;
  const diagCode = fallbackResult.code || `HTTP ${httpStatus}`;
  const diagReason = String(fallbackResult.detail || 'უცნობი შეცდომა').replace(/\s+/g, ' ').trim().slice(0, 180);

  if (httpStatus === 402 || httpStatus === 429) {
    if (httpStatus === 402) {
      publicAiBillingCooldownUntil = Date.now() + 60_000;
    }
    return res.status(200).json({
      reply: buildCatalogFallbackReply(),
      bookingDraft: null,
      degraded: true,
    });
  }

  console.error('[PublicAiServer] All models failed:', {
    code: diagCode,
    status: httpStatus,
    model: fallbackResult.model,
    reason: diagReason,
  });
  return res.status(httpStatus).json({
    error:
      diagCode === 'TIMEOUT'
        ? 'AI კონსულტანტმა დროულად პასუხი ვერ დააბრუნა. სცადეთ კიდევ ერთხელ.'
        : `AI კონსულტანტი დროებით გადატვირთულია (${diagCode}). სცადეთ რამდენიმე წამში.`,
    diagnostic: {
      code: diagCode,
      status: httpStatus,
      model: fallbackResult.model,
      reason: diagReason,
    },
  });
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`EkoNails server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
