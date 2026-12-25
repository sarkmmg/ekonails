import { resolveTelegramApiBase } from './telegram';
import { sanitizeExternalPhotoUrl } from '../utils/avatarUtils';
import { fetchWithTimeout, isTimeoutError } from '../utils/geminiFallback';

export const QR_LOGIN_QUERY_PARAM = 'qr_login';
const RECENT_ACCOUNTS_STORAGE_KEY = 'ekonails_recent_accounts_v1';
const MAX_RECENT_ACCOUNTS = 3;
const QR_API_TIMEOUT_MS = 15_000;

export interface QrLoginSession {
  sessionId: string;
  pollSecret: string;
  expiresAt: number;
}

export type QrLoginPollResult =
  | { status: 'pending'; expiresAt: number }
  | { status: 'approved'; customToken: string; rememberDevice: boolean }
  | { status: 'rejected' }
  | { status: 'expired' };

export interface RecentAccount {
  name: string;
  email: string;
  photoURL: string;
}

export function resolveQrLoginBackendUrl(waAvatarApiUrl?: string): string {
  return resolveTelegramApiBase(waAvatarApiUrl);
}

export function isValidQrSessionId(value: string | null | undefined): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  return /^[a-f0-9]{16,128}$/i.test(trimmed);
}

export function extractQrLoginSessionIdFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get(QR_LOGIN_QUERY_PARAM);
    if (!raw) return null;
    const trimmed = raw.trim();
    return isValidQrSessionId(trimmed) ? trimmed : null;
  } catch {
    return null;
  }
}

export function extractQrLoginSessionIdFromText(rawText: string | null | undefined): string | null {
  if (typeof rawText !== 'string') return null;
  const trimmed = rawText.trim();
  if (!trimmed || trimmed.length > 2048) return null;

  const tryParseParams = (search: string): string | null => {
    try {
      const params = new URLSearchParams(search);
      const value = params.get(QR_LOGIN_QUERY_PARAM)?.trim() || '';
      return isValidQrSessionId(value) ? value : null;
    } catch {
      return null;
    }
  };

  // Support full http(s) URLs as well as relative "/?qr_login=..." or "?qr_login=..." strings
  try {
    const parsed = /^https?:\/\//i.test(trimmed)
      ? new URL(trimmed)
      : new URL(trimmed.startsWith('?') || trimmed.startsWith('/') ? trimmed : `/${trimmed}`, 'https://ekonail.local');
    const fromSearch = tryParseParams(parsed.search);
    if (fromSearch) return fromSearch;

    // Handle hash-routed URLs if present (e.g. https://.../#/?qr_login=...)
    const hashQueryIdx = parsed.hash.indexOf('?');
    if (hashQueryIdx !== -1) {
      const fromHash = tryParseParams(parsed.hash.slice(hashQueryIdx));
      if (fromHash) return fromHash;
    }
  } catch {
    // Fallback to bare query string match if URL parsing failed
    const match = trimmed.match(/(?:^|[?&])qr_login=([a-f0-9]{16,128})(?:&|#|$)/i);
    if (match?.[1] && isValidQrSessionId(match[1])) {
      return match[1];
    }
  }

  return null;
}

export function clearQrLoginParamFromUrl(): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has(QR_LOGIN_QUERY_PARAM)) return;
    url.searchParams.delete(QR_LOGIN_QUERY_PARAM);
    const nextSearch = url.searchParams.toString();
    const nextUrl = `${url.pathname}${nextSearch ? `?${nextSearch}` : ''}${url.hash}`;
    window.history.replaceState(window.history.state, '', nextUrl);
  } catch {
    // Ignore history restrictions in sandboxed frames
  }
}

export function buildQrLoginUrl(sessionId: string): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://ekonails.onrender.com';
  return `${origin}/?${QR_LOGIN_QUERY_PARAM}=${encodeURIComponent(sessionId)}`;
}

