import {
  AdminPermissions,
  PublicAiConfig,
  PublicPortfolioCategory,
  PublicSitePermissions,
  PublicSiteSettings,
  TelegramConfig,
  TelegramEventKey,
  TelegramRecipient,
} from '../types';

export const SUPER_ADMIN_EMAIL = 'sarkmmg@gmail.com';

export const DEFAULT_ADMIN_PERMISSIONS: AdminPermissions = {
  // Work / Nails — Default ON for regular Admin
  canManageBookings: true,
  canManageClients: true,
  canManageServices: true,
  canManageRestDays: true,
  canViewStats: true,
  canUseAdminChat: true,
  // Technical / Site — Default OFF for regular Admin (Super Admin only by default)
  canManageSiteContent: false,
  canManageGemini: false,
  canManageWhatsApp: false,
  canManageTelegram: false,
  canManageEmail: false,
  canManageBackup: false,
  canManageTransport: false,
  canManageAdmins: false,
};

export const FULL_SUPER_ADMIN_PERMISSIONS: AdminPermissions = {
  canManageBookings: true,
  canManageClients: true,
  canManageServices: true,
  canManageRestDays: true,
  canViewStats: true,
  canUseAdminChat: true,
  canManageSiteContent: true,
  canManageGemini: true,
  canManageWhatsApp: true,
  canManageTelegram: true,
  canManageEmail: true,
  canManageBackup: true,
  canManageTransport: true,
  canManageAdmins: true,
};

export function sanitizeAdminPermissions(
  raw: Partial<AdminPermissions> | Record<string, unknown> | null | undefined
): AdminPermissions {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof AdminPermissions, unknown>>;
  const pick = (key: keyof AdminPermissions): boolean =>
    typeof src[key] === 'boolean' ? (src[key] as boolean) : DEFAULT_ADMIN_PERMISSIONS[key];
  return {
    canManageBookings: pick('canManageBookings'),
    canManageClients: pick('canManageClients'),
    canManageServices: pick('canManageServices'),
    canManageRestDays: pick('canManageRestDays'),
    canViewStats: pick('canViewStats'),
    canUseAdminChat: pick('canUseAdminChat'),
    canManageSiteContent: pick('canManageSiteContent'),
    canManageGemini: pick('canManageGemini'),
    canManageWhatsApp: pick('canManageWhatsApp'),
    canManageTelegram: pick('canManageTelegram'),
    canManageEmail: pick('canManageEmail'),
    canManageBackup: pick('canManageBackup'),
    canManageTransport: pick('canManageTransport'),
    canManageAdmins: pick('canManageAdmins'),
  };
}

export const DEFAULT_PUBLIC_SITE_PERMISSIONS: PublicSitePermissions = {
  enableOnlineBooking: true,
  enableDirectChat: true,
  enableCustomerAuth: true,
  showAvailabilityOnPublicSite: true,
  showDirectContacts: true,
};

export function sanitizePublicSitePermissions(
  raw: Partial<PublicSitePermissions> | Record<string, unknown> | null | undefined
): PublicSitePermissions {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Partial<
    Record<keyof PublicSitePermissions, unknown>
  >;
  const pick = (key: keyof PublicSitePermissions): boolean =>
    typeof src[key] === 'boolean' ? (src[key] as boolean) : DEFAULT_PUBLIC_SITE_PERMISSIONS[key];
  return {
    enableOnlineBooking: pick('enableOnlineBooking'),
    enableDirectChat: pick('enableDirectChat'),
    enableCustomerAuth: pick('enableCustomerAuth'),
    showAvailabilityOnPublicSite: pick('showAvailabilityOnPublicSite'),
    showDirectContacts: pick('showDirectContacts'),
  };
}

export function isSuperAdminEmail(userEmail: string | null | undefined): boolean {
  return String(userEmail || '').trim().toLowerCase() === SUPER_ADMIN_EMAIL;
}

export const DEFAULT_BACKEND_API_URL = 'https://ekonails-app.onrender.com';

export const PORTFOLIO_CATEGORIES: Array<{
  id: PublicPortfolioCategory;
  label: string;
}> = [
  { id: 'gel_polish', label: 'გელ-ლაქი' },
  { id: 'pedicure', label: 'პედიკური' },
  { id: 'extension', label: 'დაგრძელება' },
  { id: 'french_design', label: 'ფრენჩი / დიზაინი' },
];

