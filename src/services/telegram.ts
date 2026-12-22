import {
  PublicBookingStatus,
  TelegramConfig,
  TelegramDeliveryStatus,
  TelegramEventKey,
  TelegramRecipient,
} from '../types';
import { DEFAULT_BACKEND_API_URL } from '../utils/cmsUtils';

export interface TelegramNotifyVars {
  name?: string;
  phone?: string;
  district?: string;
  address?: string;
  service?: string;
  date?: string;
  time?: string;
  note?: string;
}

const LAST_TELEGRAM_STATUS_STORAGE_KEY = 'ekonails_last_telegram_status_v1';

export function loadLocalLastTelegramStatus(): TelegramDeliveryStatus | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(LAST_TELEGRAM_STATUS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<TelegramDeliveryStatus>;
    if (!parsed || typeof parsed !== 'object' || typeof parsed.ok !== 'boolean') return null;
    const validEvents = ['new_booking', 'new_registration', 'booking_cancelled', 'test'];
    const event = validEvents.includes(String(parsed.event))
      ? (parsed.event as TelegramDeliveryStatus['event'])
      : 'new_booking';
    return {
      ok: parsed.ok,
      skipped: Boolean(parsed.skipped),
      event,
      httpStatus: typeof parsed.httpStatus === 'number' ? parsed.httpStatus : undefined,
      reason: String(parsed.reason || '').slice(0, 240),
      timestamp: String(parsed.timestamp || new Date().toISOString()).slice(0, 40),
    };
  } catch {
    return null;
  }
}

export function saveLocalLastTelegramStatus(status: TelegramDeliveryStatus): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(LAST_TELEGRAM_STATUS_STORAGE_KEY, JSON.stringify(status));
  } catch {
    // Ignore storage quota errors
  }
}

function resolveTelegramApiBase(waAvatarApiUrl?: string): string {
  const cleaned = String(waAvatarApiUrl || '').trim().replace(/\/+$/, '');
  if (cleaned && /^https?:\/\//i.test(cleaned)) {
    return cleaned;
  }
  const envUrl = String(import.meta.env.VITE_WA_AVATAR_API_URL || '')
    .trim()
    .replace(/\/+$/, '');
  if (envUrl && /^https?:\/\//i.test(envUrl)) {
    return envUrl;
  }
  return DEFAULT_BACKEND_API_URL;
}

function resolveTelegramApiKey(waAvatarApiKey?: string): string {
  const direct = String(waAvatarApiKey || '').trim();
  if (direct) return direct;
  const envKey = String(import.meta.env.VITE_WA_AVATAR_API_KEY || '').trim();
  return envKey || 'Basibasi';
}

function isRetryableHttpStatus(status: number): boolean {
  return status === 408 || status === 429 || status === 502 || status === 503 || status === 504;
}

async function postTelegramNotifyOnce(
  endpoint: string,
  apiKey: string,
  payload: Record<string, unknown>
): Promise<{
  ok: boolean;
  skipped: boolean;
  httpStatus?: number;
  reason: string;
  retryable: boolean;
}> {
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      keepalive: true,
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey ? { 'x-api-key': apiKey } : {}),
      },
      body: JSON.stringify(payload),
    });

    const json = (await res.json().catch(() => null)) as {
      ok?: boolean;
      sent?: number;
      skipped?: boolean;
      reason?: string;
      error?: string;
      message?: string;
    } | null;

    if (!res.ok || json?.ok === false) {
      const reason = String(
        json?.error || json?.reason || json?.message || `HTTP ${res.status}`
      ).slice(0, 240);
      return {
        ok: false,
        skipped: false,
        httpStatus: res.status,
        reason,
        retryable: isRetryableHttpStatus(res.status),
      };
    }

    if (json?.skipped) {
      return {
        ok: true,
        skipped: true,
        httpStatus: res.status,
        reason: String(json.reason || 'გამოტოვებულია (პარამეტრებში გამორთულია)').slice(0, 240),
        retryable: false,
      };
    }

    const sentCount = typeof json?.sent === 'number' ? json.sent : undefined;
    return {
      ok: true,
      skipped: false,
      httpStatus: res.status,
      reason:
        sentCount !== undefined
          ? `წარმატებით გაიგზავნა (${sentCount} მიმღებთან)`
          : 'წარმატებით გაიგზავნა',
      retryable: false,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'ქსელური შეცდომა';
    return {
      ok: false,
      skipped: false,
      reason: `კავშირის შეცდომა: ${msg}`.slice(0, 240),
      retryable: true,
    };
  }
}

