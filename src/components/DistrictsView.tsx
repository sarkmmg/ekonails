import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  Plus,
  ChevronDown,
  ChevronUp,
  Phone,
  Navigation,
  CalendarPlus,
  Pencil,
  Trash2,
  KeyRound,
  Sparkles,
  MapPin,
  X,
  Repeat,
  Users,
  List,
  Building2,
} from 'lucide-react';
import { Appointment, Client, ClientRecurringMode, ServiceItem, UserSettings } from '../types';
import { ka } from '../locales/ka';
import {
  filterCities,
  filterDistricts,
  filterStreets,
  minutesToTime,
  resolveLocationCoords,
} from '../utils/scheduling';
import { getClientRenewalStatus } from '../utils/smartScheduling';
import {
  buildGoogleMapsNavUrl,
  buildTelUrl,
  fetchPlaceAutocomplete,
} from '../services/routing';
import { getLocalIsoDate } from '../data/sampleData';
import {
  ClientAvatar,
  ClientAvatarUploader,
  LocationAutocompleteInput,
  NumericInput,
} from './CommonUI';
import { normalizePhoneKey } from '../utils/phoneMatch';

type FilterChip = 'all' | 'scheduled' | 'waitlist' | 'regions' | 'overdue';
type ClientViewMode = 'list' | 'districts';

export interface ClientScheduleSlot {
  date: string;
  time: string;
}

interface DistrictsViewProps {
  clients: Client[];
  appointments?: Appointment[];
  services: ServiceItem[];
  settings: UserSettings;
  onSaveClient: (
    client: Client,
    isNew: boolean,
    onSaved?: () => void,
    scheduleSlot?: ClientScheduleSlot
  ) => void;
  onDeleteClient: (client: Client) => void;
  onBookClient: (client: Client) => void;
  closeModalRef?: React.MutableRefObject<(() => boolean) | null>;
  externalFilter?: { query: string; nonce: number } | null;
}

