import {
  Appointment,
  AssistantAction,
  AssistantActionType,
  AssistantContextSnapshot,
  Client,
  ServiceItem,
  UserSettings,
} from '../types';
import { formatMonthYearKa } from './bookingsFilter';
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

export function formatTbilisiDateTime(now: Date = new Date()): {
  dateIso: string;
  timeStr: string;
  formatted: string;
  monthKey: string;
  monthYearKa: string;
} {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Tbilisi',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(now);

    const get = (type: string) => parts.find((p) => p.type === type)?.value || '';
    const year = get('year') || String(now.getFullYear());
    const month = get('month') || String(now.getMonth() + 1).padStart(2, '0');
    const day = get('day') || String(now.getDate()).padStart(2, '0');
    const hourRaw = get('hour') || String(now.getHours()).padStart(2, '0');
    const hour = hourRaw === '24' ? '00' : hourRaw;
    const minute = get('minute') || String(now.getMinutes()).padStart(2, '0');

    const dateIso = `${year}-${month}-${day}`;
    const timeStr = `${hour}:${minute}`;
    const monthKey = `${year}-${month}`;
    return {
      dateIso,
      timeStr,
      formatted: `${dateIso} ${timeStr} (Asia/Tbilisi)`,
      monthKey,
      monthYearKa: formatMonthYearKa(monthKey),
    };
  } catch {
    const year = String(now.getFullYear());
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const dateIso = `${year}-${month}-${day}`;
    const monthKey = `${year}-${month}`;
    return {
      dateIso,
      timeStr,
      formatted: `${dateIso} ${timeStr} (Asia/Tbilisi)`,
      monthKey,
      monthYearKa: formatMonthYearKa(monthKey),
    };
  }
}

export function resolveGeminiClientApiKey(
  customGeminiApiKey?: string,
  viteEnvApiKey?: string
): string {
  const custom = (customGeminiApiKey || '').trim();
  if (custom && custom !== 'MY_GEMINI_API_KEY') return custom;

  const envKey = (viteEnvApiKey || '').trim();
  if (envKey && envKey !== 'MY_GEMINI_API_KEY') return envKey;

  return '';
}

