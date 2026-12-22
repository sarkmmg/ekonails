import { RouteEstimate, TransportMode } from '../types';
import { estimateOfflineRoute, haversineKm } from '../utils/scheduling';
import { GEORGIA_CITIES, GEORGIA_DISTRICTS } from '../data/georgiaLocations';
import { isClientMapsKeyConfigured } from '../utils/firebaseConfig';
import {
  buildExactGoogleMapsSearchUrl,
  buildGoogleMapsMiniEmbedUrl,
} from '../utils/uiHelpers';

export interface PlaceSuggestion {
  id: string;
  mainText: string;
  secondaryText: string;
  source: 'live' | 'offline';
}

// In-memory session cache & failure latches (halts on 429/403/400 without retrying)
const routeCache = new Map<string, RouteEstimate>();
let mapsRouteBlocked = false;
let mapsAutocompleteBlocked = false;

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
    const res = await fetch('/api/maps/autocomplete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });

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
