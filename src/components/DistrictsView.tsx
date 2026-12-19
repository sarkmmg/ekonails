import React, { useMemo, useRef, useState } from 'react';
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
} from 'lucide-react';
import { Client, ClientStatus } from '../types';
import { ka } from '../locales/ka';
import {
  daysBetweenIso,
  filterCities,
  filterDistricts,
  filterStreets,
  resolveLocationCoords,
} from '../utils/scheduling';
import {
  buildGoogleMapsNavUrl,
  buildTelUrl,
  fetchPlaceAutocomplete,
} from '../services/routing';
import { getLocalIsoDate } from '../data/sampleData';
import { LocationAutocompleteInput } from './CommonUI';

type FilterChip = 'all' | 'scheduled' | 'waitlist' | 'regions' | 'overdue';

interface DistrictsViewProps {
  clients: Client[];
  onSaveClient: (client: Client, isNew: boolean, onSaved?: () => void) => void;
  onDeleteClient: (client: Client) => void;
  onBookClient: (client: Client) => void;
}

export const DistrictsView: React.FC<DistrictsViewProps> = ({
  clients,
  onSaveClient,
  onDeleteClient,
  onBookClient,
}) => {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterChip>('all');
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [editingClient, setEditingClient] = useState<Client | null>(null);
  const [isClientModalOpen, setIsClientModalOpen] = useState(false);

  const todayIso = getLocalIsoDate(0);

  const filteredClients = useMemo(() => {
    const q = search.trim().toLowerCase();
    return clients.filter((c) => {
      if (filter === 'scheduled' && c.status !== 'scheduled') return false;
      if (filter === 'waitlist' && c.status !== 'waitlist') return false;
      if (filter === 'regions' && c.city === 'თბილისი') return false;
      if (filter === 'overdue') {
        if (!c.lastVisitDate) return false;
        if (daysBetweenIso(c.lastVisitDate, todayIso) < 21) return false;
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
  }, [clients, search, filter, todayIso]);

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

  return (
    <div className="space-y-4">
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

      {/* Collapsible District / Region Accordions */}
      {grouped.length === 0 ? (
        <div className="rounded-2xl bg-surface-card border border-outline p-8 text-center text-sm text-on-surface-variant">
          {ka.districts.emptySearch}
        </div>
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
                    {group.items.map((client) => {
                      const daysAgo = client.lastVisitDate
                        ? daysBetweenIso(client.lastVisitDate, todayIso)
                        : null;
                      const isOverdue = daysAgo !== null && daysAgo >= 21;
                      const fullAddress = [
                        client.city,
                        client.district,
                        client.street,
                        client.apartment,
                      ]
                        .filter(Boolean)
                        .join(', ');

                      return (
                        <div key={client.id} className="p-4 space-y-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <h3 className="text-[15px] font-bold text-on-surface">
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
                                {isOverdue && (
                                  <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-primary-container text-on-primary-container">
                                    {ka.districts.overdueTag} ({daysAgo} {ka.units.daysAgo})
                                  </span>
                                )}
                              </div>

                              <div className="text-xs text-on-surface-variant flex items-center gap-1.5">
                                <MapPin className="w-3.5 h-3.5 text-primary shrink-0" />
                                <span className="truncate">{fullAddress}</span>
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
                            <span className="text-[11px] font-medium text-on-surface-variant tabular-nums">
                              {daysAgo !== null
                                ? `${ka.districts.lastVisit}: ${daysAgo} ${ka.units.daysAgo}`
                                : ka.districts.noLastVisit}
                            </span>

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
                                href={buildGoogleMapsNavUrl(fullAddress, client.lat, client.lng)}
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
                    })}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      {isClientModalOpen && (
        <ClientEditorModal
          initialClient={editingClient}
          onClose={() => setIsClientModalOpen(false)}
          onSave={(c, isNew) => {
            onSaveClient(c, isNew, () => setIsClientModalOpen(false));
          }}
        />
      )}
    </div>
  );
};

interface ClientEditorModalProps {
  initialClient: Client | null;
  onClose: () => void;
  onSave: (client: Client, isNew: boolean) => void;
}

const ClientEditorModal: React.FC<ClientEditorModalProps> = ({
  initialClient,
  onClose,
  onSave,
}) => {
  const sessionTokenRef = useRef(`cli-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  const [name, setName] = useState(initialClient?.name || '');
  const [phone, setPhone] = useState(initialClient?.phone || '');
  const [city, setCity] = useState(initialClient?.city || 'თბილისი');
  const [district, setDistrict] = useState(initialClient?.district || '');
  const [street, setStreet] = useState(initialClient?.street || '');
  const [apartment, setApartment] = useState(initialClient?.apartment || '');
  const [accessNotes, setAccessNotes] = useState(initialClient?.accessNotes || '');
  const [nailNotes, setNailNotes] = useState(initialClient?.nailNotes || '');
  const [status, setStatus] = useState<ClientStatus>(initialClient?.status || 'active');
  const [error, setError] = useState<string | null>(null);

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
    };
    onSave(client, !initialClient);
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
            placeholder="ფერი, ფორმა, კუტიკულის თავისებურება..."
            className="w-full p-3 rounded-xl bg-surface-variant text-sm text-on-surface focus:outline-none focus:ring-2 focus:ring-primary/40"
          />
        </div>

        <div className="flex items-center gap-2">
          {(['active', 'waitlist', 'scheduled'] as ClientStatus[]).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatus(st)}
              className={`flex-1 h-9 rounded-xl text-xs font-semibold border transition-colors ${
                status === st
                  ? 'bg-primary-container text-on-primary-container border-primary'
                  : 'bg-surface-variant text-on-surface-variant border-transparent'
              }`}
            >
              {st === 'scheduled'
                ? ka.districts.statusScheduled
                : st === 'waitlist'
                  ? ka.districts.statusWaitlist
                  : ka.districts.statusActive}
            </button>
          ))}
        </div>

        <button
          type="submit"
          className="w-full h-12 rounded-2xl bg-primary-deep text-on-primary-deep font-bold text-sm hover:opacity-95 transition-opacity"
        >
          {ka.districts.saveClient}
        </button>
      </form>
    </div>
  );
};
