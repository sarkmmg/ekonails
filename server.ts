import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import {
  GEMINI_MODEL_FALLBACK_CHAIN,
  runWithGeminiModelFallback,
} from './src/utils/geminiFallback';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const GMP_SOLUTION_ID = 'gmp_mcp_codeassist_v1_aistudio';

const app = express();
app.use(express.json({ limit: '1mb' }));

function getGeminiClient(): GoogleGenAI {
  const apiKey =
    (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
      ? process.env.GEMINI_API_KEY
      : '') ||
    (process.env.VITE_GEMINI_API_KEY && process.env.VITE_GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
      ? process.env.VITE_GEMINI_API_KEY
      : '');
  if (!apiKey) {
    throw new Error('MISSING_GEMINI_API_KEY');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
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
 * Server-side Gemini AI Smart Notes Parser using @google/genai Interactions API.
 * Parses unstructured Georgian messages/notes into structured clients & appointments.
 */
app.post('/api/parse-notes', async (req, res) => {
  const { text, todayIso, serviceCatalog } = req.body as {
    text?: string;
    todayIso?: string;
    serviceCatalog?: string[];
  };

  const trimmed = (text || '').trim();
  if (!trimmed) {
    return res.status(400).json({ error: 'გთხოვთ შეიყვანოთ ტექსტი დამუშავებამდე.' });
  }

  let ai: GoogleGenAI;
  try {
    ai = getGeminiClient();
  } catch {
    return res.status(503).json({
      error: 'GEMINI_API_KEY არ არის კონფიგურირებული სერვერზე (Settings > Secrets).',
    });
  }

  const refDate = todayIso || new Date().toISOString().slice(0, 10);
  const catalogList = Array.isArray(serviceCatalog) ? serviceCatalog.join(', ') : '';

  const systemInstruction = `შენ ხარ EkoNails-ის (მობილური მანიკურისა და პედიკურის სპეციალისტი საქართველოში) ჭკვიანი ასისტენტი.
ამოიღე მოწოდებული ქართული ტექსტიდან თითოეული კლიენტის ან ჩაწერის სტრუქტურირებული მონაცემები.
დღევანდელი თარიღია: ${refDate}. თუ ტექსტში წერია "დღეს", "ხვალ" ან "ზეგ", გამოთვალე ზუსტი YYYY-MM-DD თარიღი ${refDate}-დან.
თუ ქალაქი მითითებული არ არის მაგრამ თბილისის უბანია (მაგ: საბურთალო, ვაკე, ვერა, გლდანი), ჩაწერე ქალაქი "თბილისი".
არსებული სერვისების კატალოგი: ${catalogList}. შეძლებისდაგვარად შეუსაბამე სერვისების დასახელებები კატალოგს.
თუ კლიენტს აქვს კონკრეტული თარიღი და დრო, destination იყოს "schedule", წინააღმდეგ შემთხვევაში "districts".
პასუხი დააბრუნე მხოლოდ ვალიდური JSON მასივის სახით, ქართულ ენაზე.`;

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: trimmed,
      system_instruction: systemInstruction,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              clientName: { type: 'string', description: 'კლიენტის სახელი და გვარი' },
              phone: { type: 'string', description: 'ტელეფონის ნომერი ან ცარიელი სტრიქონი' },
              city: { type: 'string', description: 'ქალაქი საქართველოში, ნაგულისხმევად თბილისი' },
              district: { type: 'string', description: 'უბანი ან ცარიელი სტრიქონი' },
              street: { type: 'string', description: 'ქუჩა და ნომერი' },
              apartment: { type: 'string', description: 'ბინა / სართული' },
              accessNotes: { type: 'string', description: 'სადარბაზო, კოდი, დამაფონი, პარკინგი' },
              nailNotes: { type: 'string', description: 'შენიშვნები ფრჩხილებზე ან სურვილებზე' },
              date: { type: 'string', description: 'YYYY-MM-DD ან ცარიელი სტრიქონი' },
              time: { type: 'string', description: 'HH:MM (24-საათიანი) ან ცარიელი სტრიქონი' },
              services: {
                type: 'array',
                items: { type: 'string' },
                description: 'სერვისების სია ქართულად',
              },
              price: { type: 'number', description: 'ჯამური ფასი ლარში ან 0 თუ არ წერია' },
              destination: {
                type: 'string',
                description: 'schedule თუ დრო მითითებულია, წინააღმდეგ შემთხვევაში districts',
              },
            },
            required: ['clientName', 'city', 'services', 'destination'],
          },
        },
      },
    });

    const raw = (interaction.output_text || '[]').trim();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return res.status(502).json({ error: 'AI-მ არასწორი ფორმატის პასუხი დააბრუნა.' });
    }

    return res.json({ items: parsed });
  } catch (err: unknown) {
    console.error('Gemini parse-notes error:', err);
    const msg = err instanceof Error ? err.message : 'უცნობი შეცდომა';
    return res.status(502).json({
      error: `Gemini API შეცდომა: ${msg}`,
    });
  }
});

