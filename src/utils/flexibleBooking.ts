import { Appointment, Client } from '../types';

export const REAL_SEED_MIGRATION_FLAG = 'ekonails_real_seed_v3';

export const DEFAULT_DAYS_OFF: readonly string[] = [
  '2026-12-17',
  '2026-12-20',
  '2026-12-23',
];

export const LEGACY_DEMO_CLIENT_NAMES: readonly string[] = [
  'თეონა მამულაშვილი',
  'ლიკა ხუციშვილი',
  'სოფო მაისურაძე',
  'ნინო ბერიძე',
  'მარიამ კალანდაძე',
  'თამარ გელაშვილი',
  'ანა ჯავახიშვილი',
  'ელენე ჭანტურია',
];

export const FIRESTORE_TBD_TIME_MARKER = '__tbd_time__';
export const FIRESTORE_TBD_SERVICE_ID = 'srv-tbd';
export const FIRESTORE_TBD_SERVICE_NAME = 'დასაზუსტებელი';

export const TBD_BADGE_LABELS = {
  time: '⏰ დრო დასაზუსტებელია',
  service: '💅 სერვისი / ხანგრძლივობა დასაზუსტებელია',
  price: '💰 თანხა დასაზუსტებელია',
  sectionHeader: 'დრო დასაზუსტებელია',
  dayOff: 'დასვენების დღე',
} as const;

export function isTimeUnknown(
  apt: Pick<Appointment, 'timeUnknown' | 'time' | 'startMinutes'>
): boolean {
  if (apt.timeUnknown === true) return true;
  if (typeof apt.time === 'string' && apt.time.trim() === '') return true;
  if (!Number.isFinite(apt.startMinutes)) return true;
  return false;
}

export function isServiceUnknown(
  apt: Pick<Appointment, 'serviceUnknown' | 'serviceIds' | 'serviceNames'>
): boolean {
  if (apt.serviceUnknown === true) return true;
  const ids = Array.isArray(apt.serviceIds) ? apt.serviceIds : [];
  if (ids.length === 0) return true;
  if (ids.length === 1 && ids[0] === FIRESTORE_TBD_SERVICE_ID) return true;
  return false;
}

export function isDurationUnknown(
  apt: Pick<Appointment, 'serviceUnknown' | 'serviceIds' | 'serviceNames' | 'totalDurationMinutes'>
): boolean {
  if (isServiceUnknown(apt)) return true;
  const dur = Number(apt.totalDurationMinutes);
  return !Number.isFinite(dur) || dur <= 0;
}

export function isPriceUnknown(
  apt: Pick<Appointment, 'priceUnknown' | 'price' | 'serviceUnknown' | 'serviceIds' | 'serviceNames'>
): boolean {
  if (apt.priceUnknown === true) return true;
  const price = Number(apt.price);
  if (!Number.isFinite(price)) return true;
  if (isServiceUnknown(apt) && price <= 0) return true;
  return false;
}

export function hasAnyTbdFields(apt: Appointment): boolean {
  return isTimeUnknown(apt) || isServiceUnknown(apt) || isPriceUnknown(apt);
}

export function formatSafePrice(apt: Appointment): string {
  if (isPriceUnknown(apt)) return TBD_BADGE_LABELS.price;
  const val = Number(apt.price);
  return `${Number.isFinite(val) ? Math.round(val) : 0} ₾`;
}

const LEGACY_DEMO_NAME_SET = new Set(LEGACY_DEMO_CLIENT_NAMES.map((n) => n.trim()));

export function isLegacyDemoName(name: string | null | undefined): boolean {
  return LEGACY_DEMO_NAME_SET.has(String(name || '').trim());
}

export function containsLegacyDemoData(
  clients: Pick<Client, 'name'>[] | null | undefined,
  appointments?: Pick<Appointment, 'clientName'>[] | null
): boolean {
  if (Array.isArray(clients) && clients.some((c) => isLegacyDemoName(c?.name))) {
    return true;
  }
  if (Array.isArray(appointments) && appointments.some((a) => isLegacyDemoName(a?.clientName))) {
    return true;
  }
  return false;
}

