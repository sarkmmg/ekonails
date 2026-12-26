import { DEFAULT_BACKEND_API_URL } from '../utils/cmsUtils';
import { EmailDeliveryEventType, EmailDeliveryStatus } from '../types';
import { getCurrentFirebaseIdToken } from './firebase';

export type CustomerEmailEventType =
  | 'booking_created'
  | 'confirmed'
  | 'rescheduled'
  | 'cancelled';

export interface CustomerBookingEmailParams {
  enabled?: boolean;
  bookingId?: string;
  to?: string;
  name: string;
  event: CustomerEmailEventType;
  date: string;
  time: string;
  service: string;
  address?: string;
  previousDate?: string;
  previousTime?: string;
  adminComment?: string;
  apiBaseUrl?: string;
  apiKey?: string;
  onStatus?: (status: EmailDeliveryStatus) => void;
}

export interface AdminOrderCopyEmailParams {
  enabled?: boolean;
  bookingId?: string;
  adminEmails?: string[];
  excludeEmail?: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  date: string;
  time: string;
  service: string;
  address?: string;
  note?: string;
  apiBaseUrl?: string;
  apiKey?: string;
  onStatus?: (status: EmailDeliveryStatus) => void;
}

export interface TestEmailParams {
  to: string;
  apiBaseUrl?: string;
  apiKey?: string;
  onStatus?: (status: EmailDeliveryStatus) => void;
}

const EMAIL_FETCH_TIMEOUT_MS = 18_000;
const LAST_EMAIL_STATUS_STORAGE_KEY = 'ekonails_last_email_status_v1';

export function sanitizeNotificationEmailsList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(
      raw
        .map((item) => String(item ?? '').trim().toLowerCase())
        .filter((e) => e.length >= 5 && e.length <= 160 && e.includes('@') && e.includes('.'))
    )
  ).slice(0, 10);
}

export function parseNotificationEmailsInput(raw: string): string[] {
  const parts = String(raw || '')
    .split(/[\s,;]+/)
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);
  return sanitizeNotificationEmailsList(parts);
}

export function loadLocalLastEmailStatus(): EmailDeliveryStatus | null {
  try {
    const raw = localStorage.getItem(LAST_EMAIL_STATUS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<EmailDeliveryStatus> | null;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      (parsed.status !== 'sent' && parsed.status !== 'skipped' && parsed.status !== 'error') ||
      typeof parsed.timestamp !== 'string'
    ) {
      return null;
    }
    return {
      status: parsed.status,
      to: typeof parsed.to === 'string' ? parsed.to : '',
      event: (parsed.event as EmailDeliveryEventType) || 'booking_created',
      ...(typeof parsed.httpStatus === 'number' ? { httpStatus: parsed.httpStatus } : {}),
      reason: typeof parsed.reason === 'string' ? parsed.reason : '',
      timestamp: parsed.timestamp,
    };
  } catch {
    return null;
  }
}

export function saveLocalLastEmailStatus(status: EmailDeliveryStatus): void {
  try {
    localStorage.setItem(LAST_EMAIL_STATUS_STORAGE_KEY, JSON.stringify(status));
  } catch {
    // Ignore storage quota or private-mode failures
  }
}

function emitEmailStatus(
  status: EmailDeliveryStatus,
  onStatus?: (status: EmailDeliveryStatus) => void
): void {
  saveLocalLastEmailStatus(status);
  try {
    onStatus?.(status);
  } catch {
    // Never break calling flow on status callback errors
  }
}

export function resolveEmailApiBase(customUrl?: string): string {
  const envUrl = String(import.meta.env.VITE_WA_AVATAR_API_URL || '')
    .trim()
    .replace(/\/+$/, '');
  const cleanedCustom = String(customUrl || '')
    .trim()
    .replace(/\/+$/, '');

  if (cleanedCustom && /^https?:\/\//i.test(cleanedCustom)) {
    return cleanedCustom;
  }
  if (envUrl && /^https?:\/\//i.test(envUrl)) {
    return envUrl;
  }
  return DEFAULT_BACKEND_API_URL;
}

