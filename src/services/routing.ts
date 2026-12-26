import { RouteEstimate, TransportMode } from '../types';
import {
  estimateOfflineRoute,
  haversineKm,
  isGenericCityCenterCoords,
} from '../utils/scheduling';
import {
  GEORGIA_CITIES,
  GEORGIA_DISTRICTS,
  GEORGIA_STREETS,
} from '../data/georgiaLocations';
import { isClientMapsKeyConfigured } from '../utils/firebaseConfig';
import { buildGoogleMapsMiniEmbedUrl } from '../utils/uiHelpers';

// Maps proxy routes (/api/maps/*) are hosted by server.ts on ekonails.onrender.com,
// NOT on the WhatsApp/Telegram companion service (ekonails-app.onrender.com).
const DEFAULT_MAPS_PROXY_ORIGIN = 'https://ekonails.onrender.com';

export interface PlaceSuggestion {
  id: string;
  mainText: string;
  secondaryText: string;
  source: 'live' | 'mapbox' | 'nominatim' | 'offline';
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

export interface GeocodedWaypointResult {
  lat: number;
  lng: number;
  city: string;
  district: string;
  street: string;
  precision: 'geocoded_address' | 'district' | 'city_fallback';
}

// In-memory session cache & failure latches (halts on 429/403/400 without retrying)
const routeCache = new Map<string, RouteEstimate>();
const mapboxAutocompleteCache = new Map<string, { ts: number; items: PlaceSuggestion[] }>();
const nominatimAutocompleteCache = new Map<string, { ts: number; items: PlaceSuggestion[] }>();
const geocodeMemCache = new Map<string, { ts: number; result: GeocodedWaypointResult | null }>();
let mapsRouteBlocked = false;
let mapsAutocompleteBlocked = false;
let mapsPlaceDetailsBlocked = false;
let browserGooglePlacesBlocked = false;
let mapboxAutocompleteBlocked = false;

const GEOCODE_LS_KEY = 'ekonails_geocode_cache_v1';
const GEOCODE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const GEOCODE_MISS_TTL_MS = 10 * 60 * 1000;

interface StoredGeocodeEntry {
  ts: number;
  result: GeocodedWaypointResult;
}

function readGeocodeLsCache(): Record<string, StoredGeocodeEntry> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(GEOCODE_LS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, StoredGeocodeEntry>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeGeocodeLsCache(key: string, result: GeocodedWaypointResult): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const map = readGeocodeLsCache();
    map[key] = { ts: Date.now(), result };
    const entries = Object.entries(map);
    if (entries.length > 150) {
      entries.sort((a, b) => b[1].ts - a[1].ts);
      const trimmed: Record<string, StoredGeocodeEntry> = {};
      for (const [k, v] of entries.slice(0, 150)) {
        trimmed[k] = v;
      }
      localStorage.setItem(GEOCODE_LS_KEY, JSON.stringify(trimmed));
    } else {
      localStorage.setItem(GEOCODE_LS_KEY, JSON.stringify(map));
    }
  } catch {
    // Ignore storage quota errors
  }
}

function getMapsProxyUrls(path: string): string[] {
  const urls: string[] = [];
  const envBase = (
    (import.meta.env.VITE_MAPS_API_BASE_URL as string | undefined) ||
    (import.meta.env.VITE_API_BASE_URL as string | undefined) ||
    ''
  )
    .trim()
    .replace(/\/+$/, '');
  const remoteBase = envBase || DEFAULT_MAPS_PROXY_ORIGIN;

  if (typeof window !== 'undefined') {
    const origin = window.location.origin.replace(/\/+$/, '');
    const isCapacitorOrigin =
      origin === 'capacitor://localhost' ||
      origin === 'http://localhost' ||
      origin === 'https://localhost';
    if (!isCapacitorOrigin) {
      urls.push(path);
    }
    if (remoteBase && remoteBase !== origin) {
      urls.push(`${remoteBase}${path}`);
    }
    if (urls.length === 0) {
      urls.push(path);
    }
  } else {
    urls.push(path);
    if (remoteBase) {
      urls.push(`${remoteBase}${path}`);
    }
  }
  return urls;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 4500,
  externalSignal?: AbortSignal
): Promise<Response> {
  const controller = new AbortController();
  const handleExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', handleExternalAbort, { once: true });
    }
  }
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', handleExternalAbort);
    }
  }
}

