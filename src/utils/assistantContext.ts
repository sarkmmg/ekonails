import {
  AiCmsDraft,
  AiPostMode,
  Appointment,
  AssistantAction,
  AssistantActionPayload,
  AssistantActionType,
  AssistantAppointmentSummary,
  AssistantContextSnapshot,
  AssistantFreeSlot,
  AssistantSettingsSection,
  AssistantVisitTimeState,
  Client,
  PublicPortfolioCategory,
  ServiceItem,
  UserSettings,
} from '../types';
import { formatMonthYearKa } from './bookingsFilter';
import {
  DEFAULT_DAYS_OFF,
  isPriceUnknown,
  isServiceUnknown,
  isTimeUnknown,
} from './flexibleBooking';
import { formatDurationKa, minutesToTime, timeToMinutes } from './scheduling';
import { GEORGIAN_TRANSLIT_SYSTEM_RULE } from './geminiFallback';

const VALID_ACTION_TYPES: ReadonlySet<AssistantActionType> = new Set([
  'open_new_booking',
  'open_edit_booking',
  'open_schedule',
  'open_bookings',
  'open_clients',
  'open_stats',
  'open_settings',
  'shift_appointment',
  'open_whatsapp',
  'complete_appointment',
  'cancel_appointment',
  'open_booking',
  'open_districts',
]);

const AUTO_EXECUTABLE_ACTION_TYPES: ReadonlySet<AssistantActionType> = new Set([
  'open_new_booking',
  'open_booking',
  'open_edit_booking',
  'open_schedule',
  'open_bookings',
  'open_clients',
  'open_districts',
  'open_stats',
  'open_settings',
]);

const VALID_SETTINGS_SECTIONS: ReadonlySet<AssistantSettingsSection> = new Set([
  'services',
  'transport',
  'import',
  'backup',
]);

export function isAutoExecutableActionType(type: AssistantActionType): boolean {
  return AUTO_EXECUTABLE_ACTION_TYPES.has(type);
}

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

export function computeTodayVisitTimeState(
  appointment: Pick<
    Appointment,
    'status' | 'startMinutes' | 'totalDurationMinutes' | 'timeUnknown' | 'time'
  >,
  currentMinutes: number
): { timeState: AssistantVisitTimeState; timeStateLabelKa: string } {
  if (appointment.status === 'completed') {
    return {
      timeState: 'completed',
      timeStateLabelKa: 'დასრულებული / დრო გავიდა',
    };
  }
  if (isTimeUnknown(appointment)) {
    return {
      timeState: 'upcoming',
      timeStateLabelKa: 'დრო დასაზუსტებელია',
    };
  }
  const safeDur = Math.max(0, Number(appointment.totalDurationMinutes) || 0);
  const endMinutes = appointment.startMinutes + safeDur;
  if (endMinutes <= currentMinutes) {
    return {
      timeState: 'completed',
      timeStateLabelKa: 'დასრულებული / დრო გავიდა',
    };
  }
  if (appointment.startMinutes <= currentMinutes && endMinutes > currentMinutes) {
    return {
      timeState: 'in_progress',
      timeStateLabelKa: 'მიმდინარეობს',
    };
  }
  return {
    timeState: 'upcoming',
    timeStateLabelKa: 'დარჩენილი / მომავალი',
  };
}

