import { GEORGIA_DISTRICTS } from '../data/georgiaLocations';
import { Appointment, CustomerProfile, UserSettings } from '../types';
import { normalizeGeorgianPhone } from './cmsUtils';
import { isTimeUnknown } from './flexibleBooking';
import { addDaysToIso, minutesToTime, timeToMinutes } from './scheduling';

export interface PublicBusyInterval {
  startMin: number;
  endMin: number;
}

export interface PublicAvailabilityState {
  restDays: string[];
  busyByDate: Record<string, PublicBusyInterval[]>;
  workStart: string;
  workEnd: string;
  updatedAt?: string;
}

export interface FreeTimeSlotSuggestion {
  date: string;
  startMinutes: number;
  time: string;
  endTime: string;
}

export interface FreeDaySlots {
  date: string;
  slots: FreeTimeSlotSuggestion[];
}

export interface PublicCartItem {
  serviceId: string;
  serviceName: string;
  durationMinutes: number;
  price: number;
  imageUrl?: string;
  quantity: number;
  /**
   * Grouping key for visit scheduling. Items with the same `visitGroupId`
   * are booked together in one visit; splitting an item assigns a new group ID.
   */
  visitGroupId: string;
}

export interface PublicVisitScheduleChoice {
  date: string;
  time: string;
  timeUnknown: boolean;
}

export interface PublicCartVisitGroup {
  groupId: string;
  items: PublicCartItem[];
  totalDurationMinutes: number;
  totalPrice: number;
  serviceSummary: string;
  primaryServiceId: string;
}

export const PUBLIC_AVAILABILITY_STORAGE_KEY = 'ekonails_public_availability_v1';

export const DEFAULT_PUBLIC_WORK_START = '09:00';
export const DEFAULT_PUBLIC_WORK_END = '23:00';

export const DEFAULT_PUBLIC_AVAILABILITY: PublicAvailabilityState = {
  restDays: [],
  busyByDate: {},
  workStart: DEFAULT_PUBLIC_WORK_START,
  workEnd: DEFAULT_PUBLIC_WORK_END,
};

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Resolves live public working hours with priority:
 * 1) `config/site_settings` (`workStart`, `workEnd`)
 * 2) `public_availability/slots` (`workStart`, `workEnd`)
 * 3) Default fallback `09:00–23:00`
 */
export function resolvePublicWorkingHours(
  siteSettings?: { workStart?: string; workEnd?: string } | null,
  publicAvailability?: { workStart?: string; workEnd?: string; updatedAt?: string } | null
): { workStart: string; workEnd: string; label: string } {
  const siteStartValid =
    typeof siteSettings?.workStart === 'string' && HHMM_RE.test(siteSettings.workStart.trim());
  const siteEndValid =
    typeof siteSettings?.workEnd === 'string' && HHMM_RE.test(siteSettings.workEnd.trim());
  if (siteStartValid && siteEndValid) {
    const workStart = siteSettings!.workStart!.trim();
    const workEnd = siteSettings!.workEnd!.trim();
    return { workStart, workEnd, label: `${workStart}–${workEnd}` };
  }

  const availStartValid =
    typeof publicAvailability?.workStart === 'string' &&
    HHMM_RE.test(publicAvailability.workStart.trim());
  const availEndValid =
    typeof publicAvailability?.workEnd === 'string' &&
    HHMM_RE.test(publicAvailability.workEnd.trim());
  if (availStartValid && availEndValid && publicAvailability?.updatedAt) {
    const workStart = publicAvailability!.workStart!.trim();
    const workEnd = publicAvailability!.workEnd!.trim();
    return { workStart, workEnd, label: `${workStart}–${workEnd}` };
  }

  const workStart = siteStartValid
    ? siteSettings!.workStart!.trim()
    : availStartValid
      ? publicAvailability!.workStart!.trim()
      : DEFAULT_PUBLIC_WORK_START;
  const workEnd = siteEndValid
    ? siteSettings!.workEnd!.trim()
    : availEndValid
      ? publicAvailability!.workEnd!.trim()
      : DEFAULT_PUBLIC_WORK_END;
  return { workStart, workEnd, label: `${workStart}–${workEnd}` };
}

/**
 * Finds the earliest ISO date (YYYY-MM-DD) starting from `startIso` that is NOT in `restDays`.
 * Scans up to `maxDaysAhead` days (default 60) before falling back to `startIso`.
 */
