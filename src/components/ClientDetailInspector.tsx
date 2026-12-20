import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CalendarPlus,
  Check,
  Clock,
  Lock,
  MapPin,
  MessageCircle,
  Pencil,
  Phone,
  Trash2,
  X,
} from 'lucide-react';
import { Client, ClientStatus, UserSettings } from '../types';
import { EnrichedDirectoryClient } from '../utils/clientsDirectory';
import { formatBookingDateShortKa } from '../utils/bookingsFilter';
import {
  filterCities,
  filterDistricts,
  filterStreets,
  minutesToTime,
  resolveLocationCoords,
} from '../utils/scheduling';
import { fetchPlaceAutocomplete } from '../services/routing';
import { buildExactGoogleMapsSearchUrl } from '../utils/uiHelpers';
import {
  ClientAvatar,
  ClientAvatarUploader,
  LocationAutocompleteInput,
} from './CommonUI';

interface ClientDetailInspectorProps {
  entry: EnrichedDirectoryClient | null;
  isCreating: boolean;
  ownerId: string;
  settings: UserSettings;
  todayIso: string;
  onClose: () => void;
  onSaveClient: (client: Client, isNew: boolean, onSaved?: () => void) => void;
  onDeleteClient: (client: Client) => void;
  onBookClient: (client: Client) => void;
  onOpenWhatsapp: (phone: string, text: string) => void;
  onClientCreated?: (clientId: string) => void;
}

interface ClientFormDraft {
  name: string;
  phone: string;
  city: string;
  district: string;
  street: string;
  apartment: string;
  accessNotes: string;
  nailNotes: string;
  status: ClientStatus;
  avatar64: string;
  avatar128: string;
}

function buildDraftFromClient(client: Client | null): ClientFormDraft {
  if (!client) {
    return {
      name: '',
      phone: '',
      city: 'თბილისი',
      district: '',
      street: '',
      apartment: '',
      accessNotes: '',
      nailNotes: '',
      status: 'active',
      avatar64: '',
      avatar128: '',
    };
  }
  return {
    name: client.name || '',
    phone: client.phone || '',
    city: client.city || 'თბილისი',
    district: client.district || '',
    street: client.street || '',
    apartment: client.apartment || '',
    accessNotes: client.accessNotes || '',
    nailNotes: client.nailNotes || '',
    status: client.status || 'active',
    avatar64: client.avatar64 || '',
    avatar128: client.avatar128 || '',
  };
}

const CLIENT_STATUS_OPTIONS: Array<{ value: ClientStatus; label: string }> = [
  { value: 'active', label: 'აქტიური' },
  { value: 'scheduled', label: 'ჩაწერილი' },
  { value: 'waitlist', label: 'მოლოდინში' },
];