async function postMapsProxyJson(
  path: string,
  body: unknown,
  timeoutMs = 4000,
  signal?: AbortSignal
): Promise<Response | null> {
  const urls = getMapsProxyUrls(path);
  let idToken: string | null = null;
  try {
    const { getCurrentFirebaseIdToken } = await import('./firebase');
    idToken = await getCurrentFirebaseIdToken();
  } catch {
    idToken = null;
  }
  let lastRes: Response | null = null;
  for (const url of urls) {
    if (signal?.aborted) return null;
    try {
      const res = await fetchWithTimeout(
        url,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
          },
          body: JSON.stringify(body),
        },
        timeoutMs,
        signal
      );
      if (res.status === 429 || res.status === 403 || res.status === 400) {
        return res;
      }
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        return res;
      }
      lastRes = res;
    } catch {
      if (signal?.aborted) return null;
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
  'დიღმის მასივი': 'დიღმის მასივი',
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

interface NominatimAddressObj {
  road?: string;
  pedestrian?: string;
  footway?: string;
  residential?: string;
  path?: string;
  square?: string;
  house_number?: string;
  suburb?: string;
  quarter?: string;
  neighbourhood?: string;
  city_district?: string;
  borough?: string;
  city?: string;
  town?: string;
  village?: string;
  municipality?: string;
  state?: string;
}

interface NominatimItem {
  place_id?: number | string;
  lat?: string;
  lon?: string;
  display_name?: string;
  class?: string;
  type?: string;
  addresstype?: string;
  address?: NominatimAddressObj;
}

function parseNominatimItem(
  item: NominatimItem,
  fallbackCity?: string
): {
  street: string;
  city: string;
  district: string;
  secondaryText: string;
  lat?: number;
  lng?: number;
  isSpecificAddress: boolean;
} {
  const addr = item.address || {};
  const latNum = Number(item.lat);
  const lngNum = Number(item.lon);
  const hasCoords = Number.isFinite(latNum) && Number.isFinite(lngNum);

  const rawCity =
    addr.city || addr.town || addr.village || addr.municipality || addr.state || fallbackCity || '';
  let city = canonicalizeCityKa(rawCity);

  const rawDistrict =
    addr.suburb || addr.quarter || addr.neighbourhood || addr.city_district || addr.borough || '';
  let district = canonicalizeDistrictKa(rawDistrict, city);

  if (!district && hasCoords) {
    const nearest = findNearestDistrictByCoords(latNum, lngNum, city);
    if (nearest) {
      district = nearest.district;
      if (!city) city = nearest.city;
    }
  }

  const road =
    addr.road ||
    addr.pedestrian ||
    addr.residential ||
    addr.footway ||
    addr.square ||
    addr.path ||
    '';
  const houseNumber = addr.house_number || '';
  const roadWithNum = [road, houseNumber].filter(Boolean).join(' ').trim();
  const firstDisplayPart = (item.display_name || '').split(',')[0]?.trim() || '';
  const street = roadWithNum || firstDisplayPart;

  const isSpecificAddress = Boolean(
    roadWithNum ||
      item.addresstype === 'road' ||
      item.addresstype === 'building' ||
      item.addresstype === 'house' ||
      item.addresstype === 'amenity' ||
      item.class === 'highway' ||
      item.class === 'building' ||
      item.class === 'place' && item.type !== 'city' && item.type !== 'country'
  );

  const secondaryParts = [city, district].filter(Boolean);
  const secondaryText =
    secondaryParts.length > 0
      ? secondaryParts.join(', ')
      : (item.display_name || '')
          .split(',')
          .slice(1, 3)
          .map((p) => p.trim())
          .filter(Boolean)
          .join(', ');

  return {
    street,
    city,
    district,
    secondaryText,
    lat: hasCoords ? latNum : undefined,
    lng: hasCoords ? lngNum : undefined,
    isSpecificAddress,
  };
}

interface MapboxV6Feature {
  id?: string;
  geometry?: {
    coordinates?: [number, number];
  };
  properties?: {
    mapbox_id?: string;
    name?: string;
    name_preferred?: string;
    full_address?: string;
    place_formatted?: string;
    coordinates?: {
      latitude?: number;
      longitude?: number;
    };
    context?: {
      neighborhood?: { name?: string };
      locality?: { name?: string };
      district?: { name?: string };
      place?: { name?: string };
      region?: { name?: string };
      street?: { name?: string };
    };
  };
}

export async function fetchMapboxAutocomplete(params: {
  input: string;
  city?: string;
  district?: string;
  signal?: AbortSignal;
}): Promise<PlaceSuggestion[]> {
  const rawInput = params.input.trim();
  if (rawInput.length < 2 || mapboxAutocompleteBlocked || params.signal?.aborted) {
    return [];
  }

  const token = ((import.meta.env.VITE_MAPBOX_TOKEN as string | undefined) || '').trim();
  if (!token) {
    return [];
  }

  const cityPart = (params.city || '').trim();
  const distPart = (params.district || '').trim();
  const inputLower = rawInput.toLowerCase();
  const hasExplicitCity =
    GEORGIA_CITIES.some((c) => inputLower.includes(c.name.toLowerCase())) ||
    /\b(tbilisi|batumi|kutaisi|rustavi|gori|zugdidi|poti|telavi|mtskheta)\b/i.test(rawInput);

  // Proximity (44.78,41.72) anchors Tbilisi naturally; append non-Tbilisi city when explicitly selected
  const effectiveCity = cityPart || 'თბილისი';
  const query =
    !hasExplicitCity && cityPart && cityPart !== 'თბილისი'
      ? `${rawInput}, ${cityPart}`
      : rawInput;

  const cacheKey = `${query.toLowerCase()}|${distPart.toLowerCase()}`;
  const cached = mapboxAutocompleteCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < 5 * 60 * 1000) {
    return cached.items;
  }

  try {
    const url = `https://api.mapbox.com/search/geocode/v6/forward?q=${encodeURIComponent(
      query
    )}&country=ge&language=ka&proximity=44.78,41.72&limit=6&access_token=${encodeURIComponent(
      token
    )}`;
    const res = await fetchWithTimeout(
      url,
      {
        method: 'GET',
        headers: { Accept: 'application/json' },
      },
      4500,
      params.signal
    );

    if (res.status === 401 || res.status === 403) {
      mapboxAutocompleteBlocked = true;
      return [];
    }
    if (!res.ok) return [];

    const payload = (await res.json()) as { features?: MapboxV6Feature[] };
    const features = Array.isArray(payload.features) ? payload.features : [];
    if (features.length === 0) return [];

    const targetDistrict = canonicalizeDistrictKa(distPart, effectiveCity).toLowerCase();
    const seen = new Set<string>();
    const results: PlaceSuggestion[] = [];

    for (let idx = 0; idx < features.length; idx += 1) {
      const feature = features[idx];
      const props = feature.properties;
      if (!props) continue;

      const ctx = props.context || {};
      const coords = feature.geometry?.coordinates;
      const lat =
        typeof props.coordinates?.latitude === 'number'
          ? props.coordinates.latitude
          : typeof coords?.[1] === 'number'
            ? coords[1]
            : undefined;
      const lng =
        typeof props.coordinates?.longitude === 'number'
          ? props.coordinates.longitude
          : typeof coords?.[0] === 'number'
            ? coords[0]
            : undefined;

      const rawName = (props.name_preferred || props.name || '').trim();
      const fullAddress = (props.full_address || props.place_formatted || '').trim();
      const baseStreet = rawName || fullAddress.split(',')[0]?.trim() || '';
      if (!baseStreet) continue;

      const rawCityCandidate = (ctx.place?.name || ctx.region?.name || '').trim();
      let city = canonicalizeCityKa(rawCityCandidate) || cityPart || 'თბილისი';

      const districtCandidates = [
        ctx.neighborhood?.name,
        ctx.locality?.name,
        ctx.district?.name,
      ].filter((v): v is string => Boolean(v && v.trim()));

      let district = '';
      for (const cand of districtCandidates) {
        const canonical = canonicalizeDistrictKa(cand, city);
        if (canonical) {
          district = canonical;
          break;
        }
      }
      if (!district && typeof lat === 'number' && typeof lng === 'number') {
        const nearest = findNearestDistrictByCoords(lat, lng, city);
        if (nearest) {
          district = nearest.district;
          if (!city) city = nearest.city;
        }
      }

      const mainText = preserveTypedStreetNumber(baseStreet, rawInput);
      const dedupeKey = `${mainText.toLowerCase()}|${district.toLowerCase()}|${city.toLowerCase()}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      const fallbackSecondary = (props.place_formatted || '')
        .replace(/,?\s*(საქართველო|Georgia)\s*$/i, '')
        .trim();
      const cleanSecondary =
        [district, city].filter(Boolean).join(', ') ||
        fallbackSecondary ||
        city ||
        'საქართველო';

      results.push({
        id: `mbx-${props.mapbox_id || feature.id || idx}`,
        mainText,
        secondaryText: cleanSecondary,
        source: 'mapbox',
        city,
        district,
        lat,
        lng,
      });
    }

    if (targetDistrict && results.length > 1) {
      results.sort((a, b) => {
        const aMatch = (a.district || '').trim().toLowerCase() === targetDistrict ? 0 : 1;
        const bMatch = (b.district || '').trim().toLowerCase() === targetDistrict ? 0 : 1;
        return aMatch - bMatch;
      });
    }

    mapboxAutocompleteCache.set(cacheKey, { ts: Date.now(), items: results });
    return results;
  } catch {
    return [];
  }
}

async function queryNominatimRaw(
  query: string,
  signal?: AbortSignal
): Promise<NominatimItem[]> {
  if (signal?.aborted) return [];
  const url = `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=6&countrycodes=ge&accept-language=ka&q=${encodeURIComponent(
    query
  )}`;
  const res = await fetchWithTimeout(
    url,
    {
      method: 'GET',
      headers: { Accept: 'application/json' },
    },
    5000,
    signal
  );
  if (!res.ok) return [];
  const data = (await res.json()) as NominatimItem[];
  return Array.isArray(data) ? data : [];
}

export async function fetchNominatimAutocomplete(params: {
  input: string;
  city?: string;
  district?: string;
  signal?: AbortSignal;
}): Promise<PlaceSuggestion[]> {
  const rawInput = params.input.trim();
  if (rawInput.length < 2 || params.signal?.aborted) return [];

  const cityPart = (params.city || '').trim();
  const distPart = (params.district || '').trim();
  const inputLower = rawInput.toLowerCase();

  // If no city is typed inside the input yet, anchor to selected city or Tbilisi (especially when district is set)
  const hasExplicitCity =
    GEORGIA_CITIES.some((c) => inputLower.includes(c.name.toLowerCase())) ||
    /\b(tbilisi|batumi|kutaisi|rustavi|gori|zugdidi|poti|telavi|mtskheta)\b/i.test(rawInput);

  const effectiveCity = cityPart || 'თბილისი';
  const primaryQuery = hasExplicitCity ? rawInput : `${rawInput}, ${effectiveCity}`;
  const cacheKey = `${primaryQuery.toLowerCase()}|${distPart.toLowerCase()}`;

  const cached = nominatimAutocompleteCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < 5 * 60 * 1000) {
    return cached.items;
  }

  try {
    let data = await queryNominatimRaw(primaryQuery, params.signal);
    if (params.signal?.aborted) return [];
    // If city-qualified query yielded no results (e.g. street in another town or partial token), retry raw query in Georgia
    if (data.length === 0 && primaryQuery !== rawInput) {
      data = await queryNominatimRaw(rawInput, params.signal);
    }
    if (params.signal?.aborted || data.length === 0) return [];

    const targetDistrict = canonicalizeDistrictKa(distPart, effectiveCity).toLowerCase();
    const seen = new Set<string>();
    const results: PlaceSuggestion[] = [];

    for (const item of data) {
      const parsed = parseNominatimItem(item, cityPart || effectiveCity);
      if (!parsed.street) continue;
      const mainText = preserveTypedStreetNumber(parsed.street, rawInput);
      const dedupeKey = `${mainText.toLowerCase()}|${parsed.district.toLowerCase()}|${parsed.city.toLowerCase()}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      const cleanSecondary =
        [parsed.district, parsed.city].filter(Boolean).join(', ') ||
        parsed.secondaryText ||
        parsed.city ||
        'საქართველო';

      results.push({
        id: `osm-${item.place_id ?? results.length}`,
        mainText,
        secondaryText: cleanSecondary,
        source: 'nominatim',
        city: parsed.city || effectiveCity,
        district: parsed.district,
        lat: parsed.lat,
        lng: parsed.lng,
      });
    }

    // Prioritize streets matching the user's currently selected district without filtering out other valid streets
    if (targetDistrict && results.length > 1) {
      results.sort((a, b) => {
        const aMatch = (a.district || '').trim().toLowerCase() === targetDistrict ? 0 : 1;
        const bMatch = (b.district || '').trim().toLowerCase() === targetDistrict ? 0 : 1;
        return aMatch - bMatch;
      });
    }

    nominatimAutocompleteCache.set(cacheKey, { ts: Date.now(), items: results });
    return results;
  } catch {
    return [];
  }
}

