import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarPlus,
  Camera,
  Check,
  Clock,
  KeyRound,
  Loader2,
  Lock,
  MapPin,
  MessageCircle,
  Pencil,
  Phone,
  RefreshCw,
  Repeat,
  Sparkles,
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
import { getClientEffectiveInterval } from '../utils/smartScheduling';
import {
  isDurationUnknown,
  isPriceUnknown,
  isServiceUnknown,
  isTimeUnknown,
  TBD_BADGE_LABELS,
} from '../utils/flexibleBooking';
import { fetchPlaceAutocomplete } from '../services/routing';
import {
  fetchWhatsAppAvatar,
  normalizeWaAvatarApiUrl,
} from '../services/whatsappAvatar';
import {
  compressImageToAvatarDataUrl,
  getClientAvatarSrc,
} from '../utils/avatarUtils';
import { buildExactGoogleMapsSearchUrl } from '../utils/uiHelpers';
import {
  ClientAvatar,
  LocationAutocompleteInput,
} from './CommonUI';
import { CustomSelect } from './CustomSelect';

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
  onAutoFetchClientAvatar?: (client: Client) => void;
  onForceRefreshClientAvatar?: (
    client: Client
  ) => Promise<'found' | 'not_found' | 'unavailable' | 'no_api' | 'no_phone'>;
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
  avatarDataUrl: string;
  avatarUpdatedAt?: number;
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
      avatarDataUrl: '',
      avatarUpdatedAt: undefined,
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
    avatarDataUrl: client.avatarDataUrl || '',
    avatarUpdatedAt: client.avatarUpdatedAt,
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
  onAutoFetchClientAvatar,
  onForceRefreshClientAvatar,
  onClientCreated,
}) => {
  const client = entry?.client || null;
  const [isEditing, setIsEditing] = useState<boolean>(isCreating);
  const [draft, setDraft] = useState<ClientFormDraft>(() => buildDraftFromClient(client));
  const [validationError, setValidationError] = useState<string | null>(null);
  const [avatarBusy, setAvatarBusy] = useState<'idle' | 'upload' | 'whatsapp'>('idle');
  const [avatarNotice, setAvatarNotice] = useState<{
    text: string;
    tone: 'info' | 'error';
  } | null>(null);
  const avatarFileInputRef = useRef<HTMLInputElement | null>(null);

  // Lock background scroll and allow Escape key to close popup
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  // Reset form & strictly re-lock to Read-Only whenever selected user changes
  useEffect(() => {
    setDraft(buildDraftFromClient(client));
    setIsEditing(isCreating);
    setValidationError(null);
    setAvatarNotice(null);
    setAvatarBusy('idle');
  }, [client?.id, isCreating, client?.updatedAt]);

  // Sync newly auto-fetched avatar into draft silently while Read-Only
  useEffect(() => {
    if (!client || isEditing) return;
    setDraft((prev) => {
      if (
        prev.avatarDataUrl === (client.avatarDataUrl || '') &&
        prev.avatarUpdatedAt === client.avatarUpdatedAt
      ) {
        return prev;
      }
      return {
        ...prev,
        avatarDataUrl: client.avatarDataUrl || '',
        avatarUpdatedAt: client.avatarUpdatedAt,
      };
    });
  }, [client?.avatarDataUrl, client?.avatarUpdatedAt, isEditing, client]);

  // Silent 1-time (14-day cached) WhatsApp avatar lookup when opening a user profile
  useEffect(() => {
    if (isCreating || !client || !onAutoFetchClientAvatar) return;
    onAutoFetchClientAvatar(client);
  }, [client?.id, isCreating, onAutoFetchClientAvatar]);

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

  const recurringWindow = useMemo(() => {
    if (!client) {
      return {
        minDays: settings.recurringMinDays || 20,
        maxDays: settings.recurringMaxDays || 25,
      };
    }
    return getClientEffectiveInterval(client, settings);
  }, [client, settings]);

  const recurringLabel =
    recurringWindow.minDays === recurringWindow.maxDays
      ? `${recurringWindow.minDays} დღე`
      : `${recurringWindow.minDays}–${recurringWindow.maxDays} დღე`;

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

    const nextClient: Client =
      client && !isCreating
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
            avatarDataUrl: draft.avatarDataUrl,
            avatarUpdatedAt: draft.avatarUpdatedAt,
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
            avatarDataUrl: draft.avatarDataUrl,
            avatarUpdatedAt: draft.avatarUpdatedAt,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };

    setValidationError(null);
    setAvatarNotice(null);
    onSaveClient(nextClient, isCreating, () => {
      setIsEditing(false);
      if (isCreating) {
        onClientCreated?.(nextClient.id);
      }
    });
  };

  const handleManualAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setAvatarBusy('upload');
    setAvatarNotice(null);
    try {
      const dataUrl = await compressImageToAvatarDataUrl(file);
      setDraft((prev) => ({
        ...prev,
        avatarDataUrl: dataUrl,
        avatarUpdatedAt: Date.now(),
        avatar64: '',
        avatar128: '',
      }));
    } catch (err) {
      setAvatarNotice({
        text: err instanceof Error ? err.message : 'ფოტოს ატვირთვა ვერ მოხერხდა.',
        tone: 'error',
      });
    } finally {
      setAvatarBusy('idle');
    }
  };

  const handleRefreshWhatsAppAvatar = async () => {
    const apiUrl = normalizeWaAvatarApiUrl(settings.waAvatarApiUrl);
    if (!apiUrl) {
      setAvatarNotice({
        text: 'მიუთითეთ WhatsApp ავატარების API მისამართი პარამეტრებში.',
        tone: 'error',
      });
      return;
    }
    const phone = draft.phone.trim();
    if (phone.replace(/\D/g, '').length < 9) {
      setAvatarNotice({
        text: 'ჯერ მიუთითეთ სრული ტელეფონის ნომერი (მინ. 9 ციფრი).',
        tone: 'error',
      });
      return;
    }

    setAvatarBusy('whatsapp');
    setAvatarNotice(null);
    try {
      const result = await fetchWhatsAppAvatar({
        apiUrl,
        apiKey: settings.waAvatarApiKey,
        phone,
        forceRefresh: true,
      });

      if (result.status === 'found') {
        setDraft((prev) => ({
          ...prev,
          avatarDataUrl: result.dataUrl,
          avatarUpdatedAt: result.updatedAt,
          avatar64: '',
          avatar128: '',
        }));
        setAvatarNotice({ text: 'WhatsApp ფოტო განახლდა — დააჭირეთ შენახვას.', tone: 'info' });
      } else if (result.status === 'not_found') {
        setDraft((prev) => ({
          ...prev,
          avatarUpdatedAt: result.updatedAt,
        }));
        setAvatarNotice({
          text: 'WhatsApp ფოტო დამალულია ან ვერ მოიძებნა.',
          tone: 'info',
        });
      } else {
        setAvatarNotice({
          text: 'WhatsApp API სერვერთან დაკავშირება ვერ მოხერხდა.',
          tone: 'error',
        });
      }
    } finally {
      setAvatarBusy('idle');
    }
  };

  const handleOneClickRefreshAvatar = async () => {
    if (!client || !onForceRefreshClientAvatar) return;
    setAvatarBusy('whatsapp');
    setAvatarNotice(null);
    try {
      const status = await onForceRefreshClientAvatar(client);
      if (status === 'found') {
        setAvatarNotice({ text: 'ავატარი განახლდა WhatsApp-იდან ✓', tone: 'info' });
      } else if (status === 'not_found') {
        setAvatarNotice({
          text: 'WhatsApp ფოტო დამალულია ან ვერ მოიძებნა.',
          tone: 'info',
        });
      } else if (status === 'no_api') {
        setAvatarNotice({
          text: 'მიუთითეთ WhatsApp ავატარების API მისამართი პარამეტრებში.',
          tone: 'error',
        });
      } else if (status === 'no_phone') {
        setAvatarNotice({
          text: 'ჯერ მიუთითეთ სრული ტელეფონის ნომერი (მინ. 9 ციფრი).',
          tone: 'error',
        });
      } else {
        setAvatarNotice({
          text: 'სერვერთან დაკავშირება ვერ მოხერხდა — სცადეთ მოგვიანებით.',
          tone: 'error',
        });
      }
    } finally {
      setAvatarBusy('idle');
    }
  };

  const handleClearAvatar = () => {
    setAvatarNotice(null);
    setDraft((prev) => ({
      ...prev,
      avatarDataUrl: '',
      avatar64: '',
      avatar128: '',
      avatarUpdatedAt: Date.now(),
    }));
  };

  const handleAddOrderForUser = () => {
    if (!client) return;
    onClose();
    onBookClient(client);
  };

  const hasDraftPhoto = Boolean(
    getClientAvatarSrc({
      avatarDataUrl: draft.avatarDataUrl,
      avatar64: draft.avatar64,
      avatar128: draft.avatar128,
    })
  );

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

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="მომხმარებლის პროფილი"
      data-testid="client-profile-popup-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-end md:items-center justify-center md:p-5"
    >
      <div
        data-testid="client-detail-inspector"
        data-readonly={isEditing ? 'false' : 'true'}
        className="w-full md:max-w-[560px] max-h-[90vh] md:max-h-[88vh] bg-surface-card border-t md:border border-outline rounded-t-2xl md:rounded-2xl shadow-2xl overflow-hidden flex flex-col"
      >
        {/* Mobile bottom-sheet subtle handle bar */}
        <div className="md:hidden pt-2 pb-0.5 flex justify-center shrink-0 bg-surface-card">
          <div className="w-10 h-1 rounded-full bg-outline" />
        </div>

        {/* Sticky Top Header */}
        <div className="px-4 py-3 border-b border-outline flex items-center justify-between gap-2 bg-surface-card shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            {!isCreating && !isEditing && (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-on-surface-variant bg-surface-variant/80 px-2.5 py-1 rounded-lg whitespace-nowrap">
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
              data-testid="inspector-close-btn"
              className="w-8 h-8 rounded-lg bg-surface-variant/80 hover:bg-surface-variant text-on-surface-variant hover:text-on-surface flex items-center justify-center transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* Profile Summary Header (Existing User) */}
          {!isCreating && client && entry && (
            <div className="space-y-3.5">
              <div className="flex items-center gap-3.5">
                <div className="relative shrink-0">
                  <ClientAvatar client={client} name={client.name} size="lg" />
                  {!isEditing && avatarBusy === 'whatsapp' && (
                    <div className="absolute inset-0 rounded-full bg-black/45 flex items-center justify-center">
                      <Loader2 className="w-5 h-5 text-white animate-spin" />
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h2 className="text-[17px] font-bold text-on-surface truncate leading-snug">
                      {client.name}
                    </h2>
                    {(client.source === 'website' || client.customerUid) && (
                      <span className="px-2 py-0.5 rounded-md bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border border-sky-200/80 dark:border-sky-800/70 text-[10.5px] font-semibold whitespace-nowrap">
                        🌐 საიტიდან
                      </span>
                    )}
                  </div>
                  {client.email && (
                    <p className="text-[11.5px] text-on-surface-variant truncate">
                      {client.email}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${statusToneClass}`}
                    >
                      {entry.statusLabelKa}
                    </span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-surface-variant text-on-surface-variant text-[11px] font-semibold tabular-nums">
                      <Repeat className="w-3 h-3 text-primary-deep shrink-0" />
                      <span>{recurringLabel}</span>
                    </span>
                    <span className="text-xs text-on-surface-variant tabular-nums font-medium">
                      • {entry.visitCount} ვიზიტი
                    </span>
                  </div>
                </div>
              </div>

              {/* Quick Safe Actions (Call, WhatsApp, Map) */}
              {!isEditing && (
                <div className="grid grid-cols-3 gap-2">
                  <a
                    href={phoneDigits ? `tel:${client.phone}` : undefined}
                    aria-disabled={!phoneDigits}
                    onClick={(e) => {
                      if (!phoneDigits) e.preventDefault();
                    }}
                    className={`h-9 px-2.5 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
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
                    className="h-9 px-2.5 rounded-xl border border-outline bg-surface hover:bg-surface-variant text-on-surface text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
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
                    className={`h-9 px-2.5 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                      hasAddressForMap
                        ? 'bg-surface border-outline text-on-surface hover:bg-surface-variant'
                        : 'bg-surface-variant/40 border-outline/50 text-on-surface-variant/60 cursor-not-allowed'
                    }`}
                  >
                    <MapPin className="w-3.5 h-3.5 text-primary-deep shrink-0" />
                    <span>რუკა</span>
                  </a>
                </div>
              )}

              {/* One-click WhatsApp Avatar Force Refresh (Read-Only Mode) */}
              {!isEditing && onForceRefreshClientAvatar && phoneDigits.length >= 9 && (
                <div className="space-y-1.5">
                  <button
                    type="button"
                    data-testid="inspector-readonly-avatar-refresh-btn"
                    disabled={avatarBusy !== 'idle'}
                    onClick={() => void handleOneClickRefreshAvatar()}
                    className="w-full h-9 px-3 rounded-xl border border-outline bg-surface-variant/45 hover:bg-surface-variant text-on-surface text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-55 cursor-pointer"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 text-fits shrink-0 ${
                        avatarBusy === 'whatsapp' ? 'animate-spin' : ''
                      }`}
                    />
                    <span>🔄 ავატარის განახლება</span>
                  </button>
                  {avatarNotice && (
                    <p
                      role={avatarNotice.tone === 'error' ? 'alert' : 'status'}
                      className={`text-[11px] font-semibold text-center leading-snug ${
                        avatarNotice.tone === 'error' ? 'text-conflict' : 'text-on-surface-variant'
                      }`}
                    >
                      {avatarNotice.text}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Structured Details / Edit Form */}
          <form id="client-inspector-form" onSubmit={handleSave} className="space-y-3">
            {isEditing && (
              <div className="rounded-2xl bg-surface-variant/55 border border-outline/75 p-3.5 flex flex-col items-center gap-2.5">
                <div className="relative">
                  <ClientAvatar
                    client={{
                      customAvatar: client?.customAvatar,
                      avatarDataUrl: draft.avatarDataUrl,
                      avatar64: draft.avatar64,
                      avatar128: draft.avatar128,
                      photoURL: client?.photoURL,
                    }}
                    name={draft.name || 'მომხმარებელი'}
                    size="lg"
                  />
                  {avatarBusy !== 'idle' && (
                    <div className="absolute inset-0 rounded-full bg-black/45 flex items-center justify-center">
                      <Loader2 className="w-5 h-5 text-white animate-spin" />
                    </div>
                  )}
                  {hasDraftPhoto && avatarBusy === 'idle' && (
                    <button
                      type="button"
                      data-testid="avatar-clear-btn"
                      onClick={handleClearAvatar}
                      aria-label="ფოტოს წაშლა"
                      title="ფოტოს გასუფთავება"
                      className="absolute -top-1 -right-1 w-6 h-6 rounded-full bg-surface-card border border-outline text-on-surface-variant hover:text-conflict hover:border-conflict/50 flex items-center justify-center shadow-xs transition-colors cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <input
                  ref={avatarFileInputRef}
                  type="file"
                  accept="image/*"
                  data-testid="avatar-file-input"
                  aria-label="ფოტოს ატვირთვა"
                  onChange={(e) => void handleManualAvatarUpload(e)}
                  className="sr-only"
                />

                <div className="flex flex-wrap items-center justify-center gap-2 w-full">
                  <button
                    type="button"
                    data-testid="avatar-upload-btn"
                    disabled={avatarBusy !== 'idle'}
                    onClick={() => avatarFileInputRef.current?.click()}
                    className="h-8 px-2.5 rounded-xl bg-surface-card border border-outline hover:bg-surface-variant text-on-surface text-[11.5px] font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-55 cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5 text-primary-deep shrink-0" />
                    <span>ფოტოს ატვირთვა</span>
                  </button>

                  <button
                    type="button"
                    data-testid="avatar-wa-refresh-btn"
                    disabled={avatarBusy !== 'idle'}
                    onClick={() => void handleRefreshWhatsAppAvatar()}
                    className="h-8 px-2.5 rounded-xl bg-surface-card border border-outline hover:bg-surface-variant text-on-surface text-[11.5px] font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-55 cursor-pointer"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 text-fits shrink-0 ${
                        avatarBusy === 'whatsapp' ? 'animate-spin' : ''
                      }`}
                    />
                    <span>🔄 ავატარის განახლება</span>
                  </button>
                </div>

                {avatarNotice && (
                  <p
                    role={avatarNotice.tone === 'error' ? 'alert' : 'status'}
                    className={`text-[11px] font-semibold text-center leading-snug ${
                      avatarNotice.tone === 'error' ? 'text-conflict' : 'text-on-surface-variant'
                    }`}
                  >
                    {avatarNotice.text}
                  </p>
                )}
              </div>
            )}

            {validationError && (
              <div
                role="alert"
                className="px-3 py-2 rounded-xl bg-conflict-container text-conflict text-xs font-semibold"
              >
                {validationError}
              </div>
            )}

            {isEditing && (
              <div>
                <label className="block text-[11px] font-semibold text-on-surface-variant mb-1">
                  სახელი და გვარი <span className="text-conflict">*</span>
                </label>
                <input
                  type="text"
                  value={draft.name}
                  onChange={(e) => setDraft((p) => ({ ...p, name: e.target.value }))}
                  placeholder="მაგ: სახელი (უბანი)"
                  className={inputBaseClass}
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-on-surface-variant mb-1">
                  ტელეფონი
                </label>
                <input
                  type="tel"
                  value={draft.phone || (isEditing ? '' : '—')}
                  disabled={!isEditing}
                  onChange={(e) => setDraft((p) => ({ ...p, phone: e.target.value }))}
                  placeholder="+995 599 12 34 56"
                  className={`${inputBaseClass} tabular-nums`}
                />
              </div>

              {isEditing ? (
                <div>
                  <label className="block text-[11px] font-semibold text-on-surface-variant mb-1">
                    სტატუსი
                  </label>
                  <CustomSelect
                    ariaLabel="სტატუსი"
                    size="sm"
                    triggerClassName="h-10 bg-surface-card"
                    value={draft.status}
                    onChange={(val) =>
                      setDraft((p) => ({ ...p, status: val as ClientStatus }))
                    }
                    options={CLIENT_STATUS_OPTIONS.map((opt) => ({
                      value: opt.value,
                      label: opt.label,
                    }))}
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-[11px] font-semibold text-on-surface-variant mb-1">
                    ბოლო ვიზიტი
                  </label>
                  <input
                    type="text"
                    value={
                      entry?.effectiveLastVisitDate
                        ? formatBookingDateShortKa(entry.effectiveLastVisitDate, todayIso)
                        : 'ვიზიტი ჯერ არ ჰქონია'
                    }
                    disabled
                    className={`${inputBaseClass} tabular-nums`}
                  />
                </div>
              )}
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
                  label="ზუსტი მისამართი"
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
                  <label className="flex items-center gap-1.5 text-[11px] font-semibold text-on-surface-variant mb-1">
                    <KeyRound className="w-3.5 h-3.5 text-primary-deep" />
                    <span>სადარბაზო / კოდი / პარკინგი</span>
                  </label>
                  <input
                    type="text"
                    value={draft.accessNotes}
                    onChange={(e) => setDraft((p) => ({ ...p, accessNotes: e.target.value }))}
                    placeholder="მაგ: სადარბაზო 2, კოდი 4560#, ეზოს შლაგბაუმი"
                    className={inputBaseClass}
                  />
                </div>

                <div>
                  <label className="flex items-center gap-1.5 text-[11px] font-semibold text-on-surface-variant mb-1">
                    <Sparkles className="w-3.5 h-3.5 text-primary-deep" />
                    <span>პრეფერენციები და შენიშვნები</span>
                  </label>
                  <textarea
                    rows={2}
                    value={draft.nailNotes}
                    onChange={(e) => setDraft((p) => ({ ...p, nailNotes: e.target.value }))}
                    placeholder="სასურველი ფერი, ფორმა, მასალა ან სხვა შენიშვნა..."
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
                    ზუსტი მისამართი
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
                  <label className="flex items-center gap-1.5 text-[11px] font-semibold text-on-surface-variant mb-1">
                    <KeyRound className="w-3.5 h-3.5 text-primary-deep" />
                    <span>სადარბაზო / კოდი / პარკინგი</span>
                  </label>
                  <input
                    type="text"
                    value={draft.accessNotes.trim() || '—'}
                    disabled
                    className={inputBaseClass}
                  />
                </div>

                <div>
                  <label className="flex items-center gap-1.5 text-[11px] font-semibold text-on-surface-variant mb-1">
                    <Sparkles className="w-3.5 h-3.5 text-primary-deep" />
                    <span>პრეფერენციები და შენიშვნები</span>
                  </label>
                  <textarea
                    rows={2}
                    value={draft.nailNotes.trim() || '—'}
                    disabled
                    className={`${textareaBaseClass} leading-relaxed`}
                  />
                </div>
              </div>
            )}
          </form>

          {/* Compact Visit History (Read-Only Section with full Flexible/TBD badges) */}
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
                  {entry.appointments.slice(0, 8).map((apt) => {
                    const unknownTime = isTimeUnknown(apt);
                    const unknownDuration = isDurationUnknown(apt);
                    const unknownService = isServiceUnknown(apt);
                    const unknownPrice = isPriceUnknown(apt);
                    return (
                      <div
                        key={apt.id}
                        className="rounded-xl bg-surface border border-outline/80 px-3 py-2.5 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-on-surface tabular-nums">
                            {formatBookingDateShortKa(apt.date, todayIso)}
                          </span>
                          {unknownPrice ? (
                            <span className="px-2 py-0.5 rounded-md bg-surface-variant text-on-surface-variant text-[10.5px] font-semibold">
                              {TBD_BADGE_LABELS.price}
                            </span>
                          ) : (
                            <span className="text-xs font-bold text-primary-deep tabular-nums">
                              {apt.price} ₾
                            </span>
                          )}
                        </div>
                        <div className="flex items-center justify-between gap-2 text-[11px] text-on-surface-variant">
                          {unknownTime ? (
                            <span className="px-2 py-0.5 rounded-md bg-tight-container/80 text-on-tight-container text-[10.5px] font-semibold">
                              {TBD_BADGE_LABELS.time}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 tabular-nums">
                              <Clock className="w-3 h-3 shrink-0" />
                              {unknownDuration
                                ? minutesToTime(apt.startMinutes)
                                : `${minutesToTime(apt.startMinutes)}–${minutesToTime(
                                    apt.startMinutes + apt.totalDurationMinutes
                                  )}`}
                            </span>
                          )}
                          <span
                            className={`font-semibold shrink-0 ${
                              apt.status === 'completed' ? 'text-fits' : 'text-primary-deep'
                            }`}
                          >
                            {apt.status === 'completed' ? 'დასრულებული' : 'დაგეგმილი'}
                          </span>
                        </div>
                        {unknownService ? (
                          <p className="text-[11px] text-on-surface-variant">
                            {TBD_BADGE_LABELS.service}
                          </p>
                        ) : (
                          <p className="text-[11px] text-on-surface-variant truncate">
                            {apt.serviceNames.join(', ')}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Sticky Action Footer */}
        <div className="px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))] md:pb-3 border-t border-outline bg-surface-card shrink-0">
          {isEditing ? (
            <div className="flex items-center gap-2">
              <button
                type="submit"
                form="client-inspector-form"
                data-testid="inspector-save-btn"
                className="flex-1 h-10 px-4 rounded-xl bg-primary-deep hover:opacity-95 text-on-primary-deep text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-opacity cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>შენახვა</span>
              </button>
              <button
                type="button"
                data-testid="inspector-cancel-btn"
                onClick={handleCancelEdit}
                className="h-10 px-4 rounded-xl bg-surface-variant hover:opacity-90 text-on-surface text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-opacity cursor-pointer"
              >
                <X className="w-4 h-4" />
                <span>გაუქმება</span>
              </button>
            </div>
          ) : (
            client && (
              <button
                type="button"
                onClick={handleAddOrderForUser}
                data-testid="popup-add-order-btn"
                className="w-full h-11 px-4 rounded-xl bg-primary-deep hover:opacity-95 text-on-primary-deep text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-[0_2px_10px_rgba(158,82,66,0.25)] active:scale-[0.99] transition-all cursor-pointer"
              >
                <CalendarPlus className="w-4 h-4 shrink-0" />
                <span>+ შეკვეთის დამატება</span>
              </button>
            )
          )}
        </div>
      </div>
    </div>
  );
};