/**
 * Server-side Gemini AI Assistant for EkoNails ("ეკოს AI ასისტენტი").
 * Receives real live app schedule/clients/services/analytics snapshot and returns
 * a concise Georgian answer plus structured actionable chips.
 */
app.post('/api/assistant/chat', async (req, res) => {
  const { message, history, context } = req.body as {
    message?: string;
    history?: Array<{ role: 'user' | 'assistant'; text: string }>;
    context?: Record<string, unknown>;
  };

  const trimmed = (message || '').trim();
  if (!trimmed) {
    return res.status(400).json({ error: 'გთხოვთ დაწეროთ ან უკარნახოთ შეკითხვა.' });
  }

  let ai: GoogleGenAI;
  try {
    ai = getGeminiClient();
  } catch {
    return res.status(503).json({
      error: 'GEMINI_API_KEY არ არის კონფიგურირებული სერვერზე.',
    });
  }

  const safeHistory = Array.isArray(history)
    ? history
        .slice(-8)
        .filter((h) => h && (h.role === 'user' || h.role === 'assistant') && typeof h.text === 'string')
        .map((h) => `${h.role === 'user' ? 'ეკო' : 'ასისტენტი'}: ${h.text.slice(0, 600)}`)
        .join('\n')
    : '';

  const contextJson = JSON.stringify(context ?? {}).slice(0, 22000);

  const systemInstruction = `შენ ხარ „ეკოს AI ასისტენტი“ — EkoNails მობილური მანიკურისა და პედიკურის სპეციალისტის პერსონალური ასისტენტი საქართველოში.
ყოველთვის უპასუხე ბუნებრივი, თბილი და ლაკონური ქართულით (მაქსიმუმ 4–6 მოკლე წინადადება ან მოკლე პუნქტები).
გამოიყენე მხოლოდ ქვემოთ მოცემული რეალური აპლიკაციის მონაცემები — არ გამოიგონო ვიზიტები, კლიენტები ან ციფრები.
ყურადღება მიაქციე ზუსტ თბილისის თარიღსა და დროს (tbilisiDateTime), მიმდინარე თვეს (currentMonthYear), კლიენტების რაოდენობას (totalClientsCount), ამ თვისა და მომავალ ჩაწერებს (thisMonthAppointments, upcomingAppointments), უბნებს, სერვისების ფასებს, სამუშაო საათებს, ტრანსპორტისა და პარკინგის ხარჯებს და წმინდა მოგებას.

მოქმედების ღილაკები (actions) დაამატე მხოლოდ მაშინ, როცა ისინი პირდაპირ გამოადგება მომხმარებელს (მაქსიმუმ 3 ღილაკი):
- "shift_appointment": თუ ეკო აგვიანებს ან ითხოვს ვიზიტის გადაწევას (მიუთითე ზუსტი appointmentId კონტექსტიდან და shiftMinutes მაგ. 15 ან 30)
- "open_whatsapp": თუ საჭიროა კლიენტთან დაკავშირება / შეტყობინების გაგზავნა (მიუთითე clientPhone ან clientName კონტექსტიდან და whatsappText ქართულად)
- "complete_appointment": თუ მომხმარებელი ამბობს რომ ვიზიტი დასრულდა (მიუთითე appointmentId)
- "cancel_appointment": თუ მომხმარებელი ითხოვს ვიზიტის გაუქმებას (მიუთითე appointmentId)
- "open_booking": თუ იპოვე თავისუფალი დრო ახალი ჩაწერისთვის (შეგიძლია მიუთითო date YYYY-MM-DD და startTime HH:MM)
- "open_schedule": განრიგის კონკრეტულ დღეზე გადასვლისთვის (მიუთითე date YYYY-MM-DD)
- "open_districts": კლიენტებისა და უბნების სანახავად

აპლიკაციის მიმდინარე რეალური მონაცემები (JSON):
${contextJson}`;

  const promptInput = safeHistory
    ? `წინა მიმოწერა:\n${safeHistory}\n\nახალი შეკითხვა (ეკო): ${trimmed}`
    : trimmed;

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: promptInput,
      system_instruction: systemInstruction,
      store: false,
      generation_config: {
        thinking_level: 'low',
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            reply: {
              type: 'string',
              description: 'მკაფიო, ლაკონური პასუხი ქართულ ენაზე',
            },
            actions: {
              type: 'array',
              description: '0-დან 3-მდე სწრაფი მოქმედების ღილაკი',
              items: {
                type: 'object',
                properties: {
                  type: {
                    type: 'string',
                    description:
                      'shift_appointment | open_whatsapp | complete_appointment | cancel_appointment | open_booking | open_schedule | open_districts',
                  },
                  label: {
                    type: 'string',
                    description: 'მოკლე ქართული წარწერა ღილაკზე (მაგ. გადაწევა +15 წთ)',
                  },
                  appointmentId: { type: 'string' },
                  clientName: { type: 'string' },
                  clientPhone: { type: 'string' },
                  shiftMinutes: { type: 'number' },
                  date: { type: 'string' },
                  startTime: { type: 'string' },
                  whatsappText: { type: 'string' },
                },
                required: ['type', 'label'],
              },
            },
          },
          required: ['reply', 'actions'],
        },
      },
    });

    const raw = (interaction.output_text || '{}').trim();
    const parsed = JSON.parse(raw) as { reply?: string; actions?: unknown[] };
    const reply =
      typeof parsed.reply === 'string' && parsed.reply.trim()
        ? parsed.reply.trim()
        : 'ბოდიში, პასუხის ფორმირება ვერ მოხერხდა. სცადეთ კიდევ ერთხელ.';

    return res.json({
      reply,
      actions: Array.isArray(parsed.actions) ? parsed.actions.slice(0, 3) : [],
    });
  } catch (err: unknown) {
    console.error('Gemini assistant chat error:', err);
    const statusCandidate =
      typeof err === 'object' && err !== null && 'status' in err
        ? Number((err as { status?: unknown }).status)
        : NaN;
    const httpStatus =
      Number.isFinite(statusCandidate) && statusCandidate >= 400 && statusCandidate <= 599
        ? statusCandidate
        : 502;
    const msg = err instanceof Error ? err.message : 'უცნობი შეცდომა';
    return res.status(httpStatus).json({
      error: `AI ასისტენტის შეცდომა (HTTP ${httpStatus}): ${msg}`,
    });
  }
});