export async function geocodeAddressNominatim(
  query: string,
  expectedCity?: string
): Promise<GeocodedWaypointResult | null> {
  const cleanQuery = query.trim();
  if (cleanQuery.length < 2) return null;

  const cacheKey = `${cleanQuery.toLowerCase()}|${(expectedCity || '').trim().toLowerCase()}`;
  const mem = geocodeMemCache.get(cacheKey);
  if (mem) {
    const ttl = mem.result ? GEOCODE_TTL_MS : GEOCODE_MISS_TTL_MS;
    if (Date.now() - mem.ts < ttl) return mem.result;
  }

  const lsMap = readGeocodeLsCache();
  const lsEntry = lsMap[cacheKey];
  if (lsEntry && Date.now() - lsEntry.ts < GEOCODE_TTL_MS && lsEntry.result) {
    geocodeMemCache.set(cacheKey, { ts: lsEntry.ts, result: lsEntry.result });
    return lsEntry.result;
  }

  try {
    const queryWithCountry = /საქართველო|georgia/i.test(cleanQuery)
      ? cleanQuery
      : `${cleanQuery}, საქართველო`;
    const url = `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&countrycodes=ge&accept-language=ka&limit=3&q=${encodeURIComponent(
      queryWithCountry
    )}`;
    const res = await fetchWithTimeout(
      url,
      {
        method: 'GET',
        headers: { Accept: 'application/json' },
      },
      5500
    );
    if (!res.ok) {
      geocodeMemCache.set(cacheKey, { ts: Date.now(), result: null });
      return null;
    }
    const items = (await res.json()) as NominatimItem[];
    if (!Array.isArray(items) || items.length === 0) {
      geocodeMemCache.set(cacheKey, { ts: Date.now(), result: null });
      return null;
    }

    const parsedList = items
      .map((item) => parseNominatimItem(item, expectedCity))
      .filter(
        (p): p is typeof p & { lat: number; lng: number } =>
          typeof p.lat === 'number' && typeof p.lng === 'number'
      );

    if (parsedList.length === 0) {
      geocodeMemCache.set(cacheKey, { ts: Date.now(), result: null });
      return null;
    }

    const best =
      parsedList.find((p) => p.isSpecificAddress && !isGenericCityCenterCoords(p.lat, p.lng, p.city)) ||
      parsedList[0];

    const precision: GeocodedWaypointResult['precision'] =
      best.isSpecificAddress && !isGenericCityCenterCoords(best.lat, best.lng, best.city)
        ? 'geocoded_address'
        : best.district && !isGenericCityCenterCoords(best.lat, best.lng, best.city)
          ? 'district'
          : 'city_fallback';

    const result: GeocodedWaypointResult = {
      lat: best.lat,
      lng: best.lng,
      city: best.city || expectedCity || 'თბილისი',
      district: best.district,
      street: best.street,
      precision,
    };

    geocodeMemCache.set(cacheKey, { ts: Date.now(), result });
    writeGeocodeLsCache(cacheKey, result);
    return result;
  } catch {
    geocodeMemCache.set(cacheKey, { ts: Date.now(), result: null });
    return null;
  }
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

  // If coordinates exist on the suggestion and district is still empty, infer nearest Tbilisi/Georgia district
  if (
    !district &&
    typeof item.lat === 'number' &&
    typeof item.lng === 'number' &&
    Number.isFinite(item.lat) &&
    Number.isFinite(item.lng)
  ) {
    const nearest = findNearestDistrictByCoords(item.lat, item.lng, city);
    if (nearest) {
      district = nearest.district;
      if (!city) city = nearest.city;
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

  // Nominatim and offline items already contain street, city, district, and lat/lng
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
  const urls = getMapsProxyUrls('/api/maps/status');
  for (const url of urls) {
    try {
      const res = await fetchWithTimeout(url, { method: 'GET' }, 3500);
      if (!res.ok) continue;
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) continue;
      const data = (await res.json()) as { configured?: boolean };
      if (typeof data.configured === 'boolean') {
        return data.configured;
      }
    } catch {
      // Try next candidate URL
    }
  }
  return false;
}

async function fetchBrowserGooglePlacesAutocomplete(params: {
  input: string;
  city?: string;
  district?: string;
  signal?: AbortSignal;
}): Promise<PlaceSuggestion[]> {
  if (browserGooglePlacesBlocked || params.signal?.aborted || typeof window === 'undefined') {
    return [];
  }
  const gPlaces = (
    window as unknown as {
      google?: {
        maps?: {
          places?: {
            AutocompleteService?: new () => {
              getPlacePredictions: (
                req: {
                  input: string;
                  componentRestrictions?: { country: string };
                  types?: string[];
                },
                cb: (
                  predictions: Array<{
                    place_id?: string;
                    description?: string;
                    structured_formatting?: {
                      main_text?: string;
                      secondary_text?: string;
                    };
                  }> | null,
                  status: string
                ) => void
              ) => void;
            };
          };
        };
      };
    }
  ).google?.maps?.places;

  if (!gPlaces?.AutocompleteService) return [];

  const rawInput = params.input.trim();
  const effectiveCity = (params.city || '').trim() || 'თბილისი';
  const inputLower = rawInput.toLowerCase();
  const query =
    inputLower.includes(effectiveCity.toLowerCase()) ||
    /\b(tbilisi|batumi|kutaisi|rustavi)\b/i.test(rawInput)
      ? rawInput
      : `${rawInput}, ${effectiveCity}`;

  return new Promise<PlaceSuggestion[]>((resolve) => {
    let settled = false;
    const handleAbort = () => done([]);
    const done = (items: PlaceSuggestion[]) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      params.signal?.removeEventListener('abort', handleAbort);
      resolve(items);
    };
    const timer = window.setTimeout(() => done([]), 2000);
    params.signal?.addEventListener('abort', handleAbort, { once: true });

    try {
      const service = new gPlaces.AutocompleteService!();
      service.getPlacePredictions(
        {
          input: query,
          componentRestrictions: { country: 'ge' },
          types: ['geocode'],
        },
        (predictions, status) => {
          if (
            status === 'REQUEST_DENIED' ||
            status === 'OVER_QUERY_LIMIT' ||
            status === 'INVALID_REQUEST'
          ) {
            browserGooglePlacesBlocked = true;
            done([]);
            return;
          }
          if (status !== 'OK' || !Array.isArray(predictions) || predictions.length === 0) {
            done([]);
            return;
          }
          const mapped: PlaceSuggestion[] = predictions
            .slice(0, 6)
            .map((p, idx) => {
              const mainText = (
                p.structured_formatting?.main_text ||
                p.description?.split(',')[0] ||
                ''
              ).trim();
              const secondaryText = (
                p.structured_formatting?.secondary_text ||
                p.description?.split(',').slice(1).join(', ') ||
                ''
              ).trim();
              return {
                id: p.place_id || `gplace-${idx}-${mainText}`,
                mainText,
                secondaryText,
                source: 'live' as const,
              };
            })
            .filter((item) => Boolean(item.mainText));
          done(mapped);
        }
      );
    } catch {
      browserGooglePlacesBlocked = true;
      done([]);
    }
  });
}