export function buildAssistantContextSnapshot(params: {
  appointments: Appointment[];
  clients: Client[];
  services: ServiceItem[];
  settings: UserSettings;
  todayIso: string;
  currentMinutes: number;
  now?: Date;
}): AssistantContextSnapshot {
  const { appointments, clients, services, settings, todayIso, currentMinutes } = params;
  const weekAgoIso = addDaysIso(todayIso, -6);
  const monthAgoIso = addDaysIso(todayIso, -29);
  const currentMonthKey = todayIso.slice(0, 7);
  const tbilisi = formatTbilisiDateTime(params.now);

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

  const thisMonthAppointments = nonCancelled
    .filter((a) => a.date.startsWith(currentMonthKey))
    .sort((a, b) => a.date.localeCompare(b.date) || a.startMinutes - b.startMinutes)
    .slice(0, 80)
    .map(toSummary);

  const upcomingAppointments = nonCancelled
    .filter((a) => a.date > todayIso)
    .sort((a, b) => a.date.localeCompare(b.date) || a.startMinutes - b.startMinutes)
    .slice(0, 40)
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
  const last7Days = nonCancelled.filter((a) => a.date >= weekAgoIso && a.date <= todayIso);
  const last30Days = nonCancelled.filter((a) => a.date >= monthAgoIso && a.date <= todayIso);

  const activeCar =
    settings.cars.find((c) => c.id === settings.activeCarId) || settings.cars[0] || null;

  return {
    todayIso,
    currentTime: minutesToTime(currentMinutes),
    tbilisiDateTime: tbilisi.formatted,
    currentMonthYear: formatMonthYearKa(currentMonthKey),
    totalClientsCount: clients.length,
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
    thisMonthAppointments,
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

export function buildAssistantSystemPrompt(context: AssistantContextSnapshot): string {
  const formatAptLine = (a: AssistantContextSnapshot['todayAppointments'][number]) =>
    `${a.date} ${a.startTime}-${a.endTime} | ${a.clientName} (${a.district || a.city}) | ${a.services.join(', ')} | ${a.price}₾ | ${a.status} | id:${a.id}`;

  const monthLines = context.thisMonthAppointments.map(formatAptLine).join('\n') || 'ჩაწერები არ არის';
  const upcomingLines = context.upcomingAppointments.map(formatAptLine).join('\n') || 'მომავალი ჩაწერები არ არის';
  const serviceLines =
    context.services
      .map((s) => `${s.name}: ${s.price}₾ (${s.durationMinutes} წთ)`)
      .join('; ') || 'არ არის';

  return `შენ ხარ „ეკოს AI ასისტენტი“ — EkoNails მობილური მანიკურისა და პედიკურის სპეციალისტის პერსონალური ასისტენტი საქართველოში.
ყოველთვის უპასუხე ბუნებრივი, თბილი და ლაკონური ქართულით (მაქსიმუმ 4–6 მოკლე წინადადება ან მოკლე პუნქტები).
გამოიყენე მხოლოდ ქვემოთ მოცემული რეალური აპლიკაციის მონაცემები — არ გამოიგონო ვიზიტები, კლიენტები ან ციფრები.

მიმდინარე დრო და კონტექსტი:
- ზუსტი თარიღი და დრო: ${context.tbilisiDateTime} (დღეს: ${context.todayIso}, დრო: ${context.currentTime})
- მიმდინარე თვე/წელი: ${context.currentMonthYear}
- სულ კლიენტების რაოდენობა: ${context.totalClientsCount}
- სამუშაო საათები: ${context.workingHours.start} – ${context.workingHours.end}
- სისტემატური ვიზიტის ინტერვალი: ${context.recurringIntervalDays.min}–${context.recurringIntervalDays.max} დღე
- სერვისები: ${serviceLines}
- სტატისტიკა: დღეს ${context.analytics.today.visitsCount} ვიზიტი (${context.analytics.today.grossGel}₾, წმინდა ${context.analytics.today.netProfitGel}₾) | ბოლო 7 დღე: ${context.analytics.last7Days.visitsCount} ვიზიტი (${context.analytics.last7Days.grossGel}₾) | ბოლო 30 დღე: ${context.analytics.last30Days.visitsCount} ვიზიტი (${context.analytics.last30Days.grossGel}₾)

ამ თვის ჩაწერები (${context.currentMonthYear}):
${monthLines}

მომავალი ჩაწერები:
${upcomingLines}

პასუხი დააბრუნე JSON ობიექტის სახით:
{
  "reply": "მკაფიო, ლაკონური პასუხი ქართულ ენაზე",
  "actions": []
}

actions მასივში დაამატე 0-დან 3-მდე სწრაფი მოქმედების ღილაკი მხოლოდ საჭიროების შემთხვევაში:
- "shift_appointment" (appointmentId, shiftMinutes, label)
- "open_whatsapp" (clientPhone, clientName, whatsappText, label)
- "complete_appointment" (appointmentId, label)
- "cancel_appointment" (appointmentId, label)
- "open_booking" (date YYYY-MM-DD, startTime HH:MM, label)
- "open_schedule" (date YYYY-MM-DD, label)
- "open_districts" (label)`;
}

export function parseGeminiAssistantReply(
  rawText: string
): { reply: string; actions: AssistantAction[] } | null {
  const cleaned = (rawText || '').trim();
  if (!cleaned) return null;

  const withoutFence = cleaned
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    const parsed = JSON.parse(withoutFence) as { reply?: unknown; actions?: unknown };
    if (typeof parsed?.reply === 'string' && parsed.reply.trim()) {
      return {
        reply: parsed.reply.trim(),
        actions: sanitizeAssistantActions(parsed.actions),
      };
    }
  } catch {
    // Plain text response — return cleanly as reply
  }

  return {
    reply: withoutFence,
    actions: [],
  };
}

export function formatGeminiErrorKa(status: number | null, detail?: string): string {
  const cleanDetail = (detail || '').trim().slice(0, 220);
  const suffix = cleanDetail ? `: ${cleanDetail}` : '';

  if (status === 0) {
    return (
      'Gemini API გასაღები არ არის მითითებული (VITE_GEMINI_API_KEY). ' +
      'შეამოწმეთ გასაღების კონფიგურაცია.'
    );
  }
  if (status === 400 || status === 401 || status === 403) {
    return `Gemini API გასაღები არასწორია ან წვდომა აკრძალულია (HTTP ${status})${suffix}`;
  }
  if (status === 404) {
    return `Gemini მოდელი ვერ მოიძებნა (HTTP 404)${suffix}`;
  }
  if (status === 429) {
    return `Gemini API ლიმიტი ამოწურულია — სცადეთ ცოტა ხანში (HTTP 429)${suffix}`;
  }
  if (typeof status === 'number' && status > 0) {
    return `Gemini API შეცდომა (HTTP ${status})${suffix}`;
  }
  return `ქსელის შეცდომა Gemini API-სთან დაკავშირებისას${suffix}`;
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
