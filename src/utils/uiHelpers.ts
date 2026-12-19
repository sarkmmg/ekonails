import type { AnalyticsPeriod } from '../types';

/**
 * Sanitizes a raw numeric input string while the user is actively typing.
 * - Replaces Georgian/European comma with dot when decimals are allowed
 * - Removes non-numeric characters
 * - Strips redundant leading zeros ("0120" -> "120", "00" -> "0"), while preserving "0.5", "0.", and ""
 */
export function sanitizeNumericDraft(raw: string, allowDecimal = false): string {
  const normalized = allowDecimal ? raw.replace(/,/g, '.') : raw;
  let cleaned = '';
  let seenDot = false;

  for (const ch of normalized) {
    if (ch >= '0' && ch <= '9') {
      cleaned += ch;
    } else if (allowDecimal && ch === '.' && !seenDot) {
      seenDot = true;
      cleaned += cleaned.length === 0 ? '0.' : '.';
    }
  }

  if (cleaned === '') return '';

  if (allowDecimal && cleaned.includes('.')) {
    const [intPart, decPart] = cleaned.split('.');
    const strippedInt = intPart.replace(/^0+(?=\d)/, '') || '0';
    return `${strippedInt}.${decPart}`;
  }

  return cleaned.replace(/^0+(?=\d)/, '');
}

/**
 * Parses a draft numeric string to a number without clamping mid-edit (for live state updates
 * only when the draft is a valid non-empty number).
 */
export function parseLiveNumericDraft(raw: string, allowDecimal = false): number | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '.') return null;
  const parsed = allowDecimal ? Number(trimmed) : parseInt(trimmed, 10);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Finalizes a numeric draft on blur, restoring fallback when empty/invalid and clamping to [min, max].
 */
export function commitNumericValue(
  raw: string,
  options: { min?: number; max?: number; fallback: number; allowDecimal?: boolean }
): number {
  const { min = 0, max = Number.MAX_SAFE_INTEGER, fallback, allowDecimal = false } = options;
  const parsed = parseLiveNumericDraft(raw, allowDecimal);
  if (parsed === null) {
    return Math.min(max, Math.max(min, fallback));
  }
  const clamped = Math.min(max, Math.max(min, parsed));
  return allowDecimal ? Math.round(clamped * 100) / 100 : Math.round(clamped);
}

/**
 * Builds the exact Google Maps address query strictly from [city, district, street]
 * — never including apartment numbers or fallback demo coordinates.
 */
export function buildExactAddressQuery(
  city?: string,
  district?: string,
  street?: string
): string {
  return [city, district, street]
    .map((part) => (part || '').trim())
    .filter(Boolean)
    .join(', ');
}

/**
 * Builds an exact Google Maps Search URL using only the entered text address (no apartment, no coords).
 */
export function buildExactGoogleMapsSearchUrl(
  city?: string,
  district?: string,
  street?: string
): string {
  const query = buildExactAddressQuery(city, district, street);
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

/**
 * Builds an embeddable Google Maps iframe URL for the compact mini-map preview card.
 */
export function buildGoogleMapsMiniEmbedUrl(
  city?: string,
  district?: string,
  street?: string
): string | null {
  const query = buildExactAddressQuery(city, district, street);
  if (!query) return null;
  return `https://maps.google.com/maps?q=${encodeURIComponent(query)}&t=&z=15&ie=UTF8&iwloc=&output=embed`;
}

const ANALYTICS_PERIOD_ORDER: AnalyticsPeriod[] = ['week', 'month', 'year'];

/**
 * Resolves the next analytics period on a horizontal touch swipe.
 * - Swiping left (deltaX <= -48) advances forward: week -> month -> year
 * - Swiping right (deltaX >= 48) moves backward: year -> month -> week
 * - Ignores predominantly vertical scrolls (|deltaX| <= |deltaY| * 1.2)
 */
export function getNextSwipePeriod(
  current: AnalyticsPeriod,
  deltaX: number,
  deltaY: number,
  minDistance = 48
): AnalyticsPeriod | null {
  if (Math.abs(deltaX) < minDistance) return null;
  if (Math.abs(deltaX) <= Math.abs(deltaY) * 1.2) return null;

  const idx = ANALYTICS_PERIOD_ORDER.indexOf(current);
  if (idx === -1) return null;

  if (deltaX < 0 && idx < ANALYTICS_PERIOD_ORDER.length - 1) {
    return ANALYTICS_PERIOD_ORDER[idx + 1];
  }
  if (deltaX > 0 && idx > 0) {
    return ANALYTICS_PERIOD_ORDER[idx - 1];
  }
  return null;
}

/**
 * Evaluates whether the post-update "What's New" modal should open.
 * - First install (storedVersion === null): do NOT show modal; return shouldPersistSilently = true.
 * - Subsequent app update (storedVersion !== normalizedCurrent): show modal.
 * - Same version: do NOT show modal.
 */
export function evaluatePostUpdatePrompt(
  storedVersion: string | null,
  currentVersion: string
): { shouldShow: boolean; shouldPersistSilently: boolean; normalizedCurrent: string } {
  const clean = (v: string) => v.trim().replace(/^v/i, '');
  const normalizedCurrent = clean(currentVersion) || '1.0.0';

  if (storedVersion === null || storedVersion.trim() === '') {
    return {
      shouldShow: false,
      shouldPersistSilently: true,
      normalizedCurrent,
    };
  }

  const normalizedStored = clean(storedVersion);
  return {
    shouldShow: normalizedStored !== normalizedCurrent,
    shouldPersistSilently: false,
    normalizedCurrent,
  };
}
