import {
  Appointment,
  Client,
  SmartTimeSuggestion,
  UserSettings,
} from '../types';
import { isDayOffDate, isTimeUnknown } from './flexibleBooking';
import {
  addDaysToIso,
  analyzeBidirectionalFit,
  daysBetweenIso,
  estimateOfflineRoute,
  haversineKm,
  roundUpTo5,
  timeToMinutes,
} from './scheduling';

/**
 * Neighboring Tbilisi districts map for fast, accurate locality clustering.
 */
const TBILISI_NEIGHBOR_DISTRICTS: Record<string, string[]> = {
  საბურთალო: ['ვაკე', 'ვერა', 'დიდუბე', 'დიღმის მასივი', 'ბაგები', 'ნუცუბიძე'],
  ვაკე: ['საბურთალო', 'ვერა', 'ბაგები', 'მთაწმინდა', 'სოლოლაკი'],
  ვერა: ['ვაკე', 'მთაწმინდა', 'საბურთალო', 'ჩუღურეთი', 'სოლოლაკი'],
  მთაწმინდა: ['ვერა', 'სოლოლაკი', 'ვაკე', 'ჩუღურეთი', 'ორთაჭალა'],
  სოლოლაკი: ['მთაწმინდა', 'ვერა', 'ორთაჭალა', 'ავლაბარი', 'კრწანისი'],
  ჩუღურეთი: ['ვერა', 'დიდუბე', 'ნაძალადევი', 'ავლაბარი', 'მთაწმინდა'],
  დიდუბე: ['საბურთალო', 'ჩუღურეთი', 'ნაძალადევი', 'დიღმის მასივი'],
  'დიღმის მასივი': ['დიდუბე', 'საბურთალო', 'დიდი დიღომი', 'სანზონა'],
  'დიდი დიღომი': ['დიღმის მასივი', 'საბურთალო', 'გლდანი'],
  ნაძალადევი: ['დიდუბე', 'ჩუღურეთი', 'სანზონა', 'თემქა'],
  სანზონა: ['ნაძალადევი', 'დიღმის მასივი', 'თემქა', 'გლდანი'],
  თემქა: ['გლდანი', 'მუხიანი', 'სანზონა', 'ნაძალადევი'],
  გლდანი: ['მუხიანი', 'თემქა', 'სანზონა', 'დიდი დიღომი'],
  მუხიანი: ['გლდანი', 'თემქა'],
  ავლაბარი: ['ისანი', 'ჩუღურეთი', 'ორთაჭალა', 'სოლოლაკი'],
  ისანი: ['ავლაბარი', 'სამგორი', 'ორთაჭალა', 'ვარკეთილი'],
  სამგორი: ['ისანი', 'ვარკეთილი', 'ვაზისუბანი'],
  ვარკეთილი: ['სამგორი', 'ისანი', 'ვაზისუბანი'],
  ვაზისუბანი: ['ვარკეთილი', 'სამგორი', 'ისანი'],
  ორთაჭალა: ['კრწანისი', 'სოლოლაკი', 'ავლაბარი', 'ისანი'],
  კრწანისი: ['ორთაჭალა', 'სოლოლაკი'],
  ბაგები: ['ვაკე', 'საბურთალო'],
};

function normGeo(val?: string): string {
  return (val || '').trim().toLowerCase();
}

function roundDownTo5(minutes: number): number {
  return Math.floor(minutes / 5) * 5;
}

/**
 * Returns the effective recurring renewal interval [minDays, maxDays] for a client.
 */
export function getClientEffectiveInterval(
  client: Pick<Client, 'recurringMode' | 'customIntervalDays'>,
  settings: Pick<UserSettings, 'recurringMinDays' | 'recurringMaxDays'>
): { minDays: number; maxDays: number; isCustom: boolean } {
  if (
    client.recurringMode === 'custom' &&
    typeof client.customIntervalDays === 'number' &&
    client.customIntervalDays >= 1
  ) {
    const exact = Math.round(client.customIntervalDays);
    return { minDays: exact, maxDays: exact, isCustom: true };
  }
  const minDays = Math.max(1, Math.round(settings.recurringMinDays || 20));
  const maxDays = Math.max(minDays, Math.round(settings.recurringMaxDays || 25));
  return { minDays, maxDays, isCustom: false };
}

/**
 * Computes a client's renewal window relative to their lastVisitDate and todayIso.
 */
