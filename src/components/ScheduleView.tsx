import React, { useEffect, useMemo, useState } from 'react';
import {
  Phone,
  MessageCircle,
  Navigation,
  Pencil,
  Trash2,
  Plus,
  Car,
  Bus,
  MapPin,
  Clock,
  CheckCircle2,
  CalendarCheck2,
  KeyRound,
  ParkingCircle,
  Send,
  CalendarDays,
  Banknote,
  Fuel,
  Route,
  Sparkles,
  Check,
  AlertTriangle,
} from 'lucide-react';
import { Appointment, Client, RouteEstimate, UserSettings } from '../types';
import { ka } from '../locales/ka';
import {
  addDaysToIso,
  formatDurationKa,
  haversineKm,
  minutesToTime,
} from '../utils/scheduling';
import {
  buildDailyScheduleMetrics,
  makeScheduleLegKey,
  resolveAppointmentWaypoint,
  ResolvedWaypoint,
  resolveHomeWaypoint,
} from '../utils/scheduleSummary';
import {
  buildGoogleMapsNavUrl,
  buildSmsUrl,
  buildTelUrl,
  buildWhatsAppUrl,
  computeRouteWithFallback,
  geocodeAddressNominatim,
} from '../services/routing';
import { extractHomeBaseFromSettings, hasConfiguredHomeBase } from '../utils/settingsSync';
import { getLocalIsoDate } from '../data/sampleData';
import { ClientAvatar } from './CommonUI';
import { TouchDatePicker } from './TouchDateTimePickers';
import { normalizePhoneKey } from '../utils/phoneMatch';
import {
  DEFAULT_DAYS_OFF,
  isDayOffDate,
  isDurationUnknown,
  isPriceUnknown,
  isServiceUnknown,
  isTimeUnknown,
  TBD_BADGE_LABELS,
} from '../utils/flexibleBooking';

interface ScheduleViewProps {
  selectedDate: string;
  onSelectDate: (iso: string) => void;
  appointments: Appointment[];
  clients: Client[];
  settings: UserSettings;
  onEditAppointment: (apt: Appointment) => void;
  onDeleteAppointment: (apt: Appointment) => void;
  onCompleteAppointment: (apt: Appointment) => void;
  onOpenGapBooking: (date: string, suggestedStartMinutes: number) => void;
  onOpenNewBooking: () => void;
  onOpenSettings?: () => void;
  onToggleDayOff?: (iso: string) => void;
}

const WEEKDAYS_FULL_KA = [
  'კვირა',
  'ორშაბათი',
  'სამშაბათი',
  'ოთხშაბათი',
  'ხუთშაბათი',
  'პარასკევი',
  'შაბათი',
];