export const ClientDetailInspector: React.FC<ClientDetailInspectorProps> = ({
  entry,
  isCreating,
  ownerId,
  settings,
  todayIso,
  onClose,
  onSaveClient,
  onDeleteClient,
  onBookClient,
  onOpenWhatsapp,
  onClientCreated,
}) => {
  const client = entry?.client || null;
  const [isEditing, setIsEditing] = useState<boolean>(isCreating);
  const [draft, setDraft] = useState<ClientFormDraft>(() => buildDraftFromClient(client));
  const [validationError, setValidationError] = useState<string | null>(null);

  // Reset form & strictly re-lock to Read-Only whenever selected client changes
  useEffect(() => {
    setDraft(buildDraftFromClient(client));
    setIsEditing(isCreating);
    setValidationError(null);
  }, [client?.id, isCreating, client?.updatedAt]);

  const sessionTokenRef = useRef(`cli-insp-${Date.now()}`);

  const citySuggestions = useMemo(
    () =>
      filterCities(draft.city).map((c) => ({
        id: c.name,
        mainText: c.name,
        secondaryText: c.region,
        source: 'offline' as const,
      })),
    [draft.city]
  );
  const districtSuggestions = useMemo(
    () =>
      filterDistricts(draft.city, draft.district).map((d) => ({
        id: `${d.city}-${d.name}`,
        mainText: d.name,
        secondaryText: d.city,
        source: 'offline' as const,
      })),
    [draft.city, draft.district]
  );
  const streetSuggestions = useMemo(
    () =>
      filterStreets(draft.city, draft.district, draft.street).map((s) => ({
        id: `${s.city}-${s.district}-${s.name}`,
        mainText: s.name,
        secondaryText: `${s.city}, ${s.district}`,
        source: 'offline' as const,
      })),
    [draft.city, draft.district, draft.street]
  );

  const phoneDigits = (client?.phone || '').replace(/\D/g, '');
  const mapsUrl = client
    ? buildExactGoogleMapsSearchUrl(client.city, client.district, client.street)
    : '';
  const hasAddressForMap = Boolean(
    client && (client.city.trim() || client.district.trim() || client.street.trim())
  );

  const handleCancelEdit = () => {
    setValidationError(null);
    if (isCreating) {
      onClose();
      return;
    }
    setDraft(buildDraftFromClient(client));
    setIsEditing(false);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = draft.name.trim();
    if (!trimmedName) {
      setValidationError('გთხოვთ მიუთითოთ მომხმარებლის სახელი და გვარი');
      return;
    }

    const trimmedCity = draft.city.trim() || 'თბილისი';
    const trimmedDistrict = draft.district.trim();
    const trimmedStreet = draft.street.trim();
    const coords = resolveLocationCoords(trimmedCity, trimmedDistrict, trimmedStreet);

    const nextClient: Client = client && !isCreating
      ? {
          ...client,
          name: trimmedName,
          phone: draft.phone.trim(),
          city: trimmedCity,
          district: trimmedDistrict,
          street: trimmedStreet,
          apartment: draft.apartment.trim(),
          accessNotes: draft.accessNotes.trim(),
          nailNotes: draft.nailNotes.trim(),
          status: draft.status,
          lat: coords.lat,
          lng: coords.lng,
          avatar64: draft.avatar64,
          avatar128: draft.avatar128,
          updatedAt: new Date().toISOString(),
        }
      : {
          id: `cli-${Date.now()}`,
          ownerId: ownerId || settings.ownerId || 'local-user',
          name: trimmedName,
          phone: draft.phone.trim(),
          city: trimmedCity,
          district: trimmedDistrict,
          street: trimmedStreet,
          apartment: draft.apartment.trim(),
          accessNotes: draft.accessNotes.trim(),
          nailNotes: draft.nailNotes.trim(),
          status: draft.status,
          lat: coords.lat,
          lng: coords.lng,
          lastVisitDate: '',
          avatar64: draft.avatar64,
          avatar128: draft.avatar128,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };

    setValidationError(null);
    onSaveClient(nextClient, isCreating, () => {
      setIsEditing(false);
      if (isCreating) {
        onClientCreated?.(nextClient.id);
      }
    });
  };

  const statusToneClass =
    entry?.directoryStatus === 'due'
      ? 'bg-tight-container text-on-tight-container'
      : entry?.directoryStatus === 'new'
        ? 'bg-primary-container text-on-primary-container'
        : 'bg-fits-container text-on-fits-container';

  const inputBaseClass = isEditing
    ? 'w-full h-10 px-3 rounded-xl bg-surface border border-outline text-sm text-on-surface focus:outline-none focus:border-primary-deep transition-colors'
    : 'w-full h-10 px-3 rounded-xl bg-surface-variant/55 border border-transparent text-sm text-on-surface cursor-default disabled:opacity-100';

  const textareaBaseClass = isEditing
    ? 'w-full p-3 rounded-xl bg-surface border border-outline text-sm text-on-surface focus:outline-none focus:border-primary-deep transition-colors resize-none'
    : 'w-full p-3 rounded-xl bg-surface-variant/55 border border-transparent text-sm text-on-surface cursor-default disabled:opacity-100 resize-none';

  const combinedNotesDisplay = useMemo(() => {
    const parts = [draft.accessNotes.trim(), draft.nailNotes.trim()].filter(Boolean);
    return parts.join(' • ');
  }, [draft.accessNotes, draft.nailNotes]);

  return (
    <aside
      aria-label="მომხმარებლის დეტალები"
      data-testid="client-detail-inspector"
      data-readonly={isEditing ? 'false' : 'true'}
      className="bg-surface-card border border-outline rounded-2xl overflow-hidden flex flex-col md:max-h-[calc(100vh-2.5rem)]"
    >
      {/* Top Action Header */}
      <div className="px-4 py-3 border-b border-outline flex items-center justify-between gap-2 bg-surface-card shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="უკან დაბრუნება"
            className="md:hidden h-9 px-3 rounded-xl bg-surface-variant text-on-surface text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 transition-opacity shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>უკან</span>
          </button>

          {!isCreating && !isEditing && (
            <span className="hidden sm:inline-flex items-center gap-1.5 text-[11px] font-semibold text-on-surface-variant bg-surface-variant/80 px-2.5 py-1 rounded-lg whitespace-nowrap">
              <Lock className="w-3 h-3 text-primary-deep shrink-0" />
              <span>დაცული რეჟიმი</span>
            </span>
          )}
          {isCreating && (
            <h2 className="text-sm font-bold text-on-surface truncate">
              ახალი მომხმარებელი
            </h2>
          )}
          {!isCreating && isEditing && (
            <span className="text-xs font-bold text-primary-deep truncate">
              რედაქტირების რეჟიმი
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {!isCreating && !isEditing && client && (
            <>
              <button
                type="button"
                onClick={() => setIsEditing(true)}
                data-testid="inspector-edit-btn"
                title="რედაქტირება"
                className="h-8 px-2.5 rounded-lg bg-surface-variant hover:bg-primary-container text-on-surface hover:text-on-primary-container text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>რედაქტირება</span>
              </button>
              <button
                type="button"
                onClick={() => onDeleteClient(client)}
                data-testid="inspector-delete-btn"
                aria-label="მომხმარებლის წაშლა"
                title="წაშლა"
                className="w-8 h-8 rounded-lg bg-conflict-container/70 hover:bg-conflict-container text-conflict flex items-center justify-center transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </>
          )}

          <button
            type="button"
            onClick={onClose}
            aria-label="დახურვა"
            className="hidden md:flex w-8 h-8 rounded-lg bg-surface-variant/80 hover:bg-surface-variant text-on-surface-variant hover:text-on-surface items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* Profile Summary Card (Existing Client) */}
        {!isCreating && client && entry && (
          <div className="space-y-3.5">
            <div className="flex items-center gap-3">
              <ClientAvatar client={client} name={client.name} size="md" />
              <div className="min-w-0 flex-1">
                <h2 className="text-base font-bold text-on-surface truncate leading-snug">
                  {client.name}
                </h2>
                <div className="flex flex-wrap items-center gap-2 mt-1">
                  <span
                    className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${statusToneClass}`}
                  >
                    {entry.statusLabelKa}
                  </span>
                  <span className="text-xs text-on-surface-variant tabular-nums">
                    {entry.visitCount} ვიზიტი
                  </span>
                  {entry.effectiveLastVisitDate && (
                    <span className="text-xs text-on-surface-variant tabular-nums">
                      • ბოლო: {formatBookingDateShortKa(entry.effectiveLastVisitDate, todayIso)}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Quick Safe Actions (Read-Only Mode) */}
            {!isEditing && (
              <div className="grid grid-cols-2 gap-2">
                <a
                  href={phoneDigits ? `tel:${client.phone}` : undefined}
                  aria-disabled={!phoneDigits}
                  onClick={(e) => {
                    if (!phoneDigits) e.preventDefault();
                  }}
                  className={`h-9 px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                    phoneDigits
                      ? 'bg-surface border-outline text-on-surface hover:bg-surface-variant'
                      : 'bg-surface-variant/40 border-outline/50 text-on-surface-variant/60 cursor-not-allowed'
                  }`}
                >
                  <Phone className="w-3.5 h-3.5 text-primary-deep shrink-0" />
                  <span>დარეკვა</span>
                </a>

                <button
                  type="button"
                  disabled={!phoneDigits}
                  onClick={() =>
                    onOpenWhatsapp(client.phone, `გამარჯობა ${client.name}!`)
                  }
                  className="h-9 px-3 rounded-xl border border-outline bg-surface hover:bg-surface-variant text-on-surface text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                >
                  <MessageCircle className="w-3.5 h-3.5 text-fits shrink-0" />
                  <span>WhatsApp</span>
                </button>

                <a
                  href={hasAddressForMap ? mapsUrl : undefined}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-disabled={!hasAddressForMap}
                  onClick={(e) => {
                    if (!hasAddressForMap) e.preventDefault();
                  }}
                  className={`h-9 px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                    hasAddressForMap
                      ? 'bg-surface border-outline text-on-surface hover:bg-surface-variant'
                      : 'bg-surface-variant/40 border-outline/50 text-on-surface-variant/60 cursor-not-allowed'
                  }`}
                >
                  <MapPin className="w-3.5 h-3.5 text-primary-deep shrink-0" />
                  <span>რუკა</span>
                </a>

                <button
                  type="button"
                  onClick={() => onBookClient(client)}
                  className="h-9 px-3 rounded-xl bg-primary-deep hover:opacity-95 text-on-primary-deep text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-opacity cursor-pointer"
                >
                  <CalendarPlus className="w-3.5 h-3.5 shrink-0" />
                  <span>+ ახალი ჩაწერა</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Structured Details / Edit Form */}
        <form id="client-inspector-form" onSubmit={handleSave} className="space-y-3">
          {isEditing && (
            <ClientAvatarUploader
              name={draft.name || 'კლიენტი'}
              avatar64={draft.avatar64}
              avatar128={draft.avatar128}
              onChange={(next) =>
                setDraft((prev) => ({
                  ...prev,
                  avatar64: next.avatar64,
                  avatar128: next.avatar128,
                }))
              }
              compact
            />
          )}

          {validationError && (
            <div
              role="alert"
              className="px-3 py-2 rounded-xl bg-conflict-container text-conflict text-xs font-semibold"
            >
              {validationError}
            </div>
          )}

          <div>
            <label className="block text-[11px] font-semibold text-on-surface-variant mb-1">
              სახელი და გვარი {isEditing && <span className="text-conflict">*</span>}
            </label>
            <input
              type="text"
              value={draft.name}
              disabled={!isEditing}
              onChange={(e) => setDraft((p) => ({ ...p, name: e.target.value }))}
              placeholder="მაგ: ნინო ბერიძე"
              className={inputBaseClass}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] font-semibold text-on-surface-variant mb-1">
                ტელეფონი
              </label>
              <input
                type="tel"
                value={draft.phone}
                disabled={!isEditing}
                onChange={(e) => setDraft((p) => ({ ...p, phone: e.target.value }))}
                placeholder="+995 599 12 34 56"
                className={`${inputBaseClass} tabular-nums`}
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-on-surface-variant mb-1">
                სტატუსი
              </label>
              <select
                value={draft.status}
                disabled={!isEditing}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, status: e.target.value as ClientStatus }))
                }
                className={inputBaseClass}
              >
                {CLIENT_STATUS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {isEditing ? (
            <div className="space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <LocationAutocompleteInput
                  label="ქალაქი"
                  value={draft.city}
                  placeholder="თბილისი"
                  localSuggestions={citySuggestions}
                  remoteFetcher={(q) =>
                    fetchPlaceAutocomplete({
                      input: q,
                      type: 'city',
                      sessionToken: sessionTokenRef.current,
                    })
                  }
                  onChange={(val) => setDraft((p) => ({ ...p, city: val }))}
                  onSelect={(item) => setDraft((p) => ({ ...p, city: item.mainText }))}
                />
                <LocationAutocompleteInput
                  label="უბანი"
                  value={draft.district}
                  placeholder="საბურთალო"
                  localSuggestions={districtSuggestions}
                  remoteFetcher={(q) =>
                    fetchPlaceAutocomplete({
                      input: q,
                      city: draft.city,
                      type: 'district',
                      sessionToken: sessionTokenRef.current,
                    })
                  }
                  onChange={(val) => setDraft((p) => ({ ...p, district: val }))}
                  onSelect={(item) => setDraft((p) => ({ ...p, district: item.mainText }))}
                />
              </div>

              <LocationAutocompleteInput
                label="მისამართი"
                value={draft.street}
                placeholder="ქუჩა და ნომერი..."
                localSuggestions={streetSuggestions}
                remoteFetcher={(q) =>
                  fetchPlaceAutocomplete({
                    input: q,
                    city: draft.city,
                    type: 'street',
                    sessionToken: sessionTokenRef.current,
                  })
                }
                onChange={(val) => setDraft((p) => ({ ...p, street: val }))}
                onSelect={(item) => setDraft((p) => ({ ...p, street: item.mainText }))}
              />

              <div>
                <label className="block text-[11px] font-semibold text-on-surface-variant mb-1">
                  ბინა / სართული
                </label>
                <input
                  type="text"
                  value={draft.apartment}
                  onChange={(e) => setDraft((p) => ({ ...p, apartment: e.target.value }))}
                  placeholder="მაგ: ბინა 14, სართ. 5"
                  className={inputBaseClass}
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-on-surface-variant mb-1">
                  სადარბაზო / კოდი
                </label>
                <input
                  type="text"
                  value={draft.accessNotes}
                  onChange={(e) => setDraft((p) => ({ ...p, accessNotes: e.target.value }))}
                  placeholder="მაგ: სადარბაზო 2, კოდი 4560#"
                  className={inputBaseClass}
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-on-surface-variant mb-1">
                  შენიშვნა
                </label>
                <textarea
                  rows={2}
                  value={draft.nailNotes}
                  onChange={(e) => setDraft((p) => ({ ...p, nailNotes: e.target.value }))}
                  placeholder="სასურველი ფერი, ფორმა ან სხვა შენიშვნა..."
                  className={textareaBaseClass}
                />
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-on-surface-variant mb-1">
                    ქალაქი
                  </label>
                  <input
                    type="text"
                    value={draft.city || '—'}
                    disabled
                    className={inputBaseClass}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-on-surface-variant mb-1">
                    უბანი
                  </label>
                  <input
                    type="text"
                    value={draft.district || '—'}
                    disabled
                    className={inputBaseClass}
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-on-surface-variant mb-1">
                  მისამართი
                </label>
                <input
                  type="text"
                  value={
                    [draft.street.trim(), draft.apartment.trim()].filter(Boolean).join(', ') ||
                    '—'
                  }
                  disabled
                  className={inputBaseClass}
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-on-surface-variant mb-1">
                  სადარბაზო / კოდი / შენიშვნა
                </label>
                <textarea
                  rows={3}
                  value={combinedNotesDisplay || '—'}
                  disabled
                  className={`${textareaBaseClass} leading-relaxed`}
                />
              </div>
            </div>
          )}

          {isEditing && (
            <div className="flex items-center gap-2 pt-2">
              <button
                type="submit"
                data-testid="inspector-save-btn"
                className="flex-1 h-10 px-4 rounded-xl bg-primary-deep hover:opacity-95 text-on-primary-deep text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-opacity cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>შენახვა</span>
              </button>
              <button
                type="button"
                data-testid="inspector-cancel-btn"
                onClick={handleCancelEdit}
                className="h-10 px-4 rounded-xl bg-surface-variant hover:opacity-90 text-on-surface text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-opacity cursor-pointer"
              >
                <X className="w-4 h-4" />
                <span>გაუქმება</span>
              </button>
            </div>
          )}
        </form>

        {/* Client Visit History (Read-Only Section) */}
        {!isCreating && entry && (
          <div className="pt-3 border-t border-outline space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-on-surface uppercase tracking-wide">
                ვიზიტების ისტორია
              </h3>
              <span className="text-[11px] font-semibold text-on-surface-variant tabular-nums">
                სულ {entry.appointments.length}
              </span>
            </div>

            {entry.appointments.length === 0 ? (
              <div className="rounded-xl bg-surface-variant/45 border border-outline/60 px-3 py-4 text-center text-xs text-on-surface-variant">
                ვიზიტების ისტორია ჯერ ცარიელია
              </div>
            ) : (
              <div className="space-y-2">
                {entry.appointments.slice(0, 8).map((apt) => (
                  <div
                    key={apt.id}
                    className="rounded-xl bg-surface border border-outline/80 px-3 py-2.5 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-on-surface tabular-nums">
                        {formatBookingDateShortKa(apt.date, todayIso)}
                      </span>
                      <span className="text-xs font-bold text-primary-deep tabular-nums">
                        {apt.price} ₾
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[11px] text-on-surface-variant">
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Clock className="w-3 h-3 shrink-0" />
                        {minutesToTime(apt.startMinutes)}–
                        {minutesToTime(apt.startMinutes + apt.totalDurationMinutes)}
                      </span>
                      <span
                        className={`font-semibold ${
                          apt.status === 'completed' ? 'text-fits' : 'text-primary-deep'
                        }`}
                      >
                        {apt.status === 'completed' ? 'დასრულებული' : 'დაგეგმილი'}
                      </span>
                    </div>
                    {apt.serviceNames.length > 0 && (
                      <p className="text-[11px] text-on-surface-variant truncate">
                        {apt.serviceNames.join(', ')}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
