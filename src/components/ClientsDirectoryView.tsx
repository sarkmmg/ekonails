import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  CalendarPlus,
  ChevronDown,
  ChevronRight,
  LayoutGrid,
  List,
  MapPin,
  MessageCircle,
  Phone,
  Plus,
  Search,
  Table2,
  Users,
  X,
} from 'lucide-react';
import { Appointment, Client, UserSettings } from '../types';
import { getLocalIsoDate } from '../data/sampleData';
import {
  ClientDirectoryStatus,
  ClientSortKey,
  ClientStatusFilter,
  ClientViewMode,
  computeDirectoryStatusCounts,
  enrichDirectoryClients,
  EnrichedDirectoryClient,
  filterAndSortDirectoryClients,
  formatClientShortLocation,
  getAvailableDistrictOptions,
} from '../utils/clientsDirectory';
import { formatBookingDateShortKa } from '../utils/bookingsFilter';
import { ClientAvatar } from './CommonUI';
import { ClientDetailInspector } from './ClientDetailInspector';
import { CustomSelect } from './CustomSelect';

interface ClientsDirectoryViewProps {
  clients: Client[];
  appointments: Appointment[];
  settings: UserSettings;
  ownerId: string;
  onSaveClient: (
    client: Client,
    isNew: boolean,
    onSaved?: () => void
  ) => Promise<'saved' | 'duplicate' | 'error'> | void;
  onDeleteClient: (client: Client) => void;
  onBookClient: (client: Client) => void;
  onOpenWhatsapp: (phone: string, text: string) => void;
  onOpenDirectChat?: (client: Client) => void;
  unreadByCustomerUid?: Record<string, number>;
  onAutoFetchClientAvatar?: (client: Client) => void;
  onForceRefreshClientAvatar?: (
    client: Client
  ) => Promise<'found' | 'not_found' | 'unavailable' | 'no_api' | 'no_phone'>;
  closeInspectorRef?: React.MutableRefObject<(() => boolean) | null>;
  externalFilter?: { query: string; nonce: number } | null;
}

const STATUS_FILTER_OPTIONS: Array<{ id: ClientStatusFilter; label: string }> = [
  { id: 'all', label: 'ყველა' },
  { id: 'online', label: 'ონლაინ' },
  { id: 'due', label: 'დრო მოუწია' },
  { id: 'active', label: 'აქტიური' },
  { id: 'new', label: 'ახალი' },
];

const SORT_OPTIONS: Array<{ id: ClientSortKey; label: string }> = [
  { id: 'name', label: 'სახელით' },
  { id: 'lastVisit', label: 'ბოლო ვიზიტით' },
  { id: 'visitCount', label: 'ვიზიტების რაოდენობით' },
];

const VIEW_MODE_OPTIONS: Array<{
  id: ClientViewMode;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'cards', label: 'ბარათები', icon: LayoutGrid },
  { id: 'list', label: 'სია', icon: List },
  { id: 'table', label: 'ცხრილი', icon: Table2 },
  { id: 'districts', label: 'უბნებით', icon: Building2 },
];

function getStatusBadgeClass(status: ClientDirectoryStatus): string {
  if (status === 'due') {
    return 'bg-tight-container text-on-tight-container';
  }
  if (status === 'new') {
    return 'bg-primary-container text-on-primary-container';
  }
  return 'bg-fits-container text-on-fits-container';
}