export function shouldMigrateLegacyDemoData(
  clients: Pick<Client, 'name'>[] | null | undefined,
  migrationAlreadyDone: boolean
): boolean {
  if (migrationAlreadyDone) return false;
  if (!Array.isArray(clients) || clients.length === 0) return false;
  return containsLegacyDemoData(clients);
}

export function filterOutLegacyDemoRecords(
  clients: Client[],
  appointments: Appointment[]
): {
  clients: Client[];
  appointments: Appointment[];
  removedClientIds: string[];
  removedAppointmentIds: string[];
} {
  const removedClientIds: string[] = [];
  const removedClientIdSet = new Set<string>();
  const cleanClients = clients.filter((c) => {
    if (isLegacyDemoName(c.name)) {
      removedClientIds.push(c.id);
      removedClientIdSet.add(c.id);
      return false;
    }
    return true;
  });

  const removedAppointmentIds: string[] = [];
  const cleanAppointments = appointments.filter((a) => {
    if (isLegacyDemoName(a.clientName) || (a.clientId && removedClientIdSet.has(a.clientId))) {
      removedAppointmentIds.push(a.id);
      return false;
    }
    return true;
  });

  return {
    clients: cleanClients,
    appointments: cleanAppointments,
    removedClientIds,
    removedAppointmentIds,
  };
}

export function normalizeDaysOffList(raw: unknown, fallback: readonly string[] = DEFAULT_DAYS_OFF): string[] {
  if (!Array.isArray(raw)) {
    return [...fallback];
  }
  const isoRegex = /^\d{4}-\d{2}-\d{2}$/;
  const cleaned = Array.from(
    new Set(
      raw
        .map((v) => String(v ?? '').trim())
        .filter((v) => isoRegex.test(v))
    )
  ).sort();
  return cleaned;
}

export function isDayOffDate(dateIso: string, daysOff?: readonly string[] | null): boolean {
  if (!dateIso || !Array.isArray(daysOff)) return false;
  return daysOff.includes(dateIso);
}

const FIRESTORE_TBD_PRICE_MARKER = '__tbd_price__';
const FIRESTORE_TBD_TIME_AND_PRICE_MARKER = '__tbd_tp__';

function stripTbdCalendarMarkers(rawId: string | undefined | null): string {
  const value = String(rawId || '').trim();
  if (
    value === FIRESTORE_TBD_TIME_MARKER ||
    value === FIRESTORE_TBD_PRICE_MARKER ||
    value === FIRESTORE_TBD_TIME_AND_PRICE_MARKER
  ) {
    return '';
  }
  for (const prefix of [
    `${FIRESTORE_TBD_TIME_AND_PRICE_MARKER}:`,
    `${FIRESTORE_TBD_TIME_MARKER}:`,
    `${FIRESTORE_TBD_PRICE_MARKER}:`,
  ]) {
    if (value.startsWith(prefix)) {
      return value.slice(prefix.length).trim();
    }
  }
  return value;
}

/**
 * Encodes an Appointment into fields guaranteed to pass strict deployed firestore.rules
 * (non-empty serviceIds, duration >= 5, startMinutes 0..1439) without losing TBD markers
 * or wiping an existing Google Calendar event ID.
 */