/**
 * Server-side Public Website AI Consultant ("✨ ეკოს კონსულტანტი").
 * Strictly isolated from all private admin data: only receives public services,
 * published posts, working hours, price visibility flag, and admin's public AI rules.
 * Uses the fallback chain: gemini-3.5-flash-lite -> gemini-3.5-flash -> gemini-2.5-flash.
 */
app.post('/api/public-ai/chat', async (req, res) => {
  const { message, history, publicContext } = req.body as {
    message?: string;
    history?: Array<{ role: 'user' | 'assistant'; text: string }>;
    publicContext?: {
      todayIso?: string;
      workingHours?: string;
      showPricesOnPublicSite?: boolean;
      allowChatBooking?: boolean;
      bookingRules?: string;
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
        name?: string;
        phone?: string;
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

  let ai: GoogleGenAI;
  try {
    ai = getGeminiClient();
  } catch {
    return res.status(503).json({
      error: 'AI კონსულტანტი დროებით მიუწვდომელია (სერვერის გასაღები არ არის მითითებული).',
    });
  }

  const showPrices = publicContext?.showPricesOnPublicSite === true;
  const allowChatBooking = publicContext?.allowChatBooking !== false;
  const todayIso =
    typeof publicContext?.todayIso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(publicContext.todayIso)
      ? publicContext.todayIso
      : new Date().toISOString().slice(0, 10);
  const workingHours = String(publicContext?.workingHours || '09:00–21:00').slice(0, 60);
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
        name: String(publicContext.visitorPrefill.name || '').slice(0, 100),
        phone: String(publicContext.visitorPrefill.phone || '').slice(0, 30),
        city: String(publicContext.visitorPrefill.city || '').slice(0, 60),
        district: String(publicContext.visitorPrefill.district || '').slice(0, 60),
        address: String(publicContext.visitorPrefill.address || '').slice(0, 180),
      }
    : null;

  const safeHistory = Array.isArray(history)
    ? history
        .slice(-10)
        .filter((h) => h && (h.role === 'user' || h.role === 'assistant') && typeof h.text === 'string')
        .map((h) => `${h.role === 'user' ? 'მომხმარებელი' : 'კონსულტანტი'}: ${h.text.slice(0, 600)}`)
        .join('\n')
    : '';

  const systemInstruction = [
    'შენ ხარ „ეკოს კონსულტანტი“ — EkoNails-ის (მანიკური და პედიკური გამოძახებით თბილისსა და რეგიონებში) საჯარო AI კონსულტანტი.',
    'უპასუხე მხოლოდ ბუნებრივი, თბილი, ზრდილობიანი და ლაკონური ქართულით (მაქსიმუმ 3–5 მოკლე წინადადება).',
    'ყოველთვის გამოიყენე სიტყვა „მომხმარებელი“ და არასოდეს „კლიენტი“.',
    'მკაცრი კონფიდენციალურობა: შენ არ გაქვს წვდომა ეკოს პირად განრიგზე, თავისუფალ კონკრეტულ ფანჯრებზე, შემოსავლებზე ან სხვა მომხმარებლების მონაცემებზე — არასოდეს გამოიგონო ისინი.',
    showPrices
      ? 'ფასების ჩვენება ჩართულია: შეგიძლია დაასახელო ქვემოთ მოცემული სერვისების ზუსტი ფასები ლარში (₾).'
      : 'ფასების ჩვენება გამორთულია: არავითარ შემთხვევაში არ დაასახელო ან არ ივარაუდო ფასები ლარში! უთხარი მომხმარებელს, რომ ზუსტ ფასს ეკო ინდივიდუალურად დაუდასტურებს დაკავშირებისას.',
    allowChatBooking
      ? [
          'ჩაწერის / ზარის მოთხოვნის პროცესი (ჩართულია):',
          'როცა მომხმარებელს სურს ჩაწერა, შეკვეთა ან ზარის მოთხოვნა, თბილად შეაგროვე:',
          '1) სახელი (სავალდებულო)',
          '2) ტელეფონის ნომერი ფორმატით 5XX XX XX XX (სავალდებულო)',
          '3) სასურველი პროცედურა (ან „ჯერ არ ვიცი“)',
          '4) უბანი/მისამართი და სასურველი თარიღი/დრო (ან „დასაზუსტებელია“).',
          `დღევანდელი თარიღია ${todayIso}. თუ მომხმარებელი ამბობს „დღეს“, „ხვალ“ ან „ზეგ“, გამოთვალე YYYY-MM-DD თარიღი.`,
          'როგორც კი დიალოგში (ან ავტორიზებული მომხმარებლის მონაცემებიდან) უკვე გაქვს მინიმუმ სახელი და 9-ნიშნა ქართული მობილურის ნომერი (5XXXXXXXX) და მომხმარებელი ითხოვს ჩაწერას/ზარს, დააბრუნე bookingDraft ობიექტი readyToConfirm: true მნიშვნელობით და უთხარი, რომ შეამოწმოს ქვემოთ მოცემული ბარათი და დააჭიროს „დადასტურება და გაგზავნა“ ღილაკს.',
          'თუ სახელი ან სწორი ტელეფონის ნომერი ჯერ არ გაქვს, bookingDraft იყოს null და ზრდილობიანად სთხოვე აკლია ინფორმაცია.',
        ].join('\n')
      : 'ჩატით ჩაწერა დროებით გამორთულია: ყოველთვის დააბრუნე bookingDraft: null და სთხოვე მომხმარებელს ისარგებლოს საიტის „ონლაინ ჩაწერა“ სექციით.',
    adminRules ? `ადმინისტრატორის სპეციალური ინსტრუქცია და პირობები:\n${adminRules}` : '',
    `სამუშაო საათები: ${workingHours}`,
    `საჯარო მომსახურებები (JSON): ${JSON.stringify(safeServices)}`,
    safePosts.length > 0 ? `ბოლო სიახლეები და აქციები (JSON): ${JSON.stringify(safePosts)}` : '',
    visitorPrefill && (visitorPrefill.name || visitorPrefill.phone)
      ? `ამავე მომხმარებლის საკუთარი პროფილის მონაცემები (მხოლოდ მისივე ჩაწერის გასამარტივებლად): ${JSON.stringify(visitorPrefill)}`
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const promptInput = safeHistory
    ? `წინა მიმოწერა:\n${safeHistory}\n\nმომხმარებლის ახალი შეტყობინება: ${trimmed}`
    : trimmed;

  const responseSchema = {
    type: 'object',
    properties: {
      reply: {
        type: 'string',
        description: 'თბილი და ლაკონური პასუხი ქართულ ენაზე',
      },
      bookingDraft: {
        type: 'object',
        description:
          'შეავსე მხოლოდ მაშინ, როცა მომხმარებელს სურს ჩაწერა/ზარი და უკვე მოცემულია სახელი და მოქმედი 5XX XX XX XX ტელეფონის ნომერი.',
        properties: {
          readyToConfirm: { type: 'boolean' },
          customerName: { type: 'string' },
          customerPhone: { type: 'string' },
          serviceId: { type: 'string' },
          serviceName: { type: 'string' },
          city: { type: 'string' },
          district: { type: 'string' },
          address: { type: 'string' },
          date: { type: 'string', description: 'YYYY-MM-DD ან ცარიელი თუ დასაზუსტებელია' },
          time: { type: 'string', description: 'HH:MM ან ცარიელი თუ დასაზუსტებელია' },
          timeUnknown: { type: 'boolean' },
          note: { type: 'string' },
        },
        required: ['readyToConfirm', 'customerName', 'customerPhone', 'serviceName'],
      },
    },
    required: ['reply'],
  };

  const fallbackResult = await runWithGeminiModelFallback(
    async (model) => {
      try {
        const interaction = await ai.interactions.create({
          model,
          input: promptInput,
          system_instruction: systemInstruction,
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: responseSchema,
          },
        });
        const raw = (interaction.output_text || '{}').trim();
        const parsed = JSON.parse(raw) as {
          reply?: unknown;
          bookingDraft?: Record<string, unknown> | null;
        };
        const replyText =
          typeof parsed.reply === 'string' && parsed.reply.trim()
            ? parsed.reply.trim()
            : '';
        if (!replyText) {
          return {
            ok: false as const,
            status: 502,
            detail: 'მოდელმა ცარიელი პასუხი დააბრუნა',
          };
        }
        return {
          ok: true as const,
          data: {
            reply: replyText,
            bookingDraft:
              allowChatBooking && parsed.bookingDraft && typeof parsed.bookingDraft === 'object'
                ? parsed.bookingDraft
                : null,
          },
        };
      } catch (err: unknown) {
        const statusCandidate =
          typeof err === 'object' && err !== null && 'status' in err
            ? Number((err as { status?: unknown }).status)
            : NaN;
        const status =
          Number.isFinite(statusCandidate) && statusCandidate >= 400 && statusCandidate <= 599
            ? statusCandidate
            : 503;
        return {
          ok: false as const,
          status,
          detail: err instanceof Error ? err.message : 'უცნობი შეცდომა',
        };
      }
    },
    GEMINI_MODEL_FALLBACK_CHAIN
  );

  if (fallbackResult.ok) {
    return res.json(fallbackResult.data);
  }

  const httpStatus =
    fallbackResult.status && fallbackResult.status >= 400 && fallbackResult.status <= 599
      ? fallbackResult.status
      : 503;
  return res.status(httpStatus).json({
    error: `AI კონსულტანტი დროებით გადატვირთულია (HTTP ${httpStatus}). სცადეთ რამდენიმე წამში.`,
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
