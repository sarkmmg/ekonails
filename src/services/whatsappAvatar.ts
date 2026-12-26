import { Client } from '../types';
import {
  hasCustomOrWhatsAppAvatar,
  MAX_AVATAR_DATA_URL_LENGTH,
  sanitizeAvatarDataUrl,
} from '../utils/avatarUtils';

export const WHATSAPP_AVATAR_CACHE_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 days
const FETCH_TIMEOUT_MS = 15000;

export type WhatsAppAvatarFetchResult =
  | { status: 'found'; dataUrl: string; updatedAt: number }
  | { status: 'not_found'; updatedAt: number }
  | { status: 'unavailable' };

/**
 * Validates and normalizes the WhatsApp Avatar API base URL (strips trailing slashes).
 */
export function normalizeWaAvatarApiUrl(rawUrl?: string | null): string {
  const trimmed = String(rawUrl ?? '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (!/^https?:\/\/.+/i.test(trimmed)) return '';
  return trimmed;
}

/**
 * Determines whether a client is eligible for an automatic silent WhatsApp avatar lookup:
 * - API URL is configured
 * - Client has a valid phone number (at least 9 digits)
 * - Client has no manually uploaded `customAvatar` or cached WhatsApp/admin avatar photo yet
 *   (Google `photoURL` alone does NOT block WhatsApp auto-fetching!)
 * - `avatarUpdatedAt` is missing or older than 14 days
 */
export function shouldAutoFetchWhatsAppAvatar(
  client: Pick<
    Client,
    'phone' | 'customAvatar' | 'avatarDataUrl' | 'avatar64' | 'avatar128' | 'photoURL' | 'avatarUpdatedAt'
  >,
  apiUrl?: string | null,
  nowMs = Date.now()
): boolean {
  if (!normalizeWaAvatarApiUrl(apiUrl)) return false;

  const digits = String(client.phone ?? '').replace(/\D/g, '');
  if (digits.length < 9) return false;

  if (hasCustomOrWhatsAppAvatar(client)) return false;

  if (
    typeof client.avatarUpdatedAt === 'number' &&
    Number.isFinite(client.avatarUpdatedAt) &&
    client.avatarUpdatedAt > 0
  ) {
    return nowMs - client.avatarUpdatedAt >= WHATSAPP_AVATAR_CACHE_TTL_MS;
  }

  return true;
}

/**
 * Strips spaces/symbols and normalizes Georgian numbers to international digits-only format:
 * - `5XXXXXXXX` -> `9955XXXXXXXX`
 * - `05XXXXXXXX` -> `9955XXXXXXXX`
 * - `+995 5XX XX XX XX` / `00995...` -> `9955XXXXXXXX`
 */
export function normalizeGeorgianWhatsAppPhone(rawPhone: string): string {
  let digits = String(rawPhone ?? '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00995')) {
    digits = digits.slice(2);
  }
  if (digits.length === 10 && digits.startsWith('05')) {
    digits = digits.slice(1);
  }
  if (digits.length === 9 && digits.startsWith('5')) {
    return `995${digits}`;
  }
  return digits;
}

/**
 * Builds the exact WhatsApp Avatar API GET endpoint URL.
 */
export function buildWhatsAppAvatarRequestUrl(
  apiUrl: string,
  phone: string,
  forceRefresh = false
): string {
  const base = normalizeWaAvatarApiUrl(apiUrl);
  const normalizedPhone = normalizeGeorgianWhatsAppPhone(phone);
  const encodedPhone = encodeURIComponent(normalizedPhone || phone.trim());
  return `${base}/avatar?phone=${encodedPhone}${forceRefresh ? '&refresh=1' : ''}`;
}

/**
 * Fetches a client's WhatsApp avatar from the configured API server.
 * Always fails silently (never throws) on network errors, 503, timeouts, or 404.
 * On HTTP 404 (privacy hidden), returns `status: 'not_found'` with `updatedAt` so
 * the caller can cache the negative lookup for 14 days and avoid spamming the API.
 * On HTTP 503, timeout, or network error, returns `status: 'unavailable'` WITHOUT
 * `updatedAt` so the client is never permanently stuck on initials and retries cleanly.
 */
export async function fetchWhatsAppAvatar(params: {
  apiUrl?: string | null;
  apiKey?: string | null;
  phone: string;
  forceRefresh?: boolean;
  fetchImpl?: typeof fetch;
  nowMs?: number;
}): Promise<WhatsAppAvatarFetchResult> {
  const base = normalizeWaAvatarApiUrl(params.apiUrl);
  const phone = String(params.phone ?? '').trim();
  const digits = phone.replace(/\D/g, '');
  if (!base || digits.length < 9) {
    return { status: 'unavailable' };
  }

  const requestUrl = buildWhatsAppAvatarRequestUrl(base, phone, Boolean(params.forceRefresh));
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  const cleanKey = String(params.apiKey ?? '').trim();
  if (cleanKey) {
    headers['x-api-key'] = cleanKey;
  }
  if (!params.fetchImpl) {
    try {
      const { getCurrentFirebaseIdToken } = await import('./firebase');
      const idToken = await getCurrentFirebaseIdToken();
      if (idToken) {
        headers.Authorization = `Bearer ${idToken}`;
      }
    } catch {
      // Ignore in standalone/test environments
    }
  }

  const doFetch = params.fetchImpl || globalThis.fetch;
  if (typeof doFetch !== 'function') {
    return { status: 'unavailable' };
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId =
    controller && typeof setTimeout === 'function'
      ? setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
      : null;

  try {
    const res = await doFetch(requestUrl, {
      method: 'GET',
      headers,
      signal: controller?.signal,
    });

    const timestamp = params.nowMs ?? Date.now();

    if (res.status === 404) {
      return { status: 'not_found', updatedAt: timestamp };
    }

    if (!res.ok) {
      return { status: 'unavailable' };
    }

    const data = (await res.json()) as { success?: boolean; dataUrl?: string } | null;
    if (data && data.success && typeof data.dataUrl === 'string') {
      const safeDataUrl = sanitizeAvatarDataUrl(data.dataUrl, MAX_AVATAR_DATA_URL_LENGTH);
      if (safeDataUrl) {
        return { status: 'found', dataUrl: safeDataUrl, updatedAt: timestamp };
      }
    }

    return { status: 'unavailable' };
  } catch {
    return { status: 'unavailable' };
  } finally {
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
    }
  }
}