export function detectQrDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'კომპიუტერი / ბრაუზერი';
  const ua = String(navigator.userAgent || '');
  if (/Tesla/i.test(ua)) return 'Tesla ბრაუზერი';
  if (/iPad/i.test(ua)) return 'iPad ბრაუზერი';
  if (/iPhone/i.test(ua)) return 'iPhone ბრაუზერი';
  if (/Android/i.test(ua)) return 'Android ბრაუზერი';
  if (/Macintosh|Mac OS X/i.test(ua)) return 'Mac ბრაუზერი';
  if (/Windows/i.test(ua)) return 'Windows ბრაუზერი';
  if (/Linux/i.test(ua)) return 'Linux ბრაუზერი';
  return 'კომპიუტერი / ბრაუზერი';
}

export async function createQrLoginSession(
  backendUrl: string,
  deviceLabel = detectQrDeviceLabel(),
  signal?: AbortSignal
): Promise<QrLoginSession> {
  const base = backendUrl.replace(/\/+$/, '');
  let res: Response;
  try {
    res = await fetchWithTimeout(
      `${base}/auth/qr/create`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          deviceLabel: String(deviceLabel || 'კომპიუტერი / ბრაუზერი').slice(0, 80),
        }),
        signal,
      },
      QR_API_TIMEOUT_MS
    );
  } catch (err) {
    if (isTimeoutError(err)) {
      throw new Error('სერვერის პასუხის დრო ამოიწურა. სცადეთ კიდევ ერთხელ.');
    }
    throw new Error('სერვერთან დაკავშირება ვერ მოხერხდა. შეამოწმეთ ინტერნეტი.');
  }

  const data = (await res.json().catch(() => null)) as {
    sessionId?: unknown;
    pollSecret?: unknown;
    expiresAt?: unknown;
    error?: unknown;
  } | null;

  if (!res.ok) {
    if (res.status === 503) {
      throw new Error('QR შესვლის სერვისი სერვერზე ჯერ არ არის გააქტიურებული.');
    }
    const serverMsg = typeof data?.error === 'string' ? data.error.trim() : '';
    throw new Error(serverMsg || `QR კოდის შექმნა ვერ მოხერხდა (HTTP ${res.status}).`);
  }

  const sessionId = typeof data?.sessionId === 'string' ? data.sessionId.trim() : '';
  const pollSecret = typeof data?.pollSecret === 'string' ? data.pollSecret.trim() : '';
  const expiresAt =
    typeof data?.expiresAt === 'number' && Number.isFinite(data.expiresAt)
      ? data.expiresAt
      : Date.now() + 60_000;

  if (!isValidQrSessionId(sessionId) || !pollSecret) {
    throw new Error('სერვერმა არასწორი QR სესია დააბრუნა.');
  }

  return { sessionId, pollSecret, expiresAt };
}

export async function pollQrLoginStatus(
  backendUrl: string,
  sessionId: string,
  pollSecret: string,
  signal?: AbortSignal
): Promise<QrLoginPollResult> {
  const base = backendUrl.replace(/\/+$/, '');
  const res = await fetchWithTimeout(
    `${base}/auth/qr/status/${encodeURIComponent(sessionId)}`,
    {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'x-poll-secret': pollSecret,
      },
      signal,
    },
    QR_API_TIMEOUT_MS
  );

  if (res.status === 404) {
    return { status: 'expired' };
  }

  const data = (await res.json().catch(() => null)) as {
    status?: unknown;
    customToken?: unknown;
    rememberDevice?: unknown;
    expiresAt?: unknown;
    error?: unknown;
  } | null;

  if (!res.ok) {
    const serverMsg = typeof data?.error === 'string' ? data.error.trim() : '';
    throw new Error(serverMsg || `სესიის შემოწმება ვერ მოხერხდა (HTTP ${res.status}).`);
  }

  if (data?.status === 'approved') {
    const customToken = typeof data.customToken === 'string' ? data.customToken.trim() : '';
    if (!customToken) {
      throw new Error('დადასტურებული ტოკენი ცარიელია.');
    }
    return {
      status: 'approved',
      customToken,
      rememberDevice: data.rememberDevice === true,
    };
  }

  if (data?.status === 'rejected') {
    return { status: 'rejected' };
  }

  if (data?.status === 'expired') {
    return { status: 'expired' };
  }

  return {
    status: 'pending',
    expiresAt:
      typeof data?.expiresAt === 'number' && Number.isFinite(data.expiresAt)
        ? data.expiresAt
        : Date.now() + 30_000,
  };
}

