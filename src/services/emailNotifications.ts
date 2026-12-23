import { DEFAULT_BACKEND_API_URL } from '../utils/cmsUtils';
import { DEFAULT_WA_AVATAR_API_KEY } from '../data/sampleData';

export type CustomerEmailEventType =
  | 'booking_created'
  | 'confirmed'
  | 'rescheduled'
  | 'cancelled';

export interface CustomerBookingEmailParams {
  enabled?: boolean;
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
}

export interface TestEmailParams {
  to: string;
  apiBaseUrl?: string;
  apiKey?: string;
}

const EMAIL_FETCH_TIMEOUT_MS = 15_000;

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
  const envKey = String(import.meta.env.VITE_WA_AVATAR_API_KEY || '').trim();
  return envKey || DEFAULT_WA_AVATAR_API_KEY;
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
  let badgeBg = '#EAF5EE';
  let badgeColor = '#1E4A33';
  let heading = 'თქვენი ვიზიტი დადასტურებულია';
  let intro = `გამარჯობა, ${safeName}! მოხარული ვართ გაცნობოთ, რომ თქვენი ვიზიტი წარმატებით დაიგეგმა.`;

  if (params.event === 'booking_created') {
    subject = `ეკოNail — ჩაწერის მოთხოვნა მიღებულია (${dateLabel})`;
    badgeText = 'მოთხოვნა მიღებულია';
    badgeBg = '#F9EDE9';
    badgeColor = '#8A4436';
    heading = 'თქვენი ჩაწერის მოთხოვნა მიღებულია';
    intro = `გამარჯობა, ${safeName}! მადლობა ჩაწერისთვის. თქვენი განაცხადი მიღებულია და მალე დაგიდასტურებთ ვიზიტის დეტალებს.`;
  } else if (params.event === 'confirmed') {
    subject = `ეკოNail — ვიზიტი დადასტურებულია (${dateLabel})`;
    badgeText = 'ვიზიტი დადასტურებულია';
    badgeBg = '#EAF5EE';
    badgeColor = '#1E4A33';
    heading = 'თქვენი ვიზიტი დადასტურებულია';
    intro = `გამარჯობა, ${safeName}! თქვენი ჩაწერა „ეკოNail“-ში წარმატებით დადასტურდა. გელოდებით შეთანხმებულ დროს!`;
  } else if (params.event === 'rescheduled') {
    subject = `ეკოNail — ვიზიტის დრო განახლდა (${dateLabel})`;
    badgeText = 'ვიზიტი განახლდა';
    badgeBg = '#FDF3E6';
    badgeColor = '#6B3C0A';
    heading = 'თქვენი ვიზიტის დეტალები შეიცვალა';
    intro = `გამარჯობა, ${safeName}! გაცნობებთ, რომ თქვენი ვიზიტის დრო ან დეტალები განახლდა. იხილეთ ახალი განრიგი ქვემოთ:`;
  } else if (params.event === 'cancelled') {
    subject = `ეკოNail — ვიზიტი გაუქმებულია (${dateLabel})`;
    badgeText = 'ვიზიტი გაუქმებულია';
    badgeBg = '#FCECEC';
    badgeColor = '#781D1D';
    heading = 'თქვენი ვიზიტი გაუქმებულია';
    intro = `გამარჯობა, ${safeName}! გაცნობებთ, რომ ქვემოთ მითითებული ვიზიტი გაუქმებულია. სასურველ დროს შეგიძლიათ ხელახლა ჩაეწეროთ ჩვენს საიტზე.`;
  }

  const prevScheduleRow =
    params.event === 'rescheduled' && (params.previousDate || params.previousTime)
      ? `<tr>
          <td style="padding:8px 0;color:#756A6F;font-size:13px;border-bottom:1px solid #EFE9E5;">წინა დრო</td>
          <td style="padding:8px 0;color:#8A7D82;font-size:13px;text-align:right;text-decoration:line-through;border-bottom:1px solid #EFE9E5;">${escapeHtml(
            [
              params.previousDate ? formatGeorgianDateLabel(params.previousDate) : '',
              params.previousTime || '',
            ]
              .filter(Boolean)
              .join(' · ')
          )}</td>
        </tr>`
      : '';

  const addressRow = addressLabel
    ? `<tr>
        <td style="padding:8px 0;color:#756A6F;font-size:13px;border-bottom:1px solid #EFE9E5;">მისამართი</td>
        <td style="padding:8px 0;color:#1E1B1E;font-size:13px;font-weight:600;text-align:right;border-bottom:1px solid #EFE9E5;">${escapeHtml(
          addressLabel
        )}</td>
      </tr>`
    : '';

  const commentBlock = commentLabel
    ? `<div style="margin-top:16px;padding:12px 14px;background-color:#FAF8F6;border-left:3px solid #9E2A4A;border-radius:8px;">
        <div style="font-size:12px;font-weight:700;color:#9E2A4A;margin-bottom:4px;">შენიშვნა:</div>
        <div style="font-size:13px;line-height:1.55;color:#473E42;">${escapeHtml(commentLabel)}</div>
      </div>`
    : '';

  const html = `<!doctype html>
<html lang="ka">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1.0" />
    <title>${escapeHtml(subject)}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#FAF8F6;font-family:'Noto Sans Georgian',Arial,Helvetica,sans-serif;color:#1E1B1E;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#FAF8F6;padding:24px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background-color:#FFFFFF;border:1px solid #EAE3DF;border-radius:18px;overflow:hidden;">
            <tr>
              <td style="background:linear-gradient(135deg,#9E2A4A 0%,#7C213B 100%);padding:22px 24px;text-align:left;">
                <div style="font-size:20px;font-weight:700;color:#FFFFFF;letter-spacing:0.2px;">ეკოNail</div>
                <div style="font-size:12px;color:#F8DCE4;margin-top:3px;">მანიკური და პედიკური გამოძახებით</div>
              </td>
            </tr>
            <tr>
              <td style="padding:24px;">
                <div style="display:inline-block;padding:5px 12px;border-radius:999px;background-color:${badgeBg};color:${badgeColor};font-size:12px;font-weight:700;margin-bottom:14px;">
                  ${escapeHtml(badgeText)}
                </div>
                <h1 style="margin:0 0 10px 0;font-size:19px;line-height:1.35;color:#1E1B1E;font-weight:700;">
                  ${escapeHtml(heading)}
                </h1>
                <p style="margin:0 0 18px 0;font-size:14px;line-height:1.6;color:#574E52;">
                  ${intro}
                </p>

                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-top:1px solid #EFE9E5;">
                  ${prevScheduleRow}
                  <tr>
                    <td style="padding:8px 0;color:#756A6F;font-size:13px;border-bottom:1px solid #EFE9E5;">პროცედურა</td>
                    <td style="padding:8px 0;color:#1E1B1E;font-size:13px;font-weight:700;text-align:right;border-bottom:1px solid #EFE9E5;">${escapeHtml(
                      serviceLabel
                    )}</td>
                  </tr>
                  <tr>
                    <td style="padding:8px 0;color:#756A6F;font-size:13px;border-bottom:1px solid #EFE9E5;">თარიღი</td>
                    <td style="padding:8px 0;color:#1E1B1E;font-size:13px;font-weight:700;text-align:right;border-bottom:1px solid #EFE9E5;">${escapeHtml(
                      dateLabel
                    )}</td>
                  </tr>
                  <tr>
                    <td style="padding:8px 0;color:#756A6F;font-size:13px;border-bottom:1px solid #EFE9E5;">დრო</td>
                    <td style="padding:8px 0;color:#9E2A4A;font-size:13px;font-weight:700;text-align:right;border-bottom:1px solid #EFE9E5;">${escapeHtml(
                      timeLabel
                    )}</td>
                  </tr>
                  ${addressRow}
                </table>

                ${commentBlock}

                <p style="margin:20px 0 0 0;font-size:12.5px;line-height:1.55;color:#756A6F;">
                  კითხვების ან ცვლილებების შემთხვევაში შეგიძლიათ დაგვიკავშირდეთ ნებისმიერ დროს.
                </p>
              </td>
            </tr>
            <tr>
              <td style="background-color:#FAF8F6;border-top:1px solid #EFE9E5;padding:14px 24px;text-align:center;font-size:11.5px;color:#8A7D82;">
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

/**
 * Fire-and-forget customer email notification via companion server (`POST /email/notify`).
 * Respects `enabled` toggle and silently logs errors without blocking any booking flow.
 */
export function notifyCustomerBookingEmail(params: CustomerBookingEmailParams): void {
  if (params.enabled === false) return;

  const to = String(params.to || '').trim();
  if (!to || !to.includes('@')) return;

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

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller
    ? setTimeout(() => controller.abort(), EMAIL_FETCH_TIMEOUT_MS)
    : null;

  void fetch(`${baseUrl}/email/notify`, {
    method: 'POST',
    keepalive: true,
    signal: controller?.signal,
    headers: {
      'Content-Type': 'application/json',
      ...(apiKey ? { 'x-api-key': apiKey } : {}),
    },
    body: JSON.stringify({
      to,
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
    }),
  })
    .then(async (res) => {
      if (!res.ok) {
        const bodyText = await res.text().catch(() => '');
        console.warn(
          `[EmailNotify] Server responded HTTP ${res.status} for event=${params.event}:`,
          bodyText.slice(0, 180)
        );
      }
    })
    .catch((err) => {
      console.warn('[EmailNotify] Silent fallback (server sleeping or unreachable):', err);
    })
    .finally(() => {
      if (timeoutId) clearTimeout(timeoutId);
    });
}

/**
 * Sends a test email through `POST {apiUrl}/email/test` from Admin Settings.
 */
export async function sendTestCustomerEmail(
  params: TestEmailParams
): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const to = String(params.to || '').trim();
  if (!to || !to.includes('@')) {
    return {
      ok: false,
      error: 'გთხოვთ მიუთითოთ სწორი ელ.ფოსტის მისამართი სატესტო წერილისთვის.',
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
    const res = await fetch(`${baseUrl}/email/test`, {
      method: 'POST',
      signal: controller?.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey ? { 'x-api-key': apiKey } : {}),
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
      message?: string;
      error?: string;
      reason?: string;
    } | null;

    if (!res.ok || json?.ok === false) {
      return {
        ok: false,
        error:
          json?.error ||
          json?.reason ||
          json?.message ||
          `სატესტო წერილი ვერ გაიგზავნა (HTTP ${res.status}).`,
      };
    }

    return {
      ok: true,
      message: `სატესტო წერილი წარმატებით გაიგზავნა მისამართზე ${to}.`,
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      error: isAbort
        ? 'სერვერის პასუხის დრო ამოიწურა — შესაძლოა სერვერი იღვიძებდეს, სცადეთ კიდევ ერთხელ.'
        : 'იმეილ სერვერთან დაკავშირება ვერ მოხერხდა. შეამოწმეთ ინტერნეტი ან API მისამართი.',
    };
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}