export const PORTFOLIO_CATEGORY_LABEL: Record<PublicPortfolioCategory, string> = {
  gel_polish: 'გელ-ლაქი',
  pedicure: 'პედიკური',
  extension: 'დაგრძელება',
  french_design: 'ფრენჩი / დიზაინი',
};

export function getPortfolioCategoryLabel(category: PublicPortfolioCategory): string {
  return PORTFOLIO_CATEGORY_LABEL[category] || 'გელ-ლაქი';
}

export const TELEGRAM_TEMPLATE_VARIABLES = [
  '{name}',
  '{phone}',
  '{district}',
  '{address}',
  '{service}',
  '{date}',
  '{time}',
  '{note}',
] as const;

export const DEFAULT_TELEGRAM_TEMPLATE =
  '💅 ახალი შეკვეთა საიტიდან!\n' +
  '👤 მომხმარებელი: {name}\n' +
  '📞 ტელეფონი: {phone}\n' +
  '📍 უბანი: {district}\n' +
  '🏠 მისამართი: {address}\n' +
  '✨ სერვისი: {service}\n' +
  '📅 თარიღი: {date} · {time}\n' +
  '📝 შენიშვნა: {note}';

export const DEFAULT_TELEGRAM_CONFIG: TelegramConfig = {
  enabled: false,
  botToken: '',
  recipients: [],
  chatIds: [],
  template: DEFAULT_TELEGRAM_TEMPLATE,
  events: {
    new_booking: true,
    new_registration: true,
    booking_cancelled: true,
  },
};

export const PUBLIC_SITE_SETTINGS_STORAGE_KEY = 'ekonails_public_site_settings_v1';

export const DEFAULT_PUBLIC_SITE_SETTINGS: PublicSiteSettings = {
  showPricesOnPublicSite: false,
  allowGuestBooking: false,
  emailNotificationsEnabled: true,
  adminNotificationEmails: [],
  adminPermissions: { ...DEFAULT_ADMIN_PERMISSIONS },
  publicPermissions: { ...DEFAULT_PUBLIC_SITE_PERMISSIONS },
  adminChatOnline: false,
};

const PUBLIC_WORK_TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function sanitizeSiteNotificationEmails(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(
      raw
        .map((item) => String(item ?? '').trim().toLowerCase())
        .filter((e) => e.length >= 5 && e.length <= 160 && e.includes('@') && e.includes('.'))
    )
  ).slice(0, 10);
}

export function sanitizePublicSiteSettings(
  raw: Partial<PublicSiteSettings> | null | undefined
): PublicSiteSettings {
  const workStart =
    typeof raw?.workStart === 'string' && PUBLIC_WORK_TIME_RE.test(raw.workStart.trim())
      ? raw.workStart.trim()
      : undefined;
  const workEnd =
    typeof raw?.workEnd === 'string' && PUBLIC_WORK_TIME_RE.test(raw.workEnd.trim())
      ? raw.workEnd.trim()
      : undefined;
  const emailNotificationsEnabled = raw?.emailNotificationsEnabled !== false;
  const adminNotificationEmails = sanitizeSiteNotificationEmails(raw?.adminNotificationEmails);
  const adminPermissions = sanitizeAdminPermissions(raw?.adminPermissions);
  const publicPermissions = sanitizePublicSitePermissions(raw?.publicPermissions);
  const adminChatOnline = raw?.adminChatOnline === true;
  return {
    showPricesOnPublicSite: raw?.showPricesOnPublicSite === true,
    allowGuestBooking: raw?.allowGuestBooking === true,
    emailNotificationsEnabled,
    adminNotificationEmails,
    adminPermissions,
    publicPermissions,
    adminChatOnline,
    ...(workStart ? { workStart } : {}),
    ...(workEnd ? { workEnd } : {}),
    ...(typeof raw?.updatedAt === 'string' && raw.updatedAt ? { updatedAt: raw.updatedAt } : {}),
  };
}

