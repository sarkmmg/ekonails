import { Appointment } from '../types';
import { isTimeUnknown } from './flexibleBooking';

export type BookingsFilterMode = 'upcoming' | 'all' | 'completed';

export const GEORGIAN_MONTHS_FULL = [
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
] as const;

export const GEORGIAN_MONTHS_SHORT = [
  'იან',
  'თებ',
  'მარ',
  'აპრ',
  'მაი',
  'ივნ',
  'ივლ',
  'აგვ',
  'სექ',
  'ოქტ',
  'ნოე',
  'დეკ',
] as const;

export const GEORGIAN_WEEKDAYS_SHORT = ['კვი', 'ორშ', 'სამ', 'ოთხ', 'ხუთ', 'პარ', 'შაბ'] as const;

export interface BookingsMonthGroup {
  monthKey: string; // YYYY-MM
  label: string; // e.g. "დეკემბერი 2026"
  items: Appointment[];
}

export interface BookingsFilterResult {
  groups: BookingsMonthGroup[];
  totalVisible: number;
  counts: {
    upcoming: number;
    all: number;
    completed: number;
  };
}

export function formatMonthYearKa(yearMonth: string): string {
  const [yStr, mStr] = yearMonth.split('-');
  const year = parseInt(yStr, 10);
  const monthIdx = parseInt(mStr, 10) - 1;
  if (!Number.isFinite(year) || monthIdx < 0 || monthIdx > 11) {
    return yearMonth;
  }
  return `${GEORGIAN_MONTHS_FULL[monthIdx]} ${year}`;
}

export function formatBookingDateShortKa(isoDate: string, todayIso?: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  const dt = new Date(y, m - 1, d);
  const weekday = GEORGIAN_WEEKDAYS_SHORT[dt.getDay()] || '';
  const month = GEORGIAN_MONTHS_SHORT[m - 1] || '';
  if (todayIso && isoDate === todayIso) {
    return `დღეს · ${d} ${month}`;
  }
  return `${d} ${month}, ${weekday}`;
}

export function isUpcomingAppointment(
  apt: Appointment,
  todayIso: string,
  nowMinutes: number
): boolean {
  if (apt.status !== 'scheduled') return false;
  if (apt.date > todayIso) return true;
  if (apt.date < todayIso) return false;
  if (isTimeUnknown(apt)) return true;
  return apt.startMinutes + (apt.totalDurationMinutes || 0) >= nowMinutes;
}

function matchesBookingSearch(apt: Appointment, normalizedQuery: string, queryDigits: string): boolean {
  if (!normalizedQuery) return true;
  const haystack = `${apt.clientName} ${apt.clientPhone} ${apt.city} ${apt.district} ${apt.street} ${apt.serviceNames.join(' ')}`.toLowerCase();
  if (haystack.includes(normalizedQuery)) return true;
  if (queryDigits.length >= 3) {
    const phoneDigits = apt.clientPhone.replace(/\D/g, '');
    if (phoneDigits.includes(queryDigits)) return true;
  }
  return false;
}

function compareAppointmentsChronological(a: Appointment, b: Appointment): number {
  const byDate = a.date.localeCompare(b.date);
  if (byDate !== 0) return byDate;
  const aTbd = isTimeUnknown(a);
  const bTbd = isTimeUnknown(b);
  if (aTbd !== bTbd) return aTbd ? 1 : -1;
  if (aTbd && bTbd) return a.clientName.localeCompare(b.clientName, 'ka');
  return a.startMinutes - b.startMinutes;
}

export function filterAndGroupBookings(
  appointments: Appointment[],
  options: {
    filter: BookingsFilterMode;
    searchQuery: string;
    todayIso: string;
    nowMinutes: number;
  }
): BookingsFilterResult {
  const { filter, searchQuery, todayIso, nowMinutes } = options;
  const nonCancelled = appointments.filter((a) => a.status !== 'cancelled');

  const counts = {
    upcoming: nonCancelled.filter((a) => isUpcomingAppointment(a, todayIso, nowMinutes)).length,
    all: nonCancelled.length,
    completed: nonCancelled.filter((a) => a.status === 'completed').length,
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const queryDigits = normalizedQuery.replace(/\D/g, '');

  const filtered = nonCancelled
    .filter((apt) => {
      if (filter === 'upcoming' && !isUpcomingAppointment(apt, todayIso, nowMinutes)) return false;
      if (filter === 'completed' && apt.status !== 'completed') return false;
      return matchesBookingSearch(apt, normalizedQuery, queryDigits);
    })
    .sort(compareAppointmentsChronological);

  const groupMap = new Map<string, Appointment[]>();
  for (const apt of filtered) {
    const monthKey = apt.date.slice(0, 7);
    const list = groupMap.get(monthKey);
    if (list) {
      list.push(apt);
    } else {
      groupMap.set(monthKey, [apt]);
    }
  }

  const groups: BookingsMonthGroup[] = Array.from(groupMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([monthKey, items]) => ({
      monthKey,
      label: formatMonthYearKa(monthKey),
      items,
    }));

  return {
    groups,
    totalVisible: filtered.length,
    counts,
  };
}
