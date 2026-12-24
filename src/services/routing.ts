import { RouteEstimate, TransportMode } from '../types';
import { estimateOfflineRoute, haversineKm } from '../utils/scheduling';
import {
  GEORGIA_CITIES,
  GEORGIA_DISTRICTS,
  GEORGIA_STREETS,
} from '../data/georgiaLocations';
import { isClientMapsKeyConfigured } from '../utils/firebaseConfig';
import { DEFAULT_BACKEND_API_URL } from '../utils/cmsUtils';
import {
  buildExactGoogleMapsSearchUrl,
  buildGoogleMapsMiniEmbedUrl,
} from '../utils/uiHelpers';

export interface PlaceSuggestion {
  id: string;
  mainText: string;
  secondaryText: string;
  source: 'live' | 'offline';
  city?: string;
  district?: string;
  lat?: number;
  lng?: number;
}

export interface ResolvedPlaceAddress {
  street: string;
  city: string;
  district: string;
  lat?: number;
  lng?: number;
}

// In-memory session cache & failure latches (halts on 429/403/400 without retrying)
const routeCache = new Map<string, RouteEstimate>();
let mapsRouteBlocked = false;
let mapsAutocompleteBlocked = false;
let mapsPlaceDetailsBlocked = false;

function getMapsProxyUrls(path: string): string[] {
  const urls: string[] = [path];
  const envBase = (
    (import.meta.env.VITE_API_BASE_URL as string | undefined) ||
    (import.meta.env.VITE_BACKEND_URL as string | undefined) ||
    ''
  )
    .trim()
    .replace(/\/+$/, '');
  const remoteBase = envBase || DEFAULT_BACKEND_API_URL;
  if (typeof window !== 'undefined') {
    const origin = window.location.origin.replace(/\/+$/, '');
    if (remoteBase && remoteBase !== origin) {
      urls.push(`${remoteBase}${path}`);
    }
  } else if (remoteBase) {
    urls.push(`${remoteBase}${path}`);
  }
  return urls;
}

async function postMapsProxyJson(path: string, body: unknown): Promise<Response | null> {
  const urls = getMapsProxyUrls(path);
  let lastRes: Response | null = null;
  for (const url of urls) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (res.status === 429 || res.status === 403 || res.status === 400) {
        return res;
      }
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        return res;
      }
      lastRes = res;
    } catch {
      // Try next candidate URL (e.g. Render backend when frontend is static)
    }
  }
  return lastRes;
}

const CITY_ALIAS_MAP: Record<string, string> = {
  tbilisi: 'თბილისი',
  rustavi: 'რუსთავი',
  batumi: 'ბათუმი',
  kutaisi: 'ქუთაისი',
  mtskheta: 'მცხეთა',
  gori: 'გორი',
  telavi: 'თელავი',
  marneuli: 'მარნეული',
  gardabani: 'გარდაბანი',
  borjomi: 'ბორჯომი',
  zugdidi: 'ზუგდიდი',
  poti: 'ფოთი',
  kobuleti: 'ქობულეთი',
  khashuri: 'ხაშური',
  samtredia: 'სამტრედია',
  zestafoni: 'ზესტაფონი',
  senaki: 'სენაკი',
  ozurgeti: 'ოზურგეთი',
  akhaltsikhe: 'ახალციხე',
  tskaltubo: 'წყალტუბო',
  kaspi: 'კასპი',
  sagarejo: 'საგარეჯო',
  gurjaani: 'გურჯაანი',
  sighnaghi: 'სიღნაღი',
  kvareli: 'ყვარელი',
  lagodekhi: 'ლაგოდეხი',
  dusheti: 'დუშეთი',
  bakuriani: 'ბაკურიანი',
  gudauri: 'გუდაური',
  mestia: 'მესტია',
  bolnisi: 'ბოლნისი',
  tetritskaro: 'თეთრიწყარო',
};