export function findNextAvailableIsoDate(
  startIso: string,
  restDays: readonly string[] = [],
  maxDaysAhead = 60
): string {
  const restSet = new Set(restDays);
  if (!ISO_DATE_RE.test(startIso)) return startIso;
  for (let offset = 0; offset <= maxDaysAhead; offset += 1) {
    const candidate = offset === 0 ? startIso : addDaysToIso(startIso, offset);
    if (!restSet.has(candidate)) {
      return candidate;
    }
  }
  return startIso;
}

function clampInt(val: unknown, min: number, max: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return min;
  return Math.max(min, Math.min(max, Math.round(num)));
}

export function mergeBusyIntervals(intervals: PublicBusyInterval[]): PublicBusyInterval[] {
  const clean = intervals
    .map((iv) => ({
      startMin: clampInt(iv.startMin, 0, 1439),
      endMin: clampInt(iv.endMin, 1, 1440),
    }))
    .filter((iv) => iv.endMin > iv.startMin)
    .sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);

  const merged: PublicBusyInterval[] = [];
  for (const iv of clean) {
    const prev = merged[merged.length - 1];
    if (prev && iv.startMin <= prev.endMin) {
      prev.endMin = Math.max(prev.endMin, iv.endMin);
    } else {
      merged.push({ ...iv });
    }
  }
  return merged;
}

export function sanitizePublicAvailability(
  raw: Partial<PublicAvailabilityState> | null | undefined
): PublicAvailabilityState {
  const workStart =
    typeof raw?.workStart === 'string' && HHMM_RE.test(raw.workStart)
      ? raw.workStart
      : DEFAULT_PUBLIC_AVAILABILITY.workStart;
  const workEnd =
    typeof raw?.workEnd === 'string' && HHMM_RE.test(raw.workEnd)
      ? raw.workEnd
      : DEFAULT_PUBLIC_AVAILABILITY.workEnd;

  const restSet = new Set<string>();
  if (Array.isArray(raw?.restDays)) {
    for (const d of raw.restDays) {
      if (typeof d === 'string' && ISO_DATE_RE.test(d)) {
        restSet.add(d);
      }
    }
  }
  const restDays = Array.from(restSet).sort().slice(0, 90);

  const busyByDate: Record<string, PublicBusyInterval[]> = {};
  if (raw?.busyByDate && typeof raw.busyByDate === 'object') {
    const entries = Object.entries(raw.busyByDate)
      .filter(([dateKey]) => ISO_DATE_RE.test(dateKey))
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(0, 35);
    for (const [dateKey, list] of entries) {
      if (!Array.isArray(list)) continue;
      const merged = mergeBusyIntervals(
        list.filter(
          (item): item is PublicBusyInterval =>
            Boolean(item) &&
            typeof item === 'object' &&
            typeof item.startMin === 'number' &&
            typeof item.endMin === 'number'
        )
      ).slice(0, 24);
      if (merged.length > 0) {
        busyByDate[dateKey] = merged;
      }
    }
  }

  return {
    restDays,
    busyByDate,
    workStart,
    workEnd,
    ...(typeof raw?.updatedAt === 'string' && raw.updatedAt ? { updatedAt: raw.updatedAt } : {}),
  };
}

/**
 * Builds a strictly anonymized availability payload for Firestore `public_availability/slots`.
 * Contains ONLY rest dates, busy [startMin, endMin] intervals over the next 30 days, and working hours.
 * ZERO PII: no client names, phones, addresses, IDs, notes, or prices!
 */
