import { Appointment } from '../types';

export interface CalendarDayCell {
  iso: string;
  day: number;
  inCurrentMonth: boolean;
  isToday: boolean;
  isSelected: boolean;
  bookingCount: number;
}

export interface CalendarMonthData {
  year: number;
  monthIndex: number; // 0-11
  cells: CalendarDayCell[]; // Always 42 cells (6 Monday-Sunday rows)
}

export interface ServiceRevenueRow {
  name: string;
  count: number;
  revenue: number;
  pct: number;
}

export function parseIsoParts(iso: string): { year: number; monthIndex: number; day: number } {
  const parts = iso.split('-').map(Number);
  if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
    return { year: parts[0], monthIndex: parts[1] - 1, day: parts[2] };
  }
  const now = new Date();
  return { year: now.getFullYear(), monthIndex: now.getMonth(), day: now.getDate() };
}

export function formatIsoDate(year: number, monthIndex: number, day: number): string {
  const dt = new Date(year, monthIndex, day);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function shiftCalendarMonth(
  year: number,
  monthIndex: number,
  deltaMonths: number
): { year: number; monthIndex: number } {
  const dt = new Date(year, monthIndex + deltaMonths, 1);
  return { year: dt.getFullYear(), monthIndex: dt.getMonth() };
}

/**
 * Builds a Monday-first 6x7 Georgian month calendar grid with booking dot counts per day.
 */
export function buildMiniMonthGrid(
  year: number,
  monthIndex: number,
  selectedIso: string,
  todayIso: string,
  appointments: Appointment[]
): CalendarMonthData {
  const countByDate = new Map<string, number>();
  for (const apt of appointments) {
    if (apt.status === 'cancelled') continue;
    countByDate.set(apt.date, (countByDate.get(apt.date) || 0) + 1);
  }

  const firstOfMonth = new Date(year, monthIndex, 1);
  // Convert JS Sunday=0..Saturday=6 into Monday=0..Sunday=6
  const startWeekdayMon = (firstOfMonth.getDay() + 6) % 7;

  const cells: CalendarDayCell[] = [];
  for (let i = 0; i < 42; i++) {
    const dayOffset = i - startWeekdayMon + 1;
    const cellDate = new Date(year, monthIndex, dayOffset);
    const cellYear = cellDate.getFullYear();
    const cellMonth = cellDate.getMonth();
    const cellDay = cellDate.getDate();
    const iso = formatIsoDate(cellYear, cellMonth, cellDay);
    cells.push({
      iso,
      day: cellDay,
      inCurrentMonth: cellYear === year && cellMonth === monthIndex,
      isToday: iso === todayIso,
      isSelected: iso === selectedIso,
      bookingCount: countByDate.get(iso) || 0,
    });
  }

  return { year, monthIndex, cells };
}

/**
 * Picks the default active appointment for the desktop Schedule Inspector:
 * prefers the first scheduled (upcoming) appointment of the day, otherwise falls back to the first visit.
 */
export function pickDefaultSelectedAppointmentId(dayAppointments: Appointment[]): string | null {
  if (dayAppointments.length === 0) return null;
  const firstScheduled = dayAppointments.find((a) => a.status === 'scheduled');
  return (firstScheduled || dayAppointments[0]).id;
}

/**
 * Aggregates top services by booking frequency & apportioned revenue for the Analytics desktop grid.
 */
export function computeTopServicesBreakdown(appointments: Appointment[]): ServiceRevenueRow[] {
  const map = new Map<string, { name: string; count: number; revenue: number }>();
  let totalMentions = 0;

  for (const apt of appointments) {
    if (apt.status === 'cancelled') continue;
    const names = apt.serviceNames.filter((s) => s && s.trim().length > 0);
    if (names.length === 0) continue;
    const share = apt.price / names.length;
    for (const rawName of names) {
      const name = rawName.trim();
      const cur = map.get(name) || { name, count: 0, revenue: 0 };
      cur.count += 1;
      cur.revenue += share;
      map.set(name, cur);
      totalMentions += 1;
    }
  }

  return Array.from(map.values())
    .sort((a, b) => b.count - a.count || b.revenue - a.revenue)
    .slice(0, 6)
    .map((item) => ({
      name: item.name,
      count: item.count,
      revenue: Math.round(item.revenue),
      pct: totalMentions > 0 ? Math.round((item.count / totalMentions) * 100) : 0,
    }));
}