const DISTRICT_ALIAS_MAP: Record<string, string> = {
  vake: 'ვაკე',
  saburtalo: 'საბურთალო',
  vera: 'ვერა',
  mtatsminda: 'მთაწმინდა',
  sololaki: 'სოლოლაკი',
  didube: 'დიდუბე',
  chugureti: 'ჩუღურეთი',
  chughureti: 'ჩუღურეთი',
  nadzaladevi: 'ნაძალადევი',
  isani: 'ისანი',
  samgori: 'სამგორი',
  krtsanisi: 'კრწანისი',
  gldani: 'გლდანი',
  temqa: 'თემქა',
  temka: 'თემქა',
  mukhiani: 'მუხიანი',
  avchala: 'ავჭალა',
  dighomi: 'დიღმის მასივი',
  digomi: 'დიღმის მასივი',
  'didi dighomi': 'დიდი დიღომი',
  'didi digomi': 'დიდი დიღომი',
  vashlijvari: 'ვაშლიჯვარი',
  nutsubidze: 'ნუცუბიძის პლატო',
  bagebi: 'ბაგები',
  lisi: 'ლისი',
  ortachala: 'ორთაჭალა',
  avlabari: 'ავლაბარი',
  varketili: 'ვარკეთილი',
  vazisubani: 'ვაზისუბანი',
  lilo: 'ლილო',
  ponichala: 'ფონიჭალა',
  sanzona: 'სანზონა',
  lotkini: 'ლოტკინი',
  kukia: 'კუკია',
  elia: 'ელია',
  okrokana: 'ოქროყანა',
  tsavkisi: 'წავკისი',
  kojori: 'კოჯორი',
  tskneti: 'წყნეთი',
  tabakhmela: 'ტაბახმელა',
  'old tbilisi': 'სოლოლაკი',
  'ძველი თბილისი': 'სოლოლაკი',
  'ვაკის რაიონი': 'ვაკე',
  'საბურთალოს რაიონი': 'საბურთალო',
  'მთაწმინდის რაიონი': 'მთაწმინდა',
  'დიდუბის რაიონი': 'დიდუბე',
  'ჩუღურეთის რაიონი': 'ჩუღურეთი',
  'ნაძალადევის რაიონი': 'ნაძალადევი',
  'ისნის რაიონი': 'ისანი',
  'სამგორის რაიონი': 'სამგორი',
  'კრწანისის რაიონი': 'კრწანისი',
  'გლდანის რაიონი': 'გლდანი',
};

function canonicalizeCityKa(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  if (CITY_ALIAS_MAP[lower]) return CITY_ALIAS_MAP[lower];
  for (const c of GEORGIA_CITIES) {
    if (lower === c.name.toLowerCase() || lower.includes(c.name.toLowerCase())) {
      return c.name;
    }
  }
  for (const [alias, kaName] of Object.entries(CITY_ALIAS_MAP)) {
    if (lower.includes(alias)) return kaName;
  }
  return trimmed;
}

function canonicalizeDistrictKa(raw: string, city?: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  if (DISTRICT_ALIAS_MAP[lower]) return DISTRICT_ALIAS_MAP[lower];
  const scoped = city
    ? GEORGIA_DISTRICTS.filter((d) => d.city.toLowerCase() === city.trim().toLowerCase())
    : GEORGIA_DISTRICTS;
  const searchPool = scoped.length > 0 ? scoped : GEORGIA_DISTRICTS;
  for (const d of searchPool) {
    const dLower = d.name.toLowerCase();
    if (lower === dLower || lower.includes(dLower) || dLower.includes(lower)) {
      return d.name;
    }
  }
  for (const [alias, kaName] of Object.entries(DISTRICT_ALIAS_MAP)) {
    if (lower.includes(alias)) return kaName;
  }
  return trimmed;
}