export async function fetchPlaceAutocomplete(params: {
  input: string;
  city?: string;
  district?: string;
  type: 'city' | 'district' | 'street';
  sessionToken: string;
  signal?: AbortSignal;
}): Promise<PlaceSuggestion[]> {
  if (params.input.trim().length < 2 || params.signal?.aborted) {
    return [];
  }

  // Tier 1: Google Places Autocomplete (browser SDK -> backend proxy)
  if (params.type === 'street') {
    const browserPlaces = await fetchBrowserGooglePlacesAutocomplete({
      input: params.input,
      city: params.city,
      district: params.district,
      signal: params.signal,
    });
    if (params.signal?.aborted) return [];
    if (browserPlaces.length > 0) {
      return browserPlaces;
    }
  }

  if (!mapsAutocompleteBlocked) {
    try {
      const { signal, ...proxyBody } = params;
      const res = await postMapsProxyJson('/api/maps/autocomplete', proxyBody, 2000, signal);
      if (signal?.aborted) return [];
      if (!res) {
        mapsAutocompleteBlocked = true;
      } else if (
        res.status === 404 ||
        res.status === 429 ||
        res.status === 403 ||
        res.status === 400
      ) {
        mapsAutocompleteBlocked = true;
      } else if (res.ok) {
        const contentType = res.headers.get('content-type') || '';
        if (!contentType.includes('application/json')) {
          mapsAutocompleteBlocked = true;
        } else {
          const data = (await res.json()) as {
            configured?: boolean;
            predictions?: Array<{ placeId: string; mainText: string; secondaryText: string }>;
          };
          if (!data.configured) {
            mapsAutocompleteBlocked = true;
          } else if (Array.isArray(data.predictions) && data.predictions.length > 0) {
            return data.predictions.map((p) => ({
              id: p.placeId || p.mainText,
              mainText: p.mainText,
              secondaryText: p.secondaryText,
              source: 'live' as const,
            }));
          }
        }
      }
    } catch {
      if (params.signal?.aborted) return [];
      // Fall through cleanly to Tier 2 (Mapbox Geocoding v6)
    }
  }

  if (params.signal?.aborted) return [];

  // Tier 2: Mapbox Geocoding v6 (when VITE_MAPBOX_TOKEN is configured)
  if (params.type === 'street') {
    const mapboxResults = await fetchMapboxAutocomplete({
      input: params.input,
      city: params.city,
      district: params.district,
      signal: params.signal,
    });
    if (params.signal?.aborted) return [];
    if (mapboxResults.length > 0) {
      return mapboxResults;
    }
  }

  // Tier 3: OpenStreetMap Nominatim fallback (works reliably in Android APK, Chrome, Tesla browser, and static web)
  if (params.type === 'street') {
    return fetchNominatimAutocomplete({
      input: params.input,
      city: params.city,
      district: params.district,
      signal: params.signal,
    });
  }

  return [];
}