export function resolveEmailApiKey(customKey?: string): string {
  const direct = String(customKey || '').trim();
  if (direct) return direct;
  return String(import.meta.env.VITE_WA_AVATAR_API_KEY || '').trim();
}

function escapeHtml(raw: string | undefined | null): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatGeorgianDateLabel(isoDate: string): string {
  const trimmed = String(isoDate || '').trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return trimmed || 'დასაზუსტებელია';
  const months = [
    'იანვარი',
    'თებერვალი',
    'მარტი',
    'აპრილი',
    'მაისი',
    'ივნისი',
    'ივლისი',
    'აგვისტო',
    'სექტემბერი',
    'ოქტომბერი',
    'ნოემბერი',
    'დეკემბერი',
  ];
  const year = match[1];
  const monthIdx = Math.max(0, Math.min(11, Number(match[2]) - 1));
  const day = Number(match[3]);
  return `${day} ${months[monthIdx]}, ${year}`;
}

function mapEventToLegacyStatus(event: CustomerEmailEventType): string {
  switch (event) {
    case 'confirmed':
      return 'confirmed';
    case 'booking_created':
      return 'confirmed';
    case 'rescheduled':
      return 'modified';
    case 'cancelled':
      return 'cancelled';
  }
}

export function buildCustomerEmailTemplate(params: {
  name: string;
  event: CustomerEmailEventType;
  date: string;
  time: string;
  service: string;
  address?: string;
  previousDate?: string;
  previousTime?: string;
  adminComment?: string;
}): { subject: string; html: string; text: string } {
  const safeName = escapeHtml(params.name?.trim() || 'ძვირფასო მომხმარებელო');
  const dateLabel = formatGeorgianDateLabel(params.date);
  const timeLabel = params.time?.trim() || 'დრო დასაზუსტებელია';
  const serviceLabel = params.service?.trim() || 'მანიკური / პედიკური';
  const addressLabel = params.address?.trim() || '';
  const commentLabel = params.adminComment?.trim() || '';

  let subject = 'ეკოNail — შეტყობინება ვიზიტის შესახებ';
  let badgeText = 'დადასტურებულია';
  let badgeBg = 'rgba(34,197,94,0.16)';
  let badgeColor = '#86EFAC';
  let badgeBorder = 'rgba(34,197,94,0.32)';
  let heading = 'თქვენი ვიზიტი დადასტურებულია';
  let intro = `გამარჯობა, ${safeName}! მოხარული ვართ გაცნობოთ, რომ თქვენი ვიზიტი წარმატებით დაიგეგმა.`;

  if (params.event === 'booking_created') {
    subject = `ეკოNail — ჩაწერის მოთხოვნა მიღებულია (${dateLabel})`;
    badgeText = 'მოთხოვნა მიღებულია';
    badgeBg = 'rgba(217,119,87,0.18)';
    badgeColor = '#F7B79F';
    badgeBorder = 'rgba(217,119,87,0.35)';
    heading = 'თქვენი ჩაწერის მოთხოვნა მიღებულია';
    intro = `გამარჯობა, ${safeName}! მადლობა ჩაწერისთვის. თქვენი განაცხადი მიღებულია და მალე დაგიდასტურებთ ვიზიტის დეტალებს.`;
  } else if (params.event === 'confirmed') {
    subject = `ეკოNail — ვიზიტი დადასტურებულია (${dateLabel})`;
    badgeText = 'ვიზიტი დადასტურებულია';
    badgeBg = 'rgba(34,197,94,0.16)';
    badgeColor = '#86EFAC';
    badgeBorder = 'rgba(34,197,94,0.32)';
    heading = 'თქვენი ვიზიტი დადასტურებულია';
    intro = `გამარჯობა, ${safeName}! თქვენი ჩაწერა „ეკოNail“-ში წარმატებით დადასტურდა. გელოდებით შეთანხმებულ დროს!`;
  } else if (params.event === 'rescheduled') {
    subject = `ეკოNail — ვიზიტის დრო განახლდა (${dateLabel})`;
    badgeText = 'ვიზიტი განახლდა';
    badgeBg = 'rgba(245,158,11,0.16)';
    badgeColor = '#FCD34D';
    badgeBorder = 'rgba(245,158,11,0.32)';
    heading = 'თქვენი ვიზიტის დეტალები შეიცვალა';
    intro = `გამარჯობა, ${safeName}! გაცნობებთ, რომ თქვენი ვიზიტის დრო ან დეტალები განახლდა. იხილეთ ახალი განრიგი ქვემოთ:`;
  } else if (params.event === 'cancelled') {
    subject = `ეკოNail — ვიზიტი გაუქმებულია (${dateLabel})`;
    badgeText = 'ვიზიტი გაუქმებულია';
    badgeBg = 'rgba(239,68,68,0.16)';
    badgeColor = '#FCA5A5';
    badgeBorder = 'rgba(239,68,68,0.32)';
    heading = 'თქვენი ვიზიტი გაუქმებულია';
    intro = `გამარჯობა, ${safeName}! გაცნობებთ, რომ ქვემოთ მითითებული ვიზიტი გაუქმებულია. სასურველ დროს შეგიძლიათ ხელახლა ჩაეწეროთ ჩვენს საიტზე.`;
  }

  const renderDetailRow = (
    label: string,
    value: string,
    options?: { strikethrough?: boolean }
  ): string => {
    const valueColor = options?.strikethrough ? '#a1a1aa' : '#f4f4f5';
    const valueWeight = options?.strikethrough ? '500' : '600';
    const textDecoration = options?.strikethrough ? 'text-decoration:line-through;' : '';
    return `<tr>
      <td style="width:100%;padding:10px 0;text-align:left;border-bottom:1px solid rgba(255,255,255,0.08);">
        <div style="font-size:12px;color:#a1a1aa;margin-bottom:3px;line-height:1.35;">${escapeHtml(
          label
        )}</div>
        <div style="font-size:15px;font-weight:${valueWeight};color:${valueColor};line-height:1.45;word-break:break-word;${textDecoration}">${escapeHtml(
          value
        )}</div>
      </td>
    </tr>`;
  };

  const prevScheduleValue = [
    params.previousDate ? formatGeorgianDateLabel(params.previousDate) : '',
    params.previousTime || '',
  ]
    .filter(Boolean)
    .join(' · ');

  const prevScheduleRow =
    params.event === 'rescheduled' && prevScheduleValue
      ? renderDetailRow('წინა დრო', prevScheduleValue, { strikethrough: true })
      : '';

  const addressRow = addressLabel ? renderDetailRow('მისამართი', addressLabel) : '';

  const commentBlock = commentLabel
    ? `<div style="margin-top:16px;padding:12px 14px;background-color:#241E21;border-left:3px solid #9E2A4A;border-radius:8px;text-align:left;">
        <div style="font-size:12px;font-weight:700;color:#F4A7BC;margin-bottom:4px;">შენიშვნა:</div>
        <div style="font-size:13.5px;line-height:1.55;color:#E4E4E7;word-break:break-word;">${escapeHtml(
          commentLabel
        )}</div>
      </div>`
    : '';

  const html = `<!doctype html>
<html lang="ka">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1.0" />
    <title>${escapeHtml(subject)}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#110F10;font-family:'Noto Sans Georgian',Arial,Helvetica,sans-serif;color:#f4f4f5;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#110F10;padding:16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;width:100%;background-color:#1B1719;border:1px solid rgba(255,255,255,0.09);border-radius:18px;overflow:hidden;">
            <tr>
              <td style="background:linear-gradient(135deg,#9E2A4A 0%,#7C213B 100%);background-color:#8E2542;padding:20px;text-align:left;">
                <div style="font-size:20px;font-weight:700;color:#FFFFFF;letter-spacing:0.2px;">ეკოNail</div>
                <div style="font-size:12px;color:#F8DCE4;margin-top:3px;">მანიკური და პედიკური გამოძახებით</div>
              </td>
            </tr>
            <tr>
              <td style="padding:20px;text-align:left;">
                <div style="display:inline-block;padding:5px 12px;border-radius:999px;background-color:${badgeBg};color:${badgeColor};border:1px solid ${badgeBorder};font-size:12px;font-weight:700;margin-bottom:14px;">
                  ${escapeHtml(badgeText)}
                </div>
                <h1 style="margin:0 0 10px 0;font-size:19px;line-height:1.35;color:#f4f4f5;font-weight:700;word-break:break-word;">
                  ${escapeHtml(heading)}
                </h1>
                <p style="margin:0 0 18px 0;font-size:14px;line-height:1.6;color:#d4d4d8;">
                  ${intro}
                </p>

                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;border-top:1px solid rgba(255,255,255,0.08);">
                  ${prevScheduleRow}
                  ${renderDetailRow('პროცედურა', serviceLabel)}
                  ${renderDetailRow('თარიღი', dateLabel)}
                  ${renderDetailRow('დრო', timeLabel)}
                  ${addressRow}
                </table>

                ${commentBlock}

                <p style="margin:18px 0 0 0;font-size:12.5px;line-height:1.55;color:#a1a1aa;">
                  კითხვების ან ცვლილებების შემთხვევაში შეგიძლიათ დაგვიკავშირდეთ ნებისმიერ დროს.
                </p>
              </td>
            </tr>
            <tr>
              <td style="background-color:#151213;border-top:1px solid rgba(255,255,255,0.08);padding:14px 20px;text-align:center;font-size:11.5px;color:#a1a1aa;">
                © ${new Date().getFullYear()} ეკოNail · მანიკური და პედიკური გამოძახებით
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const textLines = [
    `ეკოNail — ${heading}`,
    '',
    `პროცედურა: ${serviceLabel}`,
    `თარიღი: ${dateLabel}`,
    `დრო: ${timeLabel}`,
    ...(addressLabel ? [`მისამართი: ${addressLabel}`] : []),
    ...(commentLabel ? [`შენიშვნა: ${commentLabel}`] : []),
  ];

  return {
    subject,
    html,
    text: textLines.join('\n'),
  };
}

export function buildAdminOrderCopyTemplate(params: {
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  date: string;
  time: string;
  service: string;
  address?: string;
  note?: string;
}): { subject: string; html: string; text: string } {
  const safeCustomerName = escapeHtml(params.customerName?.trim() || 'მომხმარებელი');
  const safePhone = params.customerPhone?.trim() || '—';
  const safeCustomerEmail = params.customerEmail?.trim() || 'არ არის მითითებული';
  const dateLabel = formatGeorgianDateLabel(params.date);
  const timeLabel = params.time?.trim() || 'დრო დასაზუსტებელია';
  const serviceLabel = params.service?.trim() || 'მანიკური / პედიკური';
  const addressLabel = params.address?.trim() || '';
  const noteLabel = params.note?.trim() || '';

  const subject = `ეკოNail — ახალი შეკვეთა: ${params.customerName?.trim() || 'მომხმარებელი'} (${dateLabel})`;

  const renderDetailRow = (label: string, value: string): string => `<tr>
      <td style="width:100%;padding:10px 0;text-align:left;border-bottom:1px solid rgba(255,255,255,0.08);">
        <div style="font-size:12px;color:#a1a1aa;margin-bottom:3px;line-height:1.35;">${escapeHtml(
          label
        )}</div>
        <div style="font-size:15px;font-weight:600;color:#f4f4f5;line-height:1.45;word-break:break-word;">${escapeHtml(
          value
        )}</div>
      </td>
    </tr>`;

  const noteBlock = noteLabel
    ? `<div style="margin-top:16px;padding:12px 14px;background-color:#241E21;border-left:3px solid #9E2A4A;border-radius:8px;text-align:left;">
        <div style="font-size:12px;font-weight:700;color:#F4A7BC;margin-bottom:4px;">შენიშვნა:</div>
        <div style="font-size:13.5px;line-height:1.55;color:#E4E4E7;word-break:break-word;">${escapeHtml(
          noteLabel
        )}</div>
      </div>`
    : '';

  const html = `<!doctype html>
<html lang="ka">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1.0" />
    <title>${escapeHtml(subject)}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#110F10;font-family:'Noto Sans Georgian',Arial,Helvetica,sans-serif;color:#f4f4f5;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#110F10;padding:16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;width:100%;background-color:#1B1719;border:1px solid rgba(255,255,255,0.09);border-radius:18px;overflow:hidden;">
            <tr>
              <td style="background:linear-gradient(135deg,#9E2A4A 0%,#7C213B 100%);background-color:#8E2542;padding:20px;text-align:left;">
                <div style="font-size:20px;font-weight:700;color:#FFFFFF;letter-spacing:0.2px;">ეკოNail</div>
                <div style="font-size:12px;color:#F8DCE4;margin-top:3px;">ახალი ონლაინ შეკვეთის ასლი (ადმინისტრატორისთვის)</div>
              </td>
            </tr>
            <tr>
              <td style="padding:20px;text-align:left;">
                <div style="display:inline-block;padding:5px 12px;border-radius:999px;background-color:rgba(217,119,87,0.18);color:#F7B79F;border:1px solid rgba(217,119,87,0.35);font-size:12px;font-weight:700;margin-bottom:14px;">
                  ახალი შეკვეთა
                </div>
                <h1 style="margin:0 0 10px 0;font-size:19px;line-height:1.35;color:#f4f4f5;font-weight:700;word-break:break-word;">
                  შემოვიდა ახალი ჩაწერის მოთხოვნა
                </h1>
                <p style="margin:0 0 18px 0;font-size:14px;line-height:1.6;color:#d4d4d8;">
                  მომხმარებელმა ${safeCustomerName} საიტიდან გამოაგზავნა ახალი შეკვეთა:
                </p>

                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;border-top:1px solid rgba(255,255,255,0.08);">
                  ${renderDetailRow('მომხმარებელი', params.customerName?.trim() || 'მომხმარებელი')}
                  ${renderDetailRow('ტელეფონი', safePhone)}
                  ${renderDetailRow('ელ.ფოსტა', safeCustomerEmail)}
                  ${renderDetailRow('პროცედურა', serviceLabel)}
                  ${renderDetailRow('თარიღი', dateLabel)}
                  ${renderDetailRow('დრო', timeLabel)}
                  ${addressLabel ? renderDetailRow('მისამართი', addressLabel) : ''}
                </table>

                ${noteBlock}
              </td>
            </tr>
            <tr>
              <td style="background-color:#151213;border-top:1px solid rgba(255,255,255,0.08);padding:14px 20px;text-align:center;font-size:11.5px;color:#a1a1aa;">
                © ${new Date().getFullYear()} ეკოNail · ადმინისტრატორის შეტყობინება
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const textLines = [
    `ეკოNail — ახალი ონლაინ შეკვეთის ასლი`,
    '',
    `მომხმარებელი: ${params.customerName?.trim() || 'მომხმარებელი'}`,
    `ტელეფონი: ${safePhone}`,
    `ელ.ფოსტა: ${safeCustomerEmail}`,
    `პროცედურა: ${serviceLabel}`,
    `თარიღი: ${dateLabel}`,
    `დრო: ${timeLabel}`,
    ...(addressLabel ? [`მისამართი: ${addressLabel}`] : []),
    ...(noteLabel ? [`შენიშვნა: ${noteLabel}`] : []),
  ];

  return {
    subject,
    html,
    text: textLines.join('\n'),
  };
}