function findNearestDistrictByCoords(
  lat: number,
  lng: number,
  city?: string
): { city: string; district: string } | null {
  const cityClean = (city || '').trim().toLowerCase();
  const pool = cityClean
    ? GEORGIA_DISTRICTS.filter((d) => d.city.toLowerCase() === cityClean)
    : GEORGIA_DISTRICTS;
  const list = pool.length > 0 ? pool : GEORGIA_DISTRICTS;
  let best: { city: string; district: string; km: number } | null = null;
  for (const d of list) {
    const km = haversineKm(lat, lng, d.lat, d.lng);
    if (!best || km < best.km) {
      best = { city: d.city, district: d.name, km };
    }
  }
  if (best && best.km <= 4.5) {
    return { city: best.city, district: best.district };
  }
  return null;
}

function preserveTypedStreetNumber(selectedStreet: string, typedInput?: string): string {
  const cleanSelected = selectedStreet.trim();
  if (!cleanSelected) return (typedInput || '').trim();
  // If selected suggestion already has a street/house number, keep it as-is
  if (/\d/.test(cleanSelected)) return cleanSelected;
  const typed = (typedInput || '').trim();
  const trailingNum = typed.match(/(?:\s+|№|N|#)(\d+[A-Za-zა-ჰ\-\/]*)$/);
  if (trailingNum && trailingNum[1]) {
    return `${cleanSelected} ${trailingNum[1]}`;
  }
  return cleanSelected;
}

export function extractCityDistrictFromSuggestion(
  item: PlaceSuggestion,
  typedInput?: string
): ResolvedPlaceAddress {
  let city = canonicalizeCityKa(item.city || '');
  let district = canonicalizeDistrictKa(item.district || '', city);
  const mainLower = item.mainText.trim().toLowerCase();

  // Check offline street catalog for exact/substring street match
  if (!city || !district) {
    const matchedStreet = GEORGIA_STREETS.find((s) => {
      const sLower = s.name.toLowerCase();
      return mainLower === sLower || mainLower.includes(sLower) || sLower.includes(mainLower);
    });
    if (matchedStreet) {
      if (!city) city = matchedStreet.city;
      if (!district) district = matchedStreet.district;
    }
  }

  // Parse secondaryText (e.g. "თბილისი, ვაკე" or "Vake, Tbilisi, Georgia")
  if (item.secondaryText) {
    const parts = item.secondaryText
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean);
    for (const part of parts) {
      const lower = part.toLowerCase();
      if (lower === 'საქართველო' || lower === 'georgia') continue;
      if (!city) {
        const maybeCity = canonicalizeCityKa(part);
        if (GEORGIA_CITIES.some((c) => c.name === maybeCity)) {
          city = maybeCity;
          continue;
        }
      }
      if (!district) {
        const maybeDist = canonicalizeDistrictKa(part, city);
        if (GEORGIA_DISTRICTS.some((d) => d.name === maybeDist)) {
          district = maybeDist;
          if (!city) {
            const owner = GEORGIA_DISTRICTS.find((d) => d.name === maybeDist);
            if (owner) city = owner.city;
          }
        }
      }
    }
  }

  return {
    street: preserveTypedStreetNumber(item.mainText, typedInput),
    city,
    district,
    lat: item.lat,
    lng: item.lng,
  };
}

export async function resolvePlaceAddressComponents(
  item: PlaceSuggestion,
  sessionToken: string,
  typedInput?: string
): Promise<ResolvedPlaceAddress> {
  const local = extractCityDistrictFromSuggestion(item, typedInput);

  // Only call server-side Place Details proxy for live Google predictions with a valid Place ID
  if (
    item.source !== 'live' ||
    mapsPlaceDetailsBlocked ||
    !item.id ||
    !/^[A-Za-z0-9_-]{8,}$/.test(item.id)
  ) {
    return local;
  }

  try {
    const res = await postMapsProxyJson('/api/maps/place-details', {
      placeId: item.id,
      sessionToken,
    });
    if (!res) return local;
    if (res.status === 429 || res.status === 403 || res.status === 400) {
      mapsPlaceDetailsBlocked = true;
      return local;
    }
    if (!res.ok) return local;

    const data = (await res.json()) as {
      configured?: boolean;
      result?: {
        street?: string;
        city?: string;
        district?: string;
        formattedAddress?: string;
        lat?: number;
        lng?: number;
      } | null;
    };

    if (!data.configured || !data.result) return local;
    const r = data.result;

    let city = canonicalizeCityKa(r.city || '') || local.city;
    let district = canonicalizeDistrictKa(r.district || '', city) || local.district;

    // Google Places in Georgia frequently omits sublocality; use coordinates to resolve exact Tbilisi district
    if (
      !district &&
      typeof r.lat === 'number' &&
      typeof r.lng === 'number' &&
      Number.isFinite(r.lat) &&
      Number.isFinite(r.lng)
    ) {
      const nearest = findNearestDistrictByCoords(r.lat, r.lng, city);
      if (nearest) {
        district = nearest.district;
        if (!city) city = nearest.city;
      }
    }

    const bestStreet = preserveTypedStreetNumber(r.street || item.mainText, typedInput);
    return {
      street: bestStreet,
      city,
      district,
      lat: typeof r.lat === 'number' ? r.lat : local.lat,
      lng: typeof r.lng === 'number' ? r.lng : local.lng,
    };
  } catch {
    return local;
  }
}

export async function checkMapsApiStatus(): Promise<boolean> {
  const clientKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;
  if (isClientMapsKeyConfigured(clientKey)) {
    return true;
  }
  try {
    const res = await fetch('/api/maps/status');
    if (!res.ok) return false;
    const data = (await res.json()) as { configured?: boolean };
    return Boolean(data.configured);
  } catch {
    return false;
  }
}

export async function fetchPlaceAutocomplete(params: {
  input: string;
  city?: string;
  type: 'city' | 'district' | 'street';
  sessionToken: string;
}): Promise<PlaceSuggestion[]> {
  if (mapsAutocompleteBlocked || params.input.trim().length < 2) {
    return [];
  }

  try {
    const res = await postMapsProxyJson('/api/maps/autocomplete', params);
    if (!res) return [];

    if (res.status === 429 || res.status === 403 || res.status === 400) {
      mapsAutocompleteBlocked = true;
      return [];
    }

    if (!res.ok) return [];
    const data = (await res.json()) as {
      configured?: boolean;
      predictions?: Array<{ placeId: string; mainText: string; secondaryText: string }>;
    };

    if (!data.configured || !Array.isArray(data.predictions)) return [];
    return data.predictions.map((p) => ({
      id: p.placeId || p.mainText,
      mainText: p.mainText,
      secondaryText: p.secondaryText,
      source: 'live' as const,
    }));
  } catch {
    return [];
  }
}

export async function computeRouteWithFallback(
  origin: { lat: number; lng: number },
  destination: { lat: number; lng: number },
  mode: TransportMode
): Promise<RouteEstimate> {
  const key = `${origin.lat.toFixed(4)},${origin.lng.toFixed(4)}->${destination.lat.toFixed(4)},${destination.lng.toFixed(4)}:${mode}`;
  const cached = routeCache.get(key);
  if (cached) return cached;

  const fallback = estimateOfflineRoute(origin, destination, mode);
  if (mapsRouteBlocked) {
    routeCache.set(key, fallback);
    return fallback;
  }

  try {
    const res = await fetch('/api/maps/route', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ origin, destination, mode }),
    });

    if (res.status === 429 || res.status === 403 || res.status === 400) {
      mapsRouteBlocked = true;
      routeCache.set(key, fallback);
      return fallback;
    }

    if (res.ok) {
      const data = (await res.json()) as { configured?: boolean; route?: RouteEstimate | null };
      if (data.configured && data.route) {
        routeCache.set(key, data.route);
        return data.route;
      }
    }
  } catch {
    // Fall back silently to offline Georgia coordinate estimation
  }

  routeCache.set(key, fallback);
  return fallback;
}