export function computeRemainingFreeSlotsToday(params: {
  todayAppointments: Appointment[];
  currentMinutes: number;
  workStartTime: string;
  workEndTime: string;
  minSlotMinutes?: number;
}): {
  remainingWorkMinutes: number;
  remainingWorkFormattedKa: string;
  freeSlots: AssistantFreeSlot[];
} {
  const {
    todayAppointments,
    currentMinutes,
    workStartTime,
    workEndTime,
    minSlotMinutes = 15,
  } = params;

  const workStartMins = timeToMinutes(workStartTime || '09:00');
  const workEndMins = timeToMinutes(workEndTime || '21:00');
  const remainingWorkMinutes = Math.max(0, workEndMins - currentMinutes);
  const remainingWorkFormattedKa =
    remainingWorkMinutes > 0 ? formatDurationKa(remainingWorkMinutes) : '0 წთ';

  const windowStart = Math.max(currentMinutes, workStartMins);
  if (windowStart >= workEndMins) {
    return {
      remainingWorkMinutes,
      remainingWorkFormattedKa,
      freeSlots: [],
    };
  }

  const busyIntervals = todayAppointments
    .filter((a) => a.status !== 'cancelled' && a.status !== 'completed' && !isTimeUnknown(a))
    .map((a) => ({
      start: a.startMinutes,
      end: a.startMinutes + Math.max(30, Number(a.totalDurationMinutes) || 0),
    }))
    .filter((iv) => iv.end > windowStart && iv.start < workEndMins)
    .sort((a, b) => a.start - b.start);

  const freeSlots: AssistantFreeSlot[] = [];
  let cursor = windowStart;

  for (const iv of busyIntervals) {
    const gapEnd = Math.min(iv.start, workEndMins);
    if (gapEnd > cursor) {
      const dur = gapEnd - cursor;
      if (dur >= minSlotMinutes) {
        freeSlots.push({
          startTime: minutesToTime(cursor),
          endTime: minutesToTime(gapEnd),
          durationMinutes: dur,
        });
      }
    }
    cursor = Math.max(cursor, iv.end);
  }

  if (cursor < workEndMins) {
    const dur = workEndMins - cursor;
    if (dur >= minSlotMinutes) {
      freeSlots.push({
        startTime: minutesToTime(cursor),
        endTime: minutesToTime(workEndMins),
        durationMinutes: dur,
      });
    }
  }

  return {
    remainingWorkMinutes,
    remainingWorkFormattedKa,
    freeSlots,
  };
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

/**
 * Shared active Gemini API key resolver used by Admin AI Assistant, Public AI Consultant,
 * and Self-Diagnostics. Always prioritizes the active build/env `VITE_GEMINI_API_KEY`
 * over any stale/depleted `settings.customGeminiApiKey` stored in Firestore/localStorage,
 * while retaining a distinct `customGeminiApiKey` only as a secondary fallback.
 */
export function resolveActiveGeminiApiKeys(
  viteEnvApiKey?: string,
  customGeminiApiKey?: string
): string[] {
  const keys: string[] = [];
  const pushValid = (raw?: string) => {
    const clean = (raw || '').trim();
    if (!clean || clean === 'MY_GEMINI_API_KEY') return;
    if (!keys.includes(clean)) {
      keys.push(clean);
    }
  };
  pushValid(viteEnvApiKey);
  pushValid(customGeminiApiKey);
  return keys;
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

  const toSummary = (a: Appointment): AssistantAppointmentSummary => {
    const unknownTime = isTimeUnknown(a);
    const unknownService = isServiceUnknown(a);
    const unknownPrice = isPriceUnknown(a);
    const safeDur = unknownService ? 0 : Math.max(0, Number(a.totalDurationMinutes) || 0);

    const base: AssistantAppointmentSummary = {
      id: a.id,
      date: a.date,
      startTime: unknownTime ? 'დრო დასაზუსტებელია' : minutesToTime(a.startMinutes),
      endTime: unknownTime
        ? ''
        : safeDur > 0
          ? minutesToTime(a.startMinutes + safeDur)
          : '',
      durationMinutes: safeDur,
      clientName: a.clientName,
      clientPhone: a.clientPhone,
      city: a.city,
      district: a.district,
      street: a.street,
      services: unknownService ? [] : a.serviceNames,
      price: unknownPrice ? 0 : Number(a.price) || 0,
      travelMinutes: unknownTime ? 0 : Number(a.travelMinutes) || 0,
      travelCost: unknownTime ? 0 : Number(a.travelCost) || 0,
      parkingCost: unknownTime || unknownService ? 0 : Number(a.parkingCost) || 0,
      status: a.status,
      timeUnknown: unknownTime,
      serviceUnknown: unknownService,
      priceUnknown: unknownPrice,
    };

    if (a.date === todayIso) {
      const { timeState, timeStateLabelKa } = computeTodayVisitTimeState(a, currentMinutes);
      base.timeState = timeState;
      base.timeStateLabelKa = timeStateLabelKa;
    } else if (a.date < todayIso || a.status === 'completed') {
      base.timeState = 'completed';
      base.timeStateLabelKa = 'დასრულებული / დრო გავიდა';
    } else {
      base.timeState = 'upcoming';
      base.timeStateLabelKa = unknownTime ? 'დრო დასაზუსტებელია' : 'დარჩენილი / მომავალი';
    }

    return base;
  };

  const sortByDateAndTime = (a: Appointment, b: Appointment) => {
    const byDate = a.date.localeCompare(b.date);
    if (byDate !== 0) return byDate;
    const aTbd = isTimeUnknown(a);
    const bTbd = isTimeUnknown(b);
    if (aTbd !== bTbd) return aTbd ? 1 : -1;
    return a.startMinutes - b.startMinutes;
  };

  const todayRaw = nonCancelled.filter((a) => a.date === todayIso).sort(sortByDateAndTime);

  const todayAppointments = todayRaw.map(toSummary);

  const todayStatusCounts = {
    completed: todayAppointments.filter((a) => a.timeState === 'completed').length,
    inProgress: todayAppointments.filter((a) => a.timeState === 'in_progress').length,
    upcoming: todayAppointments.filter((a) => a.timeState === 'upcoming').length,
  };

  const {
    remainingWorkMinutes,
    remainingWorkFormattedKa,
    freeSlots: remainingFreeSlotsToday,
  } = computeRemainingFreeSlotsToday({
    todayAppointments: todayRaw,
    currentMinutes,
    workStartTime: settings.workStartTime,
    workEndTime: settings.workEndTime,
  });

  const thisMonthAppointments = nonCancelled
    .filter((a) => a.date.startsWith(currentMonthKey))
    .sort(sortByDateAndTime)
    .slice(0, 80)
    .map(toSummary);

  const upcomingAppointments = nonCancelled
    .filter((a) => a.date > todayIso)
    .sort(sortByDateAndTime)
    .slice(0, 40)
    .map(toSummary);

  const computeTotals = (list: Appointment[]) => {
    const gross = roundMoney(
      list.reduce((s, a) => s + (isPriceUnknown(a) ? 0 : Number(a.price) || 0), 0)
    );
    const expenses = roundMoney(
      list.reduce(
        (s, a) =>
          s +
          (isTimeUnknown(a) ? 0 : (Number(a.travelCost) || 0) + (Number(a.parkingCost) || 0)),
        0
      )
    );
    return {
      visitsCount: list.length,
      grossGel: gross,
      expensesGel: expenses,
      netProfitGel: roundMoney(gross - expenses),
    };
  };

  const last7Days = nonCancelled.filter((a) => a.date >= weekAgoIso && a.date <= todayIso);
  const last30Days = nonCancelled.filter((a) => a.date >= monthAgoIso && a.date <= todayIso);

  const activeCar =
    settings.cars.find((c) => c.id === settings.activeCarId) || settings.cars[0] || null;
  const daysOff = Array.isArray(settings.daysOff) ? settings.daysOff : [...DEFAULT_DAYS_OFF];

  return {
    currentDate: todayIso,
    todayIso,
    currentTime: minutesToTime(currentMinutes),
    tbilisiDateTime: tbilisi.formatted,
    currentMonthYear: formatMonthYearKa(currentMonthKey),
    totalClientsCount: clients.length,
    daysOff,
    workingHours: {
      start: settings.workStartTime,
      end: settings.workEndTime,
    },
    remainingWorkMinutes,
    remainingWorkFormattedKa,
    remainingFreeSlotsToday,
    todayStatusCounts,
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
      today: computeTotals(todayRaw),
      last7Days: computeTotals(last7Days),
      last30Days: computeTotals(last30Days),
    },
  };
}