async function postEmailNotifyWithRetry(
  url: string,
  apiKey: string,
  payload: Record<string, unknown>
): Promise<{
  ok: boolean;
  httpStatus?: number;
  reason: string;
}> {
  let lastError = 'იმეილ სერვერთან დაკავშირება ვერ მოხერხდა';
  let lastHttpStatus: number | undefined;

  for (let attempt = 1; attempt <= 2; attempt++) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = controller
      ? setTimeout(() => controller.abort(), EMAIL_FETCH_TIMEOUT_MS)
      : null;

    try {
      const idToken = await getCurrentFirebaseIdToken();
      const res = await fetch(url, {
        method: 'POST',
        signal: controller?.signal,
        headers: {
          'Content-Type': 'application/json',
          ...(apiKey ? { 'x-api-key': apiKey } : {}),
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
        },
        body: JSON.stringify(payload),
      });

      lastHttpStatus = res.status;
      const bodyText = await res.text().catch(() => '');
      let json: {
        ok?: boolean;
        success?: boolean;
        skipped?: boolean;
        error?: string;
        reason?: string;
        message?: string;
      } | null = null;
      if (bodyText) {
        try {
          json = JSON.parse(bodyText) as {
            ok?: boolean;
            success?: boolean;
            skipped?: boolean;
            error?: string;
            reason?: string;
            message?: string;
          };
        } catch {
          json = null;
        }
      }

      if (res.ok && json?.skipped && json?.ok !== false) {
        return {
          ok: true,
          httpStatus: res.status,
          reason: String(json.reason || 'გამოტოვებულია'),
        };
      }

      if (res.ok && json?.ok !== false && json?.success !== false) {
        return {
          ok: true,
          httpStatus: res.status,
          reason: 'წარმატებით გაიგზავნა',
        };
      }

      const serverMsg =
        json?.error ||
        json?.reason ||
        json?.message ||
        bodyText.slice(0, 140) ||
        `HTTP ${res.status}`;
      lastError = `სერვერის შეცდომა (HTTP ${res.status}): ${serverMsg}`;

      // Retry once on transient 5xx responses (e.g., Render cold-start wake-up)
      if (res.status >= 500 && attempt < 2) {
        await new Promise((r) => setTimeout(r, 1200));
        continue;
      }

      return {
        ok: false,
        httpStatus: res.status,
        reason: lastError,
      };
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      lastError = isAbort
        ? 'სერვერის პასუხის დრო ამოიწურა (შესაძლოა სერვერი იღვიძებდა)'
        : 'იმეილ სერვერთან დაკავშირება ვერ მოხერხდა';
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 1200));
        continue;
      }
      return {
        ok: false,
        ...(typeof lastHttpStatus === 'number' ? { httpStatus: lastHttpStatus } : {}),
        reason: lastError,
      };
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }
  }

  return {
    ok: false,
    ...(typeof lastHttpStatus === 'number' ? { httpStatus: lastHttpStatus } : {}),
    reason: lastError,
  };
}