export interface ReverseGeocodeResult {
  address: string;
  city: string;
  district: string;
  source: 'google' | 'offline';
}

export async function reverseGeocodeCoords(
  lat: number,
  lng: number
): Promise<ReverseGeocodeResult> {
  // 1. Try server-side Maps proxy first (works whenever GOOGLE_MAPS_API_KEY is configured on server)
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const res = await fetch('/api/maps/reverse-geocode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lat, lng }),
        signal: controller.signal,
      });
      if (res.ok) {
        const data = (await res.json()) as {
          configured?: boolean;
          result?: { address?: string; city?: string; district?: string } | null;
        };
        if (data.configured && data.result && (data.result.address || data.result.city || data.result.district)) {
          return {
            address: (data.result.address || '').slice(0, 240),
            city: (data.result.city || '').slice(0, 80),
            district: (data.result.district || '').slice(0, 80),
            source: 'google',
          };
        }
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {
    // Static/APK or offline environment — continue to client key or offline fallback
  }

  // 2. Try direct client key if configured (e.g., Capacitor Android APK)
  const clientKey = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim();

  if (isClientMapsKeyConfigured(clientKey) && clientKey) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const url = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${encodeURIComponent(
        `${lat},${lng}`
      )}&language=ka&key=${encodeURIComponent(clientKey)}`;
      const res = await fetch(url, { signal: controller.signal });
      if (res.ok) {
        const data = (await res.json()) as {
          status?: string;
          results?: Array<{
            formatted_address?: string;
            address_components?: Array<{ long_name: string; types: string[] }>;
          }>;
        };
        const top = data.results?.[0];
        if (data.status === 'OK' && top) {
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
          return {
            address: (streetAddr || top.formatted_address || '').slice(0, 240),
            city: city.slice(0, 80),
            district: district.slice(0, 80),
            source: 'google',
          };
        }
      }
    } catch {
      // Fall back cleanly to offline nearest district/city lookup
    } finally {
      clearTimeout(timer);
    }
  }

  // Offline fallback: pick nearest known Georgian district (within 8 km) or city (within 25 km)
  let bestDist: { city: string; district: string; km: number } | null = null;
  for (const d of GEORGIA_DISTRICTS) {
    const km = haversineKm(lat, lng, d.lat, d.lng);
    if (!bestDist || km < bestDist.km) {
      bestDist = { city: d.city, district: d.name, km };
    }
  }
  if (bestDist && bestDist.km <= 8) {
    return {
      address: `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
      city: bestDist.city,
      district: bestDist.district,
      source: 'offline',
    };
  }

  let bestCity: { city: string; km: number } | null = null;
  for (const c of GEORGIA_CITIES) {
    const km = haversineKm(lat, lng, c.lat, c.lng);
    if (!bestCity || km < bestCity.km) {
      bestCity = { city: c.name, km };
    }
  }
  if (bestCity && bestCity.km <= 25) {
    return {
      address: `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
      city: bestCity.city,
      district: '',
      source: 'offline',
    };
  }

  return {
    address: `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
    city: '',
    district: '',
    source: 'offline',
  };
}

export function buildGoogleMapsNavUrl(
  city?: string,
  district?: string,
  street?: string
): string {
  return buildExactGoogleMapsSearchUrl(city, district, street);
}

export { buildGoogleMapsMiniEmbedUrl };

export function sanitizePhoneForLink(phone: string): string {
  const cleaned = phone.replace(/[^\d+]/g, '');
  if (!cleaned) return '';
  if (cleaned.startsWith('+')) return cleaned;
  if (cleaned.startsWith('995')) return `+${cleaned}`;
  if (cleaned.startsWith('5') && cleaned.length === 9) return `+995${cleaned}`;
  return cleaned;
}

export function buildTelUrl(phone: string): string {
  const normalized = sanitizePhoneForLink(phone);
  return normalized ? `tel:${normalized}` : '#';
}

export function buildWhatsAppUrl(phone: string, message: string): string {
  const digits = sanitizePhoneForLink(phone).replace(/\+/g, '');
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export function buildSmsUrl(phone: string, message: string): string {
  const normalized = sanitizePhoneForLink(phone);
  return `sms:${normalized}?body=${encodeURIComponent(message)}`;
}