export const ClientsDirectoryView: React.FC<ClientsDirectoryViewProps> = ({
  clients,
  appointments,
  settings,
  ownerId,
  onSaveClient,
  onDeleteClient,
  onBookClient,
  onOpenWhatsapp,
  onOpenDirectChat,
  unreadByCustomerUid,
  onAutoFetchClientAvatar,
  onForceRefreshClientAvatar,
  closeInspectorRef,
  externalFilter,
}) => {
  const todayIso = getLocalIsoDate(0);

  const [search, setSearch] = useState('');
  const [districtFilter, setDistrictFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<ClientStatusFilter>('all');
  const [sortBy, setSortBy] = useState<ClientSortKey>('name');
  const [viewMode, setViewMode] = useState<ClientViewMode>('cards');
  const [collapsedDistrictKeys, setCollapsedDistrictKeys] = useState<Record<string, boolean>>({});
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [selectedClientId, setSelectedClientId] = useState<string | null>(null);
  const [isCreatingNew, setIsCreatingNew] = useState(false);

  // Refresh Online threshold evaluation every 30s so stale presence dots expire cleanly
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  // Sync AI Assistant external search query when dispatched
  useEffect(() => {
    if (!externalFilter) return;
    setSearch(externalFilter.query);
    setDistrictFilter('');
    setStatusFilter('all');
  }, [externalFilter?.nonce, externalFilter?.query]);

  const enrichedAll = useMemo(
    () => enrichDirectoryClients(clients, appointments, settings, todayIso, nowMs),
    [clients, appointments, settings, todayIso, nowMs]
  );

  const districtOptions = useMemo(() => getAvailableDistrictOptions(clients), [clients]);
  const statusCounts = useMemo(() => computeDirectoryStatusCounts(enrichedAll), [enrichedAll]);

  const visibleClients = useMemo(
    () =>
      filterAndSortDirectoryClients(enrichedAll, {
        search,
        district: districtFilter,
        status: statusFilter,
        sortBy,
      }),
    [enrichedAll, search, districtFilter, statusFilter, sortBy]
  );

  const selectedEntry = useMemo<EnrichedDirectoryClient | null>(() => {
    if (!selectedClientId) return null;
    return enrichedAll.find((item) => item.client.id === selectedClientId) || null;
  }, [enrichedAll, selectedClientId]);

  // Clear selection if the user was deleted
  useEffect(() => {
    if (selectedClientId && !selectedEntry) {
      setSelectedClientId(null);
    }
  }, [selectedClientId, selectedEntry]);

  const hasPopupOpen = isCreatingNew || Boolean(selectedEntry);

  // Register hardware back button handler for closing popup modal
  useEffect(() => {
    if (!closeInspectorRef) return;
    closeInspectorRef.current = () => {
      if (isCreatingNew || selectedClientId) {
        setIsCreatingNew(false);
        setSelectedClientId(null);
        return true;
      }
      return false;
    };
    return () => {
      if (closeInspectorRef) {
        closeInspectorRef.current = null;
      }
    };
  }, [closeInspectorRef, isCreatingNew, selectedClientId]);

  const handleSelectClient = (clientId: string) => {
    setIsCreatingNew(false);
    setSelectedClientId(clientId);
  };

  const handleStartNewClient = () => {
    setSelectedClientId(null);
    setIsCreatingNew(true);
  };

  const handleClosePopup = () => {
    setIsCreatingNew(false);
    setSelectedClientId(null);
  };

  const hasActiveFilters = Boolean(search.trim() || districtFilter || statusFilter !== 'all');

  const resetFilters = () => {
    setSearch('');
    setDistrictFilter('');
    setStatusFilter('all');
  };

  return (
    <div className="w-full min-w-0 max-w-full overflow-x-hidden" data-testid="clients-directory-view">
      {/* Unified Compact Catalog (stays mounted behind popup so scroll position is preserved on Web & Mobile) */}
      <section aria-label="მომხმარებლების სია" className="w-full min-w-0 max-w-full space-y-4">
        {/* Page Header */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 min-w-0 max-w-full">
          <div className="min-w-0 flex-1 basis-[220px]">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-[20px] md:text-[22px] font-bold tracking-tight text-on-surface leading-tight">
                მომხმარებლები
              </h1>
              <span className="px-2 py-0.5 rounded-lg bg-surface-variant text-on-surface-variant text-xs font-semibold tabular-nums shrink-0">
                {visibleClients.length}
                {visibleClients.length !== enrichedAll.length ? ` / ${enrichedAll.length}` : ''}
              </span>
            </div>
            <p className="text-xs sm:text-[13px] text-on-surface-variant mt-0.5 leading-snug break-words">
              მომხმარებლების ბაზა, ფილტრები და დაცული პროფილის მართვა
            </p>
          </div>

          <button
            type="button"
            onClick={handleStartNewClient}
            data-testid="add-client-directory-btn"
            className="h-10 px-3.5 rounded-xl bg-primary-deep hover:opacity-95 text-on-primary-deep text-xs sm:text-[13px] font-semibold inline-flex items-center gap-1.5 shadow-[0_2px_8px_rgba(158,82,66,0.22)] active:scale-[0.99] transition-all cursor-pointer shrink-0 max-w-full whitespace-nowrap"
          >
            <Plus className="w-4 h-4 stroke-[2.5] shrink-0" />
            <span>ახალი მომხმარებელი</span>
          </button>
        </div>

        {/* Search, Filters & 3 View Modes Toolbar */}
        <div className="bg-surface-card border border-outline rounded-2xl p-3 sm:p-3.5 space-y-3 min-w-0 max-w-full overflow-hidden">
          {/* Row 1: Search + District + Sort */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 min-w-0">
            {/* Search Input */}
            <div className="relative min-w-0 lg:col-span-6">
              <Search className="w-4 h-4 text-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="ძებნა სახელით, ნომრით, ელფოსტით ან მისამართით..."
                aria-label="მომხმარებლის ძებნა"
                data-testid="clients-search-input"
                className="w-full min-w-0 h-10 pl-9 pr-8 rounded-xl bg-surface border border-outline text-sm text-on-surface placeholder:text-on-surface-variant/75 focus:outline-none focus:border-primary-deep transition-colors"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="ძებნის გასუფთავება"
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 rounded-lg hover:bg-surface-variant flex items-center justify-center text-on-surface-variant cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* District / City Dropdown + Sort Selector */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:contents gap-2 min-w-0">
              <div className="min-w-0 lg:col-span-3">
                <CustomSelect
                  value={districtFilter}
                  onChange={setDistrictFilter}
                  ariaLabel="უბნის ფილტრი"
                  testId="clients-district-filter"
                  size="sm"
                  triggerClassName="h-10"
                  options={[
                    { value: '', label: 'ყველა უბანი' },
                    ...districtOptions.map((district) => ({
                      value: district,
                      label: district,
                    })),
                  ]}
                />
              </div>

              {/* Sort Selector */}
              <div className="min-w-0 lg:col-span-3">
                <CustomSelect
                  value={sortBy}
                  onChange={(val) => setSortBy(val as ClientSortKey)}
                  ariaLabel="დალაგება"
                  testId="clients-sort-select"
                  size="sm"
                  triggerClassName="h-10"
                  options={SORT_OPTIONS.map((opt) => ({
                    value: opt.id,
                    label: opt.label,
                  }))}
                />
              </div>
            </div>
          </div>

          {/* Row 2: Status Filter Tabs + 3 View Modes Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 min-w-0">
            {/* Status Filter */}
            <div
              role="tablist"
              aria-label="სტატუსის ფილტრი"
              className="flex flex-wrap items-center gap-1.5 min-w-0"
            >
              {STATUS_FILTER_OPTIONS.map((opt) => {
                const active = statusFilter === opt.id;
                const count = statusCounts[opt.id];
                const isOnlinePill = opt.id === 'online';
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setStatusFilter(opt.id)}
                    className={`h-8 px-2.5 sm:px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                      active
                        ? isOnlinePill
                          ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/70'
                          : 'bg-[#F9EDE9] dark:bg-[#2B1F1B] text-[#9E5242] dark:text-[#F2B5A7]'
                        : 'bg-surface-variant/65 text-on-surface-variant hover:text-on-surface hover:bg-surface-variant'
                    }`}
                  >
                    {isOnlinePill && (
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          count > 0 ? 'bg-emerald-500' : 'bg-emerald-500/45'
                        }`}
                        aria-hidden="true"
                      />
                    )}
                    <span>{opt.label}</span>
                    <span className="text-[11px] opacity-80 tabular-nums">{count}</span>
                  </button>
                );
              })}
            </div>

            {/* 3 View Modes Switcher */}
            <div
              role="group"
              aria-label="ჩვენების რეჟიმი"
              className="inline-flex flex-wrap items-center p-0.5 rounded-xl bg-surface-variant/80 border border-outline/70 max-w-full"
            >
              {VIEW_MODE_OPTIONS.map((mode) => {
                const Icon = mode.icon;
                const active = viewMode === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    aria-pressed={active}
                    data-testid={`view-mode-${mode.id}`}
                    onClick={() => setViewMode(mode.id)}
                    className={`h-8 px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                      active
                        ? 'bg-surface-card text-on-surface shadow-xs'
                        : 'text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{mode.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Empty State */}
        {visibleClients.length === 0 ? (
          <div className="bg-surface-card border border-outline rounded-2xl px-6 py-12 text-center space-y-3">
            <div className="w-11 h-11 rounded-2xl bg-surface-variant mx-auto flex items-center justify-center text-on-surface-variant">
              <Users className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-bold text-on-surface">
                {hasActiveFilters
                  ? 'ამ ფილტრით მომხმარებელი ვერ მოიძებნა'
                  : 'მომხმარებლების სია ჯერ ცარიელია'}
              </p>
              <p className="text-xs text-on-surface-variant">
                {hasActiveFilters
                  ? 'სცადეთ სხვა საძიებო სიტყვა ან გაასუფთავეთ ფილტრები.'
                  : 'დაამატეთ პირველი მომხმარებელი ზედა ღილაკით.'}
              </p>
            </div>
            {hasActiveFilters ? (
              <button
                type="button"
                onClick={resetFilters}
                className="h-9 px-4 rounded-xl bg-surface-variant text-on-surface text-xs font-semibold hover:opacity-90 transition-opacity cursor-pointer"
              >
                ფილტრების გასუფთავება
              </button>
            ) : (
              <button
                type="button"
                onClick={handleStartNewClient}
                className="h-9 px-4 rounded-xl bg-primary-deep text-on-primary-deep text-xs font-semibold hover:opacity-95 transition-opacity cursor-pointer"
              >
                + ახალი მომხმარებელი
              </button>
            )}
          </div>
        ) : viewMode === 'cards' ? (
          /* 1. COMPACT CARDS VIEW (Unified across Web & Mobile) */
          <div
            data-testid="clients-cards-view"
            className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5 sm:gap-3 min-w-0"
          >
            {visibleClients.map((entry) => {
              const { client } = entry;
              const isSelected = !isCreatingNew && selectedClientId === client.id;
              const canDirectChat = Boolean(client.customerUid && onOpenDirectChat);
              const unreadCount = client.customerUid ? unreadByCustomerUid?.[client.customerUid] || 0 : 0;
              return (
                <div
                  key={client.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => handleSelectClient(client.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleSelectClient(client.id);
                    }
                  }}
                  data-testid={`client-card-${client.id}`}
                  className={`w-full min-w-0 max-w-full overflow-hidden text-left rounded-2xl border p-3.5 transition-all cursor-pointer space-y-2.5 ${
                    isSelected
                      ? 'bg-[#F9EDE9]/55 dark:bg-[#2B1F1B]/70 border-primary-deep'
                      : 'bg-surface-card border-outline hover:border-primary/45'
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div className="relative shrink-0 mt-0.5">
                      <ClientAvatar client={client} name={client.name} size="sm" />
                      {entry.isOnline && (
                        <span
                          title="მომხმარებელი ახლა საიტზეა (ონლაინ)"
                          className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-emerald-500 ring-2 ring-surface-card"
                        />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3 className="text-[13.5px] font-bold text-on-surface leading-snug break-words line-clamp-2">
                        {client.name}
                      </h3>

                      {/* Badges sub-row: never crowds the client's full name */}
                      <div className="flex flex-wrap items-center gap-1.5 mt-1">
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10.5px] font-semibold shrink-0 ${getStatusBadgeClass(
                            entry.directoryStatus
                          )}`}
                        >
                          {entry.statusLabelKa}
                        </span>
                        {(client.source === 'website' || client.customerUid) && (
                          <span
                            title="დარეგისტრირებულია საიტიდან"
                            className="px-1.5 py-0.5 rounded-md bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border border-sky-200/80 dark:border-sky-800/70 text-[10px] font-semibold shrink-0 whitespace-nowrap"
                          >
                            🌐 საიტიდან
                          </span>
                        )}
                        {entry.isOnline && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/70 text-[10px] font-semibold shrink-0 whitespace-nowrap">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                            ონლაინ
                          </span>
                        )}
                      </div>

                      <div className="mt-1.5 flex items-center justify-between gap-2 min-w-0">
                        <p className="text-[11.5px] text-on-surface-variant tabular-nums truncate inline-flex items-center gap-1 min-w-0">
                          <Phone className="w-3 h-3 shrink-0 opacity-75" />
                          <span className="truncate">{client.phone || 'ნომერი არ არის'}</span>
                        </p>
                        {canDirectChat && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenDirectChat?.(client);
                            }}
                            title="პირადი ჩატი მომხმარებელთან"
                            data-testid={`client-direct-chat-${client.id}`}
                            className="relative inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#F9EDE9] dark:bg-[#2B1F1B] hover:bg-[#F3DFD8] dark:hover:bg-[#3A2823] text-[#9E5242] dark:text-[#F2B5A7] border border-[#E7C9C0] dark:border-[#4A322C] text-[11px] font-semibold shrink-0 whitespace-nowrap transition-colors cursor-pointer"
                          >
                            <MessageCircle className="w-3 h-3 shrink-0" />
                            <span>ჩატი</span>
                            {unreadCount > 0 && (
                              <span className="ml-0.5 px-1.5 min-w-[16px] h-4 rounded-full bg-rose-500 text-white text-[10px] font-bold inline-flex items-center justify-center tabular-nums">
                                {unreadCount > 9 ? '9+' : unreadCount}
                              </span>
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-[11.5px] text-on-surface-variant pt-2 border-t border-outline/70 min-w-0">
                    <span className="inline-flex items-center gap-1 min-w-0 truncate">
                      <MapPin className="w-3 h-3 shrink-0 text-primary-deep/80" />
                      <span className="truncate">{formatClientShortLocation(client)}</span>
                    </span>
                    <span className="tabular-nums shrink-0 font-medium">
                      {entry.effectiveLastVisitDate
                        ? formatBookingDateShortKa(entry.effectiveLastVisitDate, todayIso)
                        : `${entry.visitCount} ვიზიტი`}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        ) : viewMode === 'list' ? (
          /* 2. COMPACT LIST VIEW */
          <div
            data-testid="clients-list-view"
            className="bg-surface-card border border-outline rounded-2xl divide-y divide-outline/80 overflow-hidden"
          >
            {visibleClients.map((entry) => {
              const { client } = entry;
              const isSelected = !isCreatingNew && selectedClientId === client.id;
              const canDirectChat = Boolean(client.customerUid && onOpenDirectChat);
              const unreadCount = client.customerUid ? unreadByCustomerUid?.[client.customerUid] || 0 : 0;
              return (
                <div
                  key={client.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => handleSelectClient(client.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleSelectClient(client.id);
                    }
                  }}
                  data-testid={`client-list-row-${client.id}`}
                  className={`w-full text-left px-3.5 py-2.5 flex items-center gap-3 transition-colors cursor-pointer min-w-0 ${
                    isSelected
                      ? 'bg-[#F9EDE9]/65 dark:bg-[#2B1F1B]/75'
                      : 'hover:bg-surface-variant/45'
                  }`}
                >
                  <div className="relative shrink-0">
                    <ClientAvatar client={client} name={client.name} size="sm" />
                    {entry.isOnline && (
                      <span
                        title="ონლაინ"
                        className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-surface-card"
                      />
                    )}
                  </div>
                  <div className="min-w-0 flex-1 grid grid-cols-1 sm:grid-cols-12 items-center gap-1 sm:gap-3">
                    <div className="sm:col-span-4 min-w-0">
                      <span className="block text-sm font-semibold text-on-surface truncate">
                        {client.name}
                      </span>
                      <div className="flex flex-wrap items-center gap-1 mt-0.5">
                        {(client.source === 'website' || client.customerUid) && (
                          <span className="px-1.5 py-0.5 rounded-md bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border border-sky-200/80 dark:border-sky-800/70 text-[10px] font-semibold shrink-0 whitespace-nowrap">
                            🌐 საიტიდან
                          </span>
                        )}
                        {entry.isOnline && (
                          <span className="px-1.5 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[10px] font-semibold shrink-0 whitespace-nowrap">
                            ონლაინ
                          </span>
                        )}
                      </div>
                    </div>
                    <span className="sm:col-span-3 text-xs text-on-surface-variant tabular-nums truncate">
                      {client.phone || '—'}
                    </span>
                    <span className="hidden sm:block sm:col-span-3 text-xs text-on-surface-variant truncate">
                      {formatClientShortLocation(client)}
                    </span>
                    <span className="hidden sm:block sm:col-span-2 text-xs text-on-surface-variant tabular-nums text-right">
                      {entry.visitCount} ვიზიტი
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {canDirectChat && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenDirectChat?.(client);
                        }}
                        title="პირადი ჩატი"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#F9EDE9] dark:bg-[#2B1F1B] text-[#9E5242] dark:text-[#F2B5A7] border border-[#E7C9C0] dark:border-[#4A322C] text-[11px] font-semibold whitespace-nowrap cursor-pointer"
                      >
                        <MessageCircle className="w-3 h-3" />
                        <span className="hidden sm:inline">ჩატი</span>
                        {unreadCount > 0 && (
                          <span className="px-1 min-w-[15px] h-4 rounded-full bg-rose-500 text-white text-[10px] font-bold inline-flex items-center justify-center">
                            {unreadCount}
                          </span>
                        )}
                      </button>
                    )}
                    <span
                      className={`px-2 py-0.5 rounded-md text-[11px] font-semibold shrink-0 ${getStatusBadgeClass(
                        entry.directoryStatus
                      )}`}
                    >
                      {entry.statusLabelKa}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        ) : viewMode === 'districts' ? (
          /* 4. GROUPED BY DISTRICTS VIEW */
          (() => {
            const groupedMap = new Map<string, EnrichedDirectoryClient[]>();
            for (const entry of visibleClients) {
              const cityText = entry.client.city?.trim() || '';
              const districtText = entry.client.district?.trim() || '';
              let groupLabel = 'მისამართის გარეშე';
              if (cityText && districtText) {
                groupLabel = `${cityText} · ${districtText}`;
              } else if (districtText) {
                groupLabel = districtText;
              } else if (cityText) {
                groupLabel = cityText;
              }
              const list = groupedMap.get(groupLabel);
              if (list) list.push(entry);
              else groupedMap.set(groupLabel, [entry]);
            }

            const districtGroups = Array.from(groupedMap.entries()).sort((a, b) => {
              if (a[0] === 'მისამართის გარეშე') return 1;
              if (b[0] === 'მისამართის გარეშე') return -1;
              if (b[1].length !== a[1].length) return b[1].length - a[1].length;
              return a[0].localeCompare(b[0], 'ka');
            });

            return (
              <div
                data-testid="clients-districts-view"
                className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 items-start"
              >
                {districtGroups.map(([groupLabel, groupEntries]) => {
                  const isCollapsed = Boolean(collapsedDistrictKeys[groupLabel]);
                  return (
                    <div
                      key={groupLabel}
                      className="rounded-2xl bg-surface-card border border-outline overflow-hidden shadow-[0_1px_2px_rgba(44,34,30,0.03)]"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setCollapsedDistrictKeys((prev) => ({
                            ...prev,
                            [groupLabel]: !prev[groupLabel],
                          }))
                        }
                        className="w-full px-3.5 py-2.5 bg-surface-variant/45 hover:bg-surface-variant/75 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <MapPin className="w-4 h-4 text-primary-deep shrink-0" />
                          <span className="text-sm font-bold text-on-surface truncate">
                            {groupLabel}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="px-2 py-0.5 rounded-full bg-primary-container/80 text-primary-deep text-[11px] font-bold tabular-nums">
                            {groupEntries.length}
                          </span>
                          {isCollapsed ? (
                            <ChevronRight className="w-4 h-4 text-on-surface-variant" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-on-surface-variant" />
                          )}
                        </div>
                      </button>

                      {!isCollapsed && (
                        <div className="divide-y divide-outline/75">
                          {groupEntries.map((entry) => {
                            const { client } = entry;
                            const isSelected = !isCreatingNew && selectedClientId === client.id;
                            const canDirectChat = Boolean(client.customerUid && onOpenDirectChat);
                            const unreadCount = client.customerUid
                              ? unreadByCustomerUid?.[client.customerUid] || 0
                              : 0;
                            return (
                              <div
                                key={client.id}
                                role="button"
                                tabIndex={0}
                                onClick={() => handleSelectClient(client.id)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    handleSelectClient(client.id);
                                  }
                                }}
                                data-testid={`client-district-row-${client.id}`}
                                className={`px-3.5 py-2.5 flex items-center justify-between gap-2.5 transition-colors cursor-pointer ${
                                  isSelected
                                    ? 'bg-[#F9EDE9]/65 dark:bg-[#2B1F1B]/75'
                                    : 'hover:bg-surface-variant/40'
                                }`}
                              >
                                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                  <div className="relative shrink-0">
                                    <ClientAvatar client={client} name={client.name} size="sm" />
                                    {entry.isOnline && (
                                      <span
                                        title="ონლაინ"
                                        className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-surface-card"
                                      />
                                    )}
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-1.5 min-w-0">
                                      <span className="text-sm font-semibold text-on-surface truncate">
                                        {client.name}
                                      </span>
                                      <span
                                        className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold shrink-0 ${getStatusBadgeClass(
                                          entry.directoryStatus
                                        )}`}
                                      >
                                        {entry.statusLabelKa}
                                      </span>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-on-surface-variant mt-0.5">
                                      {client.street?.trim() && (
                                        <span className="truncate max-w-[200px]">
                                          {client.street.trim()}
                                          {client.apartment?.trim() ? `, ${client.apartment.trim()}` : ''}
                                        </span>
                                      )}
                                      {client.phone && (
                                        <span className="tabular-nums shrink-0">{client.phone}</span>
                                      )}
                                    </div>
                                  </div>
                                </div>

                                <div className="flex items-center gap-1 shrink-0">
                                  {canDirectChat && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onOpenDirectChat?.(client);
                                      }}
                                      title="პირადი ჩატი"
                                      className="inline-flex items-center gap-1 h-7 px-2 rounded-lg bg-[#F9EDE9] dark:bg-[#2B1F1B] text-[#9E5242] dark:text-[#F2B5A7] border border-[#E7C9C0] dark:border-[#4A322C] text-[11px] font-semibold cursor-pointer"
                                    >
                                      <MessageCircle className="w-3 h-3" />
                                      {unreadCount > 0 && (
                                        <span className="px-1 min-w-[14px] h-3.5 rounded-full bg-rose-500 text-white text-[9.5px] font-bold inline-flex items-center justify-center">
                                          {unreadCount}
                                        </span>
                                      )}
                                    </button>
                                  )}
                                  {client.phone && (
                                    <a
                                      href={`tel:${client.phone.replace(/[^\d+]/g, '')}`}
                                      onClick={(e) => e.stopPropagation()}
                                      title="დარეკვა"
                                      className="w-7 h-7 rounded-lg bg-surface-variant/80 hover:bg-primary-container hover:text-primary-deep text-on-surface-variant inline-flex items-center justify-center transition-colors"
                                    >
                                      <Phone className="w-3.5 h-3.5" />
                                    </a>
                                  )}
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onBookClient(client);
                                    }}
                                    title="ვიზიტის ჩაწერა"
                                    className="w-7 h-7 rounded-lg bg-primary-container/80 hover:bg-primary-deep hover:text-on-primary-deep text-primary-deep inline-flex items-center justify-center transition-colors cursor-pointer"
                                  >
                                    <CalendarPlus className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })()
        ) : (
          /* 3. STRUCTURED TABLE VIEW */
          <div
            data-testid="clients-table-view"
            className="bg-surface-card border border-outline rounded-2xl overflow-hidden"
          >
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-outline bg-surface-variant/45 text-[11px] font-semibold uppercase tracking-wide text-on-surface-variant">
                    <th className="py-2.5 px-3">სახელი</th>
                    <th className="py-2.5 px-2.5">ტელეფონი</th>
                    <th className="py-2.5 px-2.5">უბანი / მისამართი</th>
                    <th className="py-2.5 px-2 text-right">ვიზიტები</th>
                    <th className="py-2.5 px-2.5">ბოლო ვიზიტი</th>
                    <th className="py-2.5 px-3 text-right">სტატუსი</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline/75 text-xs">
                  {visibleClients.map((entry) => {
                    const { client } = entry;
                    const isSelected = !isCreatingNew && selectedClientId === client.id;
                    const canDirectChat = Boolean(client.customerUid && onOpenDirectChat);
                    const unreadCount = client.customerUid ? unreadByCustomerUid?.[client.customerUid] || 0 : 0;
                    return (
                      <tr
                        key={client.id}
                        onClick={() => handleSelectClient(client.id)}
                        data-testid={`client-table-row-${client.id}`}
                        className={`transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-[#F9EDE9]/65 dark:bg-[#2B1F1B]/75'
                            : 'hover:bg-surface-variant/40'
                        }`}
                      >
                        <td className="py-2.5 px-3 font-semibold text-on-surface whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <div className="relative shrink-0">
                              <ClientAvatar client={client} name={client.name} size="sm" />
                              {entry.isOnline && (
                                <span
                                  title="ონლაინ"
                                  className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-surface-card"
                                />
                              )}
                            </div>
                            <span className="truncate max-w-[180px]">{client.name}</span>
                            {(client.source === 'website' || client.customerUid) && (
                              <span className="px-1.5 py-0.5 rounded-md bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border border-sky-200/80 dark:border-sky-800/70 text-[10px] font-semibold shrink-0 whitespace-nowrap">
                                🌐 საიტიდან
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 px-2.5 text-on-surface-variant tabular-nums whitespace-nowrap">
                          {client.phone || '—'}
                        </td>
                        <td className="py-2.5 px-2.5 text-on-surface-variant truncate max-w-[230px]">
                          {formatClientShortLocation(client)}
                        </td>
                        <td className="py-2.5 px-2 text-right font-semibold text-on-surface tabular-nums whitespace-nowrap">
                          {entry.visitCount}
                        </td>
                        <td className="py-2.5 px-2.5 text-on-surface-variant tabular-nums whitespace-nowrap">
                          {entry.effectiveLastVisitDate
                            ? formatBookingDateShortKa(entry.effectiveLastVisitDate, todayIso)
                            : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {canDirectChat && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onOpenDirectChat?.(client);
                                }}
                                title="პირადი ჩატი"
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#F9EDE9] dark:bg-[#2B1F1B] text-[#9E5242] dark:text-[#F2B5A7] border border-[#E7C9C0] dark:border-[#4A322C] text-[10.5px] font-semibold cursor-pointer"
                              >
                                <MessageCircle className="w-3 h-3" />
                                <span>ჩატი</span>
                                {unreadCount > 0 && (
                                  <span className="px-1 rounded-full bg-rose-500 text-white text-[9.5px] font-bold">
                                    {unreadCount}
                                  </span>
                                )}
                              </button>
                            )}
                            <span
                              className={`inline-block px-2 py-0.5 rounded-md text-[11px] font-semibold ${getStatusBadgeClass(
                                entry.directoryStatus
                              )}`}
                            >
                              {entry.statusLabelKa}
                            </span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* Rich Safe Popup Profile Modal (Web: Centered Modal | Mobile: Slide-Up Bottom Sheet) */}
      {hasPopupOpen && (
        <ClientDetailInspector
          entry={isCreatingNew ? null : selectedEntry}
          isCreating={isCreatingNew}
          ownerId={ownerId}
          settings={settings}
          todayIso={todayIso}
          onClose={handleClosePopup}
          onSaveClient={onSaveClient}
          onDeleteClient={onDeleteClient}
          onBookClient={onBookClient}
          onOpenWhatsapp={onOpenWhatsapp}
          onAutoFetchClientAvatar={onAutoFetchClientAvatar}
          onForceRefreshClientAvatar={onForceRefreshClientAvatar}
          onClientCreated={(newId) => {
            setIsCreatingNew(false);
            setSelectedClientId(newId);
          }}
        />
      )}
    </div>
  );
};