export function encodeAppointmentForFirestore(apt: Appointment): {
  startMinutes: number;
  serviceIds: string[];
  serviceNames: string[];
  baseDurationMinutes: number;
  totalDurationMinutes: number;
  price: number;
  calendarEventId: string;
} {
  const unknownTime = isTimeUnknown(apt);
  const unknownService = isServiceUnknown(apt);
  const unknownPrice = isPriceUnknown(apt);

  const safeStartMinutes = unknownTime
    ? 0
    : Math.max(0, Math.min(1439, Math.round(Number(apt.startMinutes) || 0)));

  const serviceIds = unknownService
    ? [FIRESTORE_TBD_SERVICE_ID]
    : (apt.serviceIds.length ? apt.serviceIds : [FIRESTORE_TBD_SERVICE_ID]).slice(0, 15);

  const serviceNames = unknownService
    ? [FIRESTORE_TBD_SERVICE_NAME]
    : (apt.serviceNames.length ? apt.serviceNames : [FIRESTORE_TBD_SERVICE_NAME]).slice(0, 15);

  const baseDurationMinutes = unknownService
    ? 5
    : Math.max(5, Math.min(720, Math.round(Number(apt.baseDurationMinutes) || 5)));

  const totalDurationMinutes = unknownService
    ? 5
    : Math.max(5, Math.min(900, Math.round(Number(apt.totalDurationMinutes) || 5)));

  const price = unknownPrice
    ? 0
    : Math.max(0, Math.min(10000, Number(apt.price) || 0));

  const realEventId = stripTbdCalendarMarkers(apt.calendarEventId).slice(0, 180);
  let calendarEventId = realEventId;
  if (unknownTime && unknownPrice) {
    calendarEventId = realEventId
      ? `${FIRESTORE_TBD_TIME_AND_PRICE_MARKER}:${realEventId}`
      : FIRESTORE_TBD_TIME_AND_PRICE_MARKER;
  } else if (unknownTime) {
    calendarEventId = realEventId
      ? `${FIRESTORE_TBD_TIME_MARKER}:${realEventId}`
      : FIRESTORE_TBD_TIME_MARKER;
  } else if (unknownPrice) {
    calendarEventId = realEventId
      ? `${FIRESTORE_TBD_PRICE_MARKER}:${realEventId}`
      : FIRESTORE_TBD_PRICE_MARKER;
  }

  return {
    startMinutes: safeStartMinutes,
    serviceIds,
    serviceNames,
    baseDurationMinutes,
    totalDurationMinutes,
    price,
    calendarEventId: calendarEventId.slice(0, 200),
  };
}

/**
 * Hydrates a Firestore Appointment document back into client-side Appointment with TBD flags
 * and the original Google Calendar event ID cleanly restored.
 */
export function decodeAppointmentFromFirestore(raw: Appointment): Appointment {
  const rawCalId = String(raw.calendarEventId || '').trim();
  const hasTimeAndPriceMarker =
    rawCalId === FIRESTORE_TBD_TIME_AND_PRICE_MARKER ||
    rawCalId.startsWith(`${FIRESTORE_TBD_TIME_AND_PRICE_MARKER}:`);
  const hasTimeMarker =
    hasTimeAndPriceMarker ||
    rawCalId === FIRESTORE_TBD_TIME_MARKER ||
    rawCalId.startsWith(`${FIRESTORE_TBD_TIME_MARKER}:`);
  const hasPriceMarker =
    hasTimeAndPriceMarker ||
    rawCalId === FIRESTORE_TBD_PRICE_MARKER ||
    rawCalId.startsWith(`${FIRESTORE_TBD_PRICE_MARKER}:`);

  const unknownTime = raw.timeUnknown === true || raw.time === '' || hasTimeMarker;

  const unknownService =
    raw.serviceUnknown === true ||
    !Array.isArray(raw.serviceIds) ||
    raw.serviceIds.length === 0 ||
    (raw.serviceIds.length === 1 && raw.serviceIds[0] === FIRESTORE_TBD_SERVICE_ID);

  const rawPrice = Number(raw.price);
  const unknownPrice =
    raw.priceUnknown === true ||
    hasPriceMarker ||
    (unknownService && (!Number.isFinite(rawPrice) || rawPrice <= 0));

  const safeStartMinutes = unknownTime
    ? 0
    : Number.isFinite(raw.startMinutes)
      ? raw.startMinutes
      : 0;

  const hh = String(Math.floor(safeStartMinutes / 60)).padStart(2, '0');
  const mm = String(safeStartMinutes % 60).padStart(2, '0');

  return {
    ...raw,
    startMinutes: safeStartMinutes,
    time: unknownTime ? '' : raw.time || `${hh}:${mm}`,
    timeUnknown: unknownTime,
    serviceIds: unknownService ? [] : raw.serviceIds,
    serviceNames: unknownService ? [] : raw.serviceNames,
    serviceUnknown: unknownService,
    baseDurationMinutes: unknownService ? 0 : Number(raw.baseDurationMinutes) || 0,
    totalDurationMinutes: unknownService ? 0 : Number(raw.totalDurationMinutes) || 0,
    price: unknownPrice ? 0 : Number.isFinite(rawPrice) ? rawPrice : 0,
    priceUnknown: unknownPrice,
    calendarEventId: stripTbdCalendarMarkers(rawCalId),
  };
}