export function buildPublicAvailabilityPayload(
  appointments: Appointment[],
  settings: Pick<UserSettings, 'workStartTime' | 'workEndTime' | 'daysOff'>,
  baseDateIso: string,
  windowDays = 30
): PublicAvailabilityState {
  const maxDateIso = addDaysToIso(baseDateIso, Math.max(1, Math.min(34, windowDays)));
  const restDays = Array.from(
    new Set(
      (settings.daysOff || []).filter(
        (d) => typeof d === 'string' && ISO_DATE_RE.test(d) && d >= baseDateIso
      )
    )
  )
    .sort()
    .slice(0, 90);

  const rawByDate: Record<string, PublicBusyInterval[]> = {};

  for (const apt of appointments) {
    if (apt.status === 'cancelled') continue;
    if (!ISO_DATE_RE.test(apt.date)) continue;
    if (apt.date < baseDateIso || apt.date > maxDateIso) continue;
    if (isTimeUnknown(apt) || apt.startMinutes < 0) continue;

    const startMin = clampInt(apt.startMinutes, 0, 1439);
    const dur = Math.max(15, clampInt(apt.totalDurationMinutes || apt.baseDurationMinutes || 60, 15, 600));
    const endMin = Math.min(1440, startMin + dur);
    if (!rawByDate[apt.date]) rawByDate[apt.date] = [];
    rawByDate[apt.date].push({ startMin, endMin });
  }

  const busyByDate: Record<string, PublicBusyInterval[]> = {};
  for (const dateKey of Object.keys(rawByDate).sort().slice(0, 35)) {
    const merged = mergeBusyIntervals(rawByDate[dateKey]).slice(0, 24);
    if (merged.length > 0) {
      busyByDate[dateKey] = merged;
    }
  }

  return sanitizePublicAvailability({
    restDays,
    busyByDate,
    workStart: settings.workStartTime || DEFAULT_PUBLIC_AVAILABILITY.workStart,
    workEnd: settings.workEndTime || DEFAULT_PUBLIC_AVAILABILITY.workEnd,
  });
}

export function serializePublicAvailabilitySignature(state: PublicAvailabilityState): string {
  return JSON.stringify({
    restDays: state.restDays,
    busyByDate: state.busyByDate,
    workStart: state.workStart,
    workEnd: state.workEnd,
  });
}

export function loadCachedPublicAvailability(): PublicAvailabilityState {
  if (typeof window === 'undefined') return { ...DEFAULT_PUBLIC_AVAILABILITY };
  try {
    const raw = window.localStorage.getItem(PUBLIC_AVAILABILITY_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PUBLIC_AVAILABILITY };
    return sanitizePublicAvailability(JSON.parse(raw) as Partial<PublicAvailabilityState>);
  } catch {
    return { ...DEFAULT_PUBLIC_AVAILABILITY };
  }
}

export function saveCachedPublicAvailability(
  state: PublicAvailabilityState
): PublicAvailabilityState {
  const clean = sanitizePublicAvailability(state);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(PUBLIC_AVAILABILITY_STORAGE_KEY, JSON.stringify(clean));
    } catch {
      // ignore storage errors
    }
  }
  return clean;
}

export interface ComputeFreeSlotsOptions {
  daysAhead?: number;
  stepMinutes?: number;
  travelBufferMinutes?: number;
  nowMinutes?: number;
  maxSlotsPerDay?: number;
}

/**
 * Computes nearest available free time slots over the next `daysAhead` days
 * fitting `durationMinutes`, respecting working hours, rest days, and anonymized busy intervals.
 */
export function computeFreeSlotsForDuration(
  availability: PublicAvailabilityState,
  durationMinutes: number,
  baseDateIso: string,
  options: ComputeFreeSlotsOptions = {}
): FreeDaySlots[] {
  const daysAhead = Math.max(1, Math.min(30, options.daysAhead ?? 14));
  const stepMinutes = Math.max(15, options.stepMinutes ?? 30);
  const travelBuffer = Math.max(0, options.travelBufferMinutes ?? 15);
  const maxSlotsPerDay = Math.max(1, options.maxSlotsPerDay ?? 8);
  const needed = Math.max(15, Math.min(480, Math.round(durationMinutes || 60)));

  const workStartMin = timeToMinutes(availability.workStart || '09:00');
  const workEndMin = Math.max(workStartMin + 60, timeToMinutes(availability.workEnd || '21:00'));
  const restSet = new Set(availability.restDays || []);

  const results: FreeDaySlots[] = [];

  for (let offset = 0; offset < daysAhead; offset += 1) {
    const dateIso = addDaysToIso(baseDateIso, offset);
    if (restSet.has(dateIso)) continue;

    let earliestStart = workStartMin;
    if (offset === 0 && typeof options.nowMinutes === 'number' && Number.isFinite(options.nowMinutes)) {
      const withNotice = options.nowMinutes + 60;
      const rounded = Math.ceil(withNotice / 15) * 15;
      earliestStart = Math.max(workStartMin, rounded);
    }

    if (earliestStart + needed > workEndMin) continue;

    const busyRaw = availability.busyByDate[dateIso] || [];
    const paddedBusy = mergeBusyIntervals(
      busyRaw.map((iv) => ({
        startMin: Math.max(0, iv.startMin - travelBuffer),
        endMin: Math.min(1440, iv.endMin + travelBuffer),
      }))
    );

    // Subtract padded busy intervals from [earliestStart, workEndMin]
    const freeRanges: Array<{ start: number; end: number }> = [];
    let cursor = earliestStart;
    for (const busy of paddedBusy) {
      if (busy.endMin <= cursor) continue;
      if (busy.startMin >= workEndMin) break;
      if (busy.startMin > cursor) {
        freeRanges.push({ start: cursor, end: Math.min(workEndMin, busy.startMin) });
      }
      cursor = Math.max(cursor, busy.endMin);
    }
    if (cursor < workEndMin) {
      freeRanges.push({ start: cursor, end: workEndMin });
    }

    const daySlots: FreeTimeSlotSuggestion[] = [];
    for (const range of freeRanges) {
      if (range.end - range.start < needed) continue;
      // Align first slot to clean 15-min boundary
      let slotStart = Math.ceil(range.start / 15) * 15;
      while (slotStart + needed <= range.end && daySlots.length < maxSlotsPerDay) {
        daySlots.push({
          date: dateIso,
          startMinutes: slotStart,
          time: minutesToTime(slotStart),
          endTime: minutesToTime(slotStart + needed),
        });
        slotStart += stepMinutes;
      }
      if (daySlots.length >= maxSlotsPerDay) break;
    }

    if (daySlots.length > 0) {
      results.push({ date: dateIso, slots: daySlots });
    }
  }

  return results;
}