export function getClientRenewalStatus(
  client: Pick<Client, 'lastVisitDate' | 'recurringMode' | 'customIntervalDays'>,
  settings: Pick<UserSettings, 'recurringMinDays' | 'recurringMaxDays'>,
  todayIso: string
): {
  minDays: number;
  maxDays: number;
  isCustom: boolean;
  daysSinceLastVisit: number | null;
  earliestDueDate: string | null;
  latestDueDate: string | null;
  isDueNow: boolean;
  isOverdue: boolean;
} {
  const interval = getClientEffectiveInterval(client, settings);
  if (!client.lastVisitDate) {
    return {
      ...interval,
      daysSinceLastVisit: null,
      earliestDueDate: null,
      latestDueDate: null,
      isDueNow: false,
      isOverdue: false,
    };
  }

  const daysSinceLastVisit = daysBetweenIso(client.lastVisitDate, todayIso);
  const earliestDueDate = addDaysToIso(client.lastVisitDate, interval.minDays);
  const latestDueDate = addDaysToIso(client.lastVisitDate, interval.maxDays);

  return {
    ...interval,
    daysSinceLastVisit,
    earliestDueDate,
    latestDueDate,
    isDueNow: daysSinceLastVisit >= interval.minDays && daysSinceLastVisit <= interval.maxDays,
    isOverdue: daysSinceLastVisit > interval.maxDays,
  };
}

/**
 * Checks if a proposed visit [startMinutes, startMinutes + totalDurationMinutes]
 * falls outside configured working hours (workStartTime..workEndTime).
 */
export function checkWorkingHoursViolation(
  startMinutes: number,
  totalDurationMinutes: number,
  settings: Pick<UserSettings, 'workStartTime' | 'workEndTime'>
): {
  isOutside: boolean;
  workStartMinutes: number;
  workEndMinutes: number;
  workStartLabel: string;
  workEndLabel: string;
} {
  const workStartLabel = settings.workStartTime || '09:00';
  const workEndLabel = settings.workEndTime || '21:00';
  const workStartMinutes = timeToMinutes(workStartLabel);
  const workEndMinutes = timeToMinutes(workEndLabel);
  const endMinutes = startMinutes + Math.max(1, totalDurationMinutes);

  // Guard against inverted ranges where end <= start
  if (workEndMinutes <= workStartMinutes) {
    return {
      isOutside: false,
      workStartMinutes,
      workEndMinutes,
      workStartLabel,
      workEndLabel,
    };
  }

  const isOutside = startMinutes < workStartMinutes || endMinutes > workEndMinutes;
  return {
    isOutside,
    workStartMinutes,
    workEndMinutes,
    workStartLabel,
    workEndLabel,
  };
}

/**
 * Determines locality proximity between target address and an existing scheduled appointment.
 */
export function classifyDistrictProximity(
  target: { city: string; district: string; coords: { lat: number; lng: number } },
  anchor: Pick<Appointment, 'city' | 'district' | 'lat' | 'lng'>
): 'same_district' | 'neighbor_district' | null {
  const tCity = normGeo(target.city);
  const aCity = normGeo(anchor.city);
  const tDist = normGeo(target.district);
  const aDist = normGeo(anchor.district);

  if (!tCity || !aCity) return null;

  if (tCity === aCity) {
    // Non-Tbilisi city without districts or exact matching district
    if ((tDist && aDist && tDist === aDist) || (!tDist && !aDist)) {
      return 'same_district';
    }
    if (tDist && aDist) {
      const neighbors = TBILISI_NEIGHBOR_DISTRICTS[tDist] || [];
      if (neighbors.includes(aDist)) {
        return 'neighbor_district';
      }
    }
  }

  // Fallback geographic proximity check (<= 5.5 km straight-line)
  const km = haversineKm(target.coords.lat, target.coords.lng, anchor.lat, anchor.lng);
  if (km <= 1.8 && tCity === aCity) return 'same_district';
  if (km <= 5.5) return 'neighbor_district';
  return null;
}

export interface SmartSuggestionsInput {
  city: string;
  district: string;
  targetCoords: { lat: number; lng: number };
  totalDurationMinutes: number;
  appointments: Appointment[];
  settings: UserSettings;
  baseDateIso: string;
  editingAppointmentId?: string | null;
  horizonDays?: number;
  maxResults?: number;
}

