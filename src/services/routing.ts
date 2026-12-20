import { RouteEstimate, TransportMode } from '../types';
import { estimateOfflineRoute } from '../utils/scheduling';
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
