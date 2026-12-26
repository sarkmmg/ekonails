/**
 * Canonical Georgian & international phone normalization, formatting, and link builders.
 * Shared across client matching, CMS/public forms, WhatsApp avatar API, and call/SMS/WA links.
 */

/**
 * Strips all non-digit characters from a raw phone string.
 */
export function extractPhoneDigits(raw: string | null | undefined): string {
  if (!raw) return '';
  return String(raw).replace(/\D/g, '');
}

/**
 * Strips all non-digit characters and returns the last 9 digits (Georgian mobile format, e.g. 599123456).
 * Returns an empty string if fewer than 9 digits exist so empty/partial numbers never falsely collide.
 */
export function normalizePhoneKey(phone: string | null | undefined): string {
  const digits = extractPhoneDigits(phone);
  if (digits.length < 9) return '';
  return digits.slice(-9);
}

/**
 * Validates Georgian mobile phone number (5XX XX XX XX, with optional +995 / 995 / 0 prefix).
 */
export function normalizeGeorgianPhone(raw: string): {
  valid: boolean;
  formatted: string;
  digits: string;
} {
  const rawDigits = extractPhoneDigits(raw);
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

/**
 * Strips spaces/symbols and normalizes Georgian numbers to international digits-only format:
 * - `5XXXXXXXX` -> `9955XXXXXXXX`
 * - `05XXXXXXXX` -> `9955XXXXXXXX`
 * - `+995 5XX XX XX XX` / `00995...` -> `9955XXXXXXXX`
 */
export function normalizeGeorgianWhatsAppPhone(rawPhone: string): string {
  let digits = extractPhoneDigits(rawPhone);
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
 * Normalizes a phone string for tel:/sms:/WhatsApp links (e.g. `+995599123456`).
 */
export function sanitizePhoneForLink(phone: string): string {
  const cleaned = String(phone || '').replace(/[^\d+]/g, '');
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