/**
 * Fire-and-forget customer email notification via companion server.
 * Uses `/email/booking-notify` (verified server-side against Firestore) when a new public
 * booking is created, and `/email/notify` (authenticated via Firebase Admin token) for admin status emails.
 */
export function notifyCustomerBookingEmail(params: CustomerBookingEmailParams): void {
  const cleanTo = String(params.to || '').trim().toLowerCase();
  const timestamp = new Date().toISOString();

  if (params.enabled === false) {
    emitEmailStatus(
      {
        status: 'skipped',
        to: cleanTo,
        event: params.event,
        reason: 'იმეილ შეტყობინებები გამორთულია პარამეტრებში',
        timestamp,
      },
      params.onStatus
    );
    return;
  }

  if (!cleanTo || !cleanTo.includes('@')) {
    emitEmailStatus(
      {
        status: 'skipped',
        to: '',
        event: params.event,
        reason: 'მომხმარებელს ელ.ფოსტა არ აქვს მითითებული',
        timestamp,
      },
      params.onStatus
    );
    return;
  }

  const baseUrl = resolveEmailApiBase(params.apiBaseUrl);
  const apiKey = resolveEmailApiKey(params.apiKey);
  const template = buildCustomerEmailTemplate({
    name: params.name,
    event: params.event,
    date: params.date,
    time: params.time,
    service: params.service,
    address: params.address,
    previousDate: params.previousDate,
    previousTime: params.previousTime,
    adminComment: params.adminComment,
  });

  const useBookingNotify = params.event === 'booking_created' && Boolean(params.bookingId);
  const endpoint = useBookingNotify ? `${baseUrl}/email/booking-notify` : `${baseUrl}/email/notify`;

  void postEmailNotifyWithRetry(endpoint, apiKey, {
    ...(useBookingNotify ? { bookingId: params.bookingId, target: 'customer' } : {}),
    to: cleanTo,
    name: params.name || '',
    event: params.event,
    status: mapEventToLegacyStatus(params.event),
    brand: 'ეკოNail',
    subject: template.subject,
    html: template.html,
    text: template.text,
    date: params.date || '',
    time: params.time || '',
    service: params.service || '',
    address: params.address || '',
    adminComment: params.adminComment || '',
  }).then((result) => {
    if (!result.ok) {
      console.warn(
        `[EmailNotify] Failed for to=${cleanTo} event=${params.event}: ${result.reason}`
      );
    }
    emitEmailStatus(
      {
        status: result.ok ? 'sent' : 'error',
        to: cleanTo,
        event: params.event,
        ...(typeof result.httpStatus === 'number' ? { httpStatus: result.httpStatus } : {}),
        reason: result.reason,
        timestamp: new Date().toISOString(),
      },
      params.onStatus
    );
  });
}

