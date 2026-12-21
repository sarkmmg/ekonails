import { TelegramConfig, TelegramEventKey, TelegramRecipient } from '../types';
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

/**
 * Fire-and-forget notification to the Render backend (/telegram/notify).
 * Never blocks or fails the UI if the external Telegram relay is sleeping or offline.
 */
export function notifyTelegramEvent(params: {
  event: TelegramEventKey;
  vars: TelegramNotifyVars;
  apiBaseUrl?: string;
  apiKey?: string;
}): void {
  const baseUrl = resolveTelegramApiBase(params.apiBaseUrl);
  const apiKey = resolveTelegramApiKey(params.apiKey);

  void fetch(`${baseUrl}/telegram/notify`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(apiKey ? { 'x-api-key': apiKey } : {}),
    },
    body: JSON.stringify({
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
    }),
  }).catch(() => {
    // Fire-and-forget so public booking UI remains instant
  });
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
      return {
        ok: false,
        error:
          json?.error ||
          json?.message ||
          `სატესტო შეტყობინება ვერ გაიგზავნა (HTTP ${res.status}).`,
      };
    }

    return {
      ok: true,
      message:
        typeof json?.sent === 'number'
          ? `სატესტო შეტყობინება წარმატებით გაიგზავნა (${json.sent} მიმღებთან).`
          : 'სატესტო შეტყობინება წარმატებით გაიგზავნა Telegram-ში!',
    };
  } catch {
    return {
      ok: false,
      error: 'Telegram სერვერთან დაკავშირება ვერ მოხერხდა.',
    };
  }
}