export function loadCachedPublicSiteSettings(): PublicSiteSettings {
  try {
    const raw = localStorage.getItem(PUBLIC_SITE_SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PUBLIC_SITE_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<PublicSiteSettings>;
    return sanitizePublicSiteSettings(parsed);
  } catch {
    return { ...DEFAULT_PUBLIC_SITE_SETTINGS };
  }
}

export function saveCachedPublicSiteSettings(settings: PublicSiteSettings): PublicSiteSettings {
  const sanitized = sanitizePublicSiteSettings(settings);
  try {
    localStorage.setItem(PUBLIC_SITE_SETTINGS_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore storage quota/private mode errors
  }
  return sanitized;
}

export const PUBLIC_AI_CONFIG_STORAGE_KEY = 'ekonails_public_ai_config_v1';

export const DEFAULT_PUBLIC_AI_WELCOME_MESSAGE =
  'გამარჯობა! 💅 მე ვარ ეკოNail-ის AI კონსულტანტი. მკითხეთ პროცედურების შესახებ ან მომწერეთ და დაგეხმარებით ჩაწერაში.';

export const DEFAULT_PUBLIC_AI_BOOKING_RULES =
  'იყავი თბილი, ზრდილობიანი და ლაკონური. უთხარი, რომ ეკო მუშაობს გამოძახებით თბილისსა და რეგიონებში სრულიად სტერილური ინსტრუმენტებით. თუ სტუმარს სურს ჩაწერა, აუცილებლად სთხოვე სახელი, ტელეფონის ნომერი დასაკავშირებლად, სასურველი პროცედურა და უბანი/თარიღი. ფასები მხოლოდ მაშინ დაასახელე, თუ ფასების ჩვენება ჩართულია, სხვა შემთხვევაში უთხარი, რომ ფასს ეკო ზუსტად დაუდასტურებს ზარზე.';

export const DEFAULT_PUBLIC_AI_CONFIG: PublicAiConfig = {
  enabled: true,
  allowChatBooking: true,
  welcomeMessage: DEFAULT_PUBLIC_AI_WELCOME_MESSAGE,
  bookingRules: DEFAULT_PUBLIC_AI_BOOKING_RULES,
};

function normalizeBrandDisplayText(text: string): string {
  return text
    .replace(/EkoNails\s*[•·—-]\s*ეკო/gi, 'ეკოNail')
    .replace(/EkoNail\s*[•·—-]\s*ეკო/gi, 'ეკოNail')
    .replace(/EkoNails/gi, 'ეკოNail')
    .replace(/EkoNail/gi, 'ეკოNail');
}

export function sanitizePublicAiConfig(
  raw: Partial<PublicAiConfig> | null | undefined
): PublicAiConfig {
  const welcomeRaw =
    typeof raw?.welcomeMessage === 'string'
      ? normalizeBrandDisplayText(raw.welcomeMessage.trim())
      : '';
  const rulesRaw =
    typeof raw?.bookingRules === 'string'
      ? normalizeBrandDisplayText(raw.bookingRules.trim())
      : '';
  return {
    enabled: raw?.enabled !== false,
    allowChatBooking: raw?.allowChatBooking !== false,
    welcomeMessage: (welcomeRaw || DEFAULT_PUBLIC_AI_WELCOME_MESSAGE).slice(0, 1000),
    bookingRules: (rulesRaw || DEFAULT_PUBLIC_AI_BOOKING_RULES).slice(0, 4000),
    ...(typeof raw?.updatedAt === 'string' && raw.updatedAt ? { updatedAt: raw.updatedAt } : {}),
  };
}

export function loadCachedPublicAiConfig(): PublicAiConfig {
  try {
    const raw = localStorage.getItem(PUBLIC_AI_CONFIG_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PUBLIC_AI_CONFIG };
    const parsed = JSON.parse(raw) as Partial<PublicAiConfig>;
    return sanitizePublicAiConfig(parsed);
  } catch {
    return { ...DEFAULT_PUBLIC_AI_CONFIG };
  }
}

export function saveCachedPublicAiConfig(config: PublicAiConfig): PublicAiConfig {
  const sanitized = sanitizePublicAiConfig(config);
  try {
    localStorage.setItem(PUBLIC_AI_CONFIG_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore storage quota/private mode errors
  }
  return sanitized;
}

export function normalizeAdminEmail(raw: string | null | undefined): string {
  return String(raw || '').trim().toLowerCase();
}

export function isValidEmailAddress(raw: string): boolean {
  const email = normalizeAdminEmail(raw);
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && email.length <= 160;
}

export function isAuthorizedAdminEmail(
  userEmail: string | null | undefined,
  dynamicAdminEmails: readonly string[] = []
): boolean {
  const normalized = normalizeAdminEmail(userEmail);
  if (!normalized) return false;
  if (normalized === SUPER_ADMIN_EMAIL) return true;
  return dynamicAdminEmails.some((e) => normalizeAdminEmail(e) === normalized);
}

export function sanitizeAdminEmailsList(emails: readonly string[]): string[] {
  const unique = new Set<string>();
  for (const raw of emails) {
    const email = normalizeAdminEmail(raw);
    if (!email || email === SUPER_ADMIN_EMAIL) continue;
    if (isValidEmailAddress(email)) {
      unique.add(email);
    }
  }
  return Array.from(unique).slice(0, 20);
}

/**
 * Validates an external image URL and converts Google Drive share links into direct lh3 renderable URLs.
 * Strictly blocks unsafe schemes like javascript: or data:text/html.
 */
export function convertExternalImageUrl(rawUrl: string): {
  ok: boolean;
  url: string;
  wasGoogleDriveConverted: boolean;
  error?: string;
} {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return { ok: false, url: '', wasGoogleDriveConverted: false, error: 'მიუთითეთ ფოტოს ბმული.' };
  }

  // Allow safe compressed image data URLs (from client canvas upload)
  if (trimmed.startsWith('data:image/')) {
    if (/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
      return { ok: true, url: trimmed, wasGoogleDriveConverted: false };
    }
    return {
      ok: false,
      url: '',
      wasGoogleDriveConverted: false,
      error: 'მხარდაჭერილია მხოლოდ JPEG, PNG ან WebP სურათები.',
    };
  }

  // Allow local bundled Vite asset paths
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return { ok: true, url: trimmed, wasGoogleDriveConverted: false };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      url: '',
      wasGoogleDriveConverted: false,
      error: 'ბმული არასწორია — უნდა იწყებოდეს https://-ით.',
    };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      ok: false,
      url: '',
      wasGoogleDriveConverted: false,
      error: 'მხოლოდ https:// ფოტოს ბმულებია დაშვებული.',
    };
  }

  const host = parsed.hostname.toLowerCase();

  // Convert Google Drive share links:
  // 1) https://drive.google.com/file/d/<ID>/view?usp=sharing
  // 2) https://drive.google.com/open?id=<ID>
  // 3) https://drive.google.com/uc?id=<ID>&export=view
  // 4) https://drive.google.com/thumbnail?id=<ID>
  if (host === 'drive.google.com' || host === 'docs.google.com') {
    const fileMatch = parsed.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]{10,})/);
    const queryId = parsed.searchParams.get('id');
    const driveId = fileMatch?.[1] || (queryId && /^[a-zA-Z0-9_-]{10,}$/.test(queryId) ? queryId : '');
    if (driveId) {
      return {
        ok: true,
        url: `https://lh3.googleusercontent.com/d/${driveId}`,
        wasGoogleDriveConverted: true,
      };
    }
  }

  return {
    ok: true,
    url: parsed.toString(),
    wasGoogleDriveConverted: false,
  };
}