export async function submitQrLoginDecision(params: {
  backendUrl: string;
  sessionId: string;
  idToken?: string;
  approve: boolean;
  rememberDevice: boolean;
}): Promise<{ status: 'approved' | 'rejected'; rememberDevice: boolean }> {
  const base = params.backendUrl.replace(/\/+$/, '');
  let res: Response;
  try {
    res = await fetchWithTimeout(
      `${base}/auth/qr/approve`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          sessionId: params.sessionId,
          ...(params.approve ? { idToken: params.idToken || '' } : {}),
          approve: params.approve,
          rememberDevice: params.approve ? Boolean(params.rememberDevice) : false,
        }),
      },
      QR_API_TIMEOUT_MS
    );
  } catch (err) {
    if (isTimeoutError(err)) {
      throw new Error('სერვერის პასუხის დრო ამოიწურა. სცადეთ თავიდან.');
    }
    throw new Error('სერვერთან დაკავშირება ვერ მოხერხდა.');
  }

  const data = (await res.json().catch(() => null)) as {
    ok?: unknown;
    status?: unknown;
    rememberDevice?: unknown;
    error?: unknown;
  } | null;

  if (!res.ok) {
    if (res.status === 404) {
      throw new Error('QR კოდის დრო ამოიწურა — დააჭირეთ „განახლებას“ მეორე მოწყობილობაზე.');
    }
    const serverMsg = typeof data?.error === 'string' ? data.error.trim() : '';
    throw new Error(serverMsg || `დადასტურება ვერ შესრულდა (HTTP ${res.status}).`);
  }

  return {
    status: data?.status === 'rejected' ? 'rejected' : 'approved',
    rememberDevice: data?.rememberDevice === true,
  };
}

function sanitizeRecentAccount(raw: unknown): RecentAccount | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const email = typeof obj.email === 'string' ? obj.email.trim().toLowerCase().slice(0, 160) : '';
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  const name =
    typeof obj.name === 'string' && obj.name.trim()
      ? obj.name.trim().slice(0, 100)
      : email.split('@')[0] || 'მომხმარებელი';
  const photoURL = sanitizeExternalPhotoUrl(typeof obj.photoURL === 'string' ? obj.photoURL : '');
  // Strictly return ONLY name, email, photoURL — zero tokens/passwords/secrets
  return { name, email, photoURL };
}

export function loadRecentAccounts(): RecentAccount[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECENT_ACCOUNTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const list: RecentAccount[] = [];
    for (const item of parsed) {
      const clean = sanitizeRecentAccount(item);
      if (!clean || seen.has(clean.email)) continue;
      seen.add(clean.email);
      list.push(clean);
      if (list.length >= MAX_RECENT_ACCOUNTS) break;
    }
    return list;
  } catch {
    return [];
  }
}

export function recordRecentAccount(account: {
  name?: string | null;
  email?: string | null;
  photoURL?: string | null;
}): RecentAccount[] {
  const clean = sanitizeRecentAccount({
    name: account.name || '',
    email: account.email || '',
    photoURL: account.photoURL || '',
  });
  const current = loadRecentAccounts();
  if (!clean) return current;

  const next = [clean, ...current.filter((item) => item.email !== clean.email)].slice(
    0,
    MAX_RECENT_ACCOUNTS
  );
  try {
    window.localStorage.setItem(RECENT_ACCOUNTS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore localStorage quota/privacy errors
  }
  return next;
}

export function removeRecentAccount(email: string): RecentAccount[] {
  const target = String(email || '').trim().toLowerCase();
  const next = loadRecentAccounts().filter((item) => item.email !== target);
  try {
    window.localStorage.setItem(RECENT_ACCOUNTS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore localStorage quota/privacy errors
  }
  return next;
}