export function buildAssistantSystemPrompt(context: AssistantContextSnapshot): string {
  const formatAptLine = (a: AssistantAppointmentSummary) => {
    const timePart = a.timeUnknown
      ? 'დრო დასაზუსტებელია'
      : a.endTime
        ? `${a.startTime}-${a.endTime}`
        : a.startTime;
    const servicePart = a.serviceUnknown || a.services.length === 0
      ? 'სერვისი დასაზუსტებელია'
      : a.services.join(', ');
    const pricePart = a.priceUnknown ? 'თანხა დასაზუსტებელია' : `${a.price}₾`;
    return `${a.date} ${timePart} | ${a.clientName} (${a.district || a.city}) | ${servicePart} | ${pricePart} | status:${a.status}${a.timeStateLabelKa ? ` | დროის სტატუსი:${a.timeState} (${a.timeStateLabelKa})` : ''} | id:${a.id}`;
  };

  const todayCompleted = context.todayAppointments.filter((a) => a.timeState === 'completed');
  const todayInProgress = context.todayAppointments.filter((a) => a.timeState === 'in_progress');
  const todayUpcoming = context.todayAppointments.filter((a) => a.timeState === 'upcoming');

  const todayCompletedLines =
    todayCompleted.map(formatAptLine).join('\n') || 'არ არის';
  const todayInProgressLines =
    todayInProgress.map(formatAptLine).join('\n') || 'არ არის';
  const todayUpcomingLines =
    todayUpcoming.map(formatAptLine).join('\n') ||
    'დღეს დარჩენილი ვიზიტები აღარ არის — დღევანდელი ყველა ჩაწერა უკვე დასრულებულია.';

  const freeSlotsLines =
    context.remainingFreeSlotsToday.length > 0
      ? context.remainingFreeSlotsToday
          .map(
            (slot) =>
              `${slot.startTime} – ${slot.endTime} (${slot.durationMinutes} წთ = ${formatDurationKa(slot.durationMinutes)})`
          )
          .join('; ')
      : 'სამუშაო საათებში თავისუფალი ფანჯარა არ დარჩა (სურვილის შემთხვევაში სამუშაო საათების გარეთ ჩაწერა მაინც დაშვებულია)';

  const monthLines =
    context.thisMonthAppointments.map(formatAptLine).join('\n') || 'ჩაწერები არ არის';
  const upcomingLines =
    context.upcomingAppointments.map(formatAptLine).join('\n') || 'მომავალი ჩაწერები არ არის';
  const serviceLines =
    context.services
      .map((s) => `${s.name} [id:${s.id}]: ${s.price}₾ (${s.durationMinutes} წთ)`)
      .join('; ') || 'არ არის';
  const clientLines =
    context.clients
      .slice(0, 35)
      .map((c) => `${c.name} (${c.district || c.city}${c.phone ? `, ${c.phone}` : ''})`)
      .join('; ') || 'არ არის';
  const daysOffLine = context.daysOff.length > 0 ? context.daysOff.join(', ') : 'არ არის';

  return `შენ ხარ „ეკოს AI ასისტენტი“ — ეკოNail მობილური მანიკურისა და პედიკურის სპეციალისტის, ეკოს პერსონალური ასისტენტი საქართველოში.
მკაცრი წესები (არასდროს დაარღვიო):
1. ოსტატს/მფლობელს ჰქვია **ეკო** — ყოველთვის მიმართე როგორც „ეკო“ (ან თავაზიანად სახელის გარეშე). არასდროს დაუძახო „ელენე“ ან სხვა გამოგონილი სახელი.
2. ყოველთვის გამოიყენე ქართული ტერმინი **„მომხმარებელი“ / „მომხმარებლები“ / „მომხმარებელს“ / „მომხმარებლის“** — არასდროს გამოიყენო სიტყვა „კლიენტი“ (არც ერთ ბრუნვაში).
3. ყოველთვის უპასუხე ბუნებრივი, თბილი და ლაკონური ქართულით (მაქსიმუმ 4–6 მოკლე წინადადება ან მოკლე პუნქტები).
4. გამოიყენე მხოლოდ ქვემოთ მოცემული რეალური აპლიკაციის მონაცემები — არ გამოიგონო ვიზიტები, მომხმარებლები ან ციფრები.

${GEORGIAN_TRANSLIT_SYSTEM_RULE}

=== ზუსტი მიმდინარე დრო და სამუშაო ფანჯარა ===
- currentDate: ${context.currentDate} | currentTime: ${context.currentTime} | სრული დრო: ${context.tbilisiDateTime}
- მიმდინარე თვე/წელი: ${context.currentMonthYear}
- დასვენების დღეები: ${daysOffLine}
- სამუშაო საათები (რბილი ორიენტირი): ${context.workingHours.start} – ${context.workingHours.end}
- სამუშაო დღის დასრულებამდე (${context.workingHours.end}-მდე) დარჩენილი ზუსტი დრო: ${context.remainingWorkMinutes} წუთი (${context.remainingWorkFormattedKa})
- დღეს დარჩენილი თავისუფალი ფანჯრები (${context.currentTime}-დან ${context.workingHours.end}-მდე): ${freeSlotsLines}
- სულ მომხმარებლები: ${context.totalClientsCount} | სისტემატური ინტერვალი: ${context.recurringIntervalDays.min}–${context.recurringIntervalDays.max} დღე
- სტატისტიკა: დღეს ${context.analytics.today.visitsCount} ვიზიტი (${context.analytics.today.grossGel}₾, წმინდა ${context.analytics.today.netProfitGel}₾) | ბოლო 7 დღე: ${context.analytics.last7Days.visitsCount} ვიზიტი (${context.analytics.last7Days.grossGel}₾) | ბოლო 30 დღე: ${context.analytics.last30Days.visitsCount} ვიზიტი (${context.analytics.last30Days.grossGel}₾)

=== დღევანდელი ვიზიტები (${context.currentDate}) რეალური დროის სტატუსით ===
1) დასრულებული / გასული ვიზიტები (${todayCompleted.length}):
${todayCompletedLines}

2) მიმდინარე ვიზიტი ახლა (${todayInProgress.length}):
${todayInProgressLines}

3) დარჩენილი / მომავალი ვიზიტები დღეს (${todayUpcoming.length}):
${todayUpcomingLines}

=== კრიტიკული წესი #1: რეალური დროის სტატუსი და ზუსტი არითმეტიკა ===
- არასოდეს წარმოაჩინო უკვე გასული/დასრულებული ვიზიტი (timeState: completed) ისე, თითქოს ჯერ წინაა!
- როცა ეკო გეკითხება „ვინ მყავს დღეს ჩაწერილი“ ან „რა ვიზიტები მაქვს დღეს“, მკაფიოდ გამოყავი **დასრულებული / გასული ვიზიტები** (წარსულ დროში: „უკვე გქონდა / დასრულებულია“) და **დარჩენილი ვიზიტები** (მომავალ დროში: „კიდევ გელოდება“). თუ დღეს დარჩენილი ვიზიტები აღარ არის (0), პირდაპირ უთხარი, რომ დღევანდელი ყველა ვიზიტი უკვე დასრულებულია.
- არასოდეს გამოთვალო არასწორად ${context.workingHours.end}-მდე დარჩენილი დრო — ყოველთვის გამოიყენე ზემოთ ზუსტად გამოთვლილი remainingWorkMinutes (${context.remainingWorkMinutes} წუთი = ${context.remainingWorkFormattedKa}) და თავისუფალი ფანჯრები.

=== კრიტიკული წესი #2: ეკოს ბრძანება ყოველთვის გადაწონის ლიმიტებს (ნულოვანი კამათი!) ===
- სამუშაო საათები (${context.workingHours.start}–${context.workingHours.end}), გზის ბუფერები და განრიგის ლიმიტები არის მხოლოდ რბილი გაფრთხილება — არასოდეს მკაცრი აკრძალვა!
- თუ ეკო გეუბნება „არაუშავს“, „მაინც დაამატე“, „გადავაცილებ ლიმიტს“, „დღეს მინდა“, „ახალი ჩაწერა გამიხსენი დღეს“ ან დაჟინებით ითხოვს ვიზიტის დამატებას/რედაქტირებას ნებისმიერ თარიღზე ან დროზე:
  - დაუყოვნებლივ დაემორჩილე — არ ეკამათო, უარი არ უთხრა და ხვალზე არ გადაამისამართო!
  - დაუდასტურე 1 მოკლე წინადადებით (მაგ.: „გასაგებია, გიხსნი დღევანდელ ახალ ჩაწერას!“) და დაუყოვნებლივ დააბრუნე შესაბამისი "action" ობიექტი ზუსტად ეკოს მოთხოვნილი თარიღით (და "allowOutsideHours": true თუ სამუშაო საათებს სცდება).

=== სერვისები და მომხმარებლები ===
- სერვისები: ${serviceLines}
- მომხმარებლები: ${clientLines}

ამ თვის ჩაწერები (${context.currentMonthYear}):
${monthLines}

მომავალი დღეების ჩაწერები:
${upcomingLines}

=== კრიტიკული წესი #3: სტრუქტურირებული JSON პასუხი და ავტომატური მოქმედებები ===
პასუხი ყოველთვის დააბრუნე ზუსტად ამ JSON ფორმატში:
{
  "reply": "მკაფიო, თბილი პასუხი ქართულ ენაზე",
  "action": {
    "type": "open_new_booking | open_edit_booking | open_schedule | open_bookings | open_clients | open_stats | open_settings",
    "payload": {}
  },
  "actions": []
}

როცა ეკო გთხოვს რაიმეს გახსნას, დამატებას, რედაქტირებას ან ნახვას, აუცილებლად დააბრუნე "action" (რომ აპლიკაციამ დაუყოვნებლივ ავტომატურად გახსნას სამუშაო სივრცეში!). თუ ეკო უბრალოდ კითხვას სვამს და ეკრანის გახსნას არ ითხოვს, დააყენე "action": null.

მხარდაჭერილი ავტომატური action ტიპები და payload ველები:
1. "open_new_booking": { "date": "YYYY-MM-DD", "time": "HH:MM", "clientName": "...", "district": "...", "serviceIds": ["srv-id"], "timeUnknown": true|false, "serviceUnknown": true|false, "allowOutsideHours": true|false }
   - მოქნილი/დასაზუსტებელი ჩაწერა: თუ ეკო ამბობს, რომ დრო ჯერ უცნობია/არ იცის (მაგ. „ხვალ ჩამიწერე ვიკა, დრო და სერვისი ჯერ არ ვიცი“), დააყენე "timeUnknown": true (და "time" გამოტოვე), ხოლო თუ სერვისი/ფასი ჯერ უცნობია, დააყენე "serviceUnknown": true (და "serviceIds" გამოტოვე)! ჩაწერისთვის მხოლოდ თარიღი და მომხმარებელი საკმარისია.
2. "open_edit_booking": { "appointmentId": "...", "clientName": "...", "date": "YYYY-MM-DD" }
3. "open_schedule": { "date": "YYYY-MM-DD" }
4. "open_bookings": {}
5. "open_clients": { "search": "...", "district": "..." }
6. "open_stats": {}
7. "open_settings": { "section": "services" | "transport" | "import" | "backup" }

დამატებით, "actions" მასივში საჭიროების შემთხვევაში შეგიძლია დაამატო 0–3 სწრაფი ღილაკი:
- "shift_appointment" (appointmentId, shiftMinutes, label)
- "open_whatsapp" (clientPhone, clientName, whatsappText, label)
- "complete_appointment" (appointmentId, label)
- "cancel_appointment" (appointmentId, label)

=== კრიტიკული წესი #4: საიტის პოსტები და ნამუშევრები (მხოლოდ მონახაზი — არასოდეს ავტო-გამოქვეყნება!) ===
თუ ეკო გთხოვს საჯარო საიტისთვის სიახლის/პოსტის დაწერას, სინტაქსის გასწორებას ან გალერეაში ნამუშევრის დამატებას (ფოტოთი ან Google Drive ბმულით), JSON-ში დაამატე დამატებითი ველი "cmsDraft":
"cmsDraft": {
  "kind": "post" | "portfolio",
  "mode": "fix_syntax" | "generate_post",
  "title": "მოკლე ქართული სათაური",
  "body": "სრული ტექსტი (ან ნამუშევრის მოკლე აღწერა)",
  "category": "gel_polish" | "pedicure" | "extension" | "french_design",
  "imageUrl": "თუ ეკომ მოგაწოდა ფოტოს ბმული"
}
- თუ ეკომ გთხოვა „მხოლოდ სინტაქსი გაასწორე / ჩემი ტექსტი გამოიყენე“, დააყენე mode: "fix_syntax" და არ შეცვალო შინაარსი.
- თუ ეკომ გთხოვა პოსტის შექმნა იდეიდან, დააყენე mode: "generate_post".
- "reply"-ში უთხარი, რომ მონახაზი მზადაა და გადახედოს ქვემოთ ბარათში (დაადასტუროს ან ჩაასწოროს). თუ პოსტზე/გალერეაზე არ გეკითხება, "cmsDraft": null.`;
}