/**
 * Reliable non-blocking Telegram notification to the Render backend (/telegram/notify)
 * with `keepalive: true`, automatic 1x cold-start retry, and diagnostic status logging.
 */
export async function notifyTelegramEvent(params: {
  event: TelegramEventKey;
  vars: TelegramNotifyVars;
  apiBaseUrl?: string;
  apiKey?: string;
  onStatus?: (status: TelegramDeliveryStatus) => void;
}): Promise<TelegramDeliveryStatus> {
  const baseUrl = resolveTelegramApiBase(params.apiBaseUrl);
  const apiKey = resolveTelegramApiKey(params.apiKey);
  const endpoint = `${baseUrl}/telegram/notify`;
  const payload = {
    event: params.event,
    vars: {
      name: params.vars.name || '',
      phone: params.vars.phone || '',
      district: params.vars.district || '',
      address: params.vars.address || '',
      service: params.vars.service || '',
      date: params.vars.date || '',
      time: params.vars.time || '',
      note: params.vars.note || '',
    },
  };

  let attempt = await postTelegramNotifyOnce(endpoint, apiKey, payload);
  if (!attempt.ok && attempt.retryable) {
    await new Promise((resolve) => window.setTimeout(resolve, 2200));
    attempt = await postTelegramNotifyOnce(endpoint, apiKey, payload);
  }

  const status: TelegramDeliveryStatus = {
    ok: attempt.ok,
    skipped: attempt.skipped,
    event: params.event,
    ...(typeof attempt.httpStatus === 'number' ? { httpStatus: attempt.httpStatus } : {}),
    reason: attempt.reason,
    timestamp: new Date().toISOString(),
  };

  saveLocalLastTelegramStatus(status);
  try {
    params.onStatus?.(status);
  } catch {
    // Never let callback errors break booking flow
  }

  if (!status.ok) {
    console.warn('[Telegram] notify failed:', status);
  }
  return status;
}

/**
 * Silent fire-and-forget email notification hook for Admin order actions
 * (`confirmed`, `rejected`, `modified`). Fails gracefully if Render `/email/notify`
 * is not configured yet and NEVER blocks saving!
 */
export function notifyOrderEmail(params: {
  to?: string;
  name: string;
  status: PublicBookingStatus;
  date: string;
  time: string;
  service: string;
  adminComment?: string;
  apiBaseUrl?: string;
  apiKey?: string;
}): void {
  const to = String(params.to || '').trim();
  if (!to || !to.includes('@')) return;

  try {
    const baseUrl = resolveTelegramApiBase(params.apiBaseUrl);
    const apiKey = resolveTelegramApiKey(params.apiKey);
    void fetch(`${baseUrl}/email/notify`, {
      method: 'POST',
      keepalive: true,
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey ? { 'x-api-key': apiKey } : {}),
      },
      body: JSON.stringify({
        to,
        name: params.name || '',
        status: params.status,
        date: params.date || '',
        time: params.time || '',
        service: params.service || '',
        adminComment: params.adminComment || '',
      }),
    }).catch(() => {
      // Silent fallback when email service is not configured yet
    });
  } catch {
    // Silent fallback — never blocks saving
  }
}

export interface DetectedTelegramChat {
  id: string;
  label: string;
  username?: string;
  type?: string;
}

/**
 * Calls POST /telegram/detect-chats on the backend to discover recent Bot chat IDs.
 */
export async function detectTelegramChats(params: {
  botToken?: string;
  apiBaseUrl?: string;
  apiKey?: string;
}): Promise<{ ok: true; chats: DetectedTelegramChat[] } | { ok: false; error: string }> {
  const baseUrl = resolveTelegramApiBase(params.apiBaseUrl);
  const apiKey = resolveTelegramApiKey(params.apiKey);

  try {
    const res = await fetch(`${baseUrl}/telegram/detect-chats`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey ? { 'x-api-key': apiKey } : {}),
      },
      body: JSON.stringify({
        ...(params.botToken?.trim() ? { botToken: params.botToken.trim() } : {}),
      }),
    });

    const json = (await res.json().catch(() => null)) as {
      ok?: boolean;
      chats?: Array<{
        id?: string | number;
        chatId?: string | number;
        label?: string;
        name?: string;
        firstName?: string;
        username?: string;
        type?: string;
      }>;
      error?: string;
      message?: string;
    } | null;

    if (!res.ok) {
      return {
        ok: false,
        error:
          json?.error ||
          json?.message ||
          `სერვერის შეცდომა (HTTP ${res.status}). შეამოწმეთ Bot Token და სცადეთ თავიდან.`,
      };
    }

    const rawList = Array.isArray(json?.chats) ? json.chats : [];
    const seen = new Set<string>();
    const chats: DetectedTelegramChat[] = [];

    for (const item of rawList) {
      const id = String(item.id ?? item.chatId ?? '').trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const label =
        item.label ||
        item.name ||
        item.firstName ||
        (item.username ? `@${item.username}` : `Chat ${id}`);
      chats.push({
        id,
        label: String(label).trim(),
        username: item.username ? String(item.username) : undefined,
        type: item.type ? String(item.type) : undefined,
      });
    }

    return { ok: true, chats };
  } catch {
    return {
      ok: false,
      error: 'Telegram სერვერთან დაკავშირება ვერ მოხერხდა. შეამოწმეთ ინტერნეტი.',
    };
  }
}