/**
 * Extracts the first https:// image or Google Drive URL from a free-form message string.
 */
export function extractFirstImageUrlFromText(text: string): string | null {
  const match = String(text || '').match(/https?:\/\/[^\s"'<>]+/i);
  if (!match) return null;
  const converted = convertExternalImageUrl(match[0]);
  return converted.ok ? converted.url : null;
}

/**
 * Validates Georgian mobile phone number (5XX XX XX XX, with optional +995 / 995 prefix).
 */
export function normalizeGeorgianPhone(raw: string): {
  valid: boolean;
  formatted: string;
  digits: string;
} {
  const rawDigits = String(raw || '').replace(/\D/g, '');
  let local9 = rawDigits;
  if (local9.startsWith('995') && local9.length === 12) {
    local9 = local9.slice(3);
  } else if (local9.startsWith('0') && local9.length === 10) {
    local9 = local9.slice(1);
  }
  const valid = /^5\d{8}$/.test(local9);
  if (!valid) {
    return { valid: false, formatted: String(raw || '').trim(), digits: rawDigits };
  }
  const formatted = `${local9.slice(0, 3)} ${local9.slice(3, 5)} ${local9.slice(5, 7)} ${local9.slice(7, 9)}`;
  return { valid: true, formatted, digits: local9 };
}

export function renderTelegramTemplate(
  template: string,
  vars: Record<string, string | undefined>
): string {
  const base = template && template.trim() ? template : DEFAULT_TELEGRAM_TEMPLATE;
  return base.replace(/\{([a-z_]+)\}/gi, (_, key: string) => {
    const val = vars[key];
    return val && val.trim() ? val.trim() : '—';
  });
}

export function deriveEnabledTelegramChatIds(
  recipients: readonly TelegramRecipient[]
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of recipients) {
    const id = String(item?.chatId || '').trim().slice(0, 64);
    if (!item?.enabled || !id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

export function sanitizeTelegramConfig(
  raw: Partial<TelegramConfig> | Record<string, unknown> | null | undefined
): TelegramConfig {
  const rawObj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const eventsRaw = (
    rawObj.events && typeof rawObj.events === 'object' ? rawObj.events : {}
  ) as Partial<Record<TelegramEventKey, boolean>>;

  const hasExplicitRecipients = Array.isArray(rawObj.recipients);
  const sourceList: unknown[] = hasExplicitRecipients
    ? (rawObj.recipients as unknown[])
    : Array.isArray(rawObj.chatIds)
      ? (rawObj.chatIds as unknown[])
      : [];

  const seen = new Set<string>();
  const recipients: TelegramRecipient[] = [];

  for (const entry of sourceList) {
    if (recipients.length >= 15) break;
    if (typeof entry === 'string' || typeof entry === 'number') {
      const chatId = String(entry).trim().slice(0, 64);
      if (!chatId || seen.has(chatId)) continue;
      seen.add(chatId);
      recipients.push({
        chatId,
        name: 'მიმღები',
        enabled: true,
      });
      continue;
    }
    if (entry && typeof entry === 'object') {
      const rec = entry as Record<string, unknown>;
      const chatId = String(rec.chatId ?? rec.id ?? '').trim().slice(0, 64);
      if (!chatId || seen.has(chatId)) continue;
      seen.add(chatId);
      const rawName = String(rec.name ?? rec.label ?? '').trim().slice(0, 80);
      recipients.push({
        chatId,
        name: rawName || 'მიმღები',
        enabled: rec.enabled !== false,
      });
    }
  }

  const chatIds = deriveEnabledTelegramChatIds(recipients);

  return {
    enabled: Boolean(rawObj.enabled),
    botToken: String(rawObj.botToken || '').trim().slice(0, 200),
    recipients,
    chatIds,
    template:
      typeof rawObj.template === 'string' && rawObj.template.trim()
        ? rawObj.template.slice(0, 1500)
        : DEFAULT_TELEGRAM_TEMPLATE,
    events: {
      new_booking: eventsRaw.new_booking !== false,
      new_registration: eventsRaw.new_registration !== false,
      booking_cancelled: eventsRaw.booking_cancelled !== false,
    },
  };
}

/**
 * Compresses an uploaded portfolio/post image client-side via <canvas> to max 900px JPEG
 * keeping output well below Firestore's 1MB document limit (~60–180KB).
 */
export async function compressCmsImageFile(
  file: File,
  maxDimension = 900,
  quality = 0.8
): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('აირჩიეთ სურათის ფაილი (JPG, PNG ან WebP).');
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('ფაილის წაკითხვა ვერ მოხერხდა.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('სურათის დამუშავება ვერ მოხერხდა.'));
    el.src = dataUrl;
  });

  const scale = Math.min(1, maxDimension / Math.max(img.width || 1, img.height || 1));
  const width = Math.max(1, Math.round((img.width || maxDimension) * scale));
  const height = Math.max(1, Math.round((img.height || maxDimension) * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('სურათის შეკუმშვა მიუწვდომელია.');
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  let compressed = canvas.toDataURL('image/jpeg', quality);
  if (compressed.length > 360000) {
    compressed = canvas.toDataURL('image/jpeg', 0.65);
  }
  if (compressed.length > 480000) {
    throw new Error('სურათი ძალიან დიდია — სცადეთ უფრო მცირე ზომის ფოტო ან ლინკი.');
  }
  return compressed;
}