export function getRouteLegCacheKey(
  origin: { lat: number; lng: number },
  destination: { lat: number; lng: number },
  mode: TransportMode
): string {
  return `${origin.lat.toFixed(4)},${origin.lng.toFixed(4)}->${destination.lat.toFixed(4)},${destination.lng.toFixed(4)}:${mode}`;
}

async function fetchOsrmDrivingRoute(
  origin: { lat: number; lng: number },
  destination: { lat: number; lng: number },
  mode: TransportMode
): Promise<RouteEstimate | null> {
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${origin.lng.toFixed(
      6
    )},${origin.lat.toFixed(6)};${destination.lng.toFixed(6)},${destination.lat.toFixed(
      6
    )}?overview=false`;
    const res = await fetchWithTimeout(
      url,
      {
        method: 'GET',
        headers: { Accept: 'application/json' },
      },
      4500
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      code?: string;
      routes?: Array<{ distance?: number; duration?: number }>;
    };
    const best = data.routes?.[0];
    if (
      data.code !== 'Ok' ||
      !best ||
      typeof best.distance !== 'number' ||
      typeof best.duration !== 'number'
    ) {
      return null;
    }
    const distanceKm = Math.max(0.1, Math.round((best.distance / 1000) * 10) / 10);
    const baseMinutes = Math.max(3, Math.round(best.duration / 60));
    // Urban Tbilisi traffic + transit wait adjustment
    const durationMinutes =
      mode === 'transit'
        ? Math.max(8, Math.round(baseMinutes * 1.45 + 6))
        : Math.max(4, Math.round(baseMinutes * 1.15));
    return {
      distanceKm,
      durationMinutes,
      source: 'live',
    };
  } catch {
    return null;
  }
}

export async function computeRouteWithFallback(
  origin: { lat: number; lng: number },
  destination: { lat: number; lng: number },
  mode: TransportMode
): Promise<RouteEstimate> {
  const key = getRouteLegCacheKey(origin, destination, mode);
  const cached = routeCache.get(key);
  if (cached) return cached;

  const fallback = estimateOfflineRoute(origin, destination, mode);

  // 1. Try server-side Google Routes proxy if available
  if (!mapsRouteBlocked) {
    try {
      const res = await postMapsProxyJson('/api/maps/route', { origin, destination, mode }, 3500);
      if (res) {
        if (res.status === 429 || res.status === 403 || res.status === 400) {
          mapsRouteBlocked = true;
        } else if (res.ok) {
          const data = (await res.json()) as { configured?: boolean; route?: RouteEstimate | null };
          if (data.configured && data.route) {
            routeCache.set(key, data.route);
            return data.route;
          }
        }
      }
    } catch {
      // Fall through to OSRM
    }
  }

  // 2. Try OSRM real road driving distance & time
  const osrmRoute = await fetchOsrmDrivingRoute(origin, destination, mode);
  if (osrmRoute) {
    routeCache.set(key, osrmRoute);
    return osrmRoute;
  }

  // 3. Road-adjusted Haversine offline fallback
  routeCache.set(key, fallback);
  return fallback;
}

export interface ReverseGeocodeResult {
  address: string;
  city: string;
  district: string;
  source: 'google' | 'nominatim' | 'offline';
}

export async function reverseGeocodeCoords(
  lat: number,
  lng: number
): Promise<ReverseGeocodeResult> {
  // 1. Try server-side Maps proxy first (works whenever GOOGLE_MAPS_API_KEY is configured on server)
  try {
    const res = await postMapsProxyJson('/api/maps/reverse-geocode', { lat, lng }, 4500);
    if (res && res.ok) {
      const data = (await res.json()) as {
        configured?: boolean;
        result?: { address?: string; city?: string; district?: string } | null;
      };
      if (
        data.configured &&
        data.result &&
        (data.result.address || data.result.city || data.result.district)
      ) {
        return {
          address: (data.result.address || '').slice(0, 240),
          city: (data.result.city || '').slice(0, 80),
          district: (data.result.district || '').slice(0, 80),
          source: 'google',
        };
      }
    }
  } catch {
    // Static/APK or offline environment — continue to client key / Nominatim / offline fallback
  }

  // 2. Try direct client key if configured (e.g., Capacitor Android APK)
  const clientKey = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim();

  if (isClientMapsKeyConfigured(clientKey) && clientKey) {
    try {
      const url = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${encodeURIComponent(
        `${lat},${lng}`
      )}&language=ka&key=${encodeURIComponent(clientKey)}`;
      const res = await fetchWithTimeout(url, { method: 'GET' }, 5000);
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
      // Fall through to Nominatim
    }
  }

  // 3. OpenStreetMap Nominatim reverse geocode (works in Tesla browser, APK, and static web)
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=json&addressdetails=1&accept-language=ka&lat=${encodeURIComponent(
      lat.toFixed(6)
    )}&lon=${encodeURIComponent(lng.toFixed(6))}`;
    const res = await fetchWithTimeout(
      url,
      { method: 'GET', headers: { Accept: 'application/json' } },
      5000
    );
    if (res.ok) {
      const data = (await res.json()) as NominatimItem;
      const parsed = parseNominatimItem({ ...data, lat: String(lat), lon: String(lng) });
      if (parsed.street || parsed.city || parsed.district) {
        return {
          address: (parsed.street || `${lat.toFixed(5)}, ${lng.toFixed(5)}`).slice(0, 240),
          city: parsed.city.slice(0, 80),
          district: parsed.district.slice(0, 80),
          source: 'nominatim',
        };
      }
    }
  } catch {
    // Fall back cleanly to offline nearest district/city lookup
  }

  // 4. Offline fallback: pick nearest known Georgian district (within 8 km) or city (within 25 km)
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
  street?: string,
  coords?: { lat?: number | null; lng?: number | null; isExact?: boolean }
): string {
  const cleanStreet = (street || '').trim();
  const cleanDistrict = (district || '').trim();
  const cleanCity = (city || '').trim();

  if (
    coords &&
    coords.isExact &&
    typeof coords.lat === 'number' &&
    typeof coords.lng === 'number' &&
    Number.isFinite(coords.lat) &&
    Number.isFinite(coords.lng) &&
    !isGenericCityCenterCoords(coords.lat, coords.lng, cleanCity)
  ) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
      `${coords.lat.toFixed(6)},${coords.lng.toFixed(6)}`
    )}`;
  }

  const parts = [cleanStreet, cleanDistrict, cleanCity].filter(Boolean);
  const hasGeorgia = parts.some((p) => /საქართველო|georgia/i.test(p));
  if (parts.length > 0 && !hasGeorgia) {
    parts.push('საქართველო');
  }
  const query = parts.length > 0 ? parts.join(', ') : 'თბილისი, საქართველო';
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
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