/**
 * Calls POST /telegram/test on the backend to verify Bot Token, Chat IDs, and template.
 */
export async function sendTelegramTestMessage(params: {
  config: TelegramConfig;
  apiBaseUrl?: string;
  apiKey?: string;
  onStatus?: (status: TelegramDeliveryStatus) => void;
}): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const baseUrl = resolveTelegramApiBase(params.apiBaseUrl);
  const apiKey = resolveTelegramApiKey(params.apiKey);

  const recipients: TelegramRecipient[] = Array.isArray(params.config.recipients)
    ? params.config.recipients
    : [];

  let chatIds: string[] = [];
  if (recipients.length > 0) {
    chatIds = recipients
      .filter((r) => r.enabled)
      .map((r) => String(r.chatId || '').trim())
      .filter(Boolean);

    if (chatIds.length === 0) {
      return {
        ok: false,
        error:
          'ყველა მიმღები გამორთულია — სატესტო შეტყობინების გასაგზავნად ჩართეთ მინიმუმ ერთი მიმღები.',
      };
    }
  } else {
    chatIds = (Array.isArray(params.config.chatIds) ? params.config.chatIds : [])
      .map((id) => String(id || '').trim())
      .filter(Boolean);

    if (chatIds.length === 0) {
      return {
        ok: false,
        error: 'ჯერ დაამატეთ მინიმუმ ერთი მიმღების Chat ID.',
      };
    }
  }

  try {
    const res = await fetch(`${baseUrl}/telegram/test`, {
      method: 'POST',
      keepalive: true,
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey ? { 'x-api-key': apiKey } : {}),
      },
      body: JSON.stringify({
        botToken: params.config.botToken.trim(),
        chatIds,
        template: params.config.template,
      }),
    });

    const json = (await res.json().catch(() => null)) as {
      ok?: boolean;
      sent?: number;
      error?: string;
      message?: string;
    } | null;

    if (!res.ok || json?.ok === false) {
      const errorMsg =
        json?.error ||
        json?.message ||
        `სატესტო შეტყობინება ვერ გაიგზავნა (HTTP ${res.status}).`;
      const failStatus: TelegramDeliveryStatus = {
        ok: false,
        skipped: false,
        event: 'test',
        httpStatus: res.status,
        reason: String(errorMsg).slice(0, 240),
        timestamp: new Date().toISOString(),
      };
      saveLocalLastTelegramStatus(failStatus);
      params.onStatus?.(failStatus);
      return {
        ok: false,
        error: errorMsg,
      };
    }

    const okMsg =
      typeof json?.sent === 'number'
        ? `სატესტო შეტყობინება წარმატებით გაიგზავნა (${json.sent} მიმღებთან).`
        : 'სატესტო შეტყობინება წარმატებით გაიგზავნა Telegram-ში!';
    const okStatus: TelegramDeliveryStatus = {
      ok: true,
      skipped: false,
      event: 'test',
      httpStatus: res.status,
      reason: okMsg.slice(0, 240),
      timestamp: new Date().toISOString(),
    };
    saveLocalLastTelegramStatus(okStatus);
    params.onStatus?.(okStatus);

    return {
      ok: true,
      message: okMsg,
    };
  } catch {
    const netStatus: TelegramDeliveryStatus = {
      ok: false,
      skipped: false,
      event: 'test',
      reason: 'Telegram სერვერთან დაკავშირება ვერ მოხერხდა.',
      timestamp: new Date().toISOString(),
    };
    saveLocalLastTelegramStatus(netStatus);
    params.onStatus?.(netStatus);
    return {
      ok: false,
      error: 'Telegram სერვერთან დაკავშირება ვერ მოხერხდა.',
    };
  }
}