/**
 * Scans upcoming days and proposes 1–3 optimal, conflict-free, working-hours-compliant slots
 * right before or after existing clients in the same or neighboring district.
 */
export function findDistrictSmartSuggestions(
  input: SmartSuggestionsInput
): SmartTimeSuggestion[] {
  const {
    city,
    district,
    targetCoords,
    totalDurationMinutes,
    appointments,
    settings,
    baseDateIso,
    editingAppointmentId = null,
    horizonDays = 10,
    maxResults = 3,
  } = input;

  if (!city.trim()) return [];

  const setupBuf = Math.max(0, settings.setupBufferMinutes);
  const { workStartMinutes, workEndMinutes } = checkWorkingHoursViolation(
    0,
    totalDurationMinutes,
    settings
  );

  const validDates = new Set<string>();
  const dateRank = new Map<string, number>();
  for (let d = 0; d <= horizonDays; d++) {
    const iso = addDaysToIso(baseDateIso, d);
    if (isDayOffDate(iso, settings.daysOff)) continue;
    validDates.add(iso);
    dateRank.set(iso, d);
  }

  const upcomingAnchors = appointments.filter(
    (a) =>
      a.status === 'scheduled' &&
      a.id !== editingAppointmentId &&
      !isTimeUnknown(a) &&
      validDates.has(a.date)
  );

  interface RankedSuggestion {
    suggestion: SmartTimeSuggestion;
    score: number;
  }

  const candidates: RankedSuggestion[] = [];
  const seenSlotKeys = new Set<string>();

  for (const anchor of upcomingAnchors) {
    const proximity = classifyDistrictProximity(
      { city, district, coords: targetCoords },
      anchor
    );
    if (!proximity) continue;

    const leg = estimateOfflineRoute(
      targetCoords,
      { lat: anchor.lat, lng: anchor.lng },
      settings.transportMode
    );

    const anchorEnd = anchor.startMinutes + anchor.totalDurationMinutes;

    // Candidate 1: Right AFTER anchor
    const afterStart = roundUpTo5(anchorEnd + leg.durationMinutes + setupBuf);
    // Candidate 2: Right BEFORE anchor
    const beforeStart = roundDownTo5(
      anchor.startMinutes - leg.durationMinutes - setupBuf - totalDurationMinutes
    );

    const placements: Array<{ placement: 'before' | 'after'; start: number }> = [
      { placement: 'after', start: afterStart },
      { placement: 'before', start: beforeStart },
    ];

    for (const item of placements) {
      const end = item.start + totalDurationMinutes;

      // Strictly enforce working hours — never propose off-hours slots
      if (workEndMinutes > workStartMinutes) {
        if (item.start < workStartMinutes || end > workEndMinutes) continue;
      } else if (item.start < 0 || end > 23 * 60 + 55) {
        continue;
      }

      const slotKey = `${anchor.date}@${item.start}`;
      if (seenSlotKeys.has(slotKey)) continue;

      const fit = analyzeBidirectionalFit({
        date: anchor.date,
        proposedStartMinutes: item.start,
        totalDurationMinutes,
        targetCoords,
        dayAppointments: appointments,
        settings,
        editingAppointmentId,
      });

      if (fit.prevConflict || fit.requiredShiftBMinutes > 0 || fit.verdict === 'conflict') {
        continue;
      }

      seenSlotKeys.add(slotKey);

      const dayOffset = dateRank.get(anchor.date) ?? 99;
      // Lower score = better: same_district heavily preferred, then low travel mins, then sooner date
      const score =
        (proximity === 'same_district' ? 0 : 100) +
        leg.durationMinutes * 2 +
        dayOffset * 8 +
        (fit.verdict === 'tight' ? 12 : 0);

      candidates.push({
        score,
        suggestion: {
          id: `${anchor.id}-${item.placement}-${item.start}`,
          date: anchor.date,
          startMinutes: item.start,
          endMinutes: end,
          placement: item.placement,
          proximity,
          anchorClientName: anchor.clientName,
          anchorDistrict: anchor.district || anchor.city,
          anchorCity: anchor.city,
          anchorStartMinutes: anchor.startMinutes,
          travelMinutes: leg.durationMinutes,
          travelKm: leg.distanceKm,
        },
      });
    }
  }

  candidates.sort((a, b) => a.score - b.score);

  // Return top 1–3 distinct suggestions
  return candidates.slice(0, maxResults).map((c) => c.suggestion);
}
