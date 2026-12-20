import React, { useMemo, useState } from 'react';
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
} from 'lucide-react';
import { Appointment, Client, UserSettings } from '../types';
import { ka } from '../locales/ka';
import {
  addDaysToIso,
  calculateHourlyParking,
  calculateTravelCost,
  estimateOfflineRoute,
  formatDurationKa,
  minutesToTime,
} from '../utils/scheduling';
import {
  buildGoogleMapsMiniEmbedUrl,
  buildGoogleMapsNavUrl,
  buildSmsUrl,
  buildTelUrl,
  buildWhatsAppUrl,
} from '../services/routing';
import { getLocalIsoDate } from '../data/sampleData';
import { ClientAvatar } from './CommonUI';
import { normalizePhoneKey } from '../utils/phoneMatch';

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
}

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

  const datePills = useMemo(() => {
    const offsets = [-1, 0, 1, 2, 3, 4, 5];
    return offsets.map((offset) => {
      const iso = addDaysToIso(todayIso, offset);
      const [y, m, d] = iso.split('-').map(Number);
      const dt = new Date(y, m - 1, d);
      const dayCount = appointments.filter((a) => a.date === iso && a.status !== 'cancelled').length;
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
      };
    });
  }, [todayIso, appointments]);

  const dayAppointments = useMemo(() => {
    return appointments
      .filter((a) => a.date === selectedDate && a.status !== 'cancelled')
      .sort((a, b) => a.startMinutes - b.startMinutes);
  }, [appointments, selectedDate]);

  // Compute live leg metrics & day KPIs
  const enriched = useMemo(() => {
    return dayAppointments.map((apt, idx) => {
      const prev = idx > 0 ? dayAppointments[idx - 1] : null;
      const leg = prev
        ? estimateOfflineRoute(
            { lat: prev.lat, lng: prev.lng },
            { lat: apt.lat, lng: apt.lng },
            settings.transportMode
          )
        : {
            distanceKm: apt.travelKm || 4.0,
            durationMinutes: apt.travelMinutes || 14,
            source: apt.travelSource || 'offline',
          };

      const legCost = calculateTravelCost(leg.distanceKm, settings.transportMode, settings);
      const parking = calculateHourlyParking(
        apt.totalDurationMinutes,
        settings.parkingRatePerHour,
        settings.transportMode,
        apt.paidParking
      );

      let gapMinutes = 0;
      let gapSuggestedStart = 0;
      if (prev) {
        const prevEnd = prev.startMinutes + prev.totalDurationMinutes;
        gapMinutes = apt.startMinutes - prevEnd - leg.durationMinutes - settings.setupBufferMinutes;
        gapSuggestedStart = Math.ceil((prevEnd + leg.durationMinutes + settings.setupBufferMinutes) / 5) * 5;
      }

      return {
        apt,
        leg,
        legCost,
        parking,
        gapMinutes,
        gapSuggestedStart,
      };
    });
  }, [dayAppointments, settings]);

  const kpis = useMemo(() => {
    const visits = enriched.length;
    const revenue = enriched.reduce((sum, item) => sum + item.apt.price, 0);
    const travel = enriched.reduce((sum, item) => sum + item.legCost, 0);
    const parking = enriched.reduce((sum, item) => sum + item.parking, 0);
    return {
      visits,
      revenue: Math.round(revenue),
      travel: Math.round(travel * 10) / 10,
      parking: Math.round(parking * 10) / 10,
    };
  }, [enriched]);

  return (
    <div className="space-y-4">
      {/* Date Pills Strip */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1" role="tablist" aria-label="თარიღის არჩევა">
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
                  {pill.weekday}, {pill.dayNum}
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

      {/* 4 KPI Summary Cards */}
      <section aria-label="დღის მაჩვენებლები" className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        <div className="rounded-2xl bg-surface-card border border-outline p-3.5 shadow-[0_1px_2px_rgba(44,34,30,0.04)]">
          <div className="text-xs font-medium text-on-surface-variant">{ka.schedule.kpiVisits}</div>
          <div className="text-2xl font-bold text-on-surface tabular-nums mt-1">{kpis.visits}</div>
        </div>
        <div className="rounded-2xl bg-surface-card border border-outline p-3.5 shadow-[0_1px_2px_rgba(44,34,30,0.04)]">
          <div className="text-xs font-medium text-on-surface-variant">{ka.schedule.kpiRevenue}</div>
          <div className="text-2xl font-bold text-primary-deep tabular-nums mt-1">
            {kpis.revenue} {ka.units.gel}
          </div>
        </div>
        <div className="rounded-2xl bg-surface-card border border-outline p-3.5 shadow-[0_1px_2px_rgba(44,34,30,0.04)]">
          <div className="text-xs font-medium text-on-surface-variant">{ka.schedule.kpiTravel}</div>
          <div className="text-2xl font-bold text-on-surface tabular-nums mt-1">
            {kpis.travel.toFixed(1)} {ka.units.gel}
          </div>
        </div>
        <div className="rounded-2xl bg-surface-card border border-outline p-3.5 shadow-[0_1px_2px_rgba(44,34,30,0.04)]">
          <div className="text-xs font-medium text-on-surface-variant">{ka.schedule.kpiParking}</div>
          <div className="text-2xl font-bold text-on-surface tabular-nums mt-1">
            {kpis.parking} {ka.units.gel}
          </div>
        </div>
      </section>

      {/* Daily Timeline */}
      {enriched.length === 0 ? (
        <div className="rounded-2xl bg-surface-card border border-outline p-8 text-center space-y-3">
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
            className="mt-2 h-11 px-5 rounded-xl bg-primary-deep text-on-primary-deep text-sm font-semibold inline-flex items-center gap-2"
          >
            <Plus className="w-4 h-4" />
            <span>{ka.schedule.addFirstVisit}</span>
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {enriched.map(({ apt, leg, legCost, parking, gapMinutes, gapSuggestedStart }, idx) => {
            const startLabel = minutesToTime(apt.startMinutes);
            const endLabel = minutesToTime(apt.startMinutes + apt.totalDurationMinutes);
            const fullAddress = [apt.city, apt.district, apt.street, apt.apartment]
              .filter(Boolean)
              .join(', ');
            const mapsUrl = buildGoogleMapsNavUrl(apt.city, apt.district, apt.street);
            const miniMapEmbedUrl = buildGoogleMapsMiniEmbedUrl(apt.city, apt.district, apt.street);
            const isTransit = settings.transportMode === 'transit';
            const isMsgOpen = messageMenuAptId === apt.id;
            const matchedClient =
              (apt.clientId ? clientLookup.byId.get(apt.clientId) : undefined) ||
              clientLookup.byPhone.get(normalizePhoneKey(apt.clientPhone));

            return (
              <React.Fragment key={apt.id}>
                {/* Travel strip + squeeze-in gap button between visits */}
                {idx > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-surface-variant/80 border border-outline/70 text-xs">
                    <div className="flex items-center gap-2 text-on-surface-variant min-w-0">
                      {isTransit ? (
                        <Bus className="w-3.5 h-3.5 text-primary-deep shrink-0" />
                      ) : (
                        <Car className="w-3.5 h-3.5 text-primary-deep shrink-0" />
                      )}
                      <span className="tabular-nums font-semibold text-on-surface">
                        {leg.distanceKm} {ka.units.km} · {leg.durationMinutes} {ka.units.min} ·{' '}
                        {legCost.toFixed(2)} {ka.units.gel}
                      </span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-surface-card text-on-surface-variant border border-outline/60">
                        {leg.source === 'live'
                          ? ka.schedule.liveRouteBadge
                          : ka.schedule.offlineRouteBadge}
                      </span>
                    </div>

                    {gapMinutes >= 35 && (
                      <button
                        type="button"
                        onClick={() => onOpenGapBooking(selectedDate, gapSuggestedStart)}
                        className="h-7 px-2.5 rounded-full bg-fits-container text-on-fits-container border border-fits/25 font-semibold text-[11px] inline-flex items-center gap-1 hover:opacity-90 transition-opacity"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>
                          {ka.schedule.squeezeInGap} ({formatDurationKa(gapMinutes)})
                        </span>
                      </button>
                    )}
                  </div>
                )}

                {/* Appointment Card */}
                <article
                  className={`rounded-2xl bg-surface-card border p-4 shadow-[0_1px_3px_rgba(44,34,30,0.05)] space-y-3 transition-colors ${
                    apt.status === 'completed' ? 'border-fits/40 opacity-90' : 'border-outline'
                  }`}
                >
                  {/* Top row: time + badges + edit/delete */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span className="px-2.5 py-1 rounded-xl bg-primary-container text-on-primary-container text-sm font-bold tabular-nums">
                        {startLabel} – {endLabel}
                      </span>
                      <span className="text-xs font-semibold text-on-surface-variant tabular-nums">
                        {formatDurationKa(apt.totalDurationMinutes)}
                      </span>
                      {apt.status === 'completed' && (
                        <span className="px-2 py-0.5 rounded-full bg-fits-container text-on-fits-container text-[11px] font-semibold inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" />
                          {ka.schedule.completedBadge}
                        </span>
                      )}
                      {apt.calendarEventId && (
                        <span className="px-2 py-0.5 rounded-full bg-surface-variant text-on-surface-variant text-[11px] font-semibold inline-flex items-center gap-1">
                          <CalendarCheck2 className="w-3 h-3 text-fits" />
                          {ka.schedule.calendarSynced}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <span className="text-base font-bold text-primary-deep tabular-nums mr-1">
                        {apt.price} {ka.units.gel}
                      </span>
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

                  {/* Client name & address */}
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex items-center gap-2.5">
                      <ClientAvatar client={matchedClient} name={apt.clientName} size="sm" />
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <h3 className="text-base font-bold text-on-surface leading-snug">
                          {apt.clientName}
                        </h3>
                        <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-surface-variant text-on-surface-variant">
                          {apt.city === 'თბილისი' && apt.district
                            ? `${apt.city} • ${apt.district}`
                            : apt.city}
                        </span>
                      </div>
                    </div>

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

                    {/* Compact Clickable Google Maps Mini-Map Preview */}
                    {miniMapEmbedUrl && (
                      <div className="relative h-[112px] rounded-2xl overflow-hidden border border-outline/80 bg-surface-variant/70 group">
                        <iframe
                          title={`${ka.schedule.navigate}: ${apt.clientName}`}
                          src={miniMapEmbedUrl}
                          loading="lazy"
                          referrerPolicy="no-referrer-when-downgrade"
                          tabIndex={-1}
                          className="w-full h-full border-0 pointer-events-none select-none"
                        />
                        <a
                          href={mapsUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`${ka.schedule.openMapPreview}: ${[apt.city, apt.district, apt.street].filter(Boolean).join(', ')}`}
                          className="absolute inset-0 z-10 flex items-end justify-end p-2 bg-gradient-to-t from-black/30 via-transparent to-transparent transition-colors group-hover:from-black/40"
                        >
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-surface-card/95 text-on-surface border border-outline/80 shadow-sm text-[11px] font-semibold">
                            <Navigation className="w-3 h-3 text-primary-deep shrink-0" />
                            <span>{ka.schedule.openMapPreview}</span>
                          </span>
                        </a>
                      </div>
                    )}
                  </div>

                  {/* Services + Hourly Parking Chips */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {apt.serviceNames.map((srv, sIdx) => (
                      <span
                        key={`${apt.id}-srv-${sIdx}`}
                        className="px-2.5 py-1 rounded-lg bg-surface-variant text-on-surface text-xs font-medium"
                      >
                        {srv}
                      </span>
                    ))}
                    <span
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1 tabular-nums ${
                        parking > 0
                          ? 'bg-tight-container text-on-tight-container'
                          : 'bg-fits-container text-on-fits-container'
                      }`}
                    >
                      <ParkingCircle className="w-3.5 h-3.5" />
                      {parking > 0
                        ? `${ka.schedule.paidParkingBadge}: ${parking} ${ka.units.gel}`
                        : ka.schedule.noParkingBadge}
                    </span>
                  </div>

                  {/* 1-Tap Communication Bar */}
                  <div className="pt-2 border-t border-outline/70 flex flex-wrap items-center gap-2">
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

                    {!miniMapEmbedUrl && (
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

                  {/* Pre-filled Georgian WhatsApp / SMS Quick Templates */}
                  {isMsgOpen && (
                    <div className="rounded-xl bg-surface-variant/80 border border-outline p-3 space-y-2">
                      <div className="text-[11px] font-bold text-on-surface-variant uppercase tracking-wide">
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
                            text: ka.schedule.buildOnWayText(apt.clientName, leg.durationMinutes),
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
          })}
        </div>
      )}
    </div>
  );
};