export const ScheduleView: React.FC<ScheduleViewProps> = ({
  selectedDate,
  onSelectDate,
  appointments,
  clients,
  settings,
  onEditAppointment,
  onDeleteAppointment,
  onCompleteAppointment,
  onOpenGapBooking,
  onOpenNewBooking,
  onOpenSettings,
  onToggleDayOff,
}) => {
  const [messageMenuAptId, setMessageMenuAptId] = useState<string | null>(null);

  const clientLookup = useMemo(() => {
    const byId = new Map<string, Client>();
    const byPhone = new Map<string, Client>();
    for (const c of clients) {
      byId.set(c.id, c);
      const phoneKey = normalizePhoneKey(c.phone);
      if (phoneKey) byPhone.set(phoneKey, c);
    }
    return { byId, byPhone };
  }, [clients]);

  const todayIso = getLocalIsoDate(0);
  const daysOff = settings.daysOff || DEFAULT_DAYS_OFF;
  const isSelectedDayOff = isDayOffDate(selectedDate, daysOff);

  const datePills = useMemo(() => {
    const offsets = [-1, 0, 1, 2, 3, 4, 5];
    return offsets.map((offset) => {
      const iso = addDaysToIso(todayIso, offset);
      const [y, m, d] = iso.split('-').map(Number);
      const dt = new Date(y, m - 1, d);
      const dayCount = appointments.filter((a) => a.date === iso && a.status !== 'cancelled').length;
      const isOff = isDayOffDate(iso, daysOff);
      let label = `${d} ${ka.days.monthsShort[m - 1]}`;
      if (offset === 0) label = ka.days.today;
      else if (offset === 1) label = ka.days.tomorrow;
      else if (offset === 2) label = ka.days.dayAfterTomorrow;
      return {
        iso,
        label,
        weekday: ka.days.weekdaysShort[dt.getDay()],
        dayNum: d,
        count: dayCount,
        isOff,
      };
    });
  }, [todayIso, appointments, daysOff]);

  const desktopSegmentedDates = useMemo(() => {
    return [0, 1, 2].map((offset) => {
      const iso = addDaysToIso(todayIso, offset);
      const dayCount = appointments.filter((a) => a.date === iso && a.status !== 'cancelled').length;
      const isOff = isDayOffDate(iso, daysOff);
      const label =
        offset === 0
          ? ka.days.today
          : offset === 1
            ? ka.days.tomorrow
            : ka.days.dayAfterTomorrow;
      return { iso, label, count: dayCount, isOff };
    });
  }, [todayIso, appointments, daysOff]);

  const [resolvedStopCoords, setResolvedStopCoords] = useState<Record<string, ResolvedWaypoint>>(
    {}
  );
  const [resolvedHome, setResolvedHome] = useState<ResolvedWaypoint | null>(null);
  const [liveLegs, setLiveLegs] = useState<Record<string, RouteEstimate>>({});

  const dayAppointments = useMemo(() => {
    return appointments.filter((a) => a.date === selectedDate && a.status !== 'cancelled');
  }, [appointments, selectedDate]);

  const routeRecalcSignature = useMemo(() => {
    const timedSig = dayAppointments
      .filter((a) => !isTimeUnknown(a))
      .sort((a, b) => a.startMinutes - b.startMinutes)
      .map(
        (a) =>
          `${a.id}:${a.date}:${a.startMinutes}:${a.city}:${a.district}:${a.street}:${a.lat}:${a.lng}`
      )
      .join('|');
    return [
      selectedDate,
      settings.transportMode,
      settings.homeCity || '',
      settings.homeDistrict || '',
      settings.homeAddress || '',
      settings.homeLat ?? '',
      settings.homeLng ?? '',
      settings.includeReturnTripHome !== false ? '1' : '0',
      timedSig,
    ].join('||');
  }, [
    dayAppointments,
    selectedDate,
    settings.transportMode,
    settings.homeCity,
    settings.homeDistrict,
    settings.homeAddress,
    settings.homeLat,
    settings.homeLng,
    settings.includeReturnTripHome,
  ]);

  // Live waypoint geocoding (Nominatim) + OSRM real road routing whenever day/address/home changes
  useEffect(() => {
    const timedSorted = dayAppointments
      .filter((a) => !isTimeUnknown(a))
      .sort((a, b) => a.startMinutes - b.startMinutes);

    if (timedSorted.length === 0) {
      return;
    }

    let cancelled = false;

    const run = async () => {
      const hasHome = hasConfiguredHomeBase(settings);
      let nextHome = resolveHomeWaypoint(settings);

      if (hasHome && nextHome && nextHome.precision !== 'exact_coords') {
        const homeCfg = extractHomeBaseFromSettings(settings);
        const homeTextParts = [homeCfg.address, homeCfg.district, homeCfg.city || 'თბილისი']
          .map((p) => p.trim())
          .filter(Boolean);
        if (homeCfg.address.trim() || homeCfg.district.trim()) {
          const geo = await geocodeAddressNominatim(
            homeTextParts.join(', '),
            homeCfg.city || 'თბილისი'
          );
          if (cancelled) return;
          if (geo && geo.precision !== 'city_fallback') {
            nextHome = {
              lat: geo.lat,
              lng: geo.lng,
              precision: geo.precision,
              matchedDistrict: geo.district || undefined,
            };
            setResolvedHome(nextHome);
          }
        }
      } else {
        setResolvedHome(null);
      }

      const nextStops: Record<string, ResolvedWaypoint> = {};
      const orderedWaypoints: ResolvedWaypoint[] = [];

      for (const apt of timedSorted) {
        const matchedClient =
          (apt.clientId ? clientLookup.byId.get(apt.clientId) : undefined) ||
          clientLookup.byPhone.get(normalizePhoneKey(apt.clientPhone));
        let wp = resolveAppointmentWaypoint(apt, { matchedClient });

        if (wp.precision !== 'exact_coords' && (apt.street?.trim() || apt.district?.trim())) {
          const query = [apt.street, apt.district, apt.city || 'თბილისი']
            .map((p) => (p || '').trim())
            .filter(Boolean)
            .join(', ');
          const geo = await geocodeAddressNominatim(query, apt.city || 'თბილისი');
          if (cancelled) return;
          if (geo && geo.precision !== 'city_fallback') {
            wp = {
              lat: geo.lat,
              lng: geo.lng,
              precision: geo.precision,
              matchedDistrict: geo.district || wp.matchedDistrict,
            };
          }
        }
        nextStops[apt.id] = wp;
        orderedWaypoints.push(wp);
      }

      if (cancelled) return;
      setResolvedStopCoords(nextStops);

      // Compute real road legs via Google proxy -> OSRM -> Haversine fallback
      const pairs: Array<{ from: ResolvedWaypoint; to: ResolvedWaypoint }> = [];
      if (hasHome && nextHome && orderedWaypoints.length > 0) {
        pairs.push({ from: nextHome, to: orderedWaypoints[0] });
      }
      for (let i = 1; i < orderedWaypoints.length; i += 1) {
        pairs.push({ from: orderedWaypoints[i - 1], to: orderedWaypoints[i] });
      }
      if (
        hasHome &&
        nextHome &&
        settings.includeReturnTripHome !== false &&
        orderedWaypoints.length > 0
      ) {
        pairs.push({ from: orderedWaypoints[orderedWaypoints.length - 1], to: nextHome });
      }

      const legUpdates: Record<string, RouteEstimate> = {};
      await Promise.all(
        pairs.map(async ({ from, to }) => {
          const straightKm = haversineKm(from.lat, from.lng, to.lat, to.lng);
          if (
            straightKm < 0.05 &&
            (from.precision === 'city_fallback' || to.precision === 'city_fallback')
          ) {
            return;
          }
          const est = await computeRouteWithFallback(
            { lat: from.lat, lng: from.lng },
            { lat: to.lat, lng: to.lng },
            settings.transportMode
          );
          legUpdates[makeScheduleLegKey(from, to, settings.transportMode)] = est;
        })
      );

      if (cancelled) return;
      if (Object.keys(legUpdates).length > 0) {
        setLiveLegs((prev) => ({ ...prev, ...legUpdates }));
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [routeRecalcSignature, clientLookup]);

  const { enriched, tbdTimeItems, summary } = useMemo(
    () =>
      buildDailyScheduleMetrics(dayAppointments, settings, {
        clients,
        resolvedStopCoords,
        resolvedHome,
        liveLegs,
      }),
    [dayAppointments, settings, clients, resolvedStopCoords, resolvedHome, liveLegs]
  );

  const selectedDateSubtitle = useMemo(() => {
    const parts = selectedDate.split('-').map(Number);
    if (parts.length !== 3) return `${selectedDate} • თბილისი და რეგიონები`;
    const [y, m, d] = parts;
    const dt = new Date(y, m - 1, d);
    const weekday = WEEKDAYS_FULL_KA[dt.getDay()] || ka.days.weekdaysShort[dt.getDay()];
    const monthName = ka.days.monthsFull[m - 1];
    return `${weekday}, ${d} ${monthName} • თბილისი და რეგიონები`;
  }, [selectedDate]);

  return (
    <div className="space-y-4 md:space-y-5">
      {/* DESKTOP Stitch Header Bar (md+ ONLY) */}
      <div className="hidden md:flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[22px] font-bold tracking-tight text-on-surface leading-tight">
            დღის განრიგი
          </h1>
          <p className="text-[13px] text-on-surface-variant mt-0.5 tabular-nums">
            {selectedDateSubtitle}
          </p>
        </div>

        {/* Right: segmented date pills (დღეს {n} | ხვალ {n} | ზეგ {n}) + date picker */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div
            className="inline-flex items-center p-1 rounded-xl bg-surface-card border border-outline gap-1"
            role="tablist"
            aria-label="სწრაფი თარიღები"
          >
            {desktopSegmentedDates.map((pill) => {
              const active = pill.iso === selectedDate;
              return (
                <button
                  key={`seg-${pill.iso}`}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onSelectDate(pill.iso)}
                  className={`h-8 px-3 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#9E5242] text-white shadow-xs'
                      : 'text-on-surface-variant hover:bg-surface-variant hover:text-on-surface'
                  }`}
                >
                  <span>{pill.label}</span>
                  {pill.isOff ? (
                    <span
                      className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold whitespace-nowrap ${
                        active
                          ? 'bg-white/20 text-white'
                          : 'bg-tight-container text-on-tight-container'
                      }`}
                    >
                      დასვენება
                    </span>
                  ) : (
                    <span
                      className={`min-w-[18px] h-[18px] px-1 rounded-md text-[11px] font-bold tabular-nums inline-flex items-center justify-center ${
                        active
                          ? 'bg-white/20 text-white'
                          : 'bg-surface-variant text-on-surface-variant'
                      }`}
                    >
                      {pill.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <TouchDatePicker
            value={selectedDate}
            onChange={(next) => {
              if (next) onSelectDate(next);
            }}
            compact
            showQuickChips={false}
            variant="admin"
            className="w-44 shrink-0"
          />
        </div>
      </div>

      {/* MOBILE Date Pills Strip (< md ONLY) */}
      <div
        className="flex md:hidden items-center gap-2 overflow-x-auto no-scrollbar pb-1"
        role="tablist"
        aria-label="თარიღის არჩევა"
      >
        {datePills.map((pill) => {
          const active = pill.iso === selectedDate;
          return (
            <button
              key={pill.iso}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onSelectDate(pill.iso)}
              className={`shrink-0 px-3.5 py-2 rounded-2xl border text-left transition-all flex items-center gap-2 ${
                active
                  ? 'bg-primary-deep text-on-primary-deep border-primary-deep shadow-xs'
                  : pill.isOff
                    ? 'bg-tight-container/45 text-on-surface border-tight/35 hover:bg-tight-container/70'
                    : 'bg-surface-card text-on-surface border-outline hover:bg-surface-variant'
              }`}
            >
              <div>
                <div className="text-xs font-bold leading-tight">{pill.label}</div>
                <div
                  className={`text-[11px] tabular-nums ${
                    active ? 'text-on-primary-deep/80' : 'text-on-surface-variant'
                  }`}
                >
                  {pill.isOff ? TBD_BADGE_LABELS.dayOff : `${pill.weekday}, ${pill.dayNum}`}
                </div>
              </div>
              {pill.count > 0 && (
                <span
                  className={`min-w-5 h-5 px-1.5 rounded-full text-[11px] font-bold tabular-nums flex items-center justify-center ${
                    active
                      ? 'bg-white/20 text-on-primary-deep'
                      : 'bg-primary-container text-on-primary-container'
                  }`}
                >
                  {pill.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Rest Day Banner when selected date is in daysOff */}
      {isSelectedDayOff ? (
        <div className="w-full rounded-2xl bg-gradient-to-br from-[#FBF2EA] via-[#F7E5D7] to-[#F3DBC8] dark:from-[#2C201B] dark:via-[#261B16] dark:to-[#1F1612] border border-[#DFBC9F] dark:border-[#533B2E] px-5 py-4 flex flex-col gap-2 shadow-[0_2px_10px_rgba(158,82,66,0.08)] dark:shadow-[0_2px_12px_rgba(0,0,0,0.35)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-[#9E5242]/12 dark:bg-[#E8A986]/15 text-sm leading-none shrink-0"
              >
                ✨
              </span>
              <span className="text-sm font-bold tracking-tight text-[#8A4131] dark:text-[#F4C2A1]">
                {TBD_BADGE_LABELS.dayOff}
              </span>
            </div>
            {onToggleDayOff && (
              <button
                type="button"
                onClick={() => onToggleDayOff(selectedDate)}
                className="h-8 px-3 rounded-xl bg-white/80 dark:bg-black/25 hover:bg-white dark:hover:bg-black/40 border border-[#DFBC9F] dark:border-[#533B2E] text-xs font-bold text-[#8A4131] dark:text-[#F4C2A1] transition-colors cursor-pointer"
              >
                დასვენების გაუქმება
              </button>
            )}
          </div>
          <p className="w-full text-[13px] leading-relaxed font-medium text-[#5E382B] dark:text-[#DEC5B4]">
            ამ თარიღზე მონიშნულია დასვენების დღე — დაისვენე მშვიდად და აღიდგინე ძალები.
            საჭიროების შემთხვევაში ახალი ჩაწერის დამატება ნებისმიერ დროს შეგიძლია ქვედა + ღილაკით.
          </p>
        </div>
      ) : onToggleDayOff ? (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => onToggleDayOff(selectedDate)}
            className="h-8 px-3 rounded-xl bg-surface-card hover:bg-surface-variant border border-outline text-xs font-semibold text-on-surface-variant hover:text-on-surface inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-primary-deep shrink-0" />
            <span>დასვენების დღედ მონიშვნა</span>
          </button>
        </div>
      ) : null}

      {/* Auto-fit KPI Row (4 columns on wide desktop, 2x2 gracefully on medium/mobile, zero clipping) */}
      <section aria-label="დღის მაჩვენებლები" className="eko-kpi-grid">
        <div className="rounded-2xl bg-surface-card border border-outline p-3.5 min-w-0 overflow-hidden">
          <div className="flex items-start justify-between gap-1.5 min-w-0">
            <span className="text-xs font-medium text-on-surface-variant leading-snug whitespace-normal break-words">
              {ka.schedule.kpiVisits}
            </span>
            <CalendarDays className="hidden md:block w-4 h-4 text-on-surface-variant/45 shrink-0 mt-0.5" />
          </div>
          <div className="text-xl lg:text-2xl font-bold text-on-surface tabular-nums mt-1.5 leading-tight">
            {summary.visits}
          </div>
          {summary.tbdCount > 0 && (
            <div className="text-[11px] font-semibold text-tight mt-1 leading-snug whitespace-normal break-words">
              +{summary.tbdCount} დასაზუსტებელია
            </div>
          )}
        </div>

        <div className="rounded-2xl bg-surface-card border border-outline p-3.5 min-w-0 overflow-hidden">
          <div className="flex items-start justify-between gap-1.5 min-w-0">
            <span className="text-xs font-medium text-on-surface-variant leading-snug whitespace-normal break-words">
              {ka.schedule.kpiRevenue}
            </span>
            <Banknote className="hidden md:block w-4 h-4 text-on-surface-variant/45 shrink-0 mt-0.5" />
          </div>
          <div
            className={`${
              summary.visits > 0 && summary.revenue === 0 && summary.tbdPriceCount > 0
                ? 'text-[clamp(14px,1.35vw,17px)] leading-[1.25] whitespace-normal break-words'
                : 'text-xl lg:text-2xl leading-tight whitespace-nowrap'
            } font-bold text-primary-deep tabular-nums mt-1.5`}
          >
            {summary.visits > 0 && summary.revenue === 0 && summary.tbdPriceCount > 0
              ? 'დასაზუსტებელია'
              : `${summary.revenue} ${ka.units.gel}`}
          </div>
          {summary.revenue > 0 && summary.tbdPriceCount > 0 && (
            <div className="text-[11px] font-semibold text-tight mt-1 leading-snug whitespace-normal break-words">
              +{summary.tbdPriceCount} დასაზუსტებელია
            </div>
          )}
        </div>

        <div className="rounded-2xl bg-surface-card border border-outline p-3.5 min-w-0 overflow-hidden">
          <div className="flex items-start justify-between gap-1.5 min-w-0">
            <span className="text-xs font-medium text-on-surface-variant leading-snug whitespace-normal break-words">
              {ka.schedule.kpiTravel}
            </span>
            <Fuel className="hidden md:block w-4 h-4 text-on-surface-variant/45 shrink-0 mt-0.5" />
          </div>
          <div className="text-xl lg:text-2xl font-bold text-on-surface tabular-nums mt-1.5 leading-tight whitespace-nowrap">
            {summary.travelCost.toFixed(1)} {ka.units.gel}
          </div>
        </div>

        <div className="rounded-2xl bg-surface-card border border-outline p-3.5 min-w-0 overflow-hidden">
          <div className="flex items-start justify-between gap-1.5 min-w-0">
            <span className="text-xs font-medium text-on-surface-variant leading-snug whitespace-normal break-words">
              {ka.schedule.kpiParking}
            </span>
            <ParkingCircle className="hidden md:block w-4 h-4 text-on-surface-variant/45 shrink-0 mt-0.5" />
          </div>
          <div className="text-xl lg:text-2xl font-bold text-on-surface tabular-nums mt-1.5 leading-tight whitespace-nowrap">
            {summary.parkingCost} {ka.units.gel}
          </div>
        </div>
      </section>

      {/* Container-Query Responsive Split: 2 columns ONLY when center workspace >= 860px; stacked below otherwise */}
      <div
        className={
          isSelectedDayOff && enriched.length === 0 && tbdTimeItems.length === 0
            ? 'mt-4 md:mt-5'
            : 'eko-schedule-split md:mt-5'
        }
      >
        {/* Visits Column (hidden on empty Rest Days to avoid duplicate Rest Day card) */}
        {!(isSelectedDayOff && enriched.length === 0 && tbdTimeItems.length === 0) && (
          <div className="min-w-0">
            {enriched.length === 0 && tbdTimeItems.length === 0 ? (
              <div className="rounded-2xl bg-surface-card border border-outline p-8 md:p-12 text-center space-y-3">
                <div className="w-12 h-12 mx-auto rounded-2xl bg-primary-container text-primary-deep flex items-center justify-center">
                  <Clock className="w-6 h-6" />
                </div>
                <h2 className="text-base font-bold text-on-surface">{ka.schedule.emptyTitle}</h2>
                <p className="text-sm text-on-surface-variant max-w-sm mx-auto">
                  {ka.schedule.emptySubtitle}
                </p>
                <button
                  type="button"
                  onClick={onOpenNewBooking}
                  className="mt-2 h-10 px-5 rounded-xl bg-[#9E5242] hover:bg-[#8A4436] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <Plus className="w-4 h-4" />
                  <span>{ka.schedule.addFirstVisit}</span>
                </button>
              </div>
            ) : (
            <div className="space-y-3">
              {enriched.map(
                (
                  {
                    apt,
                    waypoint,
                    leg,
                    legCost,
                    parking,
                    gapMinutes,
                    gapStartMinutes,
                    gapEndMinutes,
                    gapSuggestedStart,
                    isTight,
                  },
                  idx
                ) => {
                  const startLabel = minutesToTime(apt.startMinutes);
                  const durationUnknown = isDurationUnknown(apt);
                  const serviceUnknown = isServiceUnknown(apt);
                  const priceUnknown = isPriceUnknown(apt);
                  const endLabel = durationUnknown
                    ? ''
                    : minutesToTime(apt.startMinutes + apt.totalDurationMinutes);
                  const timeDisplay = endLabel ? `${startLabel} – ${endLabel}` : startLabel;
                  const districtText =
                    apt.city === 'თბილისი' && apt.district
                      ? `${apt.city} • ${apt.district}`
                      : apt.street && !apt.district
                        ? `${apt.city || 'თბილისი'} • ${apt.street}`
                        : apt.city || 'თბილისი';
                  const streetAddress = [apt.street, apt.apartment].filter(Boolean).join(', ');
                  const fullAddress = [apt.city, apt.district, apt.street, apt.apartment]
                    .filter(Boolean)
                    .join(', ');
                  const mapsUrl = buildGoogleMapsNavUrl(apt.city, apt.district, apt.street, {
                    lat: waypoint.lat,
                    lng: waypoint.lng,
                    isExact: waypoint.precision === 'exact_coords' && !apt.street?.trim(),
                  });
                  const hasMapLocation = Boolean(
                    apt.city?.trim() ||
                      apt.district?.trim() ||
                      apt.street?.trim() ||
                      (typeof waypoint.lat === 'number' && typeof waypoint.lng === 'number')
                  );
                  const isTransit = settings.transportMode === 'transit';
                  const isMsgOpen = messageMenuAptId === apt.id;
                  const matchedClient =
                    (apt.clientId ? clientLookup.byId.get(apt.clientId) : undefined) ||
                    clientLookup.byPhone.get(normalizePhoneKey(apt.clientPhone));

                  return (
                    <React.Fragment key={apt.id}>
                      {/* Slim Tinted Travel Strip between consecutive visits */}
                      {idx > 0 && (
                        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-[#F4EFEA]/90 dark:bg-[#221C19] border border-outline/80 text-xs">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-on-surface-variant min-w-0">
                            {isTransit ? (
                              <Bus className="w-3.5 h-3.5 text-primary-deep shrink-0" />
                            ) : (
                              <Car className="w-3.5 h-3.5 text-primary-deep shrink-0" />
                            )}
                            <span className="tabular-nums font-semibold text-on-surface">
                              {leg.distanceKm} {ka.units.km} · {leg.durationMinutes} {ka.units.min}{' '}
                              გზა · {legCost.toFixed(1)} {ka.units.gel}
                            </span>
                            {gapMinutes >= 35 && (
                              <span className="hidden md:inline text-on-surface-variant tabular-nums">
                                · თავისუფალი ფანჯარა {minutesToTime(gapStartMinutes)} –{' '}
                                {minutesToTime(gapEndMinutes)}
                              </span>
                            )}
                          </div>

                          {gapMinutes >= 35 ? (
                            <button
                              type="button"
                              onClick={() => onOpenGapBooking(selectedDate, gapSuggestedStart)}
                              className="h-7 px-2.5 rounded-lg bg-fits-container text-on-fits-container border border-fits/25 font-semibold text-[11px] inline-flex items-center gap-1 hover:opacity-90 transition-opacity cursor-pointer shrink-0"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>{ka.schedule.squeezeInGap}</span>
                            </button>
                          ) : isTight ? (
                            <span className="px-2.5 py-0.5 rounded-lg bg-[#F9EDE9] dark:bg-[#2B1F1B] text-[#9E5242] dark:text-[#F2B5A7] font-semibold text-[11px] shrink-0">
                              მჭიდროა
                            </span>
                          ) : null}
                        </div>
                      )}

                      {/* Visit Card: Clean Horizontal Stitch Layout on md+, Original Card on Mobile */}
                      <article
                        className={`rounded-2xl bg-surface-card border p-4 md:px-4 lg:px-5 md:py-4 space-y-3 transition-colors min-w-0 overflow-hidden ${
                          apt.status === 'completed'
                            ? 'border-fits/40 opacity-90'
                            : 'border-outline hover:border-primary/40'
                        }`}
                      >
                        {/* DESKTOP Top Row (md+ ONLY): terracotta time + district left | P: X ₾, bold price, Edit/Complete/Delete right */}
                        <div className="hidden md:flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="text-[14px] font-bold text-[#9E5242] dark:text-[#F2B5A7] tabular-nums shrink-0">
                              {timeDisplay}
                            </span>
                            <span className="text-on-surface-variant/40">•</span>
                            <span className="text-xs font-semibold text-on-surface-variant truncate">
                              {districtText}
                            </span>
                            {apt.status === 'completed' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-fits-container text-on-fits-container text-[11px] font-semibold">
                                <CheckCircle2 className="w-3 h-3" />
                                {ka.schedule.completedBadge}
                              </span>
                            )}
                            {apt.calendarEventId && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-on-surface-variant">
                                <CalendarCheck2 className="w-3.5 h-3.5 text-fits" />
                                {ka.schedule.calendarSynced}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {!durationUnknown && (
                              <span
                                className={`px-2 py-0.5 rounded-lg text-[11px] font-semibold tabular-nums ${
                                  parking > 0
                                    ? 'bg-tight-container text-on-tight-container'
                                    : 'bg-surface-variant text-on-surface-variant'
                                }`}
                              >
                                P: {parking} {ka.units.gel}
                              </span>
                            )}
                            {priceUnknown ? (
                              <span className="px-2 py-0.5 rounded-lg bg-tight-container/75 text-on-tight-container text-[11px] font-bold mx-1">
                                {TBD_BADGE_LABELS.price}
                              </span>
                            ) : (
                              <span className="text-[16px] font-bold text-on-surface tabular-nums mx-1.5">
                                {apt.price} {ka.units.gel}
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => onEditAppointment(apt)}
                              aria-label={`${ka.schedule.edit}: ${apt.clientName}`}
                              title={ka.schedule.edit}
                              className="w-8 h-8 rounded-lg flex items-center justify-center text-on-surface-variant hover:bg-surface-variant hover:text-on-surface transition-colors cursor-pointer"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            {apt.status === 'scheduled' && (
                              <button
                                type="button"
                                onClick={() => onCompleteAppointment(apt)}
                                aria-label={`${ka.schedule.complete}: ${apt.clientName}`}
                                title={ka.schedule.complete}
                                className="w-8 h-8 rounded-lg flex items-center justify-center text-fits hover:bg-fits-container transition-colors cursor-pointer"
                              >
                                <Check className="w-4 h-4 stroke-[2.5]" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onDeleteAppointment(apt)}
                              aria-label={`${ka.schedule.delete}: ${apt.clientName}`}
                              title={ka.schedule.delete}
                              className="w-8 h-8 rounded-lg flex items-center justify-center text-conflict hover:bg-conflict-container transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        {/* MOBILE Top Row (< md ONLY) */}
                        <div className="flex md:hidden flex-wrap items-center justify-between gap-2 min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                            <span className="px-2.5 py-1 rounded-full bg-primary-container text-on-primary-container text-xs font-bold tabular-nums whitespace-nowrap">
                              {timeDisplay}
                            </span>
                            {!durationUnknown && (
                              <span className="text-xs font-semibold text-on-surface-variant tabular-nums whitespace-nowrap">
                                {formatDurationKa(apt.totalDurationMinutes)}
                              </span>
                            )}
                            {priceUnknown ? (
                              <span className="px-2.5 py-1 rounded-full bg-tight-container/80 text-on-tight-container text-xs font-medium whitespace-nowrap">
                                💰 ფასი დასაზუსტ.
                              </span>
                            ) : (
                              <span className="px-2.5 py-1 rounded-full bg-primary-container/55 text-primary-deep text-xs font-bold tabular-nums whitespace-nowrap">
                                {apt.price} {ka.units.gel}
                              </span>
                            )}
                            {apt.status === 'completed' && (
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-fits whitespace-nowrap">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                {ka.schedule.completedBadge}
                              </span>
                            )}
                            {apt.calendarEventId && (
                              <span className="inline-flex items-center gap-1 text-xs font-medium text-on-surface-variant whitespace-nowrap">
                                <CalendarCheck2 className="w-3.5 h-3.5 text-fits" />
                                {ka.schedule.calendarSynced}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            {apt.status === 'scheduled' && (
                              <button
                                type="button"
                                onClick={() => onCompleteAppointment(apt)}
                                aria-label={`${ka.schedule.complete}: ${apt.clientName}`}
                                title={ka.schedule.complete}
                                className="w-8 h-8 rounded-lg flex items-center justify-center text-fits hover:bg-fits-container transition-colors"
                              >
                                <CheckCircle2 className="w-4 h-4" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onEditAppointment(apt)}
                              aria-label={`${ka.schedule.edit}: ${apt.clientName}`}
                              title={ka.schedule.edit}
                              className="w-8 h-8 rounded-lg flex items-center justify-center text-on-surface-variant hover:bg-surface-variant hover:text-on-surface transition-colors"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteAppointment(apt)}
                              aria-label={`${ka.schedule.delete}: ${apt.clientName}`}
                              title={ka.schedule.delete}
                              className="w-8 h-8 rounded-lg flex items-center justify-center text-conflict hover:bg-conflict-container transition-colors"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        {/* Client Name + Address + Entrance Note */}
                        <div className="space-y-1.5 min-w-0">
                          <div className="flex items-center gap-2.5">
                            <ClientAvatar client={matchedClient} name={apt.clientName} size="sm" />
                            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 min-w-0">
                              <h3 className="text-[15px] md:text-[16px] font-bold text-on-surface leading-snug">
                                {apt.clientName}
                              </h3>
                              <span className="md:hidden text-xs font-medium text-on-surface-variant">
                                {districtText}
                              </span>
                            </div>
                          </div>

                          {/* Desktop 1-line address + intercom note (NO embedded map on md+) */}
                          <div className="hidden md:flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-on-surface-variant">
                            <span className="inline-flex items-center gap-1.5 min-w-0">
                              <MapPin className="w-3.5 h-3.5 text-[#9E5242] dark:text-[#F2B5A7] shrink-0" />
                              <span className="truncate">{streetAddress || fullAddress}</span>
                            </span>
                            {apt.accessNotes && (
                              <span className="inline-flex items-center gap-1.5 min-w-0 text-xs bg-surface-variant/75 px-2.5 py-0.5 rounded-lg">
                                <KeyRound className="w-3 h-3 text-primary-deep shrink-0" />
                                <span className="truncate">{apt.accessNotes}</span>
                              </span>
                            )}
                          </div>

                          {/* Mobile Address + Intercom + Mini-Map (< md ONLY) */}
                          <div className="md:hidden space-y-1.5">
                            <div className="flex items-start gap-1.5 text-sm text-on-surface-variant">
                              <MapPin className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                              <span className="min-w-0 break-words">{fullAddress}</span>
                            </div>

                            {apt.accessNotes && (
                              <div className="flex items-start gap-1.5 text-xs text-on-surface-variant bg-surface-variant/60 px-2.5 py-1.5 rounded-xl">
                                <KeyRound className="w-3.5 h-3.5 text-primary-deep shrink-0 mt-0.5" />
                                <span className="min-w-0 break-words">{apt.accessNotes}</span>
                              </div>
                            )}

                            {hasMapLocation && (
                              <a
                                href={mapsUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                aria-label={`${ka.schedule.openMapPreview}: ${[apt.city, apt.district, apt.street].filter(Boolean).join(', ')}`}
                                className="relative flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-2xl overflow-hidden border border-outline/80 bg-gradient-to-br from-[#F8F1EC] via-[#F3E9E2] to-[#EFE2DA] dark:from-[#261E1A] dark:via-[#211A17] dark:to-[#1C1614] active:scale-[0.99] transition-transform"
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <span className="w-8 h-8 rounded-xl bg-surface-card/90 border border-outline/70 flex items-center justify-center shrink-0 shadow-xs">
                                    <MapPin className="w-4 h-4 text-primary-deep" />
                                  </span>
                                  <div className="min-w-0">
                                    <div className="text-xs font-semibold text-on-surface truncate">
                                      {[apt.district || apt.city, apt.street]
                                        .filter(Boolean)
                                        .join(' · ') || fullAddress}
                                    </div>
                                    <div className="text-[11px] text-on-surface-variant tabular-nums truncate">
                                      {leg.distanceKm} {ka.units.km} · {leg.durationMinutes}{' '}
                                      {ka.units.min}
                                    </div>
                                  </div>
                                </div>
                                <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-surface-card/95 text-on-surface border border-outline/80 shadow-xs text-[11px] font-semibold shrink-0">
                                  <Navigation className="w-3 h-3 text-primary-deep shrink-0" />
                                  <span>{ka.schedule.openMapPreview}</span>
                                </span>
                              </a>
                            )}
                          </div>
                        </div>

                        {/* DESKTOP Bottom Row (md+ ONLY): soft service chips left | ზარი, WhatsApp, რუკა pills right */}
                        <div className="hidden md:flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-outline/60">
                          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                            {serviceUnknown ? (
                              <span className="px-2.5 py-1 rounded-lg bg-tight-container/70 text-on-tight-container text-xs font-semibold">
                                {TBD_BADGE_LABELS.service}
                              </span>
                            ) : (
                              apt.serviceNames.map((srv, sIdx) => (
                                <span
                                  key={`${apt.id}-dsrv-${sIdx}`}
                                  className="px-2.5 py-1 rounded-lg bg-surface-variant text-on-surface text-xs font-medium"
                                >
                                  {srv}
                                </span>
                              ))
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {apt.clientPhone && (
                              <a
                                href={buildTelUrl(apt.clientPhone)}
                                aria-label={`ზარი: ${apt.clientName}`}
                                className="h-8 px-2.5 lg:px-3 rounded-xl bg-surface-variant hover:bg-outline/60 text-on-surface text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                              >
                                <Phone className="w-3.5 h-3.5 text-[#9E5242] dark:text-[#F2B5A7]" />
                                <span>ზარი</span>
                              </a>
                            )}
                            {apt.clientPhone && (
                              <button
                                type="button"
                                onClick={() => setMessageMenuAptId(isMsgOpen ? null : apt.id)}
                                aria-label={`${ka.schedule.whatsapp}: ${apt.clientName}`}
                                className="h-8 px-2.5 lg:px-3 rounded-xl bg-fits-container text-on-fits-container hover:opacity-90 text-xs font-semibold inline-flex items-center gap-1.5 transition-opacity cursor-pointer whitespace-nowrap"
                              >
                                <MessageCircle className="w-3.5 h-3.5" />
                                <span>{ka.schedule.whatsapp}</span>
                              </button>
                            )}
                            <a
                              href={mapsUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={`${ka.schedule.navigate}: ${apt.clientName}`}
                              className="h-8 px-2.5 lg:px-3 rounded-xl bg-[#F9EDE9] dark:bg-[#2B1F1B] text-[#9E5242] dark:text-[#F2B5A7] hover:opacity-90 text-xs font-semibold inline-flex items-center gap-1.5 transition-opacity whitespace-nowrap"
                            >
                              <Navigation className="w-3.5 h-3.5" />
                              <span>{ka.schedule.navigate}</span>
                            </a>
                          </div>
                        </div>

                        {/* MOBILE Services + Parking + Communication Bar (< md ONLY) */}
                        <div className="md:hidden space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-on-surface-variant font-medium">
                              {serviceUnknown ? (
                                <span className="px-2 py-0.5 rounded-lg bg-tight-container/75 text-on-tight-container text-[11.5px] font-semibold">
                                  {TBD_BADGE_LABELS.service}
                                </span>
                              ) : (
                                apt.serviceNames.map((srv, sIdx) => (
                                  <React.Fragment key={`${apt.id}-srv-${sIdx}`}>
                                    {sIdx > 0 && <span aria-hidden="true">·</span>}
                                    <span className="text-on-surface">{srv}</span>
                                  </React.Fragment>
                                ))
                              )}
                            </div>
                            {!durationUnknown && (
                              <span
                                className={`text-xs font-semibold inline-flex items-center gap-1 tabular-nums ${
                                  parking > 0 ? 'text-tight' : 'text-fits'
                                }`}
                              >
                                <ParkingCircle className="w-3.5 h-3.5" />
                                {parking > 0
                                  ? `${ka.schedule.paidParkingBadge}: ${parking} ${ka.units.gel}`
                                  : ka.schedule.noParkingBadge}
                              </span>
                            )}
                          </div>

                          <div className="pt-2 border-t border-outline/70 flex flex-wrap items-center gap-2">
                            {Boolean(apt.clientPhone.trim()) && (
                              <>
                                <a
                                  href={buildTelUrl(apt.clientPhone)}
                                  className="flex-1 min-w-[110px] h-9 px-3 rounded-xl bg-surface-variant text-on-surface text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-outline/50 transition-colors"
                                >
                                  <Phone className="w-3.5 h-3.5 text-primary-deep" />
                                  <span>{ka.schedule.call}</span>
                                </a>

                                <button
                                  type="button"
                                  onClick={() => setMessageMenuAptId(isMsgOpen ? null : apt.id)}
                                  className="flex-1 min-w-[110px] h-9 px-3 rounded-xl bg-fits-container text-on-fits-container text-xs font-semibold flex items-center justify-center gap-1.5 hover:opacity-90 transition-opacity"
                                >
                                  <MessageCircle className="w-3.5 h-3.5" />
                                  <span>{ka.schedule.whatsapp}</span>
                                </button>
                              </>
                            )}

                            {!hasMapLocation && (
                              <a
                                href={mapsUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="flex-1 min-w-[92px] h-9 px-3 rounded-xl bg-primary-container text-on-primary-container text-xs font-semibold flex items-center justify-center gap-1.5 hover:opacity-90 transition-opacity"
                              >
                                <Navigation className="w-3.5 h-3.5" />
                                <span>{ka.schedule.navigate}</span>
                              </a>
                            )}
                          </div>
                        </div>

                        {/* Pre-filled Georgian WhatsApp / SMS Quick Templates */}
                        {isMsgOpen && Boolean(apt.clientPhone.trim()) && (
                          <div className="rounded-xl bg-surface-variant/80 border border-outline p-3 space-y-2">
                            <div className="text-[11px] font-bold text-on-surface-variant">
                              {ka.schedule.quickMessageTitle}
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                              {[
                                {
                                  label: ka.schedule.msgReminder,
                                  text: ka.schedule.buildReminderText(apt.clientName, startLabel),
                                },
                                {
                                  label: ka.schedule.msgOnWay,
                                  text: ka.schedule.buildOnWayText(
                                    apt.clientName,
                                    leg.durationMinutes
                                  ),
                                },
                                {
                                  label: ka.schedule.msgDelay,
                                  text: ka.schedule.buildDelayText(apt.clientName),
                                },
                              ].map((tpl) => (
                                <div
                                  key={tpl.label}
                                  className="rounded-xl bg-surface-card border border-outline p-2 flex items-center justify-between gap-2"
                                >
                                  <span className="text-xs font-semibold text-on-surface truncate">
                                    {tpl.label}
                                  </span>
                                  <div className="flex items-center gap-1 shrink-0">
                                    <a
                                      href={buildWhatsAppUrl(apt.clientPhone, tpl.text)}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="px-2 py-1 rounded-lg bg-fits-container text-on-fits-container text-[11px] font-semibold"
                                    >
                                      WA
                                    </a>
                                    <a
                                      href={buildSmsUrl(apt.clientPhone, tpl.text)}
                                      className="px-2 py-1 rounded-lg bg-surface-variant text-on-surface text-[11px] font-semibold inline-flex items-center gap-0.5"
                                    >
                                      <Send className="w-2.5 h-2.5" />
                                      SMS
                                    </a>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </article>
                    </React.Fragment>
                  );
                }
              )}
              {/* Flexible / TBD-Time Visits Section below chronological visits */}
              {tbdTimeItems.length > 0 && (
                <div className="space-y-3 pt-2">
                  <div className="flex items-center gap-2 px-1">
                    <Clock className="w-3.5 h-3.5 text-tight shrink-0" />
                    <h2 className="text-xs font-bold uppercase tracking-wide text-on-surface-variant">
                      {TBD_BADGE_LABELS.sectionHeader} ({tbdTimeItems.length})
                    </h2>
                    <div className="flex-1 h-px bg-outline/70" />
                  </div>

                  {tbdTimeItems.map((apt) => {
                    const serviceUnknown = isServiceUnknown(apt);
                    const priceUnknown = isPriceUnknown(apt);
                    const districtText =
                      apt.city === 'თბილისი' && apt.district
                        ? `${apt.city} • ${apt.district}`
                        : apt.city || 'თბილისი';
                    const fullAddress = [apt.city, apt.district, apt.street, apt.apartment]
                      .filter(Boolean)
                      .join(', ');
                    const matchedClient =
                      (apt.clientId ? clientLookup.byId.get(apt.clientId) : undefined) ||
                      clientLookup.byPhone.get(normalizePhoneKey(apt.clientPhone));

                    return (
                      <article
                        key={apt.id}
                        className={`rounded-2xl bg-surface-card border border-dashed p-4 md:px-4 lg:px-5 md:py-4 space-y-3 transition-colors min-w-0 overflow-hidden ${
                          apt.status === 'completed'
                            ? 'border-fits/45 opacity-90'
                            : 'border-tight/45 hover:border-primary/50'
                        }`}
                      >
                        {/* Top Badges Row — clean single-line wrapping pills, never overlaps */}
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                          <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-tight-container text-on-tight-container text-xs font-medium whitespace-nowrap">
                            ⏰ დრო დასაზუსტ.
                          </span>
                          {priceUnknown ? (
                            <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-tight-container/75 text-on-tight-container text-xs font-medium whitespace-nowrap">
                              💰 ფასი დასაზუსტ.
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-primary-container/55 text-primary-deep text-xs font-bold tabular-nums whitespace-nowrap">
                              {apt.price} {ka.units.gel}
                            </span>
                          )}
                          <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-surface-variant text-on-surface-variant text-xs font-medium whitespace-nowrap">
                            {districtText}
                          </span>
                          {apt.status === 'completed' && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-fits-container text-on-fits-container text-xs font-medium whitespace-nowrap">
                              <CheckCircle2 className="w-3 h-3 shrink-0" />
                              {ka.schedule.completedBadge}
                            </span>
                          )}
                        </div>

                        {/* Client Name + Address */}
                        <div className="flex items-center gap-2.5 min-w-0">
                          <ClientAvatar client={matchedClient} name={apt.clientName} size="sm" />
                          <div className="min-w-0 flex-1">
                            <h3 className="text-[15px] md:text-[16px] font-bold text-on-surface leading-snug break-words">
                              {apt.clientName}
                            </h3>
                            {fullAddress && (
                              <div className="flex items-start gap-1 text-xs text-on-surface-variant mt-0.5 min-w-0">
                                <MapPin className="w-3.5 h-3.5 text-[#9E5242] dark:text-[#F2B5A7] shrink-0 mt-0.5" />
                                <span className="break-words min-w-0">{fullAddress}</span>
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Services & Notes Row — wraps cleanly with vertical spacing */}
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                          {serviceUnknown ? (
                            <span className="px-2.5 py-1 rounded-lg bg-surface-variant text-on-surface-variant text-xs font-semibold leading-snug whitespace-normal break-words">
                              {TBD_BADGE_LABELS.service}
                            </span>
                          ) : (
                            apt.serviceNames.map((srv, sIdx) => (
                              <span
                                key={`${apt.id}-tsrv-${sIdx}`}
                                className="px-2.5 py-1 rounded-lg bg-surface-variant text-on-surface text-xs font-medium leading-snug break-words"
                              >
                                {srv}
                              </span>
                            ))
                          )}
                          {apt.notes && (
                            <span className="text-xs text-on-surface-variant italic break-words min-w-0">
                              {apt.notes}
                            </span>
                          )}
                        </div>

                        {/* Dedicated Action Row — never crowds or overlaps badges */}
                        <div className="flex flex-wrap items-center justify-end gap-1.5 pt-2.5 border-t border-outline/60 min-w-0">
                          {fullAddress && (
                            <a
                              href={buildGoogleMapsNavUrl(apt.city, apt.district, apt.street)}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={`${ka.schedule.navigate}: ${apt.clientName}`}
                              className="h-8 px-2.5 rounded-lg bg-surface-variant hover:bg-outline/60 text-on-surface text-xs font-semibold inline-flex items-center gap-1 transition-colors shrink-0"
                            >
                              <Navigation className="w-3.5 h-3.5 text-[#9E5242] dark:text-[#F2B5A7]" />
                              <span>{ka.schedule.navigate}</span>
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => onEditAppointment(apt)}
                            aria-label={`${ka.schedule.edit}: ${apt.clientName}`}
                            title={ka.schedule.edit}
                            className="h-8 px-2.5 rounded-lg bg-[#F9EDE9] dark:bg-[#2B1F1B] text-[#9E5242] dark:text-[#F2B5A7] hover:opacity-90 text-xs font-bold inline-flex items-center gap-1 transition-opacity cursor-pointer shrink-0"
                          >
                            <Pencil className="w-3.5 h-3.5 shrink-0" />
                            <span>დაზუსტება</span>
                          </button>
                          {apt.status === 'scheduled' && (
                            <button
                              type="button"
                              onClick={() => onCompleteAppointment(apt)}
                              aria-label={`${ka.schedule.complete}: ${apt.clientName}`}
                              title={ka.schedule.complete}
                              className="w-8 h-8 rounded-lg flex items-center justify-center text-fits hover:bg-fits-container transition-colors cursor-pointer shrink-0"
                            >
                              <Check className="w-4 h-4 stroke-[2.5]" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onDeleteAppointment(apt)}
                            aria-label={`${ka.schedule.delete}: ${apt.clientName}`}
                            title={ka.schedule.delete}
                            className="w-8 h-8 rounded-lg flex items-center justify-center text-conflict hover:bg-conflict-container transition-colors cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
              </div>
            )}
          </div>
        )}

        {/* Summary Cards: Sticky Right Column when center workspace >= 860px; Stacked cleanly below otherwise */}
        <aside
          aria-label="მარშრუტის შეჯამება"
          className={
            isSelectedDayOff && summary.visits === 0 ? 'w-full min-w-0' : 'eko-schedule-aside'
          }
        >
          {/* Card 1: მარშრუტის შეჯამება */}
          <section className="rounded-2xl bg-surface-card border border-outline p-4 sm:p-5 space-y-4 min-w-0 overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-1.5 min-w-0">
              <div className="flex items-center gap-2 text-sm font-bold text-on-surface min-w-0">
                <Route className="w-4 h-4 text-[#9E5242] dark:text-[#F2B5A7] shrink-0" />
                <span className="leading-snug">მარშრუტის შეჯამება</span>
              </div>
              {summary.tbdCount > 0 && (
                <span className="px-2 py-0.5 rounded-md bg-tight-container text-on-tight-container text-[11px] font-bold leading-snug whitespace-normal break-words max-w-full">
                  +{summary.tbdCount} დასაზუსტებელია
                </span>
              )}
            </div>

            {/* Compact active route chain */}
            {summary.routeChainLabels.length > 0 && (
              <div className="rounded-xl bg-surface-variant/65 border border-outline/60 px-3 py-2 text-[11.5px] font-medium text-on-surface-variant leading-relaxed break-words">
                <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                  {summary.routeChainLabels.map((stop, idx) => (
                    <React.Fragment key={`${stop}-${idx}`}>
                      <span
                        className={
                          stop.startsWith('🏠')
                            ? 'font-bold text-primary-deep'
                            : 'font-semibold text-on-surface'
                        }
                      >
                        {stop}
                      </span>
                      {idx < summary.routeChainLabels.length - 1 && (
                        <span className="text-on-surface-variant/60" aria-hidden="true">
                          →
                        </span>
                      )}
                    </React.Fragment>
                  ))}
                </span>
              </div>
            )}

            {summary.hasApproximateAddress && (
              <div className="flex items-start gap-2 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-300/70 dark:border-amber-700/60 px-3 py-2 text-[11.5px] font-semibold text-amber-800 dark:text-amber-200 leading-snug">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>მისამართი დასაზუსტებელია — ზუსტი მანძილისთვის მიუთითეთ ქუჩა ან უბანი</span>
              </div>
            )}

            <div className="space-y-2.5 text-sm min-w-0">
              <div className="flex flex-wrap items-baseline justify-between gap-2 min-w-0">
                <span className="text-on-surface-variant">სულ მანძილი</span>
                <span className="font-semibold text-on-surface tabular-nums whitespace-nowrap">
                  {summary.totalDistanceKm} {ka.units.km}
                </span>
              </div>
              <div className="flex flex-wrap items-baseline justify-between gap-2 min-w-0">
                <span className="text-on-surface-variant">გზის დრო</span>
                <span className="font-semibold text-on-surface tabular-nums whitespace-nowrap">
                  {summary.totalTravelMinutes} {ka.units.min}
                </span>
              </div>
              <div className="flex flex-wrap items-baseline justify-between gap-2 min-w-0">
                <span className="text-on-surface-variant">გზის ხარჯი</span>
                <span className="font-semibold text-on-surface tabular-nums whitespace-nowrap">
                  {summary.travelCost} {ka.units.gel}
                </span>
              </div>
              {summary.hasHomeBase && summary.returnLeg && summary.returnLeg.distanceKm > 0 && (
                <div className="flex flex-wrap items-baseline justify-between gap-2 min-w-0 text-[11.5px] text-on-surface-variant/85 pt-0.5">
                  <span>მათ შორის უკან გზა (🏠 სახლი)</span>
                  <span className="tabular-nums whitespace-nowrap font-medium">
                    {summary.returnLeg.distanceKm} {ka.units.km} · {summary.returnLeg.durationMinutes}{' '}
                    {ka.units.min}
                  </span>
                </div>
              )}
            </div>

            {!summary.hasHomeBase && (
              <div className="rounded-xl bg-surface-variant/60 border border-dashed border-outline px-3 py-2 text-[11.5px] text-on-surface-variant leading-snug">
                {onOpenSettings ? (
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="text-left hover:text-primary-deep transition-colors cursor-pointer"
                  >
                    🏠 ზუსტი მანძილისთვის მიუთითე საწყისი მისამართი პარამეტრებში →
                  </button>
                ) : (
                  <span>🏠 ზუსტი მანძილისთვის მიუთითე საწყისი მისამართი პარამეტრებში</span>
                )}
              </div>
            )}

            <div className="pt-3.5 border-t border-outline flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 min-w-0">
              <span className="text-sm font-semibold text-on-surface">სუფთა მოგება</span>
              {summary.visits > 0 && summary.revenue === 0 && summary.tbdPriceCount > 0 ? (
                <span className="text-[14.5px] font-bold text-fits leading-snug whitespace-normal break-words">
                  დასაზუსტებელია
                </span>
              ) : (
                <span className="text-xl font-bold text-fits tabular-nums whitespace-nowrap">
                  {summary.netProfit} {ka.units.gel}
                </span>
              )}
            </div>
          </section>

          {/* Card 2: თავისუფალი ფანჯარა (hidden on empty Rest Days) */}
          {!(isSelectedDayOff && summary.visits === 0) && (
            <section className="rounded-2xl bg-surface-card border border-outline p-4 sm:p-5 space-y-3.5 min-w-0 overflow-hidden flex flex-col justify-between">
              <div className="space-y-3 min-w-0">
                <div className="flex items-center gap-2 text-sm font-bold text-on-surface min-w-0">
                  <Sparkles className="w-4 h-4 text-fits shrink-0" />
                  <span className="leading-snug">თავისუფალი ფანჯარა</span>
                </div>

                {summary.bestGap ? (
                  <p className="text-[13px] text-on-surface-variant leading-relaxed break-words">
                    <strong className="text-on-surface">
                      {summary.bestGap.fromDistrict} — {summary.bestGap.toDistrict}
                    </strong>{' '}
                    მონაკვეთზე გაქვთ{' '}
                    <strong className="text-fits tabular-nums">
                      {summary.bestGap.gapMinutes} წთ
                    </strong>{' '}
                    თავისუფალი დრო ({summary.bestGap.startLabel} – {summary.bestGap.endLabel}).
                  </p>
                ) : (
                  <p className="text-[13px] text-on-surface-variant leading-relaxed break-words">
                    {summary.visits === 0
                      ? 'ამ დღეს განრიგი სრულად თავისუფალია — შეგიძლიათ დაამატოთ პირველი ვიზიტი.'
                      : 'დღის განრიგი მჭიდროდ არის დაგეგმილი — ახალი ვიზიტი შეგიძლიათ დაამატოთ დღის დასაწყისში ან ბოლოს.'}
                  </p>
                )}
              </div>

              {summary.bestGap ? (
                <button
                  type="button"
                  onClick={() =>
                    onOpenGapBooking(selectedDate, summary.bestGap!.suggestedStartMinutes)
                  }
                  className="w-full h-10 px-3 rounded-xl bg-fits-container text-on-fits-container border border-fits/25 hover:opacity-90 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-opacity cursor-pointer"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span>შუალედში ჩასმა</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onOpenNewBooking}
                  className="w-full h-10 px-3 rounded-xl bg-fits-container text-on-fits-container border border-fits/25 hover:opacity-90 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-opacity cursor-pointer"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span>{ka.nav.addBooking}</span>
                </button>
              )}
            </section>
          )}
        </aside>
      </div>
    </div>
  );
};