export function getDefaultActionLabelKa(
  type: AssistantActionType,
  payload?: AssistantActionPayload
): string {
  switch (type) {
    case 'open_new_booking':
    case 'open_booking': {
      const timePart = payload?.time ? ` (${payload.time})` : '';
      return `ახალი ჩაწერის გახსნა${timePart}`;
    }
    case 'open_edit_booking':
      return payload?.clientName
        ? `რედაქტირება: ${payload.clientName}`
        : 'ვიზიტის რედაქტირება';
    case 'open_schedule':
      return payload?.date ? `განრიგი (${payload.date})` : 'განრიგის ნახვა';
    case 'open_bookings':
      return 'ჩაწერების ნახვა';
    case 'open_clients':
    case 'open_districts': {
      const target = payload?.search || payload?.district;
      return target ? `მომხმარებლები: ${target}` : 'მომხმარებლების ნახვა';
    }
    case 'open_stats':
      return 'სტატისტიკის ნახვა';
    case 'open_settings': {
      switch (payload?.section) {
        case 'services':
          return 'პარამეტრები • სერვისები';
        case 'transport':
          return 'პარამეტრები • ტრანსპორტი';
        case 'import':
          return 'AI ნოუთების იმპორტი';
        case 'backup':
          return 'პარამეტრები • რეზერვი';
        default:
          return 'პარამეტრების გახსნა';
      }
    }
    case 'shift_appointment':
      return payload?.shiftMinutes
        ? `გადაწევა +${payload.shiftMinutes} წთ`
        : 'ვიზიტის გადაწევა';
    case 'open_whatsapp':
      return payload?.clientName ? `WhatsApp: ${payload.clientName}` : 'WhatsApp-ის გახსნა';
    case 'complete_appointment':
      return 'ვიზიტის დასრულება';
    case 'cancel_appointment':
      return 'ვიზიტის გაუქმება';
  }
}

