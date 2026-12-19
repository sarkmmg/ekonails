import {
  Appointment,
  AssistantAction,
  AssistantActionType,
  AssistantContextSnapshot,
  Client,
  ServiceItem,
  UserSettings,
} from '../types';
import { minutesToTime } from './scheduling';

const VALID_ACTION_TYPES: ReadonlySet<AssistantActionType> = new Set([
  'shift_appointment',
  'open_whatsapp',
  'complete_appointment',
  'cancel_appointment',
  'open_booking',
  'open_schedule',
  'open_districts',
]);

function addDaysIso(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + deltaDays);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function roundMoney(n: number): number {
  return Math.round(n * 100) / 100;
}

export function buildAssistantContextSnapshot(params: {
  appointments: Appointment[];
  clients: Client[];
  services: ServiceItem[];
  settings: UserSettings;
  todayIso: string;
  currentMinutes: number;
}): AssistantContextSnapshot {
  const { appointments, clients, services, settings, todayIso, currentMinutes } = params;
  const weekAheadIso = addDaysIso(todayIso, 7);
  const weekAgoIso = addDaysIso(todayIso, -6);
  const monthAgoIso = addDaysIso(todayIso, -29);

  const nonCancelled = appointments.filter((a) => a.status !== 'cancelled');

  const toSummary = (a: Appointment) => ({
    id: a.id,
    date: a.date,
    startTime: minutesToTime(a.startMinutes),
    endTime: minutesToTime(a.startMinutes + a.totalDurationMinutes),
    durationMinutes: a.totalDurationMinutes,
    clientName: a.clientName,
    clientPhone: a.clientPhone,
    city: a.city,
    district: a.district,
    street: a.street,
    services: a.serviceNames,
    price: a.price,
    travelMinutes: a.travelMinutes,
    travelCost: a.travelCost,
    parkingCost: a.parkingCost,
    status: a.status,
  });

  const todayAppointments = nonCancelled
    .filter((a) => a.date === todayIso)
    .sort((a, b) => a.startMinutes - b.startMinutes)
    .map(toSummary);

  const upcomingAppointments = nonCancelled
    .filter((a) => a.date > todayIso && a.date <= weekAheadIso)
    .sort((a, b) => a.date.localeCompare(b.date) || a.startMinutes - b.startMinutes)
    .slice(0, 25)
    .map(toSummary);

  const computeTotals = (list: Appointment[]) => {
    const gross = roundMoney(list.reduce((s, a) => s + a.price, 0));
    const expenses = roundMoney(list.reduce((s, a) => s + a.travelCost + a.parkingCost, 0));
    return {
      visitsCount: list.length,
      grossGel: gross,
      expensesGel: expenses,
      netProfitGel: roundMoney(gross - expenses),
    };
  };

  const todayActive = nonCancelled.filter((a) => a.date === todayIso);
  const last7Days = nonCancelled.filter(
    (a) => a.date >= weekAgoIso && a.date <= todayIso
  );
  const last30Days = nonCancelled.filter(
    (a) => a.date >= monthAgoIso && a.date <= todayIso
  );

  const activeCar =
    settings.cars.find((c) => c.id === settings.activeCarId) || settings.cars[0] || null;

  return {
    todayIso,
    currentTime: minutesToTime(currentMinutes),
    workingHours: {
      start: settings.workStartTime,
      end: settings.workEndTime,
    },
    transport: {
      mode: settings.transportMode,
      activeCarName: activeCar?.name || '',
      consumptionPer100Km: activeCar?.consumptionPer100Km || 0,
      fuelPricePerLiter: activeCar?.fuelPricePerLiter || 0,
      taxiAvgFare: settings.taxiAvgFare,
      transitFare: settings.transitFare,
      parkingRatePerHour: settings.parkingRatePerHour,
      setupBufferMinutes: settings.setupBufferMinutes,
    },
    recurringIntervalDays: {
      min: settings.recurringMinDays,
      max: settings.recurringMaxDays,
    },
    todayAppointments,
    upcomingAppointments,
    services: services.map((s) => ({
      id: s.id,
      name: s.name,
      durationMinutes: s.durationMinutes,
      bufferMinutes: s.bufferMinutes,
      price: s.price,
    })),
    clients: clients.slice(0, 60).map((c) => ({
      id: c.id,
      name: c.name,
      phone: c.phone,
      city: c.city,
      district: c.district,
      status: c.status,
      lastVisitDate: c.lastVisitDate,
      nailNotes: c.nailNotes.slice(0, 100),
    })),
    analytics: {
      today: computeTotals(todayActive),
      last7Days: computeTotals(last7Days),
      last30Days: computeTotals(last30Days),
    },
  };
}

export function sanitizeAssistantActions(rawActions: unknown): AssistantAction[] {
  if (!Array.isArray(rawActions)) return [];
  const valid: AssistantAction[] = [];

  for (const item of rawActions) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const type = String(obj.type ?? '') as AssistantActionType;
    const label = String(obj.label ?? '').trim().slice(0, 60);
    if (!VALID_ACTION_TYPES.has(type) || !label) continue;

    const action: AssistantAction = { type, label };
    if (typeof obj.appointmentId === 'string' && obj.appointmentId.trim()) {
      action.appointmentId = obj.appointmentId.trim();
    }
    if (typeof obj.clientName === 'string' && obj.clientName.trim()) {
      action.clientName = obj.clientName.trim().slice(0, 80);
    }
    if (typeof obj.clientPhone === 'string' && obj.clientPhone.trim()) {
      action.clientPhone = obj.clientPhone.trim().slice(0, 40);
    }
    if (typeof obj.shiftMinutes === 'number' && Number.isFinite(obj.shiftMinutes)) {
      action.shiftMinutes = Math.max(5, Math.min(180, Math.round(obj.shiftMinutes)));
    }
    if (typeof obj.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.date.trim())) {
      action.date = obj.date.trim();
    }
    if (typeof obj.startTime === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(obj.startTime.trim())) {
      action.startTime = obj.startTime.trim();
    }
    if (typeof obj.whatsappText === 'string' && obj.whatsappText.trim()) {
      action.whatsappText = obj.whatsappText.trim().slice(0, 400);
    }

    valid.push(action);
    if (valid.length >= 3) break;
  }

  return valid;
}