/**
 * Groups cart items by `visitGroupId` so procedures scheduled for the same visit
 * combine cleanly into one appointment, while split items form separate visit groups.
 */
export function groupCartItemsIntoVisits(items: PublicCartItem[]): PublicCartVisitGroup[] {
  const byGroup = new Map<string, PublicCartItem[]>();
  for (const item of items) {
    if (item.quantity <= 0) continue;
    const key = item.visitGroupId || 'visit-1';
    const existing = byGroup.get(key) || [];
    existing.push(item);
    byGroup.set(key, existing);
  }

  const groups: PublicCartVisitGroup[] = [];
  for (const [groupId, groupItems] of byGroup.entries()) {
    let totalDurationMinutes = 0;
    let totalPrice = 0;
    const labels: string[] = [];

    for (const it of groupItems) {
      const qty = Math.max(1, Math.round(it.quantity));
      totalDurationMinutes += Math.max(15, it.durationMinutes) * qty;
      totalPrice += Math.max(0, it.price) * qty;
      labels.push(qty > 1 ? `${it.serviceName} ×${qty}` : it.serviceName);
    }

    groups.push({
      groupId,
      items: groupItems,
      totalDurationMinutes,
      totalPrice,
      serviceSummary: labels.join(', ').slice(0, 140),
      primaryServiceId: groupItems[0]?.serviceId || '',
    });
  }

  return groups;
}

export interface ProfileBookingReadiness {
  complete: boolean;
  missingPhone: boolean;
  missingCity: boolean;
  missingDistrict: boolean;
  missingAddress: boolean;
}

/**
 * Checks whether a signed-in customer's profile has valid Georgian phone AND complete address
 * (City + District if the city has known districts + Street/Address) for 1-click ordering.
 */
export function checkCustomerProfileBookingReadiness(
  profile: CustomerProfile | null | undefined
): ProfileBookingReadiness {
  if (!profile) {
    return {
      complete: false,
      missingPhone: true,
      missingCity: true,
      missingDistrict: true,
      missingAddress: true,
    };
  }

  const phoneOk = normalizeGeorgianPhone(profile.phone || '').valid;
  const cityClean = (profile.city || '').trim();
  const districtClean = (profile.district || '').trim();
  const addressClean = (profile.address || '').trim();

  const cityHasDistricts = Boolean(
    cityClean &&
      GEORGIA_DISTRICTS.some((d) => d.city.toLowerCase() === cityClean.toLowerCase())
  );

  const missingPhone = !phoneOk;
  const missingCity = !cityClean;
  const missingDistrict = cityHasDistricts && !districtClean;
  const missingAddress = !addressClean;

  return {
    complete: !missingPhone && !missingCity && !missingDistrict && !missingAddress,
    missingPhone,
    missingCity,
    missingDistrict,
    missingAddress,
  };
}