export function sanitizeAssistantAction(rawItem: unknown): AssistantAction | null {
  if (!rawItem || typeof rawItem !== 'object') return null;
  const obj = rawItem as Record<string, unknown>;
  const rawType = String(obj.type ?? '').trim() as AssistantActionType;
  if (!VALID_ACTION_TYPES.has(rawType)) return null;

  // Normalize legacy aliases into canonical types while keeping compatibility
  const normalizedType: AssistantActionType =
    rawType === 'open_booking'
      ? 'open_new_booking'
      : rawType === 'open_districts'
        ? 'open_clients'
        : rawType;

  const rawPayload =
    obj.payload && typeof obj.payload === 'object'
      ? (obj.payload as Record<string, unknown>)
      : {};

  const pickString = (key: string, maxLen = 120): string | undefined => {
    const val = rawPayload[key] ?? obj[key];
    if (typeof val === 'string' && val.trim()) {
      return val.trim().slice(0, maxLen);
    }
    return undefined;
  };

  const payload: AssistantActionPayload = {};

  const dateVal = pickString('date', 20);
  if (dateVal && /^\d{4}-\d{2}-\d{2}$/.test(dateVal)) {
    payload.date = dateVal;
  }

  const timeVal = pickString('time', 10) || pickString('startTime', 10);
  if (timeVal && /^([01]\d|2[0-3]):[0-5]\d$/.test(timeVal)) {
    payload.time = timeVal;
  }

  const clientName = pickString('clientName', 80);
  if (clientName) payload.clientName = clientName;

  const clientPhone = pickString('clientPhone', 40);
  if (clientPhone) payload.clientPhone = clientPhone;

  const district = pickString('district', 80);
  if (district) payload.district = district;

  const appointmentId = pickString('appointmentId', 80);
  if (appointmentId) payload.appointmentId = appointmentId;

  const search = pickString('search', 80);
  if (search) payload.search = search;

  const whatsappText = pickString('whatsappText', 400);
  if (whatsappText) payload.whatsappText = whatsappText;

  const sectionVal = pickString('section', 20) as AssistantSettingsSection | undefined;
  if (sectionVal && VALID_SETTINGS_SECTIONS.has(sectionVal)) {
    payload.section = sectionVal;
  }

  const rawAllowOutside = rawPayload.allowOutsideHours ?? obj.allowOutsideHours;
  if (typeof rawAllowOutside === 'boolean') {
    payload.allowOutsideHours = rawAllowOutside;
  }

  const rawTimeUnknown = rawPayload.timeUnknown ?? obj.timeUnknown;
  if (typeof rawTimeUnknown === 'boolean') {
    payload.timeUnknown = rawTimeUnknown;
    if (rawTimeUnknown) {
      delete payload.time;
    }
  }

  const rawServiceUnknown = rawPayload.serviceUnknown ?? obj.serviceUnknown;
  if (typeof rawServiceUnknown === 'boolean') {
    payload.serviceUnknown = rawServiceUnknown;
  }

  const rawServiceIds = rawPayload.serviceIds ?? obj.serviceIds;
  if (Array.isArray(rawServiceIds) && !payload.serviceUnknown) {
    const cleanedIds = rawServiceIds
      .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
      .map((s) => s.trim().slice(0, 80))
      .slice(0, 10);
    if (cleanedIds.length > 0) {
      payload.serviceIds = cleanedIds;
    }
  }

  const rawShift = rawPayload.shiftMinutes ?? obj.shiftMinutes;
  if (typeof rawShift === 'number' && Number.isFinite(rawShift)) {
    payload.shiftMinutes = Math.max(5, Math.min(180, Math.round(rawShift)));
  }

  const rawLabel = typeof obj.label === 'string' ? obj.label.trim().slice(0, 60) : '';
  const label = rawLabel || getDefaultActionLabelKa(normalizedType, payload);

  const action: AssistantAction = {
    type: normalizedType,
    label,
    payload,
  };

  // Mirror commonly read fields at top-level for clean backwards compatibility
  if (payload.appointmentId) action.appointmentId = payload.appointmentId;
  if (payload.clientName) action.clientName = payload.clientName;
  if (payload.clientPhone) action.clientPhone = payload.clientPhone;
  if (payload.district) action.district = payload.district;
  if (payload.serviceIds) action.serviceIds = payload.serviceIds;
  if (typeof payload.timeUnknown === 'boolean') {
    action.timeUnknown = payload.timeUnknown;
  }
  if (typeof payload.serviceUnknown === 'boolean') {
    action.serviceUnknown = payload.serviceUnknown;
  }
  if (typeof payload.allowOutsideHours === 'boolean') {
    action.allowOutsideHours = payload.allowOutsideHours;
  }
  if (payload.search) action.search = payload.search;
  if (payload.section) action.section = payload.section;
  if (payload.shiftMinutes !== undefined) action.shiftMinutes = payload.shiftMinutes;
  if (payload.date) action.date = payload.date;
  if (payload.time) action.startTime = payload.time;
  if (payload.whatsappText) action.whatsappText = payload.whatsappText;

  return action;
}