/**
 * Admin copy notifications when a new online booking arrives.
 * When `bookingId` is provided, delegates recipient lookup strictly server-side (`/email/booking-notify`)
 * so admin email addresses are never exposed to public website visitors.
 */
export function notifyAdminOrderCopyEmails(params: AdminOrderCopyEmailParams): void {
  if (params.enabled === false) return;
  const exclude = String(params.excludeEmail || '').trim().toLowerCase();
  const baseUrl = resolveEmailApiBase(params.apiBaseUrl);
  const apiKey = resolveEmailApiKey(params.apiKey);
  const template = buildAdminOrderCopyTemplate({
    customerName: params.customerName,
    customerPhone: params.customerPhone,
    customerEmail: params.customerEmail,
    date: params.date,
    time: params.time,
    service: params.service,
    address: params.address,
    note: params.note,
  });

  if (params.bookingId) {
    void postEmailNotifyWithRetry(`${baseUrl}/email/booking-notify`, apiKey, {
      bookingId: params.bookingId,
      target: 'admin',
      excludeEmail: exclude,
      subject: template.subject,
      html: template.html,
      text: template.text,
    }).then((result) => {
      if (!result.ok) {
        console.warn(`[EmailNotify] Server-side admin copy failed: ${result.reason}`);
      }
      if (!exclude || !result.ok) {
        emitEmailStatus(
          {
            status: result.ok ? 'sent' : 'error',
            to: 'admin',
            event: 'admin_copy',
            ...(typeof result.httpStatus === 'number' ? { httpStatus: result.httpStatus } : {}),
            reason: result.ok ? 'ახალი შეკვეთის ასლი გაიგზავნა' : result.reason,
            timestamp: new Date().toISOString(),
          },
          params.onStatus
        );
      }
    });
    return;
  }

  const recipients = sanitizeNotificationEmailsList(params.adminEmails).filter(
    (email) => email !== exclude
  );
  if (recipients.length === 0) return;

  recipients.forEach((adminEmail) => {
    void postEmailNotifyWithRetry(`${baseUrl}/email/notify`, apiKey, {
      to: adminEmail,
      name: 'ეკოNail ადმინისტრატორი',
      event: 'booking_created',
      status: 'confirmed',
      brand: 'ეკოNail',
      subject: template.subject,
      html: template.html,
      text: template.text,
      date: params.date || '',
      time: params.time || '',
      service: params.service || '',
      address: params.address || '',
      adminComment: params.note || '',
    }).then((result) => {
      if (!result.ok) {
        console.warn(`[EmailNotify] Admin copy failed for ${adminEmail}: ${result.reason}`);
      }
      if (!exclude || !result.ok) {
        emitEmailStatus(
          {
            status: result.ok ? 'sent' : 'error',
            to: adminEmail,
            event: 'admin_copy',
            ...(typeof result.httpStatus === 'number' ? { httpStatus: result.httpStatus } : {}),
            reason: result.ok ? 'ახალი შეკვეთის ასლი გაიგზავნა' : result.reason,
            timestamp: new Date().toISOString(),
          },
          params.onStatus
        );
      }
    });
  });
}

