import React, { useMemo, useState } from 'react';
import {
  CalendarDays,
  CheckCircle2,
  Clock,
  MapPin,
  Pencil,
  Phone,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { Appointment, Client } from '../types';
import { ka } from '../locales/ka';
import { getLocalIsoDate } from '../data/sampleData';
import { minutesToTime } from '../utils/scheduling';
import {
  BookingsFilterMode,
  filterAndGroupBookings,
  formatBookingDateShortKa,
} from '../utils/bookingsFilter';
import { ClientAvatar } from './CommonUI';
import { normalizePhoneKey } from '../utils/phoneMatch';
import {
  isDurationUnknown,
  isPriceUnknown,
  isServiceUnknown,
  isTimeUnknown,
  TBD_BADGE_LABELS,
} from '../utils/flexibleBooking';

interface BookingsListViewProps {
  appointments: Appointment[];
  clients: Client[];
  onEditAppointment: (apt: Appointment) => void;
  onDeleteAppointment: (apt: Appointment) => void;
}

export const BookingsListView: React.FC<BookingsListViewProps> = ({
  appointments,
  clients,
  onEditAppointment,
  onDeleteAppointment,
}) => {
  const [filter, setFilter] = useState<BookingsFilterMode>('upcoming');
  const [searchQuery, setSearchQuery] = useState('');

  const now = new Date();
  const todayIso = getLocalIsoDate(0, now);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  const clientLookup = useMemo(() => {
    const byId = new Map<string, Client>();
    const byPhone = new Map<string, Client>();
    for (const c of clients) {
      byId.set(c.id, c);
      const key = normalizePhoneKey(c.phone);
      if (key) byPhone.set(key, c);
    }
    return { byId, byPhone };
  }, [clients]);

  const { groups, totalVisible, counts } = useMemo(
    () =>
      filterAndGroupBookings(appointments, {
        filter,
        searchQuery,
        todayIso,
        nowMinutes,
      }),
    [appointments, filter, searchQuery, todayIso, nowMinutes]
  );

  const filterOptions: Array<{ id: BookingsFilterMode; label: string; count: number }> = [
    { id: 'upcoming', label: ka.bookingsList.filterUpcoming, count: counts.upcoming },
    { id: 'all', label: ka.bookingsList.filterAll, count: counts.all },
    { id: 'completed', label: ka.bookingsList.filterCompleted, count: counts.completed },
  ];

  const emptyMessage =
    filter === 'upcoming'
      ? ka.bookingsList.emptyUpcoming
      : filter === 'completed'
        ? ka.bookingsList.emptyCompleted
        : ka.bookingsList.emptyAll;

  return (
    <div className="space-y-4 md:space-y-5 max-w-3xl mx-auto md:max-w-none">
      {/* Header + Search + Filter Controls */}
      <div className="space-y-3 md:space-y-4">
        <div className="flex flex-col md:flex-row md:flex-wrap md:items-center md:justify-between gap-3">
          <div className="flex items-baseline gap-2.5 min-w-0">
            <h1 className="text-lg sm:text-xl md:text-2xl font-bold tracking-tight text-on-surface truncate">
              {ka.bookingsList.pageTitle}
            </h1>
            <span className="text-xs md:text-sm font-semibold text-on-surface-variant tabular-nums shrink-0">
              · {ka.bookingsList.countBadge(totalVisible)}
            </span>
          </div>

          {/* Desktop toolbar: Filter segmented bar + Search side-by-side */}
          <div className="flex flex-col md:flex-row md:items-center gap-2.5 md:gap-3">
            {/* Compact filter segmented tabs */}
            <div
              className="flex items-center gap-1.5 md:p-1 md:rounded-xl md:bg-surface-variant md:border md:border-outline/70 overflow-x-auto pb-0.5 md:pb-1"
              role="tablist"
              aria-label="ჩაწერების ფილტრი"
            >
              {filterOptions.map((opt) => {
                const active = filter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setFilter(opt.id)}
                    className={`h-9 md:h-8 px-3.5 md:px-3 rounded-full md:rounded-lg text-xs font-bold inline-flex items-center gap-1.5 border md:border-0 transition-colors shrink-0 cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-primary-deep text-on-primary-deep border-primary-deep md:bg-surface-card md:text-on-surface md:shadow-xs'
                        : 'bg-surface-card md:bg-transparent text-on-surface-variant border-outline hover:bg-surface-variant/70 md:hover:text-on-surface'
                    }`}
                  >
                    <span>{opt.label}</span>
                    <span
                      className={`text-[11px] tabular-nums leading-none ${
                        active
                          ? 'text-on-primary-deep/85 md:text-primary-deep'
                          : 'text-on-surface-variant/75'
                      }`}
                    >
                      {opt.count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Search bar */}
            <div className="relative md:w-56 lg:w-72 xl:w-80">
              <Search className="w-4 h-4 text-on-surface-variant absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={ka.bookingsList.searchPlaceholder}
                aria-label={ka.bookingsList.searchPlaceholder}
                className="w-full h-11 md:h-10 pl-10 pr-9 rounded-2xl md:rounded-xl bg-surface-card border border-outline text-sm text-on-surface placeholder:text-on-surface-variant/65 focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label={ka.common.close}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-lg text-on-surface-variant hover:bg-surface-variant flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Empty State */}
      {groups.length === 0 ? (
        <div className="rounded-3xl md:rounded-2xl bg-surface-card border border-outline p-10 text-center space-y-2">
          <div className="w-12 h-12 rounded-2xl bg-surface-variant text-on-surface-variant flex items-center justify-center mx-auto">
            <CalendarDays className="w-6 h-6" />
          </div>
          <p className="text-sm font-semibold text-on-surface-variant">{emptyMessage}</p>
        </div>
      ) : (
        <>
          {/* DESKTOP (md+): Clean, Full-Width Structured Data Table grouped by Month/Year */}
          <div className="hidden md:block space-y-5">
            {groups.map((group) => (
              <section
                key={`desk-${group.monthKey}`}
                className="rounded-2xl bg-surface-card border border-outline overflow-hidden"
              >
                {/* Month / Year Group Header */}
                <div className="px-5 py-3 bg-surface-variant/55 border-b border-outline flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-on-surface tracking-tight">
                    {group.label}
                  </h2>
                  <span className="text-xs font-semibold text-on-surface-variant tabular-nums">
                    {ka.bookingsList.countBadge(group.items.length)}
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-outline/80 text-xs font-semibold text-on-surface-variant bg-surface-card">
                        <th className="py-2.5 pl-5 pr-3 whitespace-nowrap">
                          {ka.bookingsList.colDateTime}
                        </th>
                        <th className="py-2.5 px-3 whitespace-nowrap">
                          {ka.bookingsList.colClient}
                        </th>
                        <th className="py-2.5 px-3 whitespace-nowrap">
                          {ka.bookingsList.colDistrict}
                        </th>
                        <th className="py-2.5 px-3 whitespace-nowrap">
                          {ka.bookingsList.colServices}
                        </th>
                        <th className="py-2.5 px-3 text-right whitespace-nowrap">
                          {ka.bookingsList.colPrice}
                        </th>
                        <th className="py-2.5 px-3 whitespace-nowrap">
                          {ka.bookingsList.colStatus}
                        </th>
                        <th className="py-2.5 pl-3 pr-5 text-right whitespace-nowrap">
                          {ka.bookingsList.colActions}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-outline/60 text-sm">
                      {group.items.map((apt) => {
                        const phoneKey = normalizePhoneKey(apt.clientPhone);
                        const client =
                          clientLookup.byId.get(apt.clientId) ||
                          (phoneKey ? clientLookup.byPhone.get(phoneKey) : undefined);
                        const timeUnknown = isTimeUnknown(apt);
                        const durationUnknown = isDurationUnknown(apt);
                        const serviceUnknown = isServiceUnknown(apt);
                        const priceUnknown = isPriceUnknown(apt);
                        const startStr = timeUnknown ? '' : minutesToTime(apt.startMinutes);
                        const endStr =
                          timeUnknown || durationUnknown
                            ? ''
                            : minutesToTime(apt.startMinutes + apt.totalDurationMinutes);
                        const dateLabel = formatBookingDateShortKa(apt.date, todayIso);
                        const districtLabel =
                          apt.city === 'თბილისი' && apt.district
                            ? apt.district
                            : [apt.city, apt.district].filter(Boolean).join(' · ');
                        const isCompleted = apt.status === 'completed';

                        return (
                          <tr
                            key={`row-${apt.id}`}
                            onClick={() => onEditAppointment(apt)}
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                onEditAppointment(apt);
                              }
                            }}
                            title={ka.bookingsList.editBtn}
                            className="cursor-pointer hover:bg-surface-variant/60 focus-visible:bg-surface-variant/70 focus:outline-none transition-colors"
                          >
                            {/* Date / Time */}
                            <td className="py-3 pl-5 pr-3 whitespace-nowrap align-middle">
                              <div className="font-semibold text-on-surface text-xs">
                                {dateLabel}
                              </div>
                              <div className="text-xs mt-0.5">
                                {timeUnknown ? (
                                  <span className="inline-block px-1.5 py-0.5 rounded-md bg-tight-container/80 text-on-tight-container text-[11px] font-semibold">
                                    {TBD_BADGE_LABELS.time}
                                  </span>
                                ) : (
                                  <span className="text-on-surface-variant tabular-nums">
                                    {endStr ? `${startStr} – ${endStr}` : startStr}
                                  </span>
                                )}
                              </div>
                            </td>

                            {/* Client */}
                            <td className="py-3 px-3 align-middle">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <ClientAvatar
                                  client={client}
                                  name={apt.clientName}
                                  size="sm"
                                />
                                <div className="min-w-0">
                                  <div className="font-semibold text-on-surface truncate max-w-[180px]">
                                    {apt.clientName}
                                  </div>
                                  {apt.clientPhone && (
                                    <div className="text-xs text-on-surface-variant tabular-nums">
                                      {apt.clientPhone}
                                    </div>
                                  )}
                                </div>
                              </div>
                            </td>

                            {/* District / Street */}
                            <td className="py-3 px-3 align-middle max-w-[200px]">
                              <div className="text-xs font-medium text-on-surface truncate">
                                {districtLabel || '—'}
                              </div>
                              {apt.street && (
                                <div className="text-[11px] text-on-surface-variant truncate mt-0.5">
                                  {apt.street}
                                </div>
                              )}
                            </td>

                            {/* Services */}
                            <td className="py-3 px-3 align-middle max-w-[260px]">
                              {serviceUnknown ? (
                                <span className="inline-block px-2 py-0.5 rounded-md bg-surface-variant text-on-surface-variant text-[11px] font-semibold">
                                  {TBD_BADGE_LABELS.service}
                                </span>
                              ) : (
                                <div className="text-xs text-on-surface-variant line-clamp-2 leading-relaxed">
                                  {apt.serviceNames.join(' · ')}
                                </div>
                              )}
                            </td>

                            {/* Price */}
                            <td className="py-3 px-3 text-right whitespace-nowrap align-middle">
                              {priceUnknown ? (
                                <span className="inline-block px-2 py-0.5 rounded-md bg-tight-container/70 text-on-tight-container text-[11px] font-semibold">
                                  {TBD_BADGE_LABELS.price}
                                </span>
                              ) : (
                                <span className="font-bold text-primary-deep tabular-nums">
                                  {apt.price} {ka.units.gel}
                                </span>
                              )}
                            </td>

                            {/* Status (unboxed semantic typography) */}
                            <td className="py-3 px-3 whitespace-nowrap align-middle">
                              <span
                                className={`inline-flex items-center gap-1 text-xs font-semibold ${
                                  isCompleted ? 'text-fits' : 'text-primary-deep'
                                }`}
                              >
                                {isCompleted ? (
                                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                ) : (
                                  <Clock className="w-3.5 h-3.5 shrink-0" />
                                )}
                                <span>
                                  {isCompleted
                                    ? ka.bookingsList.statusCompleted
                                    : ka.bookingsList.statusScheduled}
                                </span>
                              </span>
                            </td>

                            {/* Actions */}
                            <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap align-middle">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onEditAppointment(apt);
                                  }}
                                  aria-label={`${ka.bookingsList.editBtn}: ${apt.clientName}`}
                                  title={ka.bookingsList.editBtn}
                                  className="h-8 px-2.5 rounded-lg text-xs font-semibold text-on-surface-variant hover:text-on-surface hover:bg-surface-variant inline-flex items-center gap-1 transition-colors cursor-pointer"
                                >
                                  <Pencil className="w-3.5 h-3.5 text-primary-deep" />
                                  <span>{ka.bookingsList.editBtn}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onDeleteAppointment(apt);
                                  }}
                                  aria-label={`${ka.bookingsList.deleteBtn}: ${apt.clientName}`}
                                  title={ka.bookingsList.deleteBtn}
                                  className="w-8 h-8 rounded-lg text-conflict hover:bg-conflict-container inline-flex items-center justify-center transition-colors cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            ))}
          </div>

          {/* MOBILE (< 768px): Original Month / Year Card List — Completely Intact */}
          <div className="md:hidden space-y-5">
            {groups.map((group) => (
              <section key={group.monthKey} className="space-y-2.5">
                {/* Month/Year Header with Count Badge */}
                <div className="flex items-center justify-between gap-2 px-1">
                  <h2 className="text-sm font-extrabold text-primary-deep tracking-tight">
                    {group.label}
                  </h2>
                  <span className="px-2.5 py-0.5 rounded-full bg-primary-container/80 text-on-primary-container text-[11px] font-bold tabular-nums">
                    {ka.bookingsList.countBadge(group.items.length)}
                  </span>
                </div>

                <div className="space-y-2.5">
                  {group.items.map((apt) => {
                    const phoneKey = normalizePhoneKey(apt.clientPhone);
                    const client =
                      clientLookup.byId.get(apt.clientId) ||
                      (phoneKey ? clientLookup.byPhone.get(phoneKey) : undefined);
                    const timeUnknown = isTimeUnknown(apt);
                    const durationUnknown = isDurationUnknown(apt);
                    const serviceUnknown = isServiceUnknown(apt);
                    const priceUnknown = isPriceUnknown(apt);
                    const startStr = timeUnknown ? '' : minutesToTime(apt.startMinutes);
                    const endStr =
                      timeUnknown || durationUnknown
                        ? ''
                        : minutesToTime(apt.startMinutes + apt.totalDurationMinutes);
                    const dateLabel = formatBookingDateShortKa(apt.date, todayIso);
                    const addressLine = [apt.city, apt.district, apt.street]
                      .filter(Boolean)
                      .join(', ');
                    const isCompleted = apt.status === 'completed';

                    return (
                      <article
                        key={apt.id}
                        onClick={() => onEditAppointment(apt)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onEditAppointment(apt);
                          }
                        }}
                        className="rounded-2xl bg-surface-card border border-outline hover:border-primary/45 hover:bg-surface-variant/25 p-4 space-y-3 shadow-[0_1px_2px_rgba(44,34,30,0.04)] cursor-pointer transition-colors"
                      >
                        {/* Top row: Date + Time + Price */}
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-primary-container/80 text-on-primary-container text-xs font-bold">
                              <CalendarDays className="w-3.5 h-3.5 shrink-0" />
                              <span>{dateLabel}</span>
                            </span>
                            {timeUnknown ? (
                              <span className="inline-flex items-center px-2 py-1 rounded-lg bg-tight-container text-on-tight-container text-[11px] font-bold">
                                {TBD_BADGE_LABELS.time}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-surface-variant text-on-surface text-xs font-bold tabular-nums">
                                <Clock className="w-3.5 h-3.5 text-primary-deep shrink-0" />
                                <span>{endStr ? `${startStr} – ${endStr}` : startStr}</span>
                              </span>
                            )}
                            {isCompleted && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-fits-container text-on-fits-container text-[11px] font-semibold">
                                <CheckCircle2 className="w-3 h-3 shrink-0" />
                                <span>{ka.bookingsList.statusCompleted}</span>
                              </span>
                            )}
                          </div>

                          {priceUnknown ? (
                            <span className="px-2 py-0.5 rounded-lg bg-tight-container/75 text-on-tight-container text-[11px] font-bold shrink-0">
                              {TBD_BADGE_LABELS.price}
                            </span>
                          ) : (
                            <div className="text-base font-extrabold text-primary-deep tabular-nums shrink-0">
                              {apt.price} {ka.units.gel}
                            </div>
                          )}
                        </div>

                        {/* Client + Address */}
                        <div className="flex items-start gap-3">
                          <ClientAvatar
                            client={client}
                            name={apt.clientName}
                            size="sm"
                          />
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <h3 className="text-[15px] font-bold text-on-surface leading-snug">
                                {apt.clientName}
                              </h3>
                              {apt.clientPhone && (
                                <span className="inline-flex items-center gap-1 text-xs text-on-surface-variant tabular-nums">
                                  <Phone className="w-3 h-3 shrink-0" />
                                  <span>{apt.clientPhone}</span>
                                </span>
                              )}
                            </div>
                            {addressLine && (
                              <div className="flex items-start gap-1.5 text-xs text-on-surface-variant leading-snug">
                                <MapPin className="w-3.5 h-3.5 text-primary-deep shrink-0 mt-0.5" />
                                <span className="break-words">{addressLine}</span>
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Services chips */}
                        <div className="flex flex-wrap gap-1.5">
                          {serviceUnknown ? (
                            <span className="px-2.5 py-1 rounded-lg bg-surface-variant text-on-surface-variant text-[11.5px] font-semibold">
                              {TBD_BADGE_LABELS.service}
                            </span>
                          ) : (
                            apt.serviceNames.map((srv, idx) => (
                              <span
                                key={`${apt.id}-srv-${idx}`}
                                className="px-2.5 py-1 rounded-lg bg-surface-variant/85 text-on-surface text-[11.5px] font-semibold"
                              >
                                {srv}
                              </span>
                            ))
                          )}
                        </div>

                        {/* Direct Edit & Delete actions */}
                        <div className="grid grid-cols-2 gap-2 pt-2 border-t border-outline/70">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onEditAppointment(apt);
                            }}
                            aria-label={`${ka.bookingsList.editBtn}: ${apt.clientName}`}
                            className="h-9 px-3 rounded-xl bg-surface-variant hover:bg-outline/60 text-on-surface text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5 text-primary-deep shrink-0" />
                            <span>{ka.bookingsList.editBtn}</span>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteAppointment(apt);
                            }}
                            aria-label={`${ka.bookingsList.deleteBtn}: ${apt.clientName}`}
                            className="h-9 px-3 rounded-xl bg-conflict-container/75 hover:bg-conflict-container text-conflict text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5 shrink-0" />
                            <span>{ka.bookingsList.deleteBtn}</span>
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        </>
      )}
    </div>
  );
};