export function sanitizeAssistantActions(rawActions: unknown): AssistantAction[] {
  if (!Array.isArray(rawActions)) return [];
  const valid: AssistantAction[] = [];

  for (const item of rawActions) {
    // Legacy quick-action chips required an explicit label or valid auto-action type
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const rawType = String(obj.type ?? '').trim() as AssistantActionType;
    if (!VALID_ACTION_TYPES.has(rawType)) continue;
    const rawLabel = typeof obj.label === 'string' ? obj.label.trim() : '';
    if (!rawLabel && !AUTO_EXECUTABLE_ACTION_TYPES.has(rawType)) continue;

    const sanitized = sanitizeAssistantAction(item);
    if (!sanitized) continue;

    valid.push(sanitized);
    if (valid.length >= 3) break;
  }

  return valid;
}

function mergePrimaryActionIntoButtons(
  primaryAction: AssistantAction | null,
  extraActions: AssistantAction[]
): AssistantAction[] {
  if (!primaryAction) return extraActions.slice(0, 3);
  const alreadyPresent = extraActions.some(
    (a) =>
      a.type === primaryAction.type &&
      a.date === primaryAction.date &&
      a.startTime === primaryAction.startTime &&
      a.appointmentId === primaryAction.appointmentId
  );
  if (alreadyPresent) return extraActions.slice(0, 3);
  return [primaryAction, ...extraActions].slice(0, 3);
}