/**
 * Sends a test email through `POST {apiUrl}/email/test` from Admin Settings.
 */
export async function sendTestCustomerEmail(
  params: TestEmailParams
): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const to = String(params.to || '').trim().toLowerCase();
  if (!to || !to.includes('@')) {
    const errMsg = 'გთხოვთ მიუთითოთ სწორი ელ.ფოსტის მისამართი სატესტო წერილისთვის.';
    emitEmailStatus(
      {
        status: 'skipped',
        to: '',
        event: 'test',
        reason: errMsg,
        timestamp: new Date().toISOString(),
      },
      params.onStatus
    );
    return {
      ok: false,
      error: errMsg,
    };
  }

  const baseUrl = resolveEmailApiBase(params.apiBaseUrl);
  const apiKey = resolveEmailApiKey(params.apiKey);
  const nowStr = new Date().toLocaleTimeString('ka-GE', {
    hour: '2-digit',
    minute: '2-digit',
  });
  const template = buildCustomerEmailTemplate({
    name: 'ეკოNail ადმინისტრატორი',
    event: 'confirmed',
    date: new Date().toISOString().slice(0, 10),
    time: nowStr,
    service: 'სატესტო იმეილ შეტყობინება (Brevo)',
    address: 'თბილისი — გამოძახებით სერვისი',
    adminComment: 'ეს არის სატესტო წერილი „ეკოNail“-ის პარამეტრებიდან. იმეილ სერვისი გამართულად მუშაობს!',
  });

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller
    ? setTimeout(() => controller.abort(), EMAIL_FETCH_TIMEOUT_MS)
    : null;

  try {
    const idToken = await getCurrentFirebaseIdToken();
    const res = await fetch(`${baseUrl}/email/test`, {
      method: 'POST',
      signal: controller?.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey ? { 'x-api-key': apiKey } : {}),
        ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
      },
      body: JSON.stringify({
        to,
        brand: 'ეკოNail',
        subject: 'ეკოNail — სატესტო იმეილ შეტყობინება',
        html: template.html,
        text: template.text,
      }),
    });

    const json = (await res.json().catch(() => null)) as {
      ok?: boolean;
      success?: boolean;
      message?: string;
      error?: string;
      reason?: string;
    } | null;

    if (!res.ok || json?.ok === false || json?.success === false) {
      const errMsg =
        json?.error ||
        json?.reason ||
        json?.message ||
        `სატესტო წერილი ვერ გაიგზავნა (HTTP ${res.status}).`;
      emitEmailStatus(
        {
          status: 'error',
          to,
          event: 'test',
          httpStatus: res.status,
          reason: errMsg,
          timestamp: new Date().toISOString(),
        },
        params.onStatus
      );
      return {
        ok: false,
        error: errMsg,
      };
    }

    const okMsg = `სატესტო წერილი წარმატებით გაიგზავნა მისამართზე ${to}.`;
    emitEmailStatus(
      {
        status: 'sent',
        to,
        event: 'test',
        httpStatus: res.status,
        reason: 'სატესტო წერილი წარმატებით გაიგზავნა',
        timestamp: new Date().toISOString(),
      },
      params.onStatus
    );
    return {
      ok: true,
      message: okMsg,
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    const errMsg = isAbort
      ? 'სერვერის პასუხის დრო ამოიწურა — შესაძლოა სერვერი იღვიძებდეს, სცადეთ კიდევ ერთხელ.'
      : 'იმეილ სერვერთან დაკავშირება ვერ მოხერხდა. შეამოწმეთ ინტერნეტი ან API მისამართი.';
    emitEmailStatus(
      {
        status: 'error',
        to,
        event: 'test',
        reason: errMsg,
        timestamp: new Date().toISOString(),
      },
      params.onStatus
    );
    return {
      ok: false,
      error: errMsg,
    };
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}