export const DistrictsView: React.FC<DistrictsViewProps> = ({
  clients,
  appointments = [],
  services,
  settings,
  onSaveClient,
  onDeleteClient,
  onBookClient,
  closeModalRef,
  externalFilter,
}) => {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterChip>('all');
  const [viewMode, setViewMode] = useState<ClientViewMode>('list');
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [editingClient, setEditingClient] = useState<Client | null>(null);
  const [isClientModalOpen, setIsClientModalOpen] = useState(false);

  useEffect(() => {
    if (!externalFilter) return;
    setSearch(externalFilter.query || '');
    setFilter('all');
  }, [externalFilter]);

  useEffect(() => {
    if (!closeModalRef) return;
    closeModalRef.current = () => {
      if (isClientModalOpen) {
        setIsClientModalOpen(false);
        return true;
      }
      return false;
    };
    return () => {
      if (closeModalRef) closeModalRef.current = null;
    };
  }, [closeModalRef, isClientModalOpen]);

  const todayIso = getLocalIsoDate(0);

  const filteredClients = useMemo(() => {
    const q = search.trim().toLowerCase();
    return clients.filter((c) => {
      if (filter === 'scheduled' && c.status !== 'scheduled') return false;
      if (filter === 'waitlist' && c.status !== 'waitlist') return false;
      if (filter === 'regions' && c.city === 'თბილისი') return false;
      if (filter === 'overdue') {
        const renewal = getClientRenewalStatus(c, settings, todayIso);
        if (!renewal.isDueNow && !renewal.isOverdue) return false;
      }
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.city.toLowerCase().includes(q) ||
        c.district.toLowerCase().includes(q) ||
        c.street.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q)
      );
    });
  }, [clients, search, filter, todayIso, settings]);

  const grouped = useMemo(() => {
    const map = new Map<string, { key: string; label: string; isRegion: boolean; items: Client[] }>();
    for (const c of filteredClients) {
      const isTbilisi = c.city === 'თბილისი';
      const label = isTbilisi
        ? `${c.city}${c.district ? ` • ${c.district}` : ''}`
        : `${c.city} (${ka.districts.regionTag})`;
      const existing = map.get(label);
      if (existing) {
        existing.items.push(c);
      } else {
        map.set(label, { key: label, label, isRegion: !isTbilisi, items: [c] });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.items.length - a.items.length);
  }, [filteredClients]);

  const toggleGroup = (key: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const openNewClient = () => {
    setEditingClient(null);
    setIsClientModalOpen(true);
  };

  const openEditClient = (c: Client) => {
    setEditingClient(c);
    setIsClientModalOpen(true);
  };

  const filterChips: Array<{ id: FilterChip; label: string }> = [
    { id: 'all', label: ka.districts.filterAll },
    { id: 'scheduled', label: ka.districts.filterScheduled },
    { id: 'waitlist', label: ka.districts.filterWaitlist },
    { id: 'regions', label: ka.districts.filterRegions },
    { id: 'overdue', label: ka.districts.filterOverdue },
  ];

  const sortedClients = useMemo(() => {
    return [...filteredClients].sort((a, b) => a.name.localeCompare(b.name, 'ka'));
  }, [filteredClients]);

  // Quick lookup for next scheduled appointment per client (for Stitch status pill like "დღეს 10:00")
  const nextAppointmentByClient = useMemo(() => {
    const map = new Map<string, Appointment>();
    const upcoming = appointments
      .filter((a) => a.status === 'scheduled' && a.date >= todayIso)
      .sort((a, b) => a.date.localeCompare(b.date) || a.startMinutes - b.startMinutes);

    for (const apt of upcoming) {
      if (apt.clientId && !map.has(apt.clientId)) {
        map.set(apt.clientId, apt);
      }
      const pKey = normalizePhoneKey(apt.clientPhone);
      if (pKey && !map.has(`p:${pKey}`)) {
        map.set(`p:${pKey}`, apt);
      }
    }
    return map;
  }, [appointments, todayIso]);

  const renderClientCard = (client: Client, showDistrictBadge: boolean) => {
    const renewal = getClientRenewalStatus(client, settings, todayIso);
    const daysAgo = renewal.daysSinceLastVisit;
    const regularServiceNames =
      client.hasRegularServices && client.regularServiceIds?.length
        ? services
            .filter((s) => client.regularServiceIds?.includes(s.id))
            .map((s) => s.name)
        : [];
    const fullAddress = [client.city, client.district, client.street, client.apartment]
      .filter(Boolean)
      .join(', ');

    return (
      <div key={client.id} className="p-4 space-y-2.5">
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => openEditClient(client)}
              aria-label={`${ka.districts.editClient}: ${client.name}`}
              className="shrink-0 rounded-full focus:outline-none focus:ring-2 focus:ring-primary/50"
            >
              <ClientAvatar client={client} name={client.name} size="md" />
            </button>

            <div className="min-w-0 space-y-1 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <h3 className="text-[15px] font-bold text-on-surface leading-snug">
                  {client.name}
                </h3>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                    client.status === 'scheduled'
                      ? 'bg-fits-container text-on-fits-container'
                      : client.status === 'waitlist'
                        ? 'bg-tight-container text-on-tight-container'
                        : 'bg-surface-variant text-on-surface-variant'
                  }`}
                >
                  {client.status === 'scheduled'
                    ? ka.districts.statusScheduled
                    : client.status === 'waitlist'
                      ? ka.districts.statusWaitlist
                      : ka.districts.statusActive}
                </span>
                {showDistrictBadge && (client.district || client.city) && (
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-surface-variant text-on-surface-variant">
                    {client.city === 'თბილისი' && client.district
                      ? client.district
                      : client.city}
                  </span>
                )}
                {renewal.isOverdue && (
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-primary-container text-on-primary-container">
                    {ka.districts.overdueTag} ({daysAgo} {ka.units.daysAgo})
                  </span>
                )}
                {!renewal.isOverdue && renewal.isDueNow && (
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-tight-container text-on-tight-container">
                    {ka.districts.dueWindowTag} ({daysAgo} {ka.units.daysAgo})
                  </span>
                )}
              </div>

              {client.phone && (
                <div className="text-xs font-medium text-on-surface-variant tabular-nums">
                  {client.phone}
                </div>
              )}

              <div className="text-xs text-on-surface-variant flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-primary shrink-0" />
                <span className="truncate">{fullAddress}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => openEditClient(client)}
              aria-label={`${ka.districts.editClient}: ${client.name}`}
              className="w-8 h-8 rounded-lg flex items-center justify-center text-on-surface-variant hover:bg-surface-variant"
            >
              <Pencil className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onDeleteClient(client)}
              aria-label={`${ka.districts.deleteClientTitle}: ${client.name}`}
              className="w-8 h-8 rounded-lg flex items-center justify-center text-conflict hover:bg-conflict-container"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>

        {regularServiceNames.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-primary-container/60 text-on-primary-container text-[11px] font-semibold">
              <Repeat className="w-3 h-3 shrink-0" />
              <span>{regularServiceNames.join(' · ')}</span>
            </span>
          </div>
        )}

        {(client.accessNotes || client.nailNotes) && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
            {client.accessNotes && (
              <div className="flex items-start gap-1.5 px-2.5 py-1.5 rounded-xl bg-surface-variant/70 text-on-surface-variant">
                <KeyRound className="w-3.5 h-3.5 text-primary-deep shrink-0 mt-0.5" />
                <span className="min-w-0 break-words">{client.accessNotes}</span>
              </div>
            )}
            {client.nailNotes && (
              <div className="flex items-start gap-1.5 px-2.5 py-1.5 rounded-xl bg-primary-container/50 text-on-primary-container">
                <Sparkles className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span className="min-w-0 break-words">{client.nailNotes}</span>
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-on-surface-variant tabular-nums">
            <span>
              {daysAgo !== null
                ? `${ka.districts.lastVisit}: ${daysAgo} ${ka.units.daysAgo}`
                : ka.districts.noLastVisit}
            </span>
            <span className="opacity-45">·</span>
            <span className="inline-flex items-center gap-1 text-primary-deep font-semibold">
              <Repeat className="w-3 h-3" />
              {ka.districts.renewalWindowBadge(renewal.minDays, renewal.maxDays)}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <a
              href={buildTelUrl(client.phone)}
              aria-label={`${ka.schedule.call}: ${client.name}`}
              className="h-8 px-2.5 rounded-xl bg-surface-variant text-on-surface text-xs font-semibold inline-flex items-center gap-1"
            >
              <Phone className="w-3.5 h-3.5 text-primary-deep" />
              <span>{ka.schedule.call}</span>
            </a>
            <a
              href={buildGoogleMapsNavUrl(client.city, client.district, client.street)}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`${ka.schedule.navigate}: ${client.name}`}
              className="h-8 px-2.5 rounded-xl bg-surface-variant text-on-surface text-xs font-semibold inline-flex items-center gap-1"
            >
              <Navigation className="w-3.5 h-3.5 text-primary-deep" />
              <span>{ka.schedule.navigate}</span>
            </a>
            <button
              type="button"
              onClick={() => onBookClient(client)}
              className="h-8 px-3 rounded-xl bg-primary-deep text-on-primary-deep text-xs font-semibold inline-flex items-center gap-1"
            >
              <CalendarPlus className="w-3.5 h-3.5" />
              <span>{ka.districts.bookBtn}</span>
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4 md:space-y-5">
      {/* DESKTOP (md+): Stitch უბნები და რეგიონები — 2-Column District Cards Grid */}
      <div className="hidden md:block space-y-4">
        {/* Top Header: უბნები და რეგიონები left | rounded search + + მომხმარებლის დამატება right */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-[22px] font-bold tracking-tight text-on-surface leading-tight">
              უბნები და რეგიონები
            </h1>
            <p className="text-[13px] text-on-surface-variant mt-0.5 tabular-nums">
              {ka.districts.clientsCount(filteredClients.length)} • {grouped.length} ზონა
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="relative w-56 lg:w-72">
              <Search className="w-4 h-4 text-on-surface-variant absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="მომხმარებელი, უბანი ან მისამართი..."
                aria-label="მომხმარებელი, უბანი ან მისამართი"
                className="w-full h-10 pl-10 pr-4 rounded-xl bg-surface-card border border-outline text-xs font-medium text-on-surface placeholder:text-on-surface-variant/70 focus:border-primary focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={openNewClient}
              className="h-10 px-4 rounded-xl bg-[#9E5242] hover:bg-[#8A4436] text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>{ka.districts.addClient}</span>
            </button>
          </div>
        </div>

        {/* Filter Pills Row */}
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'all' as const, label: 'ყველა' },
              { id: 'scheduled' as const, label: 'დაგეგმილი' },
              { id: 'waitlist' as const, label: 'რიგში' },
              { id: 'regions' as const, label: 'რეგიონები' },
              { id: 'overdue' as const, label: 'განახლება' },
            ]
          ).map((chip) => {
            const active = filter === chip.id;
            return (
              <button
                key={`desk-chip-${chip.id}`}
                type="button"
                onClick={() => setFilter(chip.id)}
                className={`h-8 px-3.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#9E5242] text-white border-[#9E5242]'
                    : 'bg-surface-card text-on-surface-variant border-outline hover:bg-surface-variant hover:text-on-surface'
                }`}
              >
                {chip.label}
              </button>
            );
          })}
        </div>

        {/* 2-Column District / Region Cards Grid */}
        {grouped.length === 0 ? (
          <div className="rounded-2xl bg-surface-card border border-outline p-12 text-center text-sm text-on-surface-variant">
            {ka.districts.emptySearch}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3.5 lg:gap-4 items-start">
            {grouped.map((group) => (
              <section
                key={`desk-group-${group.key}`}
                className="rounded-2xl bg-surface-card border border-outline overflow-hidden min-w-0"
              >
                {/* District Card Header */}
                <div className="px-4 py-3 border-b border-outline/80 bg-[#FAF7F4]/60 dark:bg-[#211B18]/70 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        group.isRegion ? 'bg-tight' : 'bg-[#9E5242]'
                      }`}
                    />
                    <h2 className="text-sm font-bold text-on-surface truncate">{group.label}</h2>
                  </div>
                  <span className="px-2 py-0.5 rounded-lg bg-surface-variant text-on-surface-variant text-[11px] font-semibold tabular-nums shrink-0">
                    {ka.districts.clientsCount(group.items.length)}
                  </span>
                </div>

                {/* District Client Rows */}
                <div className="divide-y divide-outline/70">
                  {group.items.map((client) => {
                    const renewal = getClientRenewalStatus(client, settings, todayIso);
                    const daysAgo = renewal.daysSinceLastVisit;
                    const pKey = normalizePhoneKey(client.phone);
                    const nextApt =
                      nextAppointmentByClient.get(client.id) ||
                      (pKey ? nextAppointmentByClient.get(`p:${pKey}`) : undefined);
                    const streetLine = [client.street, client.apartment].filter(Boolean).join(', ');
                    const noteText = [client.nailNotes, client.accessNotes]
                      .filter(Boolean)
                      .join(' • ');

                    let statusBadgeLabel =
                      daysAgo !== null ? `${daysAgo} დღე გავიდა` : ka.districts.noLastVisit;
                    let statusBadgeClass = 'bg-surface-variant text-on-surface-variant';

                    if (nextApt) {
                      const timeStr = minutesToTime(nextApt.startMinutes);
                      const dayStr =
                        nextApt.date === todayIso
                          ? ka.days.today
                          : `${Number(nextApt.date.slice(8, 10))} ${
                              ka.days.monthsShort[Number(nextApt.date.slice(5, 7)) - 1]
                            }`;
                      statusBadgeLabel = `${dayStr} ${timeStr}`;
                      statusBadgeClass = 'bg-fits-container text-on-fits-container';
                    } else if (renewal.isOverdue) {
                      statusBadgeLabel =
                        daysAgo !== null ? `${daysAgo} დღე გავიდა` : ka.districts.overdueTag;
                      statusBadgeClass = 'bg-[#F9EDE9] dark:bg-[#2B1F1B] text-[#9E5242] dark:text-[#F2B5A7]';
                    } else if (renewal.isDueNow && daysAgo !== null) {
                      statusBadgeLabel = `${daysAgo} დღე გავიდა`;
                      statusBadgeClass = 'bg-tight-container text-on-tight-container';
                    }

                    return (
                      <div key={`desk-cli-${client.id}`} className="p-4 space-y-2.5">
                        {/* Name, street, status pill + edit/delete icons */}
                        <div className="flex items-start justify-between gap-2.5">
                          <div className="flex items-start gap-2.5 min-w-0 flex-1">
                            <ClientAvatar client={client} name={client.name} size="sm" />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <h3 className="text-[14.5px] font-bold text-on-surface leading-snug truncate">
                                  {client.name}
                                </h3>
                                <span
                                  className={`px-2 py-0.5 rounded-lg text-[11px] font-semibold tabular-nums shrink-0 ${statusBadgeClass}`}
                                >
                                  {statusBadgeLabel}
                                </span>
                              </div>
                              <div className="text-xs text-on-surface-variant mt-0.5 flex items-center gap-1.5 min-w-0">
                                <MapPin className="w-3.5 h-3.5 text-[#9E5242] dark:text-[#F2B5A7] shrink-0" />
                                <span className="truncate">
                                  {streetLine || client.district || client.city}
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => openEditClient(client)}
                              aria-label={`${ka.districts.editClient}: ${client.name}`}
                              title={ka.districts.editClient}
                              className="w-7 h-7 rounded-lg flex items-center justify-center text-on-surface-variant hover:bg-surface-variant hover:text-on-surface transition-colors cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteClient(client)}
                              aria-label={`${ka.districts.deleteClientTitle}: ${client.name}`}
                              title={ka.districts.deleteClientTitle}
                              className="w-7 h-7 rounded-lg flex items-center justify-center text-conflict hover:bg-conflict-container transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Soft Cream Note Strip */}
                        {noteText && (
                          <div className="px-3 py-1.5 rounded-xl bg-[#FAF7F4] dark:bg-[#251F1C] border border-outline/60 text-xs text-on-surface-variant truncate">
                            {noteText}
                          </div>
                        )}

                        {/* 3 Equal-Width Action Buttons: ჩაწერა (terracotta) | ზარი | რუკა */}
                        <div className="grid grid-cols-3 gap-2 pt-0.5">
                          <button
                            type="button"
                            onClick={() => onBookClient(client)}
                            className="h-8 px-2.5 rounded-xl bg-[#9E5242] hover:bg-[#8A4436] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <CalendarPlus className="w-3.5 h-3.5 shrink-0" />
                            <span>{ka.districts.bookBtn}</span>
                          </button>
                          <a
                            href={buildTelUrl(client.phone)}
                            aria-label={`ზარი: ${client.name}`}
                            className="h-8 px-2.5 rounded-xl bg-surface-variant hover:bg-outline/60 text-on-surface text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                          >
                            <Phone className="w-3.5 h-3.5 text-[#9E5242] dark:text-[#F2B5A7] shrink-0" />
                            <span>ზარი</span>
                          </a>
                          <a
                            href={buildGoogleMapsNavUrl(client.city, client.district, client.street)}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`${ka.schedule.navigate}: ${client.name}`}
                            className="h-8 px-2.5 rounded-xl bg-surface-variant hover:bg-outline/60 text-on-surface text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                          >
                            <Navigation className="w-3.5 h-3.5 text-[#9E5242] dark:text-[#F2B5A7] shrink-0" />
                            <span>{ka.schedule.navigate}</span>
                          </a>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>

      {/* MOBILE (< 768px): Original Layout Completely Intact */}
      <div className="md:hidden space-y-4">
        {/* Clients Header + View Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-primary-container text-primary-deep flex items-center justify-center shrink-0">
              <Users className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-lg font-bold text-on-surface leading-tight truncate">
                {ka.districts.pageTitle}
              </h1>
              <p className="text-xs text-on-surface-variant">
                {ka.districts.clientsCount(filteredClients.length)}
              </p>
            </div>
          </div>

          <div
            role="group"
            aria-label="ჩვენების რეჟიმი"
            className="inline-flex p-1 rounded-xl bg-surface-variant border border-outline/60 shrink-0"
          >
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`h-8 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                viewMode === 'list'
                  ? 'bg-surface-card text-on-surface shadow-xs'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>{ka.districts.viewList}</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('districts')}
              className={`h-8 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                viewMode === 'districts'
                  ? 'bg-surface-card text-on-surface shadow-xs'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              <span>{ka.districts.viewByDistrict}</span>
            </button>
          </div>
        </div>

        {/* Search + Add Client Row */}
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-on-surface-variant absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={ka.districts.searchPlaceholder}
              aria-label={ka.districts.searchPlaceholder}
              className="w-full h-11 pl-10 pr-4 rounded-2xl bg-surface-card border border-outline text-sm text-on-surface placeholder:text-on-surface-variant/70 focus:border-primary focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={openNewClient}
            className="h-11 px-4 rounded-2xl bg-primary-deep text-on-primary-deep text-sm font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 shadow-xs hover:opacity-95 transition-opacity"
          >
            <Plus className="w-4 h-4" />
            <span>{ka.districts.addClient}</span>
          </button>
        </div>

        {/* Filter Chips */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
          {filterChips.map((chip) => {
            const active = filter === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                onClick={() => setFilter(chip.id)}
                className={`shrink-0 h-8 px-3.5 rounded-full text-xs font-semibold border transition-colors ${
                  active
                    ? 'bg-primary-deep text-on-primary-deep border-primary-deep'
                    : 'bg-surface-card text-on-surface-variant border-outline hover:bg-surface-variant'
                }`}
              >
                {chip.label}
              </button>
            );
          })}
        </div>

        {/* Clients List OR Grouped by District / Region */}
        {filteredClients.length === 0 ? (
          <div className="rounded-2xl bg-surface-card border border-outline p-8 text-center text-sm text-on-surface-variant">
            {ka.districts.emptySearch}
          </div>
        ) : viewMode === 'list' ? (
          <section className="rounded-2xl bg-surface-card border border-outline overflow-hidden shadow-[0_1px_2px_rgba(44,34,30,0.04)] divide-y divide-outline/70">
            {sortedClients.map((client) => renderClientCard(client, true))}
          </section>
        ) : (
          <div className="space-y-3">
            {grouped.map((group) => {
              const isCollapsed = Boolean(collapsedGroups[group.key]);
              return (
                <section
                  key={group.key}
                  className="rounded-2xl bg-surface-card border border-outline overflow-hidden shadow-[0_1px_2px_rgba(44,34,30,0.04)]"
                >
                  <button
                    type="button"
                    aria-expanded={!isCollapsed}
                    onClick={() => toggleGroup(group.key)}
                    className="w-full px-4 py-3.5 flex items-center justify-between gap-2 hover:bg-surface-variant/50 transition-colors"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                          group.isRegion ? 'bg-tight' : 'bg-primary-deep'
                        }`}
                      />
                      <h2 className="text-sm font-bold text-on-surface truncate">{group.label}</h2>
                      <span className="px-2 py-0.5 rounded-full bg-surface-variant text-on-surface-variant text-[11px] font-semibold shrink-0">
                        {ka.districts.clientsCount(group.items.length)}
                      </span>
                    </div>
                    {isCollapsed ? (
                      <ChevronDown className="w-4 h-4 text-on-surface-variant shrink-0" />
                    ) : (
                      <ChevronUp className="w-4 h-4 text-on-surface-variant shrink-0" />
                    )}
                  </button>

                  {!isCollapsed && (
                    <div className="divide-y divide-outline/70 border-t border-outline/70">
                      {group.items.map((client) => renderClientCard(client, false))}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </div>

      {isClientModalOpen && (
        <ClientEditorModal
          initialClient={editingClient}
          services={services}
          settings={settings}
          onClose={() => setIsClientModalOpen(false)}
          onDelete={
            editingClient
              ? () => {
                  const target = editingClient;
                  setIsClientModalOpen(false);
                  onDeleteClient(target);
                }
              : undefined
          }
          onSave={(c, isNew, scheduleSlot) => {
            onSaveClient(c, isNew, () => setIsClientModalOpen(false), scheduleSlot);
          }}
        />
      )}
    </div>
  );
};

interface ClientEditorModalProps {
  initialClient: Client | null;
  services: ServiceItem[];
  settings: UserSettings;
  onClose: () => void;
  onDelete?: () => void;
  onSave: (client: Client, isNew: boolean, scheduleSlot?: ClientScheduleSlot) => void;
}

const ClientEditorModal: React.FC<ClientEditorModalProps> = ({
  initialClient,
  services,
  settings,
  onClose,
  onDelete,
  onSave,
}) => {
  const sessionTokenRef = useRef(`cli-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  const [name, setName] = useState(initialClient?.name || '');
  const [phone, setPhone] = useState(initialClient?.phone || '');
  const [avatar64, setAvatar64] = useState(initialClient?.avatar64 || '');
  const [avatar128, setAvatar128] = useState(initialClient?.avatar128 || '');
  const [city, setCity] = useState(initialClient?.city || 'თბილისი');
  const [district, setDistrict] = useState(initialClient?.district || '');
  const [street, setStreet] = useState(initialClient?.street || '');
  const [apartment, setApartment] = useState(initialClient?.apartment || '');
  const [accessNotes, setAccessNotes] = useState(initialClient?.accessNotes || '');
  const [nailNotes, setNailNotes] = useState(initialClient?.nailNotes || '');
  const [status, setStatus] = useState<'waitlist' | 'scheduled'>(
    initialClient?.status === 'scheduled' ? 'scheduled' : 'waitlist'
  );
  const [recurringMode, setRecurringMode] = useState<ClientRecurringMode>(
    initialClient?.recurringMode === 'custom' ? 'custom' : 'global'
  );
  const [customIntervalDays, setCustomIntervalDays] = useState<number>(
    initialClient?.customIntervalDays && initialClient.customIntervalDays > 0
      ? initialClient.customIntervalDays
      : settings.recurringMinDays || 20
  );
  const [hasRegularServices, setHasRegularServices] = useState<boolean>(
    Boolean(initialClient?.hasRegularServices)
  );
  const [regularServiceIds, setRegularServiceIds] = useState<string[]>(
    initialClient?.regularServiceIds || []
  );
  const [scheduleDate, setScheduleDate] = useState(() => getLocalIsoDate(0));
  const [scheduleTime, setScheduleTime] = useState('12:00');
  const [error, setError] = useState<string | null>(null);

  const toggleRegularService = (serviceId: string) => {
    setRegularServiceIds((prev) =>
      prev.includes(serviceId) ? prev.filter((id) => id !== serviceId) : [...prev, serviceId]
    );
  };

  const citySuggestions = useMemo(
    () =>
      filterCities(city).map((c) => ({
        id: c.name,
        mainText: c.name,
        secondaryText: c.region,
        source: 'offline' as const,
      })),
    [city]
  );

  const districtSuggestions = useMemo(
    () =>
      filterDistricts(city, district).map((d) => ({
        id: `${d.city}-${d.name}`,
        mainText: d.name,
        secondaryText: d.city,
        source: 'offline' as const,
      })),
    [city, district]
  );

  const streetSuggestions = useMemo(
    () =>
      filterStreets(city, district, street).map((s) => ({
        id: `${s.city}-${s.district}-${s.name}`,
        mainText: s.name,
        secondaryText: `${s.city}, ${s.district}`,
        source: 'offline' as const,
      })),
    [city, district, street]
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError(ka.booking.validationNameRequired);
      return;
    }
    if (!city.trim()) {
      setError(ka.booking.validationCityRequired);
      return;
    }
    const coords = resolveLocationCoords(city, district, street);
    const client: Client = {
      id: initialClient?.id || `cli-${Date.now()}`,
      ownerId: initialClient?.ownerId || 'local-user',
      name: name.trim(),
      phone: phone.trim(),
      city: city.trim(),
      district: district.trim(),
      street: street.trim(),
      apartment: apartment.trim(),
      accessNotes: accessNotes.trim(),
      nailNotes: nailNotes.trim(),
      lat: coords.lat,
      lng: coords.lng,
      status,
      lastVisitDate: initialClient?.lastVisitDate || '',
      recurringMode,
      customIntervalDays:
        recurringMode === 'custom' ? Math.max(1, Math.min(365, Math.round(customIntervalDays))) : 0,
      hasRegularServices,
      regularServiceIds: hasRegularServices ? regularServiceIds : [],
      avatar64,
      avatar128,
    };
    const shouldCreateSlot =
      status === 'scheduled' && (!initialClient || initialClient.status !== 'scheduled') && Boolean(scheduleDate && scheduleTime);
    onSave(
      client,
      !initialClient,
      shouldCreateSlot ? { date: scheduleDate, time: scheduleTime } : undefined
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="client-modal-title"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-surface-card border border-outline p-5 space-y-4 shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <h2 id="client-modal-title" className="text-lg font-bold text-on-surface">
            {initialClient ? ka.districts.editClient : ka.districts.addClient}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={ka.common.close}
            className="w-9 h-9 rounded-xl bg-surface-variant flex items-center justify-center text-on-surface"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-conflict-container text-on-conflict-container text-xs font-semibold">
            {error}
          </div>
        )}

        <ClientAvatarUploader
          name={name}
          avatar64={avatar64}
          avatar128={avatar128}
          onChange={({ avatar64: next64, avatar128: next128 }) => {
            setAvatar64(next64);
            setAvatar128(next128);
          }}
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-on-surface-variant mb-1.5">
              {ka.booking.clientNameLabel} *
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={ka.booking.clientNamePlaceholder}
              className="w-full h-11 px-3.5 rounded-xl bg-surface-variant text-sm text-on-surface focus:outline-none focus:ring-2 focus:ring-primary/40"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-on-surface-variant mb-1.5">
              {ka.booking.phoneLabel}
            </label>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder={ka.booking.phonePlaceholder}
              className="w-full h-11 px-3.5 rounded-xl bg-surface-variant text-sm text-on-surface focus:outline-none focus:ring-2 focus:ring-primary/40"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <LocationAutocompleteInput
            label={ka.booking.cityLabel}
            value={city}
            placeholder={ka.booking.cityPlaceholder}
            required
            localSuggestions={citySuggestions}
            remoteFetcher={(q) =>
              fetchPlaceAutocomplete({
                input: q,
                type: 'city',
                sessionToken: sessionTokenRef.current,
              })
            }
            onChange={setCity}
            onSelect={(item) => setCity(item.mainText)}
          />
          <LocationAutocompleteInput
            label={ka.booking.districtLabel}
            value={district}
            placeholder={ka.booking.districtPlaceholder}
            localSuggestions={districtSuggestions}
            onChange={setDistrict}
            onSelect={(item) => setDistrict(item.mainText)}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <LocationAutocompleteInput
            label={ka.booking.streetLabel}
            value={street}
            placeholder={ka.booking.streetPlaceholder}
            localSuggestions={streetSuggestions}
            remoteFetcher={(q) =>
              fetchPlaceAutocomplete({
                input: q,
                city,
                type: 'street',
                sessionToken: sessionTokenRef.current,
              })
            }
            onChange={setStreet}
            onSelect={(item) => setStreet(item.mainText)}
          />
          <div>
            <label className="block text-xs font-semibold text-on-surface-variant mb-1.5">
              {ka.booking.apartmentLabel}
            </label>
            <input
              type="text"
              value={apartment}
              onChange={(e) => setApartment(e.target.value)}
              placeholder={ka.booking.apartmentPlaceholder}
              className="w-full h-11 px-3.5 rounded-xl bg-surface-variant text-sm text-on-surface focus:outline-none focus:ring-2 focus:ring-primary/40"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-on-surface-variant mb-1.5">
            {ka.booking.accessLabel}
          </label>
          <input
            type="text"
            value={accessNotes}
            onChange={(e) => setAccessNotes(e.target.value)}
            placeholder={ka.booking.accessPlaceholder}
            className="w-full h-11 px-3.5 rounded-xl bg-surface-variant text-sm text-on-surface focus:outline-none focus:ring-2 focus:ring-primary/40"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-on-surface-variant mb-1.5">
            {ka.districts.nailNotesLabel}
          </label>
          <textarea
            rows={2}
            value={nailNotes}
            onChange={(e) => setNailNotes(e.target.value)}
            placeholder={ka.districts.notesPlaceholder}
            className="w-full p-3 rounded-xl bg-surface-variant text-sm text-on-surface placeholder:text-on-surface-variant/65 focus:outline-none focus:ring-2 focus:ring-primary/40"
          />
        </div>

        <div className="space-y-2.5">
          <span className="block text-xs font-semibold text-on-surface-variant">
            {ka.districts.statusLabel}
          </span>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                {
                  id: 'waitlist' as const,
                  label: ka.districts.statusWaitlist,
                  hint: ka.districts.statusWaitlistHint,
                },
                {
                  id: 'scheduled' as const,
                  label: ka.districts.statusScheduled,
                  hint: ka.districts.statusScheduledHint,
                },
              ]
            ).map((opt) => {
              const active = status === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setStatus(opt.id)}
                  className={`py-2.5 px-3 rounded-xl border transition-colors text-left flex flex-col gap-0.5 ${
                    active
                      ? 'bg-primary-container text-on-primary-container border-primary'
                      : 'bg-surface-variant text-on-surface-variant border-transparent hover:border-outline'
                  }`}
                >
                  <span className="text-xs font-bold leading-tight">{opt.label}</span>
                  <span className="text-[10.5px] opacity-80 leading-tight">{opt.hint}</span>
                </button>
              );
            })}
          </div>

          {status === 'scheduled' && (!initialClient || initialClient.status !== 'scheduled') && (
            <div className="rounded-xl bg-surface-variant/75 border border-outline/70 p-3 space-y-2">
              <div className="text-[11px] font-semibold text-on-surface-variant">
                {ka.districts.scheduleOptionalTitle}
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="client-schedule-date"
                    className="block text-[11px] font-semibold text-on-surface-variant mb-1"
                  >
                    {ka.booking.dateLabel}
                  </label>
                  <input
                    id="client-schedule-date"
                    type="date"
                    value={scheduleDate}
                    onChange={(e) => setScheduleDate(e.target.value)}
                    className="w-full h-10 px-2.5 rounded-xl bg-surface-card border border-outline text-xs font-semibold text-on-surface tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/40"
                  />
                </div>
                <div>
                  <label
                    htmlFor="client-schedule-time"
                    className="block text-[11px] font-semibold text-on-surface-variant mb-1"
                  >
                    {ka.booking.startTimeLabel}
                  </label>
                  <input
                    id="client-schedule-time"
                    type="time"
                    value={scheduleTime}
                    onChange={(e) => setScheduleTime(e.target.value)}
                    className="w-full h-10 px-2.5 rounded-xl bg-surface-card border border-outline text-xs font-semibold text-on-surface tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/40"
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Recurring Visit Interval & Regular Services Section */}
        <div className="rounded-2xl bg-surface-variant/65 border border-outline/70 p-3.5 space-y-3">
          <div className="flex items-center gap-1.5 text-xs font-bold text-primary-deep">
            <Repeat className="w-3.5 h-3.5 shrink-0" />
            <span>{ka.districts.recurringSectionTitle}</span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setRecurringMode('global')}
              className={`min-w-0 flex items-center justify-center text-center py-2.5 px-2 rounded-xl border transition-colors ${
                recurringMode === 'global'
                  ? 'bg-primary-container text-on-primary-container border-primary font-bold'
                  : 'bg-surface-card text-on-surface-variant border-outline hover:bg-surface-variant font-semibold'
              }`}
            >
              <span className="block w-full text-xs sm:text-sm leading-tight break-words [overflow-wrap:anywhere]">
                {ka.districts.recurringGlobalLabel(
                  settings.recurringMinDays,
                  settings.recurringMaxDays
                )}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setRecurringMode('custom')}
              className={`min-w-0 flex items-center justify-center text-center py-2.5 px-2 rounded-xl border transition-colors ${
                recurringMode === 'custom'
                  ? 'bg-primary-container text-on-primary-container border-primary font-bold'
                  : 'bg-surface-card text-on-surface-variant border-outline hover:bg-surface-variant font-semibold'
              }`}
            >
              <span className="block w-full text-xs sm:text-sm leading-tight break-words [overflow-wrap:anywhere]">
                {ka.districts.recurringCustomLabel}
              </span>
            </button>
          </div>

          {recurringMode === 'custom' && (
            <div>
              <label
                htmlFor="client-custom-interval"
                className="block text-[11px] font-semibold text-on-surface-variant mb-1"
              >
                {ka.districts.recurringCustomDaysLabel}
              </label>
              <NumericInput
                id="client-custom-interval"
                min={1}
                max={365}
                fallback={settings.recurringMinDays || 20}
                value={customIntervalDays}
                onChange={setCustomIntervalDays}
                className="w-full h-10 px-3 rounded-xl bg-surface-card border border-outline text-sm font-bold text-on-surface tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
            </div>
          )}

          {/* Regular Services Checkbox + Multi-Select */}
          <div className="pt-2 border-t border-outline/60 space-y-2.5">
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={hasRegularServices}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setHasRegularServices(checked);
                  if (checked && regularServiceIds.length === 0 && services[0]) {
                    setRegularServiceIds([services[0].id]);
                  }
                }}
                className="w-4 h-4 mt-0.5 accent-primary-deep rounded shrink-0"
              />
              <span className="min-w-0">
                <span className="block text-xs font-bold text-on-surface">
                  {ka.districts.regularServicesCheckbox}
                </span>
                <span className="block text-[11px] text-on-surface-variant leading-snug mt-0.5">
                  {ka.districts.regularServicesHint}
                </span>
              </span>
            </label>

            {hasRegularServices && (
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {services.map((srv) => {
                  const selected = regularServiceIds.includes(srv.id);
                  return (
                    <button
                      key={srv.id}
                      type="button"
                      onClick={() => toggleRegularService(srv.id)}
                      className={`px-2.5 py-1.5 rounded-xl text-[11.5px] font-semibold border transition-all text-left ${
                        selected
                          ? 'bg-primary-deep text-on-primary-deep border-primary-deep shadow-xs'
                          : 'bg-surface-card text-on-surface border-outline hover:bg-surface-variant'
                      }`}
                    >
                      <span>{srv.name}</span>
                      <span
                        className={`ml-1 tabular-nums ${
                          selected ? 'opacity-85' : 'text-on-surface-variant'
                        }`}
                      >
                        {srv.price}₾
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
          {onDelete && (
            <button
              type="button"
              onClick={onDelete}
              className="h-12 px-4 rounded-2xl bg-conflict-container text-conflict font-bold text-sm inline-flex items-center justify-center gap-1.5 hover:opacity-95 transition-opacity sm:shrink-0"
            >
              <Trash2 className="w-4 h-4" />
              <span>{ka.districts.deleteClientTitle}</span>
            </button>
          )}
          <button
            type="submit"
            className="flex-1 h-12 rounded-2xl bg-primary-deep text-on-primary-deep font-bold text-sm hover:opacity-95 transition-opacity"
          >
            {ka.districts.saveClient}
          </button>
        </div>
      </form>
    </div>
  );
};