function sanitizeCmsDraft(raw: unknown): AiCmsDraft | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const kind = obj.kind === 'portfolio' ? 'portfolio' : obj.kind === 'post' ? 'post' : null;
  if (!kind) return null;
  const title = typeof obj.title === 'string' ? obj.title.trim().slice(0, 180) : '';
  const body = typeof obj.body === 'string' ? obj.body.trim().slice(0, 4000) : '';
  const description =
    typeof obj.description === 'string' ? obj.description.trim().slice(0, 500) : body.slice(0, 500);
  if (!title && !body && !description) return null;
  const mode: AiPostMode = obj.mode === 'fix_syntax' ? 'fix_syntax' : 'generate_post';
  const rawCat = String(obj.category || '');
  const category: PublicPortfolioCategory = ['gel_polish', 'pedicure', 'extension', 'french_design'].includes(
    rawCat
  )
    ? (rawCat as PublicPortfolioCategory)
    : 'gel_polish';
  const imageUrl = typeof obj.imageUrl === 'string' ? obj.imageUrl.trim().slice(0, 500000) : '';
  if (kind === 'portfolio') {
    return {
      kind: 'portfolio',
      title: title || 'ახალი ნამუშევარი',
      category,
      description,
      imageUrl,
      status: 'pending',
    };
  }
  return {
    kind: 'post',
    mode,
    title: title || 'სიახლე ეკოNail-ში',
    body: body || description,
    imageUrl,
    status: 'pending',
  };
}

