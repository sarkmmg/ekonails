import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const GMP_SOLUTION_ID = 'gmp_mcp_codeassist_v1_aistudio';

const app = express();
app.use(express.json({ limit: '1mb' }));

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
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