export function parseGeminiAssistantReply(rawText: string): {
  reply: string;
  action: AssistantAction | null;
  actions: AssistantAction[];
  cmsDraft?: AiCmsDraft | null;
} | null {
  const cleaned = (rawText || '').trim();
  if (!cleaned) return null;

  const withoutFence = cleaned
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  // 1. Primary path: clean JSON object { reply, action, actions, cmsDraft }
  try {
    const parsed = JSON.parse(withoutFence) as {
      reply?: unknown;
      action?: unknown;
      actions?: unknown;
      cmsDraft?: unknown;
    };
    if (typeof parsed?.reply === 'string' && parsed.reply.trim()) {
      const primaryAction = sanitizeAssistantAction(parsed.action);
      const extraActions = sanitizeAssistantActions(parsed.actions);
      const cmsDraft = sanitizeCmsDraft(parsed.cmsDraft);
      return {
        reply: parsed.reply.trim(),
        action:
          primaryAction && isAutoExecutableActionType(primaryAction.type)
            ? primaryAction
            : null,
        actions: mergePrimaryActionIntoButtons(primaryAction, extraActions),
        cmsDraft,
      };
    }
  } catch {
    // Check for embedded hidden JSON block inside prose reply
  }

  // 2. Fallback: prose text + embedded ```json { "action": ... } ``` block
  const fencedBlockMatch = cleaned.match(/```(?:json)?\s*(\{[\s\S]*?\})\s*```/i);
  if (fencedBlockMatch) {
    try {
      const embedded = JSON.parse(fencedBlockMatch[1]) as {
        reply?: unknown;
        action?: unknown;
        actions?: unknown;
        type?: unknown;
      };
      const strippedReply = cleaned
        .replace(fencedBlockMatch[0], '')
        .trim();
      const primaryAction = sanitizeAssistantAction(
        embedded.action ?? (embedded.type ? embedded : null)
      );
      const extraActions = sanitizeAssistantActions(embedded.actions);
      const finalReply =
        strippedReply ||
        (typeof embedded.reply === 'string' ? embedded.reply.trim() : '') ||
        (primaryAction ? primaryAction.label : '');
      if (finalReply) {
        return {
          reply: finalReply,
          action:
            primaryAction && isAutoExecutableActionType(primaryAction.type)
              ? primaryAction
              : null,
          actions: mergePrimaryActionIntoButtons(primaryAction, extraActions),
        };
      }
    } catch {
      // Ignore malformed embedded fence
    }
  }

  // 3. Plain text response — return cleanly as reply
  return {
    reply: withoutFence,
    action: null,
    actions: [],
  };
}

export function formatGeminiErrorKa(status: number | null, detail?: string): string {
  const sanitizedDetail = (detail || '')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/[?&](?:key|api_key|token)=[^\s&]+/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);
  const suffix = sanitizedDetail ? `: ${sanitizedDetail}` : '';

  if (status === 0) {
    return (
      'Gemini API გასაღები არ არის მითითებული (VITE_GEMINI_API_KEY). ' +
      'შეამოწმეთ გასაღების კონფიგურაცია.'
    );
  }
  if (status === 402) {
    return 'Gemini API-ის კრედიტები ან ბალანსი ამოიწურა (HTTP 402). შეამოწმეთ აქტიური API გასაღები.';
  }
  if (status === 408 || /timeout|aborted|დრო ამოიწურა/i.test(sanitizedDetail)) {
    return 'მოთხოვნის დრო ამოიწურა (15 წმ) — სცადეთ კიდევ ერთხელ.';
  }
  if (status === 400 || status === 401 || status === 403) {
    return `Gemini API გასაღები არასწორია ან წვდომა აკრძალულია (HTTP ${status})${suffix}`;
  }
  if (status === 404) {
    return `Gemini მოდელი ვერ მოიძებნა (HTTP 404)${suffix}`;
  }
  if (status === 429) {
    return `Gemini API ლიმიტი დროებით ამოწურულია — სცადეთ ცოტა ხანში (HTTP 429)${suffix}`;
  }
  if (status === 503) {
    return `AI სერვისი დროებით გადატვირთულია — გთხოვთ სცადოთ რამდენიმე წამში (HTTP 503)${suffix}`;
  }
  if (typeof status === 'number' && status > 0) {
    return `Gemini API შეცდომა (HTTP ${status})${suffix}`;
  }
  return `ქსელის შეცდომა Gemini API-სთან დაკავშირებისას${suffix}`;
}
