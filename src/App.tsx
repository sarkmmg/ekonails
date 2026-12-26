import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import { App as CapApp } from '@capacitor/app';
import { ArrowLeft, Eye, Globe } from 'lucide-react';
import {
  AdminPermissions,
  AiBookingPrefill,
  AiCmsDraft,
  Appointment,
  AssistantAction,
  AssistantMessage,
  BackupFrequency,
  ChatAttachment,
  Client,
  ConfirmDialogConfig,
  CustomerProfile,
  EmailDeliveryStatus,
  GpsAutoCompletedNotice,
  GpsCheckInState,
  GpsCoordinates,
  GpsDelayAlert,
  GpsPermissionsState,
  HomeBaseConfig,
  ParsedNoteItem,
  PublicAiBookingDraft,
  PublicAiConfig,
  PublicBooking,
  PublicPortfolioItem,
  PublicPost,
  ServiceItem,
  SettingsSubPage,
  TabId,
  TelegramConfig,
  TelegramDeliveryStatus,
  ThemeMode,
  UpdateCheckResult,
  UserSettings,
} from './types';
import { ka } from './locales/ka';
import {
  createDefaultAppointments,
  createDefaultClients,
  createDefaultServices,
  createDefaultSettings,
  getLocalIsoDate,
} from './data/sampleData';
import {
  consumeGoogleRedirectResult,
  deleteAppointmentCloud,
  deleteClientCloud,
  deleteExpenseCloud,
  deleteServiceCloud,
  getCalendarAccessToken,
  getCurrentFirebaseUser,
  getFirebaseInstances,
  getGoogleAccessToken,
  loadBackupCloud,
  loadUserSettingsCloud,
  migrateLegacyUserDataToSharedCloud,
  saveAppointmentCloud,
  saveBackupCloud,
  saveClientCloud,
  saveExpenseCloud,
  saveServiceCloud,
  saveUserSettingsCloud,
  SharedExpenseRecord,
  signInCustomerWithGoogle,
  signInWithEmailPassword,
  signInWithGoogle,
  signOutGoogle,
  signUpWithEmailPassword,
  subscribeAuth,
  subscribeSharedExpenses,
  subscribeUserCollections,
  subscribeUserSettingsCloud,
} from './services/firebase';
import {
  clearQrLoginParamFromUrl,
  extractQrLoginSessionIdFromUrl,
  loadRecentAccounts,
  RecentAccount,
  recordRecentAccount,
  resolveQrLoginBackendUrl,
} from './services/qrLogin';
import { QrLoginApprovalModal } from './components/QrLoginComponents';
import { QrScannerModal } from './components/QrScannerModal';
import {
  AdminEditPublicBookingInput,
  checkAndLoadAdminAccess,
  clearAdminPrivateLocalCache,
  createPublicBookingCloud,
  deleteCustomerProfileCloud,
  deletePublicPortfolioItemCloud,
  deletePublicPostCloud,
  loadStoredDeletedClientIds,
  loadStoredHomeBase,
  migrateAndScrubLegacyPublicPrivacyDocsCloud,
  PublicServiceCatalogItem,
  saveAdminChatOnlineCloud,
  saveAdminEmailsCloud,
  saveAdminPermissionsCloud,
  saveCustomerProfileCloud,
  savePublicAiConfigCloud,
  savePublicEmailNotificationSettingsCloud,
  savePublicPortfolioItemCloud,
  savePublicPostCloud,
  savePublicSiteControlsCloud,
  savePublicSiteSettingsCloud,
  savePublicWorkingHoursCloud,
  saveSharedDeletedClientIdsCloud,
  saveSharedGeminiModelCloud,
  saveSharedHomeBaseCloud,
  saveTelegramConfigCloud,
  saveTelegramDeliveryStatusCloud,
  subscribeAdminNotificationSettingsCloud,
  subscribeAllCustomerProfiles,
  subscribeAllPublicBookings,
  subscribeCustomerProfileCloud,
  subscribeMyPublicBookings,
  subscribePublicAiConfig,
  subscribePublicAvailability,
  subscribePublicPortfolio,
  subscribePublicPosts,
  subscribePublicServices,
  subscribePublicSiteSettings,
  subscribeSharedDeletedClientIds,
  subscribeSharedGeminiModel,
  subscribeSharedHomeBase,
  subscribeTelegramConfigCloud,
  subscribeTelegramDeliveryStatusCloud,
  syncCustomerProfileEmailCloud,
  syncCustomerProfileWhatsAppAvatarCloud,
  syncPublicAvailabilityCloud,
  syncPublicServicesCloud,
  adminUpdateCustomerProfileCloud,
  updateCustomerHiddenOrdersCloud,
  updateCustomerPresenceCloud,
  updatePublicBookingByAdminCloud,
  updatePublicBookingStatusCloud,
} from './services/publicSiteFirebase';
import { CUSTOMER_PRESENCE_HEARTBEAT_MS, isCustomerOnline } from './utils/presence';
import {
  buildPublicAvailabilityPayload,
  findNextAvailableIsoDate,
  loadCachedPublicAvailability,
  PublicAvailabilityState,
} from './utils/publicAvailability';
import {
  canStartNativeFirestoreSync,
  NATIVE_UNAUTHORIZED_ADMIN_ERROR,
  resolveNativeAdminGateState,
} from './utils/nativeAdminGate';
import { loadStoredGeminiModel } from './utils/geminiFallback';
import {
  loadLocalLastTelegramStatus,
  notifyTelegramEvent,
} from './services/telegram';
import {
  CustomerEmailEventType,
  loadLocalLastEmailStatus,
  notifyAdminOrderCopyEmails,
  notifyCustomerBookingEmail,
  sanitizeNotificationEmailsList,
} from './services/emailNotifications';
import {
  DEFAULT_TELEGRAM_CONFIG,
  FULL_SUPER_ADMIN_PERMISSIONS,
  SUPER_ADMIN_EMAIL,
  isSuperAdminEmail,
  loadCachedPublicAiConfig,
  loadCachedPublicSiteSettings,
  normalizeGeorgianPhone,
  sanitizeAdminPermissions,
  sanitizePublicSitePermissions,
} from './utils/cmsUtils';
import { formatFirebaseAuthError } from './utils/firebaseConfig';
import {
  createCalendarEvent,
  deleteCalendarEvent,
  updateCalendarEvent,
} from './services/calendar';
import {
  downloadBackupJsonLocally,
  downloadLatestBackupFromGoogleDrive,
  readLocalBackupJsonFile,
  uploadBackupToGoogleDrive,
} from './services/driveBackup';
import { sendAssistantMessage } from './services/assistant';
import {
  fetchWhatsAppAvatar,
  normalizeWaAvatarApiUrl,
  shouldAutoFetchWhatsAppAvatar,
} from './services/whatsappAvatar';
import {
  buildCustomerAvatarLookupMaps,
  loadCachedWaAvatarsByPhone,
  mergeCustomerProfilesIntoClients,
  saveCachedWaAvatarsByPhone,
  WaAvatarCacheMap,
} from './utils/customerProfilesMerge';
import {
  checkGpsAndNotificationPermissions,
  requestCameraPermission,
  requestGpsAndNotificationPermissions,
  requestMicrophonePermission,
  sendLocalNotification,
  startGpsWatch,
} from './services/gpsService';
import { buildAssistantContextSnapshot } from './utils/assistantContext';
import { evaluateGpsTrackingState } from './utils/gpsTracking';
import {
  buildFullBackupPayload,
  EkoNailsBackupPayload,
  formatBackupDateKa,
  isAutoBackupDue,
} from './utils/backupUtils';
import { getClientEffectiveInterval } from './utils/smartScheduling';
import {
  FIX_VIKA_MIGRATION_FLAG,
  buildClientDeletionKeys,
  isClientDeletedByKeys,
  migrateVitaToVika,
  reconcileClientsFromAppointments,
} from './utils/clientReconciler';
import { checkMapsApiStatus } from './services/routing';
import {
  applyOtaBundleWithProgress,
  checkForAppUpdate,
  fetchReleaseHistory,
  getCurrentAppVersion,
  getLocalOrCachedReleases,
  getReleaseForVersion,
  markVersionAsSeen,
  notifyOtaReady,
  OtaProgressState,
  shouldShowPostUpdateModal,
} from './services/updater';
import { getPlatformUpdatePolicy, isNativePlatformSafe, openExternalUrl } from './utils/platform';
import type { ReleaseEntry } from './utils/changelogParser';
import {
  calculateHourlyParking,
  calculateTravelCost,
  minutesToTime,
  resolveLocationCoords,
  timeToMinutes,
  upsertAppointmentInList,
} from './utils/scheduling';
import {
  normalizeUserSettings,
  readStoredTheme,
  SETTINGS_STORAGE_KEY,
  THEME_STORAGE_KEY,
} from './utils/settingsSync';
import {
  detectDuplicateForBooking,
  findClientByPhone,
  getClientScheduledAppointments,
  mergeClientWithIncoming,
  normalizePhoneKey,
} from './utils/phoneMatch';
import {
  containsLegacyDemoData,
  DEFAULT_DAYS_OFF,
  filterOutLegacyDemoRecords,
  isLegacyDemoName,
  isTimeUnknown,
  REAL_SEED_MIGRATION_FLAG,
  shouldMigrateLegacyDemoData,
} from './utils/flexibleBooking';
import {
  DesktopSidebar,
  MobileBottomNav,
  MobileNavigationDrawer,
  TopBar,
} from './components/HeaderAndNav';
import { ScheduleView } from './components/ScheduleView';
import { ClientsDirectoryView } from './components/ClientsDirectoryView';
import { BookingsListView } from './components/BookingsListView';
import { BookingResolutionPayload, BookingSheetModal } from './components/BookingSheetModal';
import { AiImporterView } from './components/AiImporterView';
import { AnalyticsView } from './components/AnalyticsView';
import { SettingsHubView } from './components/SettingsHubView';
import { TransportSettingsView } from './components/TransportSettingsView';
import { ServicesSettingsView } from './components/ServicesSettingsView';
import {
  ChangelogHistoryView,
  PostUpdateWhatsNewModal,
  UpdateAvailableModal,
} from './components/ChangelogComponents';
import {
  DuplicatePhoneModal,
  DuplicateResolutionChoice,
  IncomingDuplicatePreview,
} from './components/DuplicatePhoneModal';
import {
  AssistantLiveStatus,
  DirectChatOpenTarget,
  FloatingMessenger,
  FloatingMessengerHandle,
} from './components/FloatingMessenger';
import { GpsOnboardingModal } from './components/GpsOnboardingModal';
import { GpsSmartBanner } from './components/GpsSmartBanner';
import { PublicWebsiteView } from './components/PublicWebsiteView';
import { SiteCmsView } from './components/SiteCmsView';
import { AppErrorBoundary, ConfirmDialog, ToastBanner, UpdateBanner } from './components/CommonUI';
import { GeorgianKeyboardProvider } from './components/GeorgianKeyboardController';
import { NativeAdminLockScreen } from './components/NativeAdminLockScreen';
import { SuperAdminPublicControlsPatch, SuperAdminView } from './components/SuperAdminView';

const LS_KEYS = {
  theme: THEME_STORAGE_KEY,
  settings: SETTINGS_STORAGE_KEY,
  services: 'ekonails_services_v1',
  clients: 'ekonails_clients_v1',
  appointments: 'ekonails_appointments_v1',
  gpsOnboardingSeen: 'ekonails_gps_onboarding_seen_v1',
} as const;

function clearAdminSessionLocalStorage(): void {
  try {
    localStorage.removeItem(LS_KEYS.settings);
    localStorage.removeItem(LS_KEYS.services);
    localStorage.removeItem(LS_KEYS.clients);
    localStorage.removeItem(LS_KEYS.appointments);
    localStorage.removeItem('ekonails_wa_avatars_v1');
    clearAdminPrivateLocalCache();
  } catch {
    // Ignore storage removal errors
  }
}

interface ClientScheduleSlot {
  date: string;
  time: string;
}

type PendingDuplicateState =
  | {
      kind: 'booking';
      payload: BookingResolutionPayload;
      existingClient: Client;
      existingScheduledAppointments: Appointment[];
      preview: IncomingDuplicatePreview;
    }
  | {
      kind: 'client';
      client: Client;
      isNew: boolean;
      onSaved?: () => void;
      scheduleSlot?: ClientScheduleSlot;
      existingClient: Client;
      existingScheduledAppointments: Appointment[];
      preview: IncomingDuplicatePreview;
    }
  | {
      kind: 'ai_item';
      item: ParsedNoteItem;
      existingClient: Client;
      existingScheduledAppointments: Appointment[];
      preview: IncomingDuplicatePreview;
      remainingItems: ParsedNoteItem[];
      savedCount: number;
      conflictIndex: number;
      conflictTotal: number;
    };

function readStorageOptional<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

interface InitialWorkspaceSeed {
  settings: UserSettings;
  services: ServiceItem[];
  clients: Client[];
  appointments: Appointment[];
}

function bootstrapWorkspaceData(): InitialWorkspaceSeed {
  const initialTheme = readStoredTheme();
  const storedSettings = readStorageOptional<Partial<UserSettings>>(LS_KEYS.settings);
  const storedServices = readStorageOptional<ServiceItem[]>(LS_KEYS.services);
  const storedClients = readStorageOptional<Client[]>(LS_KEYS.clients);
  const storedAppointments = readStorageOptional<Appointment[]>(LS_KEYS.appointments);

  const ownerId = storedSettings?.ownerId || 'local-user';
  const cachedSharedHome = loadStoredHomeBase();
  let resolvedSettings = normalizeUserSettings(
    storedSettings || createDefaultSettings(ownerId),
    ownerId,
    initialTheme
  );
  if (
    cachedSharedHome &&
    !resolvedSettings.homeAddress &&
    !resolvedSettings.homeDistrict &&
    !resolvedSettings.homeCity &&
    typeof resolvedSettings.homeLat !== 'number'
  ) {
    resolvedSettings = normalizeUserSettings(
      {
        ...resolvedSettings,
        homeAddress: cachedSharedHome.address,
        homeCity: cachedSharedHome.city,
        homeDistrict: cachedSharedHome.district,
        homeLat: cachedSharedHome.lat,
        homeLng: cachedSharedHome.lng,
        includeReturnTripHome: cachedSharedHome.includeReturnTrip,
      },
      ownerId,
      initialTheme
    );
  }
  const resolvedServices = storedServices || createDefaultServices(ownerId);
  let resolvedClients = storedClients || createDefaultClients(ownerId);
  let resolvedAppointments = storedAppointments || createDefaultAppointments(ownerId);

  try {
    const alreadyMigrated = localStorage.getItem(REAL_SEED_MIGRATION_FLAG) === '1';
    const hasLegacyDemo = containsLegacyDemoData(resolvedClients, resolvedAppointments);
    if (!alreadyMigrated || hasLegacyDemo) {
      if (hasLegacyDemo || (storedClients && shouldMigrateLegacyDemoData(storedClients, alreadyMigrated))) {
        const cleaned = filterOutLegacyDemoRecords(resolvedClients, resolvedAppointments);
        resolvedClients =
          cleaned.clients.length > 0 ? cleaned.clients : createDefaultClients(ownerId);
        resolvedAppointments =
          cleaned.appointments.length > 0
            ? cleaned.appointments
            : createDefaultAppointments(ownerId);
        resolvedSettings = {
          ...resolvedSettings,
          daysOff:
            (resolvedSettings.daysOff?.length ?? 0) > 0
              ? resolvedSettings.daysOff
              : [...DEFAULT_DAYS_OFF],
        };
        localStorage.setItem(LS_KEYS.clients, JSON.stringify(resolvedClients));
        localStorage.setItem(LS_KEYS.appointments, JSON.stringify(resolvedAppointments));
        localStorage.setItem(LS_KEYS.settings, JSON.stringify(resolvedSettings));
      } else if (!storedClients && !storedAppointments) {
        resolvedSettings = {
          ...resolvedSettings,
          daysOff: resolvedSettings.daysOff?.length ? resolvedSettings.daysOff : [...DEFAULT_DAYS_OFF],
        };
        localStorage.setItem(LS_KEYS.clients, JSON.stringify(resolvedClients));
        localStorage.setItem(LS_KEYS.appointments, JSON.stringify(resolvedAppointments));
        localStorage.setItem(LS_KEYS.settings, JSON.stringify(resolvedSettings));
      }
      localStorage.setItem(REAL_SEED_MIGRATION_FLAG, '1');
    }

    // One-time ვიტა -> ვიკა migration + automatic Booking-to-Client reconciliation (respecting deleted client tombstones)
    const initialDeletedKeys = new Set(loadStoredDeletedClientIds());
    const vikaMigrated = migrateVitaToVika(
      resolvedClients.filter((c) => !isClientDeletedByKeys(c, initialDeletedKeys)),
      resolvedAppointments
    );
    const reconciled = reconcileClientsFromAppointments(
      vikaMigrated.clients,
      vikaMigrated.appointments,
      ownerId,
      getLocalIsoDate(0),
      initialDeletedKeys
    );
    resolvedClients = reconciled.clients;
    resolvedAppointments = reconciled.appointments;

    const vikaFlagSet = localStorage.getItem(FIX_VIKA_MIGRATION_FLAG) === '1';
    if (vikaMigrated.changed || reconciled.changed || !vikaFlagSet) {
      localStorage.setItem(LS_KEYS.clients, JSON.stringify(resolvedClients));
      localStorage.setItem(LS_KEYS.appointments, JSON.stringify(resolvedAppointments));
      localStorage.setItem(FIX_VIKA_MIGRATION_FLAG, '1');
    }
  } catch {
    // Ignore storage quota/access errors
  }

  return {
    settings: resolvedSettings,
    services: resolvedServices,
    clients: resolvedClients,
    appointments: resolvedAppointments,
  };
}

function EkoNailsWorkspace() {
  const isNativeApp = isNativePlatformSafe();
  const hasFirebaseBackend = Boolean(getFirebaseInstances().db);
  const requiresAdminAuthForCache = isNativeApp || hasFirebaseBackend;
  const updatePolicy = getPlatformUpdatePolicy(isNativeApp);

  // SECURITY: NEVER hydrate cached local admin records until authorized Admin sign-in succeeds
  const [initialSeed] = useState<InitialWorkspaceSeed>(() =>
    requiresAdminAuthForCache
      ? {
          settings: createDefaultSettings('local-user'),
          services: [],
          clients: [],
          appointments: [],
        }
      : bootstrapWorkspaceData()
  );
  const nativeLocalHydratedRef = useRef<boolean>(!requiresAdminAuthForCache);
  const [nativeDataReady, setNativeDataReady] = useState<boolean>(() => !requiresAdminAuthForCache);
  const [theme, setTheme] = useState<ThemeMode>(() => readStoredTheme());

  const [activeTab, setActiveTab] = useState<TabId>('schedule');
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);
  const [settingsSubPage, setSettingsSubPage] = useState<SettingsSubPage>('hub');
  const [selectedDate, setSelectedDate] = useState<string>(() => getLocalIsoDate(0));

  const [settings, setSettings] = useState<UserSettings>(() => initialSeed.settings);
  const [services, setServices] = useState<ServiceItem[]>(() => initialSeed.services);
  const [clients, setClients] = useState<Client[]>(() => initialSeed.clients);
  const [appointments, setAppointments] = useState<Appointment[]>(() => initialSeed.appointments);

  // Latest state refs to prevent stale closures inside Firebase auth/snapshot callbacks
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const servicesRef = useRef(services);
  servicesRef.current = services;
  const clientsRef = useRef(clients);
  clientsRef.current = clients;
  const appointmentsRef = useRef(appointments);
  appointmentsRef.current = appointments;
  const pendingAppointmentMutationsRef = useRef<
    Map<string, { type: 'upsert'; apt: Appointment; ts: number } | { type: 'delete'; ts: number }>
  >(new Map());

  const applyPendingAppointmentMutations = useCallback((incoming: Appointment[]): Appointment[] => {
    const now = Date.now();
    const pending = pendingAppointmentMutationsRef.current;
    let merged: Appointment[] = [];
    for (const apt of incoming) {
      merged = upsertAppointmentInList(merged, apt);
    }
    if (pending.size === 0) return merged;

    const byId = new Map(merged.map((a) => [a.id, a]));
    for (const [id, mut] of Array.from(pending.entries())) {
      if (now - mut.ts > 20_000) {
        pending.delete(id);
        continue;
      }
      const cloudMatch = byId.get(id);
      if (mut.type === 'delete') {
        if (!cloudMatch) {
          pending.delete(id);
        } else {
          merged = merged.filter((a) => a.id !== id);
        }
      } else {
        const synced =
          Boolean(cloudMatch) &&
          cloudMatch!.date === mut.apt.date &&
          cloudMatch!.startMinutes === mut.apt.startMinutes &&
          Boolean(cloudMatch!.timeUnknown) === Boolean(mut.apt.timeUnknown) &&
          cloudMatch!.status === mut.apt.status &&
          cloudMatch!.street === mut.apt.street &&
          cloudMatch!.district === mut.apt.district &&
          cloudMatch!.city === mut.apt.city &&
          cloudMatch!.price === mut.apt.price;
        if (synced) {
          pending.delete(id);
        } else {
          merged = upsertAppointmentInList(merged, mut.apt);
        }
      }
    }
    return merged;
  }, []);

  const commitAppointmentsState = useCallback(
    (nextOrUpdater: Appointment[] | ((prev: Appointment[]) => Appointment[])) => {
      setAppointments((prev) => {
        const rawNext = typeof nextOrUpdater === 'function' ? nextOrUpdater(prev) : nextOrUpdater;
        let deduped: Appointment[] = [];
        for (const apt of rawNext) {
          deduped = upsertAppointmentInList(deduped, apt);
        }
        appointmentsRef.current = deduped;
        if (!isNativeApp || nativeLocalHydratedRef.current) {
          try {
            localStorage.setItem(LS_KEYS.appointments, JSON.stringify(deduped));
          } catch {
            // ignore storage quota errors
          }
        }
        return deduped;
      });
    },
    [isNativeApp]
  );

  const serviceSaveTimersRef = useRef<Map<string, number>>(new Map());
  const closeClientsInspectorRef = useRef<(() => boolean) | null>(null);
  const inFlightAvatarKeysRef = useRef<Set<string>>(new Set());
  const lastWaRetryAttemptRef = useRef<Map<string, number>>(new Map());

  // Cloud Auth & Network status
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [nativeLockError, setNativeLockError] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(() => navigator.onLine);
  const [mapsConfigured, setMapsConfigured] = useState(false);
  const [backupBusy, setBackupBusy] = useState<'idle' | 'saving' | 'restoring'>('idle');
  const autoBackupAttemptedRef = useRef(false);

  // Booking sheet modal state
  const [isBookingOpen, setIsBookingOpen] = useState(false);
  const [editingAppointment, setEditingAppointment] = useState<Appointment | null>(null);
  const [prefillClient, setPrefillClient] = useState<Client | null>(null);
  const [aiBookingPrefill, setAiBookingPrefill] = useState<AiBookingPrefill | null>(null);
  const [gapStartMinutes, setGapStartMinutes] = useState<number | null>(null);
  const [clientsExternalFilter, setClientsExternalFilter] = useState<{
    query: string;
    nonce: number;
  } | null>(null);
  const [settingsExternalFocus, setSettingsExternalFocus] = useState<{
    section: 'services' | 'backup' | 'homeBase';
    nonce: number;
  } | null>(null);

  // Duplicate phone warning modal state
  const [pendingDuplicate, setPendingDuplicate] = useState<PendingDuplicateState | null>(null);

  // Dialogs, Toast, & Update checker
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogConfig | null>(null);
  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'error' | 'info' } | null>(
    null
  );

  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [isUpdateModalOpen, setIsUpdateModalOpen] = useState(false);
  const [isUpdatingOta, setIsUpdatingOta] = useState(false);
  const [otaProgress, setOtaProgress] = useState<OtaProgressState>({ stage: 'idle', percent: 0 });
  const [checkingUpdate, setCheckingUpdate] = useState(false);

  // Post-Update What's New & Changelog History state
  const [releaseHistory, setReleaseHistory] = useState<ReleaseEntry[]>(() =>
    getLocalOrCachedReleases()
  );
  const [releaseSource, setReleaseSource] = useState<'github' | 'local'>('local');
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [whatsNewRelease, setWhatsNewRelease] = useState<ReleaseEntry | null>(() => {
    const currentVer = getCurrentAppVersion();
    return shouldShowPostUpdateModal(currentVer) ? getReleaseForVersion(currentVer) : null;
  });

  // Built-in AI Assistant & Direct Customer Chat state (always mounted, minimized by default)
  const [isAssistantOpen, setIsAssistantOpen] = useState(false);
  const [isAssistantMinimized, setIsAssistantMinimized] = useState(false);
  const floatingMessengerRef = useRef<FloatingMessengerHandle | null>(null);
  const [assistantStatus, setAssistantStatus] = useState<AssistantLiveStatus>({
    isListening: false,
    isLoading: false,
    isSpeaking: false,
    hasUnreadReply: false,
    quickVoiceListening: false,
    quickVoiceTranscript: '',
  });
  const handleToggleAssistant = useCallback(() => {
    floatingMessengerRef.current?.unlockTts();
    if (!isAssistantOpen) {
      setIsAssistantOpen(true);
      setIsAssistantMinimized(false);
      return;
    }
    setIsAssistantMinimized((prev) => !prev);
  }, [isAssistantOpen]);
  const [assistantMessages, setAssistantMessages] = useState<AssistantMessage[]>([]);
  const [assistantLoading, setAssistantLoading] = useState(false);
  const [assistantError, setAssistantError] = useState<string | null>(null);
  const [lastFailedAssistantRequest, setLastFailedAssistantRequest] = useState<{
    text: string;
    attachments: ChatAttachment[];
    history: AssistantMessage[];
  } | null>(null);
  const [assistantPrefill, setAssistantPrefill] = useState<{ text: string; nonce: number } | null>(
    null
  );
  const [directChatTarget, setDirectChatTarget] = useState<DirectChatOpenTarget | null>(null);
  const [unreadDirectTotal, setUnreadDirectTotal] = useState<number>(0);
  const [unreadDirectByUid, setUnreadDirectByUid] = useState<Record<string, number>>({});
  const [presenceTickMs, setPresenceTickMs] = useState<number>(() => Date.now());

  // Public Website vs Private Admin App routing & Multi-Admin state
  const [webViewMode, setWebViewMode] = useState<'public' | 'admin'>('public');
  const [isAdminUser, setIsAdminUser] = useState<boolean>(false);
  const isAdminUserRef = useRef<boolean>(false);
  isAdminUserRef.current = isAdminUser;
  const [adminAccessResolved, setAdminAccessResolved] = useState<boolean>(() => !isNativeApp);
  const [adminEmails, setAdminEmails] = useState<string[]>([]);
  const [publicPortfolio, setPublicPortfolio] = useState<PublicPortfolioItem[]>([]);
  const [publicPosts, setPublicPosts] = useState<PublicPost[]>([]);
  const [publicServicesCatalog, setPublicServicesCatalog] = useState<PublicServiceCatalogItem[]>([]);
  const [customerProfile, setCustomerProfile] = useState<CustomerProfile | null>(null);
  const [customerProfileLoaded, setCustomerProfileLoaded] = useState<boolean>(false);
  const [myPublicBookings, setMyPublicBookings] = useState<PublicBooking[]>([]);
  const [allPublicBookings, setAllPublicBookings] = useState<PublicBooking[]>([]);
  const allPublicBookingsRef = useRef<PublicBooking[]>(allPublicBookings);
  allPublicBookingsRef.current = allPublicBookings;
  const [customerProfiles, setCustomerProfiles] = useState<CustomerProfile[]>([]);
  const customerProfilesRef = useRef<CustomerProfile[]>(customerProfiles);
  customerProfilesRef.current = customerProfiles;
  const [deletedClientIds, setDeletedClientIds] = useState<string[]>(() =>
    loadStoredDeletedClientIds()
  );
  const [recentAccounts, setRecentAccounts] = useState<RecentAccount[]>(() =>
    loadRecentAccounts()
  );
  const [pendingQrSessionId, setPendingQrSessionId] = useState<string | null>(() => {
    const valid = extractQrLoginSessionIdFromUrl();
    if (!valid && typeof window !== 'undefined' && window.location.search.includes('qr_login=')) {
      clearQrLoginParamFromUrl();
    }
    return valid;
  });
  const [isQrScannerOpen, setIsQrScannerOpen] = useState(false);
  const deletedClientKeysSet = useMemo(() => new Set(deletedClientIds), [deletedClientIds]);
  const deletedClientKeysRef = useRef<Set<string>>(deletedClientKeysSet);
  deletedClientKeysRef.current = deletedClientKeysSet;
  const syncedWaProfileUidsRef = useRef<Set<string>>(new Set());
  const [waAvatarsByPhone, setWaAvatarsByPhone] = useState<WaAvatarCacheMap>(() =>
    loadCachedWaAvatarsByPhone()
  );
  const [telegramConfig, setTelegramConfig] = useState<TelegramConfig>(() => ({
    ...DEFAULT_TELEGRAM_CONFIG,
  }));
  const [lastTelegramStatus, setLastTelegramStatus] = useState<TelegramDeliveryStatus | null>(() =>
    loadLocalLastTelegramStatus()
  );
  const handleTelegramDeliveryStatus = useCallback((status: TelegramDeliveryStatus) => {
    setLastTelegramStatus(status);
    if (getCurrentFirebaseUser() && isAdminUserRef.current) {
      void saveTelegramDeliveryStatusCloud(status);
    }
  }, []);
  const [lastEmailStatus, setLastEmailStatus] = useState<EmailDeliveryStatus | null>(() =>
    loadLocalLastEmailStatus()
  );
  const handleEmailDeliveryStatus = useCallback((status: EmailDeliveryStatus) => {
    setLastEmailStatus(status);
  }, []);
  const syncedClientEmailIdsRef = useRef<Set<string>>(new Set());
  const [publicSiteSettings, setPublicSiteSettings] = useState(() =>
    loadCachedPublicSiteSettings()
  );
  const publicSiteSettingsRef = useRef(publicSiteSettings);
  publicSiteSettingsRef.current = publicSiteSettings;
  const [adminNotificationEmails, setAdminNotificationEmails] = useState<string[]>([]);
  const [sharedExpenses, setSharedExpenses] = useState<SharedExpenseRecord[]>([]);
  const adminNotificationEmailsRef = useRef<string[]>(adminNotificationEmails);
  adminNotificationEmailsRef.current = adminNotificationEmails;
  const [previewAsRegularAdmin, setPreviewAsRegularAdmin] = useState(false);
  const adminChatOnline = publicSiteSettings.adminChatOnline === true;
  const isRealSuperAdmin =
    Boolean(firebaseUser?.emailVerified) && isSuperAdminEmail(firebaseUser?.email);
  const isEffectiveSuperAdmin = isRealSuperAdmin && !previewAsRegularAdmin;
  const liveAdminPermissions = useMemo(
    () => sanitizeAdminPermissions(publicSiteSettings.adminPermissions),
    [publicSiteSettings.adminPermissions]
  );
  const effectivePermissions: AdminPermissions = useMemo(() => {
    if (isEffectiveSuperAdmin) return FULL_SUPER_ADMIN_PERMISSIONS;
    // Core operational workspace permissions are ALWAYS active for authorized admins (e.g. Eko)
    // so schedule, bookings, clients, services, revenue/expenses stats, and chat are never blocked.
    return {
      ...liveAdminPermissions,
      canManageBookings: true,
      canManageClients: true,
      canManageServices: true,
      canManageRestDays: true,
      canViewStats: true,
      canUseAdminChat: true,
    };
  }, [isEffectiveSuperAdmin, liveAdminPermissions]);
  const effectivePermissionsRef = useRef<AdminPermissions>(effectivePermissions);
  effectivePermissionsRef.current = effectivePermissions;

  const getFirstAllowedTab = useCallback(
    (perms: AdminPermissions, allowSuperAdmin: boolean): TabId | null => {
      if (perms.canManageBookings) return 'schedule';
      if (perms.canManageClients) return 'clients';
      if (perms.canViewStats) return 'analytics';
      if (perms.canManageSiteContent || perms.canManageGemini) {
        return 'site_cms';
      }
      if (allowSuperAdmin) return 'super_admin';
      return null;
    },
    []
  );

  // Reset Regular Admin preview if the signed-in account is no longer Super Admin
  useEffect(() => {
    if (!isRealSuperAdmin && previewAsRegularAdmin) {
      setPreviewAsRegularAdmin(false);
    }
  }, [isRealSuperAdmin, previewAsRegularAdmin]);

  // Live permission enforcement whenever adminPermissions or preview mode changes
  useEffect(() => {
    if (!isAdminUser) return;
    const isTabAllowed = (tab: TabId): boolean => {
      switch (tab) {
        case 'schedule':
        case 'bookings':
          return effectivePermissions.canManageBookings;
        case 'clients':
          return effectivePermissions.canManageClients;
        case 'analytics':
          return effectivePermissions.canViewStats;
        case 'site_cms':
          return (
            effectivePermissions.canManageSiteContent ||
            effectivePermissions.canManageGemini
          );
        case 'super_admin':
          return isEffectiveSuperAdmin;
      }
    };

    if (!isSettingsOpen && !isTabAllowed(activeTab)) {
      const nextTab = getFirstAllowedTab(effectivePermissions, isEffectiveSuperAdmin);
      if (nextTab) {
        setActiveTab(nextTab);
      } else {
        setIsSettingsOpen(true);
        setSettingsSubPage('hub');
      }
    }

    if (isSettingsOpen) {
      if (settingsSubPage === 'services' && !effectivePermissions.canManageServices) {
        setSettingsSubPage('hub');
      } else if (settingsSubPage === 'transport' && !effectivePermissions.canManageTransport) {
        setSettingsSubPage('hub');
      } else if (
        (settingsSubPage === 'import' || settingsSubPage === 'changelog') &&
        !effectivePermissions.canManageBackup
      ) {
        setSettingsSubPage('hub');
      }
    }

    if (
      !effectivePermissions.canUseAdminChat &&
      !effectivePermissions.canManageGemini &&
      isAssistantOpen
    ) {
      setIsAssistantOpen(false);
    }

    if (!effectivePermissions.canManageBookings && isBookingOpen) {
      setIsBookingOpen(false);
    }
  }, [
    isAdminUser,
    activeTab,
    isSettingsOpen,
    settingsSubPage,
    isAssistantOpen,
    isBookingOpen,
    effectivePermissions,
    isEffectiveSuperAdmin,
    getFirstAllowedTab,
  ]);

  const lastSyncedPublicWorkHoursSigRef = useRef<string>('');
  const [adminCloudSettingsLoaded, setAdminCloudSettingsLoaded] = useState(false);
  const [publicAiConfig, setPublicAiConfig] = useState<PublicAiConfig>(() =>
    loadCachedPublicAiConfig()
  );
  const [publicAvailability, setPublicAvailability] = useState<PublicAvailabilityState>(() =>
    loadCachedPublicAvailability()
  );
  const lastSyncedAvailabilitySigRef = useRef<string>('');
  const [sharedGeminiModel, setSharedGeminiModel] = useState<string>(() =>
    loadStoredGeminiModel()
  );
  const sharedGeminiModelRef = useRef<string>(sharedGeminiModel);
  sharedGeminiModelRef.current = sharedGeminiModel;
  const cloudPurgeRanForUidRef = useRef<Set<string>>(new Set());
  const cloudReconcileSigRef = useRef<Set<string>>(new Set());

  // Strict Android APK Admin Lock Gate evaluation
  const nativeGateInput = {
    isNativeApp,
    authLoading,
    hasFirebaseUser: Boolean(firebaseUser),
    adminAccessResolved,
    isAuthorizedAdmin: isAdminUser,
  };
  const nativeGateState = resolveNativeAdminGateState(nativeGateInput);
  const allowFirestoreSync = canStartNativeFirestoreSync(nativeGateInput);

  // Smart GPS Location Control state
  const [gpsPermissions, setGpsPermissions] = useState<GpsPermissionsState>({
    location: 'prompt',
    notifications: 'prompt',
    microphone: 'prompt',
    camera: 'prompt',
  });
  const [isGpsOnboardingOpen, setIsGpsOnboardingOpen] = useState<boolean>(() => {
    try {
      return !localStorage.getItem(LS_KEYS.gpsOnboardingSeen);
    } catch {
      return false;
    }
  });
  const [activeCheckIn, setActiveCheckIn] = useState<GpsCheckInState | null>(null);
  const [autoCompletedNotice, setAutoCompletedNotice] =
    useState<GpsAutoCompletedNotice | null>(null);
  const [delayAlert, setDelayAlert] = useState<GpsDelayAlert | null>(null);

  const activeCheckInRef = useRef<GpsCheckInState | null>(null);
  activeCheckInRef.current = activeCheckIn;
  const lastGpsCoordsRef = useRef<GpsCoordinates | null>(null);
  const dismissedDelayIdsRef = useRef<Set<string>>(new Set());
  const notifiedDelayIdsRef = useRef<Set<string>>(new Set());
  const autoCompletedIdsRef = useRef<Set<string>>(new Set());

  const showToast = useCallback((message: string, tone: 'success' | 'error' | 'info' = 'success') => {
    setToast({ message, tone });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Apply theme to <html> & persist in localStorage immediately
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    localStorage.setItem(LS_KEYS.theme, theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'dark' ? '#161311' : '#FAF8F5');
    }
  }, [theme]);

  const isAdminCacheAuthorized = isNativeApp
    ? nativeGateState === 'unlocked'
    : !hasFirebaseBackend || (Boolean(firebaseUser) && isAdminUser && adminAccessResolved);

  // Hydrate cached local admin data ONLY after authorized Admin sign-in, and wipe memory when unauthorized/signed out
  useEffect(() => {
    if (!requiresAdminAuthForCache) return;

    if (isAdminCacheAuthorized) {
      if (!nativeLocalHydratedRef.current) {
        const cached = bootstrapWorkspaceData();
        setSettings((prev) => (prev.ownerId === 'local-user' ? cached.settings : prev));
        setServices((prev) => (prev.length > 0 ? prev : cached.services));
        setClients((prev) => (prev.length > 0 ? prev : cached.clients));
        setAppointments((prev) => (prev.length > 0 ? prev : cached.appointments));
        nativeLocalHydratedRef.current = true;
      }
      setNativeDataReady(true);
    } else {
      nativeLocalHydratedRef.current = false;
      setNativeDataReady(false);
      setServices([]);
      setClients([]);
      setAppointments([]);
      setSettings((prev) => ({ ...createDefaultSettings('local-user'), theme: prev.theme }));
      setAssistantMessages([]);
      setWaAvatarsByPhone({});
      setDeletedClientIds([]);
      setAllPublicBookings([]);
      setCustomerProfiles([]);
      setAdminEmails([]);
      setAdminNotificationEmails([]);
      setTelegramConfig({ ...DEFAULT_TELEGRAM_CONFIG });
    }
  }, [requiresAdminAuthForCache, isAdminCacheAuthorized]);

  // Persist local state to localStorage for instant offline fallback (guarded so unauthenticated sessions never persist admin cache)
  useEffect(() => {
    if (requiresAdminAuthForCache && (!nativeDataReady || !isAdminCacheAuthorized)) return;
    localStorage.setItem(LS_KEYS.settings, JSON.stringify(settings));
  }, [settings, requiresAdminAuthForCache, nativeDataReady, isAdminCacheAuthorized]);
  useEffect(() => {
    if (requiresAdminAuthForCache && (!nativeDataReady || !isAdminCacheAuthorized)) return;
    localStorage.setItem(LS_KEYS.services, JSON.stringify(services));
  }, [services, requiresAdminAuthForCache, nativeDataReady, isAdminCacheAuthorized]);
  useEffect(() => {
    if (requiresAdminAuthForCache && (!nativeDataReady || !isAdminCacheAuthorized)) return;
    localStorage.setItem(LS_KEYS.clients, JSON.stringify(clients));
  }, [clients, requiresAdminAuthForCache, nativeDataReady, isAdminCacheAuthorized]);
  useEffect(() => {
    if (requiresAdminAuthForCache && (!nativeDataReady || !isAdminCacheAuthorized)) return;
    localStorage.setItem(LS_KEYS.appointments, JSON.stringify(appointments));
  }, [appointments, requiresAdminAuthForCache, nativeDataReady, isAdminCacheAuthorized]);

  // Online/Offline listener + Maps status
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    void checkMapsApiStatus().then(setMapsConfigured);

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Native-only OTA ready & GitHub Release Update check (ONLY after APK Admin unlock)
  useEffect(() => {
    if (isNativeApp && nativeGateState !== 'unlocked') return;
    const nativePolicy = getPlatformUpdatePolicy(isNativeApp);
    if (!nativePolicy.enableAutoUpdateCheck) return;

    let cancelled = false;
    const currentVer = getCurrentAppVersion();
    void notifyOtaReady();

    void fetchReleaseHistory(10).then(({ releases, source }) => {
      if (cancelled) return;
      setReleaseHistory(releases);
      setReleaseSource(source);
      setWhatsNewRelease((current) =>
        current ? getReleaseForVersion(currentVer, releases) : null
      );
    });

    void checkForAppUpdate().then((result) => {
      if (cancelled) return;
      if (result.hasUpdate) {
        setUpdateInfo(result);
        if (!shouldShowPostUpdateModal(currentVer)) {
          setIsUpdateModalOpen(true);
        }
      }
    });

    return () => {
      cancelled = true;
    };
  }, [isNativeApp, nativeGateState]);

  // Android Hardware Back Button / Swipe-Back Gesture Handler (@capacitor/app)
  const backStateRef = useRef({
    nativeGateState,
    isQrScannerOpen,
    confirmDialog,
    pendingDuplicate,
    isAssistantOpen,
    isAssistantMinimized,
    isGpsOnboardingOpen,
    isUpdateModalOpen,
    whatsNewRelease,
    isBookingOpen,
    isMobileDrawerOpen,
    isSettingsOpen,
    settingsSubPage,
    activeTab,
  });
  backStateRef.current = {
    nativeGateState,
    isQrScannerOpen,
    confirmDialog,
    pendingDuplicate,
    isAssistantOpen,
    isAssistantMinimized,
    isGpsOnboardingOpen,
    isUpdateModalOpen,
    whatsNewRelease,
    isBookingOpen,
    isMobileDrawerOpen,
    isSettingsOpen,
    settingsSubPage,
    activeTab,
  };

  useEffect(() => {
    let removeListener: (() => void) | null = null;
    let disposed = false;

    try {
      void CapApp.addListener('backButton', () => {
        const state = backStateRef.current;

        if (state.isQrScannerOpen) {
          setIsQrScannerOpen(false);
          return;
        }

        if (isNativeApp && state.nativeGateState !== 'unlocked') {
          void CapApp.exitApp();
          return;
        }

        if (state.confirmDialog) {
          setConfirmDialog(null);
          return;
        }
        if (state.pendingDuplicate) {
          setPendingDuplicate(null);
          return;
        }
        if (state.isMobileDrawerOpen) {
          setIsMobileDrawerOpen(false);
          return;
        }
        if (state.isAssistantOpen && !state.isAssistantMinimized) {
          setIsAssistantMinimized(true);
          return;
        }
        if (state.isGpsOnboardingOpen) {
          try {
            localStorage.setItem(LS_KEYS.gpsOnboardingSeen, '1');
          } catch {
            // ignore
          }
          setIsGpsOnboardingOpen(false);
          return;
        }
        if (state.isUpdateModalOpen) {
          setIsUpdateModalOpen(false);
          return;
        }
        if (state.whatsNewRelease) {
          markVersionAsSeen(getCurrentAppVersion());
          setWhatsNewRelease(null);
          return;
        }
        if (state.isBookingOpen) {
          setIsBookingOpen(false);
          setEditingAppointment(null);
          setPrefillClient(null);
          setGapStartMinutes(null);
          return;
        }
        if (closeClientsInspectorRef.current?.()) {
          return;
        }
        if (state.isSettingsOpen) {
          if (state.settingsSubPage !== 'hub') {
            setSettingsSubPage('hub');
          } else {
            setIsSettingsOpen(false);
          }
          return;
        }
        if (state.activeTab !== 'schedule') {
          setActiveTab('schedule');
          return;
        }

        void CapApp.exitApp();
      }).then((handle) => {
        if (disposed) {
          void handle.remove();
        } else {
          removeListener = () => {
            void handle.remove();
          };
        }
      });
    } catch {
      // Safe no-op on plain web browsers without native Capacitor bridge
    }

    return () => {
      disposed = true;
      removeListener?.();
    };
  }, []);

  // Subscribe to Public Portfolio, Services Catalog, Site Settings, Public AI Config, Shared Gemini Model & Availability
  // SECURITY: On native Android APK, ZERO Firestore subscriptions start until an authorized Admin Google account is confirmed
  useEffect(() => {
    if (!allowFirestoreSync) return;
    const unsubPortfolio = subscribePublicPortfolio(setPublicPortfolio);
    const unsubPublicServices = subscribePublicServices(setPublicServicesCatalog);
    const unsubSiteSettings = subscribePublicSiteSettings(setPublicSiteSettings);
    const unsubPublicAi = subscribePublicAiConfig(setPublicAiConfig);
    const unsubSharedGeminiModel = subscribeSharedGeminiModel(setSharedGeminiModel);
    const unsubPublicAvailability = subscribePublicAvailability(setPublicAvailability);
    return () => {
      unsubPortfolio();
      unsubPublicServices();
      unsubSiteSettings();
      unsubPublicAi();
      unsubSharedGeminiModel();
      unsubPublicAvailability();
    };
  }, [allowFirestoreSync]);

  // Subscribe to Public Posts (visitors: published-only; authorized admins: all posts; blocked on locked APK)
  useEffect(() => {
    if (!allowFirestoreSync) return;
    const onlyPublished = !isAdminUser;
    const unsubPosts = subscribePublicPosts(onlyPublished, setPublicPosts);
    return () => unsubPosts();
  }, [allowFirestoreSync, isAdminUser]);

  // Privacy-safe Public Availability Sync (debounced & deduplicated — publishes ONLY busy slots & rest days, ZERO PII)
  useEffect(() => {
    if (!firebaseUser || !isAdminUser || !adminAccessResolved || !adminCloudSettingsLoaded) return;
    if (isNativeApp && (!nativeDataReady || nativeGateState !== 'unlocked')) return;

    const payload = buildPublicAvailabilityPayload(appointments, settings, getLocalIsoDate(0));
    const sig = JSON.stringify({
      restDays: payload.restDays,
      workStart: payload.workStart,
      workEnd: payload.workEnd,
      busyByDate: payload.busyByDate,
    });
    if (sig === lastSyncedAvailabilitySigRef.current) return;

    const timerId = window.setTimeout(() => {
      lastSyncedAvailabilitySigRef.current = sig;
      void syncPublicAvailabilityCloud(payload).catch((err) => {
        lastSyncedAvailabilitySigRef.current = '';
        console.warn('[EkoNails] public_availability sync failed:', err);
      });
    }, 1500);

    return () => window.clearTimeout(timerId);
  }, [
    firebaseUser,
    isAdminUser,
    adminAccessResolved,
    adminCloudSettingsLoaded,
    isNativeApp,
    nativeDataReady,
    nativeGateState,
    appointments,
    settings.workStartTime,
    settings.workEndTime,
    settings.daysOff,
  ]);

  // Keep config/site_settings working hours converged with Admin's loaded/saved working hours
  useEffect(() => {
    if (!firebaseUser || !isAdminUser || !adminAccessResolved || !adminCloudSettingsLoaded) return;
    if (isNativeApp && (!nativeDataReady || nativeGateState !== 'unlocked')) return;

    const workStart = settings.workStartTime;
    const workEnd = settings.workEndTime;
    if (
      publicSiteSettings.workStart === workStart &&
      publicSiteSettings.workEnd === workEnd
    ) {
      lastSyncedPublicWorkHoursSigRef.current = `${workStart}-${workEnd}`;
      return;
    }

    const sig = `${workStart}-${workEnd}`;
    if (lastSyncedPublicWorkHoursSigRef.current === sig && publicSiteSettings.workStart) return;
    lastSyncedPublicWorkHoursSigRef.current = sig;
    void savePublicWorkingHoursCloud(workStart, workEnd, publicSiteSettingsRef.current).catch(
      (err) => {
        lastSyncedPublicWorkHoursSigRef.current = '';
        console.warn('[EkoNails] site_settings working hours auto-sync failed:', err);
      }
    );
  }, [
    firebaseUser,
    isAdminUser,
    adminAccessResolved,
    adminCloudSettingsLoaded,
    isNativeApp,
    nativeDataReady,
    nativeGateState,
    settings.workStartTime,
    settings.workEndTime,
    publicSiteSettings.workStart,
    publicSiteSettings.workEnd,
  ]);

  // Subscribe to Firebase Auth, Admin Authorization, Public Customer Profile/Bookings & Private Admin Collections
  useEffect(() => {
    let unsubData: (() => void) | null = null;
    let unsubSettings: (() => void) | null = null;
    let unsubCustomerProfile: (() => void) | null = null;
    let unsubMyBookings: (() => void) | null = null;
    let unsubAllBookings: (() => void) | null = null;
    let unsubCustomerProfiles: (() => void) | null = null;
    let unsubTelegramConfig: (() => void) | null = null;
    let unsubTelegramStatus: (() => void) | null = null;
    let unsubSharedHomeBase: (() => void) | null = null;
    let unsubSharedDeletedClients: (() => void) | null = null;
    let unsubAdminNotifSettings: (() => void) | null = null;
    let unsubSharedExpenses: (() => void) | null = null;
    let authEpoch = 0;

    void consumeGoogleRedirectResult()
      .then((redirectResult) => {
        if (redirectResult.user) {
          showToast(`${ka.settings.googleConnected}: ${redirectResult.user.email || ''}`);
        }
      })
      .catch((err) => {
        showToast(formatFirebaseAuthError(err), 'error');
      });

    const runOneTimeCloudDemoPurge = async (
      uid: string,
      cloudClients: Client[],
      cloudAppointments: Appointment[]
    ) => {
      const storageFlag = `${REAL_SEED_MIGRATION_FLAG}_shared_v1`;
      const hasDemoInCloud = containsLegacyDemoData(cloudClients, cloudAppointments);
      if (!hasDemoInCloud) {
        try {
          localStorage.setItem(storageFlag, '1');
        } catch {
          // ignore
        }
        return;
      }
      if (cloudPurgeRanForUidRef.current.has('shared')) return;
      cloudPurgeRanForUidRef.current.add('shared');

      try {
        const demoClients = cloudClients.filter((c) => isLegacyDemoName(c.name));
        const demoClientIds = new Set(demoClients.map((c) => c.id));
        const demoApts = cloudAppointments.filter(
          (a) => isLegacyDemoName(a.clientName) || demoClientIds.has(a.clientId)
        );

        await Promise.all([
          ...demoClients.map((c) => deleteClientCloud(uid, c.id).catch(() => {})),
          ...demoApts.map((a) => deleteAppointmentCloud(uid, a.id).catch(() => {})),
        ]);

        const cleaned = filterOutLegacyDemoRecords(cloudClients, cloudAppointments);
        const seedClients = cleaned.clients;
        const seedAppointments = cleaned.appointments;
        const vikaClean = migrateVitaToVika(seedClients, seedAppointments);
        const reconciledClean = reconcileClientsFromAppointments(
          vikaClean.clients,
          vikaClean.appointments,
          uid,
          getLocalIsoDate(0),
          deletedClientKeysRef.current
        );
        const finalClients = reconciledClean.clients;
        const finalAppointments = reconciledClean.appointments;
        const cleanSettings: UserSettings = {
          ...settingsRef.current,
          ownerId: uid,
          daysOff:
            (settingsRef.current.daysOff?.length ?? 0) > 0
              ? settingsRef.current.daysOff
              : [...DEFAULT_DAYS_OFF],
        };

        await Promise.all([
          ...vikaClean.removedClientIds.map((id) => deleteClientCloud(uid, id).catch(() => {})),
          ...(cleaned.clients.length === 0
            ? finalClients.map((cli) => saveClientCloud(uid, cli, true).catch(() => {}))
            : [
                ...reconciledClean.addedClients.map((cli) =>
                  saveClientCloud(uid, { ...cli, ownerId: uid }, true).catch(() => {})
                ),
                ...vikaClean.updatedClients.map((cli) =>
                  saveClientCloud(uid, { ...cli, ownerId: uid }, false).catch(() => {})
                ),
              ]),
          ...(cleaned.appointments.length === 0
            ? finalAppointments.map((apt) => saveAppointmentCloud(uid, apt, true).catch(() => {}))
            : [
                ...vikaClean.updatedAppointments.map((apt) =>
                  saveAppointmentCloud(uid, { ...apt, ownerId: uid }, false).catch(() => {})
                ),
                ...reconciledClean.updatedAppointments.map((apt) =>
                  saveAppointmentCloud(uid, { ...apt, ownerId: uid }, false).catch(() => {})
                ),
              ]),
        ]);

        // Overwrite saved Cloud Backup (users/{uid}/backups/latest) with clean real data so demo data never returns
        const cleanBackup = buildFullBackupPayload({
          settings: cleanSettings,
          services: servicesRef.current.map((s) => ({ ...s, ownerId: uid })),
          clients: finalClients,
          appointments: finalAppointments,
        });
        await saveBackupCloud(uid, cleanBackup).catch(() => {});

        setClients(finalClients);
        setAppointments(finalAppointments);
        try {
          localStorage.setItem(storageFlag, '1');
          localStorage.setItem(REAL_SEED_MIGRATION_FLAG, '1');
          localStorage.setItem(`${FIX_VIKA_MIGRATION_FLAG}_cloud_${uid}`, '1');
          localStorage.setItem(FIX_VIKA_MIGRATION_FLAG, '1');
        } catch {
          // ignore
        }
      } catch {
        cloudPurgeRanForUidRef.current.delete('shared');
      }
    };

    const runCloudVikaAndClientReconcile = async (
      uid: string,
      cloudClients: Client[],
      cloudAppointments: Appointment[]
    ) => {
      const cleaned = filterOutLegacyDemoRecords(cloudClients, cloudAppointments);
      const localById = new Map(clientsRef.current.map((c) => [c.id, c]));
      const hydratedClients = cleaned.clients.map((cloudCli) => {
        const localCli = localById.get(cloudCli.id);
        return {
          ...cloudCli,
          avatarDataUrl:
            cloudCli.avatarDataUrl ||
            localCli?.avatarDataUrl ||
            cloudCli.avatar128 ||
            cloudCli.avatar64 ||
            '',
          avatarUpdatedAt: cloudCli.avatarUpdatedAt ?? localCli?.avatarUpdatedAt,
        };
      });

      const vikaMig = migrateVitaToVika(
        hydratedClients.filter((c) => !isClientDeletedByKeys(c, deletedClientKeysRef.current)),
        cleaned.appointments
      );
      const reconciled = reconcileClientsFromAppointments(
        vikaMig.clients,
        vikaMig.appointments,
        uid,
        getLocalIsoDate(0),
        deletedClientKeysRef.current
      );

      const vikaCloudFlag = `${FIX_VIKA_MIGRATION_FLAG}_cloud_${uid}`;
      let vikaCloudDone = false;
      try {
        vikaCloudDone = localStorage.getItem(vikaCloudFlag) === '1';
      } catch {
        vikaCloudDone = false;
      }

      if (!vikaMig.changed && !reconciled.changed && vikaCloudDone) return;

      const sig = [
        uid,
        vikaCloudDone ? '1' : '0',
        vikaMig.removedClientIds.join(','),
        reconciled.addedClients.map((c) => c.id).join(','),
        reconciled.updatedClients.map((c) => c.id).join(','),
        vikaMig.updatedClients.map((c) => c.id).join(','),
        reconciled.updatedAppointments.map((a) => `${a.id}:${a.clientId}`).join(','),
        vikaMig.updatedAppointments.map((a) => `${a.id}:${a.clientName}`).join(','),
      ].join('|');

      if (cloudReconcileSigRef.current.has(sig)) return;
      cloudReconcileSigRef.current.add(sig);

      try {
        const clientsToUpdateMap = new Map<string, Client>();
        for (const cli of vikaMig.updatedClients) {
          clientsToUpdateMap.set(cli.id, { ...cli, ownerId: uid });
        }
        for (const cli of reconciled.updatedClients) {
          clientsToUpdateMap.set(cli.id, { ...cli, ownerId: uid });
        }

        const aptsToUpdateMap = new Map<string, Appointment>();
        for (const apt of vikaMig.updatedAppointments) {
          aptsToUpdateMap.set(apt.id, { ...apt, ownerId: uid });
        }
        for (const apt of reconciled.updatedAppointments) {
          aptsToUpdateMap.set(apt.id, { ...apt, ownerId: uid });
        }

        await Promise.all([
          ...vikaMig.removedClientIds.map((id) => deleteClientCloud(uid, id).catch(() => {})),
          ...reconciled.addedClients.map((cli) =>
            saveClientCloud(uid, { ...cli, ownerId: uid }, true).catch(() => {})
          ),
          ...Array.from(clientsToUpdateMap.values()).map((cli) =>
            saveClientCloud(uid, cli, false).catch(() => {})
          ),
          ...Array.from(aptsToUpdateMap.values()).map((apt) =>
            saveAppointmentCloud(uid, apt, false).catch(() => {})
          ),
        ]);

        if (vikaMig.changed || reconciled.changed || !vikaCloudDone) {
          const cleanBackup = buildFullBackupPayload({
            settings: { ...settingsRef.current, ownerId: uid },
            services: servicesRef.current.map((s) => ({ ...s, ownerId: uid })),
            clients: reconciled.clients,
            appointments: reconciled.appointments,
          });
          await saveBackupCloud(uid, cleanBackup).catch(() => {});
        }

        setClients(reconciled.clients);
        if (aptsToUpdateMap.size > 0) {
          commitAppointmentsState((prev) =>
            prev.map((a) => {
              const upd = aptsToUpdateMap.get(a.id);
              return upd ? { ...a, clientId: upd.clientId, clientName: upd.clientName } : a;
            })
          );
        }
        try {
          localStorage.setItem(vikaCloudFlag, '1');
          localStorage.setItem(FIX_VIKA_MIGRATION_FLAG, '1');
        } catch {
          // ignore
        }
      } catch {
        cloudReconcileSigRef.current.delete(sig);
      }
    };

    const unsubAuth = subscribeAuth((user) => {
      authEpoch += 1;
      const currentEpoch = authEpoch;
      setFirebaseUser(user);
      setAuthLoading(false);

      if (unsubData) {
        unsubData();
        unsubData = null;
      }
      if (unsubSettings) {
        unsubSettings();
        unsubSettings = null;
      }
      if (unsubCustomerProfile) {
        unsubCustomerProfile();
        unsubCustomerProfile = null;
      }
      if (unsubMyBookings) {
        unsubMyBookings();
        unsubMyBookings = null;
      }
      if (unsubAllBookings) {
        unsubAllBookings();
        unsubAllBookings = null;
      }
      if (unsubCustomerProfiles) {
        unsubCustomerProfiles();
        unsubCustomerProfiles = null;
      }
      if (unsubTelegramConfig) {
        unsubTelegramConfig();
        unsubTelegramConfig = null;
      }
      if (unsubTelegramStatus) {
        unsubTelegramStatus();
        unsubTelegramStatus = null;
      }
      if (unsubSharedHomeBase) {
        unsubSharedHomeBase();
        unsubSharedHomeBase = null;
      }
      if (unsubSharedDeletedClients) {
        unsubSharedDeletedClients();
        unsubSharedDeletedClients = null;
      }
      if (unsubAdminNotifSettings) {
        unsubAdminNotifSettings();
        unsubAdminNotifSettings = null;
      }
      if (unsubSharedExpenses) {
        unsubSharedExpenses();
        unsubSharedExpenses = null;
      }

      const nativeMode = isNativePlatformSafe();

      if (!user) {
        setCustomerProfile(null);
        setCustomerProfileLoaded(true);
        setAdminAccessResolved(true);
        setAdminCloudSettingsLoaded(false);
        lastSyncedPublicWorkHoursSigRef.current = '';
        setMyPublicBookings([]);
        setAllPublicBookings([]);
        setCustomerProfiles([]);
        setAdminEmails([]);
        setAdminNotificationEmails([]);
        setSharedExpenses([]);
        setTelegramConfig({ ...DEFAULT_TELEGRAM_CONFIG });
        setIsAdminUser(false);
        if (!nativeMode) {
          setWebViewMode('public');
        }
        return;
      }

      // 0. Recognize Super Admin (`sarkmmg@gmail.com`) IMMEDIATELY only when email is verified (matches firestore.rules)
      const cleanEmail = (user.email || '').trim().toLowerCase();
      const isSuperAdminImmediate =
        Boolean(user.emailVerified) && cleanEmail === SUPER_ADMIN_EMAIL;
      if (isSuperAdminImmediate) {
        setIsAdminUser(true);
        setAdminAccessResolved(true);
        setNativeLockError(null);
      } else {
        setIsAdminUser(false);
        setAdminAccessResolved(false);
      }

      // 1. On regular Web browsers, subscribe live to customer profile & own bookings (never block login on error)
      // On Native Android APK, DO NOT touch Firestore customer/booking docs until admin authorization is confirmed!
      if (!nativeMode) {
        setCustomerProfile(null);
        setCustomerProfileLoaded(false);
        unsubCustomerProfile = subscribeCustomerProfileCloud(user.uid, (prof) => {
          if (currentEpoch !== authEpoch) return;
          if (prof && cleanEmail && cleanEmail.includes('@')) {
            const isGoogleUser = user.providerData.some((p) => p.providerId === 'google.com');
            const profEmail = (prof.email || '').trim().toLowerCase();
            if (
              profEmail !== cleanEmail ||
              (user.photoURL && !prof.photoURL) ||
              (!prof.registeredVia && isGoogleUser)
            ) {
              void syncCustomerProfileEmailCloud(user.uid, cleanEmail, {
                photoURL: user.photoURL || '',
                registeredVia: isGoogleUser ? 'google' : 'email',
              });
            }
            setCustomerProfile({
              ...prof,
              email: cleanEmail,
              ...(user.photoURL && !prof.photoURL ? { photoURL: user.photoURL } : {}),
            });
          } else {
            setCustomerProfile(prof);
          }
          setCustomerProfileLoaded(true);
        });

        unsubMyBookings = subscribeMyPublicBookings(user.uid, (items) => {
          if (currentEpoch === authEpoch) setMyPublicBookings(items);
        });
      }

      // 2. Check Admin Authorization (Super Admin or Firestore config/admins — wrapped safely)
      void checkAndLoadAdminAccess(user.email, Boolean(user.emailVerified))
        .catch(() => ({
          isAdmin: isSuperAdminImmediate,
          isSuperAdmin: isSuperAdminImmediate,
          emails: [] as string[],
        }))
        .then((access) => {
          if (currentEpoch !== authEpoch) return;
          const authorizedAdmin = isSuperAdminImmediate || access.isAdmin;

          // SECURITY: On Native Android APK, immediately sign out unauthorized Google accounts and keep APK locked
          if (nativeMode && !authorizedAdmin) {
            setIsAdminUser(false);
            setAdminEmails([]);
            setAdminAccessResolved(true);
            setNativeLockError(NATIVE_UNAUTHORIZED_ADMIN_ERROR);
            void signOutGoogle().catch(() => {
              // Ensure lock stays enforced even if logout throws
            });
            return;
          }

          setIsAdminUser(authorizedAdmin);
          setAdminEmails(access.emails);
          setAdminAccessResolved(true);

          if (!authorizedAdmin) {
            setWebViewMode('public');
            return;
          }

          setNativeLockError(null);

          // 3. ONLY authorized admins migrate/scrub legacy public docs & attach private studio listeners
          void migrateAndScrubLegacyPublicPrivacyDocsCloud();

          unsubAdminNotifSettings = subscribeAdminNotificationSettingsCloud((adminNotif) => {
            if (currentEpoch !== authEpoch) return;
            setAdminNotificationEmails(adminNotif.adminNotificationEmails);
            setSettings((prev) =>
              normalizeUserSettings(
                {
                  ...prev,
                  emailNotificationsEnabled: adminNotif.emailNotificationsEnabled,
                  adminNotificationEmails: adminNotif.adminNotificationEmails,
                },
                prev.ownerId,
                prev.theme
              )
            );
          });

          unsubAllBookings = subscribeAllPublicBookings((items) => {
            if (currentEpoch === authEpoch) setAllPublicBookings(items);
          });
        unsubCustomerProfiles = subscribeAllCustomerProfiles((profiles) => {
          if (currentEpoch !== authEpoch) return;
          setCustomerProfiles(profiles);
        });

        unsubSharedDeletedClients = subscribeSharedDeletedClientIds((cloudDeletedIds) => {
          if (currentEpoch !== authEpoch) return;
          setDeletedClientIds(cloudDeletedIds);
          const nextDeletedSet = new Set(cloudDeletedIds);
          deletedClientKeysRef.current = nextDeletedSet;
          if (nextDeletedSet.size > 0) {
            setClients((prev) => prev.filter((c) => !isClientDeletedByKeys(c, nextDeletedSet)));
          }
        });

        unsubTelegramConfig = subscribeTelegramConfigCloud((cfg) => {
          if (currentEpoch === authEpoch) setTelegramConfig(cfg);
        });

        unsubTelegramStatus = subscribeTelegramDeliveryStatusCloud((cloudStatus) => {
          if (currentEpoch !== authEpoch || !cloudStatus) return;
          setLastTelegramStatus((prev) =>
            !prev || cloudStatus.timestamp >= prev.timestamp ? cloudStatus : prev
          );
        });

        unsubSharedHomeBase = subscribeSharedHomeBase((cloudHome) => {
          if (currentEpoch !== authEpoch || !cloudHome) return;
          const prev = settingsRef.current;
          const next = normalizeUserSettings(
            {
              ...prev,
              homeAddress: cloudHome.address,
              homeCity: cloudHome.city,
              homeDistrict: cloudHome.district,
              homeLat: cloudHome.lat,
              homeLng: cloudHome.lng,
              includeReturnTripHome: cloudHome.includeReturnTrip,
            },
            prev.ownerId,
            prev.theme
          );
          setSettings(next);
          try {
            localStorage.setItem(LS_KEYS.settings, JSON.stringify(next));
          } catch {
            // ignore
          }
        });

        // 4. Zero-data-loss one-time migration from legacy `users/{uid}/...` into shared top-level collections,
        //    then attach live shared `onSnapshot` listeners so Super Admin & all Admins stay 100% in sync!
        void migrateLegacyUserDataToSharedCloud(user.uid)
          .catch(() => null)
          .then(() => {
            if (currentEpoch !== authEpoch) return;

            const localCurrent = settingsRef.current;
            void loadUserSettingsCloud(user.uid, localCurrent.theme)
              .then((loaded) => {
                if (currentEpoch !== authEpoch) return;
                if (loaded) {
                  const hasLoadedHome = Boolean(
                    loaded.settings.homeAddress ||
                      loaded.settings.homeDistrict ||
                      loaded.settings.homeCity ||
                      typeof loaded.settings.homeLat === 'number'
                  );
                  const deviceTheme = settingsRef.current.theme;
                  const mergedSettings: UserSettings = {
                    ...loaded.settings,
                    theme: deviceTheme,
                    customGeminiApiKey:
                      loaded.settings.customGeminiApiKey || settingsRef.current.customGeminiApiKey,
                    waAvatarApiUrl:
                      loaded.settings.waAvatarApiUrl || settingsRef.current.waAvatarApiUrl || '',
                    waAvatarApiKey:
                      loaded.settings.waAvatarApiKey || settingsRef.current.waAvatarApiKey || '',
                    emailNotificationsEnabled:
                      typeof settingsRef.current.emailNotificationsEnabled === 'boolean'
                        ? settingsRef.current.emailNotificationsEnabled
                        : true,
                    adminNotificationEmails: sanitizeNotificationEmailsList(
                      settingsRef.current.adminNotificationEmails
                    ),
                    ...(hasLoadedHome
                      ? {}
                      : {
                          homeAddress: settingsRef.current.homeAddress,
                          homeCity: settingsRef.current.homeCity,
                          homeDistrict: settingsRef.current.homeDistrict,
                          homeLat: settingsRef.current.homeLat,
                          homeLng: settingsRef.current.homeLng,
                          includeReturnTripHome: settingsRef.current.includeReturnTripHome,
                        }),
                  };
                  setSettings(mergedSettings);
                  setAdminCloudSettingsLoaded(true);
                  localStorage.setItem(LS_KEYS.settings, JSON.stringify(mergedSettings));
                  if (loaded.migratedFromLegacy) {
                    void saveUserSettingsCloud(user.uid, mergedSettings).catch(console.error);
                  }
                  const loadedHoursSig = `${mergedSettings.workStartTime}-${mergedSettings.workEndTime}`;
                  if (
                    lastSyncedPublicWorkHoursSigRef.current !== loadedHoursSig ||
                    publicSiteSettingsRef.current.workStart !== mergedSettings.workStartTime ||
                    publicSiteSettingsRef.current.workEnd !== mergedSettings.workEndTime
                  ) {
                    lastSyncedPublicWorkHoursSigRef.current = loadedHoursSig;
                    void savePublicWorkingHoursCloud(
                      mergedSettings.workStartTime,
                      mergedSettings.workEndTime,
                      publicSiteSettingsRef.current
                    ).catch((err) => {
                      lastSyncedPublicWorkHoursSigRef.current = '';
                      console.warn('[EkoNails] site_settings working hours sync failed:', err);
                    });
                  }
                } else {
                  const initialCloud = normalizeUserSettings(
                    { ...settingsRef.current, ownerId: user.uid },
                    user.uid,
                    settingsRef.current.theme
                  );
                  setSettings(initialCloud);
                  setAdminCloudSettingsLoaded(true);
                  void saveUserSettingsCloud(user.uid, initialCloud).catch(console.error);
                  const initialHoursSig = `${initialCloud.workStartTime}-${initialCloud.workEndTime}`;
                  if (
                    lastSyncedPublicWorkHoursSigRef.current !== initialHoursSig ||
                    publicSiteSettingsRef.current.workStart !== initialCloud.workStartTime ||
                    publicSiteSettingsRef.current.workEnd !== initialCloud.workEndTime
                  ) {
                    lastSyncedPublicWorkHoursSigRef.current = initialHoursSig;
                    void savePublicWorkingHoursCloud(
                      initialCloud.workStartTime,
                      initialCloud.workEndTime,
                      publicSiteSettingsRef.current
                    ).catch((err) => {
                      lastSyncedPublicWorkHoursSigRef.current = '';
                      console.warn('[EkoNails] site_settings working hours sync failed:', err);
                    });
                  }
                }
              })
              .catch(() => {
                // Keep local offline cache if offline
                setAdminCloudSettingsLoaded(true);
              });

            unsubSettings = subscribeUserSettingsCloud(
              user.uid,
              (liveSettings) => {
                if (currentEpoch !== authEpoch) return;
                const hasLiveHome = Boolean(
                  liveSettings.homeAddress ||
                    liveSettings.homeDistrict ||
                    liveSettings.homeCity ||
                    typeof liveSettings.homeLat === 'number'
                );
                const deviceTheme = settingsRef.current.theme;
                const mergedLive: UserSettings = {
                  ...liveSettings,
                  theme: deviceTheme,
                  customGeminiApiKey:
                    liveSettings.customGeminiApiKey || settingsRef.current.customGeminiApiKey,
                  waAvatarApiUrl:
                    liveSettings.waAvatarApiUrl || settingsRef.current.waAvatarApiUrl || '',
                  ...(hasLiveHome
                    ? {}
                    : {
                        homeAddress: settingsRef.current.homeAddress,
                        homeCity: settingsRef.current.homeCity,
                        homeDistrict: settingsRef.current.homeDistrict,
                        homeLat: settingsRef.current.homeLat,
                        homeLng: settingsRef.current.homeLng,
                        includeReturnTripHome: settingsRef.current.includeReturnTripHome,
                      }),
                  waAvatarApiKey:
                    liveSettings.waAvatarApiKey || settingsRef.current.waAvatarApiKey || '',
                  emailNotificationsEnabled:
                    typeof settingsRef.current.emailNotificationsEnabled === 'boolean'
                      ? settingsRef.current.emailNotificationsEnabled
                      : true,
                  adminNotificationEmails: sanitizeNotificationEmailsList(
                    settingsRef.current.adminNotificationEmails
                  ),
                };
                setSettings(mergedLive);
                setAdminCloudSettingsLoaded(true);
                localStorage.setItem(LS_KEYS.settings, JSON.stringify(mergedLive));
                const liveHoursSig = `${mergedLive.workStartTime}-${mergedLive.workEndTime}`;
                if (
                  lastSyncedPublicWorkHoursSigRef.current !== liveHoursSig ||
                  publicSiteSettingsRef.current.workStart !== mergedLive.workStartTime ||
                  publicSiteSettingsRef.current.workEnd !== mergedLive.workEndTime
                ) {
                  lastSyncedPublicWorkHoursSigRef.current = liveHoursSig;
                  void savePublicWorkingHoursCloud(
                    mergedLive.workStartTime,
                    mergedLive.workEndTime,
                    publicSiteSettingsRef.current
                  ).catch((err) => {
                    lastSyncedPublicWorkHoursSigRef.current = '';
                    console.warn('[EkoNails] site_settings working hours live sync failed:', err);
                  });
                }
              },
              (err) => {
                console.error(err);
              },
              localCurrent.theme
            );

            let syncedLocalServicesOnce = false;
            let latestCloudClients: Client[] = [];
            let latestCloudApts: Appointment[] = [];
            let sawClientsSnapshot = false;
            let sawAptsSnapshot = false;

            unsubData = subscribeUserCollections(user.uid, {
              onServices: (cloudServices) => {
                if (currentEpoch !== authEpoch) return;
                if (cloudServices.length > 0) {
                  setServices(cloudServices);
                  void syncPublicServicesCloud(cloudServices);
                } else if (!syncedLocalServicesOnce && servicesRef.current.length > 0) {
                  syncedLocalServicesOnce = true;
                  servicesRef.current.forEach((srv) => {
                    void saveServiceCloud(user.uid, { ...srv, ownerId: user.uid }, true).catch(
                      console.error
                    );
                  });
                  void syncPublicServicesCloud(servicesRef.current);
                }
              },
              onClients: (cloudClients) => {
                if (currentEpoch !== authEpoch) return;
                sawClientsSnapshot = true;
                latestCloudClients = cloudClients;
                const cleanedClients = cloudClients.filter((c) => !isLegacyDemoName(c.name));
                const localById = new Map(clientsRef.current.map((c) => [c.id, c]));
                const hydrated = cleanedClients.map((cloudCli) => {
                  const localCli = localById.get(cloudCli.id);
                  return {
                    ...cloudCli,
                    avatarDataUrl:
                      cloudCli.avatarDataUrl ||
                      localCli?.avatarDataUrl ||
                      cloudCli.avatar128 ||
                      cloudCli.avatar64 ||
                      '',
                    avatarUpdatedAt: cloudCli.avatarUpdatedAt ?? localCli?.avatarUpdatedAt,
                  };
                });
                const aptsSource = sawAptsSnapshot
                  ? latestCloudApts.filter((a) => !isLegacyDemoName(a.clientName))
                  : appointmentsRef.current;
                const nonDeletedHydrated = hydrated.filter(
                  (c) => !isClientDeletedByKeys(c, deletedClientKeysRef.current)
                );
                const vikaLocal = migrateVitaToVika(nonDeletedHydrated, aptsSource);
                const reconciledLocal = reconcileClientsFromAppointments(
                  vikaLocal.clients,
                  vikaLocal.appointments,
                  user.uid,
                  getLocalIsoDate(0),
                  deletedClientKeysRef.current
                );
                setClients(reconciledLocal.clients);
                if (sawClientsSnapshot && sawAptsSnapshot) {
                  void runOneTimeCloudDemoPurge(user.uid, latestCloudClients, latestCloudApts).then(
                    () => runCloudVikaAndClientReconcile(user.uid, latestCloudClients, latestCloudApts)
                  );
                }
              },
              onAppointments: (cloudApts) => {
                if (currentEpoch !== authEpoch) return;
                sawAptsSnapshot = true;
                latestCloudApts = cloudApts;
                const cleanedApts = cloudApts.filter((a) => !isLegacyDemoName(a.clientName));
                const clientsSource = sawClientsSnapshot
                  ? latestCloudClients.filter(
                      (c) =>
                        !isLegacyDemoName(c.name) &&
                        !isClientDeletedByKeys(c, deletedClientKeysRef.current)
                    )
                  : clientsRef.current;
                const vikaLocal = migrateVitaToVika(clientsSource, cleanedApts);
                const reconciledLocal = reconcileClientsFromAppointments(
                  vikaLocal.clients,
                  vikaLocal.appointments,
                  user.uid,
                  getLocalIsoDate(0),
                  deletedClientKeysRef.current
                );
                const mergedApts = applyPendingAppointmentMutations(reconciledLocal.appointments);
                commitAppointmentsState(mergedApts);
                if (reconciledLocal.clients.length > 0 && reconciledLocal.addedClients.length > 0) {
                  setClients(reconciledLocal.clients);
                }
                if (sawClientsSnapshot && sawAptsSnapshot) {
                  void runOneTimeCloudDemoPurge(user.uid, latestCloudClients, latestCloudApts).then(
                    () => runCloudVikaAndClientReconcile(user.uid, latestCloudClients, latestCloudApts)
                  );
                }
              },
              onError: (err) => {
                console.error(err);
              },
            });

            unsubSharedExpenses = subscribeSharedExpenses(
              (cloudExpenses) => {
                if (currentEpoch !== authEpoch) return;
                setSharedExpenses(cloudExpenses);
              },
              (err) => {
                console.error(err);
              }
            );
          });
      });
    });

    return () => {
      authEpoch += 1;
      unsubAuth();
      if (unsubData) unsubData();
      if (unsubSettings) unsubSettings();
      if (unsubCustomerProfile) unsubCustomerProfile();
      if (unsubMyBookings) unsubMyBookings();
      if (unsubAllBookings) unsubAllBookings();
      if (unsubCustomerProfiles) unsubCustomerProfiles();
      if (unsubTelegramConfig) unsubTelegramConfig();
      if (unsubTelegramStatus) unsubTelegramStatus();
      if (unsubSharedHomeBase) unsubSharedHomeBase();
      if (unsubSharedDeletedClients) unsubSharedDeletedClients();
      if (unsubAdminNotifSettings) unsubAdminNotifSettings();
      if (unsubSharedExpenses) unsubSharedExpenses();
      serviceSaveTimersRef.current.forEach((timerId) => window.clearTimeout(timerId));
      serviceSaveTimersRef.current.clear();
    };
  }, []);

  const persistSettingsChange = useCallback(
    (nextRaw: UserSettings) => {
      const uid = firebaseUser?.uid;
      const normalized = normalizeUserSettings(
        { ...nextRaw, ownerId: uid || nextRaw.ownerId },
        uid || nextRaw.ownerId || 'local-user',
        nextRaw.theme
      );
      setSettings(normalized);
      setTheme(normalized.theme);
      localStorage.setItem(LS_KEYS.theme, normalized.theme);
      if (!requiresAdminAuthForCache || isAdminCacheAuthorized) {
        localStorage.setItem(LS_KEYS.settings, JSON.stringify(normalized));
      }
      if (uid) {
        void saveUserSettingsCloud(uid, normalized).catch(console.error);
      }
    },
    [firebaseUser, requiresAdminAuthForCache, isAdminCacheAuthorized]
  );

  const handleToggleTheme = () => {
    const nextTheme: ThemeMode = theme === 'dark' ? 'light' : 'dark';
    setTheme(nextTheme);
    localStorage.setItem(LS_KEYS.theme, nextTheme);
    setSettings((prev) => {
      const next = { ...prev, theme: nextTheme };
      if (!requiresAdminAuthForCache || isAdminCacheAuthorized) {
        localStorage.setItem(LS_KEYS.settings, JSON.stringify(next));
      }
      return next;
    });
  };

  const handleSignInGoogle = async (opts?: {
    requestCalendarScope?: boolean;
    requestDriveScope?: boolean;
  }): Promise<boolean> => {
    setIsSigningIn(true);
    try {
      const { user, redirected } = await signInWithGoogle(
        opts?.requestCalendarScope ?? false,
        opts?.requestDriveScope ?? false
      );
      if (redirected) {
        showToast('გადამისამართება Google-ით შესვლაზე...', 'info');
        return false;
      }
      if (user) {
        showToast(`${ka.settings.googleConnected}: ${user.email || ''}`);
        return true;
      }
      return false;
    } catch (err) {
      showToast(formatFirebaseAuthError(err), 'error');
      return false;
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleSignOutGoogle = async () => {
    await signOutGoogle();
    setNativeLockError(null);
    setFirebaseUser(null);
    setCustomerProfile(null);
    setCustomerProfileLoaded(true);
    setAdminAccessResolved(true);
    setMyPublicBookings([]);
    setAllPublicBookings([]);
    setCustomerProfiles([]);
    setAdminEmails([]);
    setAdminNotificationEmails([]);
    setSharedExpenses([]);
    setTelegramConfig({ ...DEFAULT_TELEGRAM_CONFIG });
    setIsAdminUser(false);
    nativeLocalHydratedRef.current = false;
    setNativeDataReady(false);
    setServices([]);
    setClients([]);
    setAppointments([]);
    setAssistantMessages([]);
    setWaAvatarsByPhone({});
    setDeletedClientIds([]);
    setSettings((prev) => ({
      ...createDefaultSettings('local-user'),
      theme: prev.theme,
      googleCalendarSync: false,
    }));
    clearAdminSessionLocalStorage();
    if (!isNativeApp) {
      setWebViewMode('public');
    }
    showToast('გამოსვლა შესრულდა', 'info');
  };

  const handleSaveSharedExpense = useCallback(
    async (input: {
      date: string;
      category: SharedExpenseRecord['category'];
      amount: number;
      note: string;
    }) => {
      const uid = firebaseUser?.uid || settings.ownerId || 'shared-admin';
      const expense: SharedExpenseRecord = {
        id: `exp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        ownerId: uid,
        date: input.date,
        category: input.category,
        amount: input.amount,
        note: input.note,
      };
      setSharedExpenses((prev) => [expense, ...prev.filter((item) => item.id !== expense.id)]);
      if (firebaseUser) {
        try {
          await saveExpenseCloud(firebaseUser.uid, expense, true);
          showToast('ხარჯი დაემატა', 'success');
        } catch (err) {
          setSharedExpenses((prev) => prev.filter((item) => item.id !== expense.id));
          showToast(formatFriendlyFirestoreOrAuthErrorKa(err), 'error');
        }
      } else {
        showToast('ხარჯი შეინახა ლოკალურად', 'info');
      }
    },
    [firebaseUser, settings.ownerId, showToast]
  );

  const handleDeleteSharedExpense = useCallback(
    async (expenseId: string) => {
      const prevSnapshot = sharedExpenses;
      setSharedExpenses((prev) => prev.filter((item) => item.id !== expenseId));
      if (firebaseUser) {
        try {
          await deleteExpenseCloud(expenseId);
          showToast('ხარჯი წაიშალა', 'info');
        } catch (err) {
          setSharedExpenses(prevSnapshot);
          showToast(formatFriendlyFirestoreOrAuthErrorKa(err), 'error');
        }
      }
    },
    [firebaseUser, sharedExpenses, showToast]
  );

  const handleToggleCalendarSync = async (nextVal: boolean) => {
    if (nextVal && (!firebaseUser || !getCalendarAccessToken())) {
      const ok = await handleSignInGoogle({
        requestCalendarScope: true,
        requestDriveScope: false,
      });
      if (!ok) {
        return;
      }
    }
    persistSettingsChange({
      ...settingsRef.current,
      googleCalendarSync: nextVal,
    });
  };

  const handleToggleAutoReminders = (nextVal: boolean) => {
    persistSettingsChange({
      ...settingsRef.current,
      autoReminders: nextVal,
    });
  };

  const handleUpdateRecurringInterval = (minDays: number, maxDays: number) => {
    persistSettingsChange({
      ...settingsRef.current,
      recurringMinDays: minDays,
      recurringMaxDays: maxDays,
    });
  };

  const handleUpdateWorkingHours = (workStartTime: string, workEndTime: string) => {
    const nextSettings: UserSettings = {
      ...settingsRef.current,
      workStartTime,
      workEndTime,
    };
    persistSettingsChange(nextSettings);

    if (firebaseUser && isAdminUser && adminAccessResolved) {
      lastSyncedPublicWorkHoursSigRef.current = `${workStartTime}-${workEndTime}`;
      setPublicSiteSettings((prev) => ({
        ...prev,
        workStart: workStartTime,
        workEnd: workEndTime,
      }));
      void savePublicWorkingHoursCloud(
        workStartTime,
        workEndTime,
        publicSiteSettingsRef.current
      ).catch((err) => {
        console.warn('[EkoNails] site_settings working hours save failed:', err);
      });

      const availPayload = buildPublicAvailabilityPayload(
        appointmentsRef.current,
        nextSettings,
        getLocalIsoDate(0)
      );
      lastSyncedAvailabilitySigRef.current = JSON.stringify({
        restDays: availPayload.restDays,
        workStart: availPayload.workStart,
        workEnd: availPayload.workEnd,
        busyByDate: availPayload.busyByDate,
      });
      void syncPublicAvailabilityCloud(availPayload).catch((err) => {
        console.warn('[EkoNails] public_availability immediate sync failed:', err);
      });
    }
  };

  const handleToggleDayOff = (iso: string) => {
    if (!effectivePermissionsRef.current.canManageRestDays) return;
    const currentDaysOff = settingsRef.current.daysOff || [];
    const exists = currentDaysOff.includes(iso);
    const nextDaysOff = exists
      ? currentDaysOff.filter((d) => d !== iso)
      : [...currentDaysOff, iso].sort();
    const nextSettings: UserSettings = {
      ...settingsRef.current,
      daysOff: nextDaysOff,
    };
    persistSettingsChange(nextSettings);

    if (firebaseUser && isAdminUser && adminAccessResolved) {
      const availPayload = buildPublicAvailabilityPayload(
        appointmentsRef.current,
        nextSettings,
        getLocalIsoDate(0)
      );
      lastSyncedAvailabilitySigRef.current = JSON.stringify({
        restDays: availPayload.restDays,
        workStart: availPayload.workStart,
        workEnd: availPayload.workEnd,
        busyByDate: availPayload.busyByDate,
      });
      void syncPublicAvailabilityCloud(availPayload).catch((err) => {
        console.warn('[EkoNails] public_availability day-off sync failed:', err);
      });
    }

    showToast(exists ? 'დასვენების დღე გაუქმდა' : 'დასვენების დღე მოინიშნა');
  };

  const handleToggleAdminChatOnline = () => {
    if (!effectivePermissions.canUseAdminChat) return;
    const prevSettings = publicSiteSettingsRef.current;
    const nextOnline = prevSettings.adminChatOnline !== true;
    const optimistic = { ...prevSettings, adminChatOnline: nextOnline };
    setPublicSiteSettings(optimistic);
    showToast(nextOnline ? 'ეკოსთან ჩატი: ონლაინ' : 'ეკოსთან ჩატი: ოფლაინ', 'info');

    void saveAdminChatOnlineCloud(nextOnline, prevSettings).catch((err) => {
      console.error('[EkoNails] Failed to save adminChatOnline:', err);
      setPublicSiteSettings(prevSettings);
      showToast('ონლაინ სტატუსის შენახვა ვერ მოხერხდა', 'error');
    });
  };

  const handleUpdateWaAvatarConfig = (waAvatarApiUrl: string, waAvatarApiKey: string) => {
    persistSettingsChange({
      ...settingsRef.current,
      waAvatarApiUrl,
      waAvatarApiKey,
    });
    showToast('WhatsApp ავატარის პარამეტრები შენახულია');
  };

  const handleUpdateEmailNotifications = async (
    emailNotificationsEnabled: boolean,
    nextAdminNotificationEmails?: string[]
  ) => {
    const nextAdminEmails =
      nextAdminNotificationEmails !== undefined
        ? sanitizeNotificationEmailsList(nextAdminNotificationEmails)
        : sanitizeNotificationEmailsList(
            adminNotificationEmailsRef.current.length > 0
              ? adminNotificationEmailsRef.current
              : settingsRef.current.adminNotificationEmails
          );
    const prevSiteSettings = publicSiteSettingsRef.current;
    try {
      const savedSite = await savePublicEmailNotificationSettingsCloud(
        emailNotificationsEnabled,
        nextAdminEmails,
        prevSiteSettings
      );
      setPublicSiteSettings({ ...savedSite, adminNotificationEmails: [] });
      setAdminNotificationEmails(nextAdminEmails);
      persistSettingsChange({
        ...settingsRef.current,
        emailNotificationsEnabled,
        adminNotificationEmails: nextAdminEmails,
      });
      showToast(
        emailNotificationsEnabled
          ? '📧 იმეილ შეტყობინებების პარამეტრები შენახულია'
          : '📧 იმეილ შეტყობინებები გამორთულია',
        'info'
      );
    } catch (err) {
      console.error('[EkoNails] email notification settings cloud save failed:', err);
      setPublicSiteSettings(prevSiteSettings);
      showToast(
        'იმეილ შეტყობინებების პარამეტრების შენახვა ვერ მოხერხდა. შეამოწმეთ კავშირი და სცადეთ თავიდან.',
        'error'
      );
      throw err;
    }
  };

  const resolveCustomerEmailForNotification = useCallback(
    (lookup: {
      explicitEmail?: string;
      clientId?: string;
      userId?: string;
      phone?: string;
      fallbackUserEmail?: string;
    }): string => {
      const direct = String(lookup.explicitEmail || '').trim().toLowerCase();
      if (direct && direct.includes('@')) return direct;

      if (lookup.clientId) {
        const byId = clientsRef.current.find((c) => c.id === lookup.clientId);
        if (byId?.email && byId.email.includes('@')) return byId.email.trim().toLowerCase();
      }

      if (lookup.userId && lookup.userId !== 'guest') {
        const byClientUid = clientsRef.current.find(
          (c) => c.customerUid === lookup.userId && c.email && c.email.includes('@')
        );
        if (byClientUid?.email) return byClientUid.email.trim().toLowerCase();

        const byUid = customerProfilesRef.current.find((p) => p.uid === lookup.userId);
        if (byUid?.email && byUid.email.includes('@')) return byUid.email.trim().toLowerCase();
      }

      const phoneKey = normalizePhoneKey(lookup.phone || '');
      if (phoneKey) {
        const byClientPhone = clientsRef.current.find(
          (c) => normalizePhoneKey(c.phone) === phoneKey && c.email && c.email.includes('@')
        );
        if (byClientPhone?.email) return byClientPhone.email.trim().toLowerCase();

        const byProfilePhone = customerProfilesRef.current.find(
          (p) => normalizePhoneKey(p.phone) === phoneKey && p.email && p.email.includes('@')
        );
        if (byProfilePhone?.email) return byProfilePhone.email.trim().toLowerCase();
      }

      const fallback = String(lookup.fallbackUserEmail || '').trim().toLowerCase();
      if (fallback && fallback.includes('@')) return fallback;

      return '';
    },
    []
  );

  const dispatchAppointmentEmail = useCallback(
    (
      apt: Appointment,
      event: CustomerEmailEventType,
      extra?: {
        explicitEmail?: string;
        previousDate?: string;
        previousTime?: string;
        adminComment?: string;
      }
    ) => {
      const to = resolveCustomerEmailForNotification({
        explicitEmail: extra?.explicitEmail,
        clientId: apt.clientId,
        phone: apt.clientPhone,
      });

      const address = [apt.city, apt.district, apt.street, apt.apartment]
        .map((part) => String(part || '').trim())
        .filter(Boolean)
        .join(', ');
      const serviceLabel =
        apt.serviceNames && apt.serviceNames.length > 0
          ? apt.serviceNames.join(', ')
          : 'მანიკური / პედიკური';
      const timeLabel = isTimeUnknown(apt)
        ? 'დრო დასაზუსტებელია'
        : minutesToTime(apt.startMinutes);

      notifyCustomerBookingEmail({
        enabled: publicSiteSettingsRef.current.emailNotificationsEnabled !== false,
        apiBaseUrl: settingsRef.current.waAvatarApiUrl || '',
        apiKey: settingsRef.current.waAvatarApiKey || '',
        to,
        name: apt.clientName,
        event,
        date: apt.date,
        time: timeLabel,
        service: serviceLabel,
        address,
        previousDate: extra?.previousDate,
        previousTime: extra?.previousTime,
        adminComment: extra?.adminComment,
        onStatus: handleEmailDeliveryStatus,
      });
    },
    [handleEmailDeliveryStatus, resolveCustomerEmailForNotification]
  );

  const syncLinkedPublicBookingOnUpdate = useCallback(async (apt: Appointment) => {
    const bookingId = String(apt.sourcePublicBookingId || '').trim();
    if (!bookingId) return;
    const existingPublic = allPublicBookingsRef.current.find((b) => b.id === bookingId);
    const unknownTime = isTimeUnknown(apt);
    const serviceName =
      apt.serviceNames && apt.serviceNames.length > 0
        ? apt.serviceNames.join(', ')
        : existingPublic?.serviceName || 'ჯერ არ ვიცი';
    try {
      await updatePublicBookingByAdminCloud(bookingId, {
        date: apt.date,
        time: unknownTime ? '' : minutesToTime(apt.startMinutes),
        timeUnknown: unknownTime,
        serviceId: apt.serviceIds?.[0] || existingPublic?.serviceId || '',
        serviceName,
        servicePrice: Number(apt.price) || 0,
        durationMinutes:
          apt.totalDurationMinutes && apt.totalDurationMinutes >= 5
            ? apt.totalDurationMinutes
            : existingPublic?.durationMinutes || 60,
        status: 'modified',
        adminComment: existingPublic?.adminComment || '',
      });
    } catch (err) {
      console.error('[EkoNails] Linked public_booking update sync failed:', bookingId, err);
    }
  }, []);

  const syncLinkedPublicBookingStatus = useCallback(
    async (bookingIdRaw: string | undefined, status: 'cancelled' | 'completed') => {
      const bookingId = String(bookingIdRaw || '').trim();
      if (!bookingId) return;
      try {
        await updatePublicBookingStatusCloud(bookingId, status, { editedByAdmin: true });
      } catch (err) {
        console.error('[EkoNails] Linked public_booking status sync failed:', bookingId, err);
      }
    },
    []
  );

  const handleSaveHomeBase = async (home: HomeBaseConfig) => {
    persistSettingsChange({
      ...settingsRef.current,
      homeAddress: home.address,
      homeCity: home.city,
      homeDistrict: home.district,
      homeLat: home.lat,
      homeLng: home.lng,
      includeReturnTripHome: home.includeReturnTrip,
    });
    try {
      await saveSharedHomeBaseCloud(home);
    } catch (err) {
      console.warn('Shared home base cloud sync failed:', err);
    }
    showToast(
      home.address || home.district || home.city || typeof home.lat === 'number'
        ? '🏠 საწყისი მისამართი შენახულია'
        : '🏠 საწყისი მისამართი გასუფთავდა'
    );
  };

  useEffect(() => {
    if (requiresAdminAuthForCache && (!nativeDataReady || !isAdminCacheAuthorized)) return;
    saveCachedWaAvatarsByPhone(waAvatarsByPhone);
  }, [waAvatarsByPhone, requiresAdminAuthForCache, nativeDataReady, isAdminCacheAuthorized]);

  const mergedClients = useMemo(
    () =>
      mergeCustomerProfilesIntoClients(
        clients,
        customerProfiles,
        firebaseUser?.uid || settings.ownerId,
        waAvatarsByPhone,
        deletedClientKeysSet
      ),
    [
      clients,
      customerProfiles,
      firebaseUser?.uid,
      settings.ownerId,
      waAvatarsByPhone,
      deletedClientKeysSet,
    ]
  );

  const customerAvatarMaps = useMemo(
    () => buildCustomerAvatarLookupMaps(mergedClients, customerProfiles, waAvatarsByPhone),
    [mergedClients, customerProfiles, waAvatarsByPhone]
  );

  // Auto-backfill saved client directory email from linked customer_profiles (by uid or normalized phone)
  useEffect(() => {
    if (!isAdminUser || !firebaseUser || clients.length === 0 || customerProfiles.length === 0) {
      return;
    }
    const profileByUid = new Map<string, CustomerProfile>();
    const profileByPhone = new Map<string, CustomerProfile>();
    for (const p of customerProfiles) {
      const pEmail = (p.email || '').trim().toLowerCase();
      if (!pEmail || !pEmail.includes('@')) continue;
      if (p.uid) profileByUid.set(p.uid, p);
      const pKey = normalizePhoneKey(p.phone);
      if (pKey && !profileByPhone.has(pKey)) profileByPhone.set(pKey, p);
    }
    if (profileByUid.size === 0 && profileByPhone.size === 0) return;

    const toPatch: Client[] = [];
    for (const cli of clients) {
      if (cli.email && cli.email.includes('@')) continue;
      if (syncedClientEmailIdsRef.current.has(cli.id)) continue;
      const matched =
        (cli.customerUid ? profileByUid.get(cli.customerUid) : undefined) ||
        (cli.phone ? profileByPhone.get(normalizePhoneKey(cli.phone)) : undefined);
      const matchedEmail = (matched?.email || '').trim().toLowerCase();
      if (!matched || !matchedEmail || !matchedEmail.includes('@')) continue;

      syncedClientEmailIdsRef.current.add(cli.id);
      toPatch.push({
        ...cli,
        email: matchedEmail,
        ...(!cli.customerUid && matched.uid ? { customerUid: matched.uid } : {}),
      });
    }

    if (toPatch.length === 0) return;
    const patchMap = new Map(toPatch.map((c) => [c.id, c]));
    setClients((prev) => prev.map((c) => patchMap.get(c.id) || c));
    toPatch.forEach((cli) => {
      void saveClientCloud(firebaseUser.uid, cli, false).catch(() => {});
    });
  }, [isAdminUser, firebaseUser, clients, customerProfiles]);

  // Refresh online presence evaluation every 30s on Admin Panel
  useEffect(() => {
    if (!isAdminUser) return;
    const id = window.setInterval(() => setPresenceTickMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, [isAdminUser]);

  const onlineCustomerUids = useMemo(() => {
    const set = new Set<string>();
    for (const profile of customerProfiles) {
      if (isCustomerOnline(profile, presenceTickMs)) {
        set.add(profile.uid);
      }
    }
    return set;
  }, [customerProfiles, presenceTickMs]);

  // Real-time Customer Online Presence Heartbeat (every 60s while Public Website tab is visible)
  useEffect(() => {
    const uid = firebaseUser?.uid;
    const hasProfile = Boolean(uid && customerProfile && customerProfile.uid === uid);
    if (isNativeApp || webViewMode !== 'public' || !uid || !hasProfile) {
      return;
    }

    const sendHeartbeat = (online: boolean) => {
      void updateCustomerPresenceCloud(uid, online).catch(() => {
        // Non-blocking presence update
      });
    };

    if (document.visibilityState === 'visible') {
      sendHeartbeat(true);
    }

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        sendHeartbeat(true);
      }
    }, CUSTOMER_PRESENCE_HEARTBEAT_MS);

    const handleVisibilityChange = () => {
      sendHeartbeat(document.visibilityState === 'visible');
    };

    const handlePageExit = () => {
      sendHeartbeat(false);
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handlePageExit);
    window.addEventListener('beforeunload', handlePageExit);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePageExit);
      window.removeEventListener('beforeunload', handlePageExit);
      sendHeartbeat(false);
    };
  }, [firebaseUser?.uid, customerProfile?.uid, isNativeApp, webViewMode]);

  const handleOpenClientDirectChat = useCallback((client: Client) => {
    if (!client.customerUid) return;
    setDirectChatTarget({
      customerUid: client.customerUid,
      customerName: client.name,
      customerEmail: client.email,
      customerPhone: client.phone,
      nonce: Date.now(),
    });
    setIsAssistantOpen(true);
    setIsAssistantMinimized(false);
  }, []);

  const handleUnreadCustomersCountChange = useCallback(
    (total: number, byUid: Record<string, number>) => {
      setUnreadDirectTotal(total);
      setUnreadDirectByUid(byUid);
    },
    []
  );

  const applyFetchedWhatsAppAvatar = useCallback(
    (
      phone: string,
      res:
        | { status: 'found'; dataUrl: string; updatedAt: number }
        | { status: 'not_found'; updatedAt: number },
      clientId?: string
    ) => {
      const phoneKey = normalizePhoneKey(phone);
      if (res.status === 'found') {
        if (phoneKey) {
          setWaAvatarsByPhone((prev) => ({
            ...prev,
            [phoneKey]: {
              dataUrl: res.dataUrl,
              updatedAt: res.updatedAt,
            },
          }));
        }
        setClients((prev) =>
          prev.map((c) => {
            const matchesId = Boolean(clientId && c.id === clientId);
            const matchesPhone = Boolean(phoneKey && normalizePhoneKey(c.phone) === phoneKey);
            if (!matchesId && !matchesPhone) return c;
            const updated: Client = {
              ...c,
              avatarDataUrl: res.dataUrl,
              avatarUpdatedAt: res.updatedAt,
              avatar64: '',
              avatar128: '',
            };
            if (firebaseUser) {
              void saveClientCloud(firebaseUser.uid, updated, false).catch(console.error);
            }
            return updated;
          })
        );
        // Also sync fetched WhatsApp avatar onto any matching website customer_profiles/{uid} doc
        // so registered customers see their WhatsApp photo on the public site navbar & Cabinet too
        const matchedProfileUids: string[] = [];
        customerProfilesRef.current.forEach((p) => {
          if (p.customAvatar) return;
          const matchesPhone = Boolean(phoneKey && normalizePhoneKey(p.phone) === phoneKey);
          const matchesId = Boolean(clientId && (`cust-${p.uid}` === clientId || p.uid === clientId));
          if ((matchesPhone || matchesId) && p.whatsappAvatar !== res.dataUrl) {
            matchedProfileUids.push(p.uid);
          }
        });
        if (matchedProfileUids.length > 0) {
          const uidSet = new Set(matchedProfileUids);
          setCustomerProfiles((prev) =>
            prev.map((p) => (uidSet.has(p.uid) ? { ...p, whatsappAvatar: res.dataUrl } : p))
          );
          matchedProfileUids.forEach((profileUid) => {
            syncedWaProfileUidsRef.current.add(profileUid);
            void syncCustomerProfileWhatsAppAvatarCloud(profileUid, res.dataUrl);
          });
        }
      } else if (res.status === 'not_found') {
        // Privacy hidden (404): cache timestamp so we don't spam API for 14 days
        if (phoneKey) {
          setWaAvatarsByPhone((prev) => ({
            ...prev,
            [phoneKey]: {
              ...(prev[phoneKey]?.dataUrl ? { dataUrl: prev[phoneKey].dataUrl } : {}),
              notFoundAt: res.updatedAt,
              updatedAt: res.updatedAt,
            },
          }));
        }
        setClients((prev) =>
          prev.map((c) => {
            const matchesId = Boolean(clientId && c.id === clientId);
            const matchesPhone = Boolean(phoneKey && normalizePhoneKey(c.phone) === phoneKey);
            if (!matchesId && !matchesPhone) return c;
            return { ...c, avatarUpdatedAt: res.updatedAt };
          })
        );
      }
    },
    [firebaseUser]
  );

  // One-time Admin backfill: copy already-cached WhatsApp avatars onto linked customer_profiles/{uid} docs
  useEffect(() => {
    if (!isAdminUser || !allowFirestoreSync || customerProfiles.length === 0) return;
    customerProfiles.forEach((profile) => {
      if (
        !profile.uid ||
        profile.customAvatar ||
        profile.whatsappAvatar ||
        syncedWaProfileUidsRef.current.has(profile.uid)
      ) {
        return;
      }
      const phoneKey = normalizePhoneKey(profile.phone);
      const cachedFromMap = phoneKey ? waAvatarsByPhone[phoneKey]?.dataUrl || '' : '';
      const cachedFromClient =
        cachedFromMap ||
        clientsRef.current.find(
          (c) =>
            (c.customerUid && c.customerUid === profile.uid) ||
            (phoneKey && normalizePhoneKey(c.phone) === phoneKey)
        )?.avatarDataUrl ||
        '';
      if (cachedFromClient) {
        syncedWaProfileUidsRef.current.add(profile.uid);
        void syncCustomerProfileWhatsAppAvatarCloud(profile.uid, cachedFromClient);
      }
    });
  }, [isAdminUser, allowFirestoreSync, customerProfiles, waAvatarsByPhone]);

  const triggerAutoFetchPhoneAvatar = useCallback(
    (phone: string, clientId?: string) => {
      const apiUrl = normalizeWaAvatarApiUrl(settingsRef.current.waAvatarApiUrl);
      const apiKey = settingsRef.current.waAvatarApiKey || '';
      const phoneKey = normalizePhoneKey(phone);
      if (!apiUrl || !phoneKey) return;

      // Respect short 30s in-session cooldown after transient 503/network errors so we retry cleanly without spamming
      const lastAttempt = lastWaRetryAttemptRef.current.get(phoneKey) || 0;
      if (Date.now() - lastAttempt < 30_000) return;

      if (inFlightAvatarKeysRef.current.has(phoneKey)) return;
      inFlightAvatarKeysRef.current.add(phoneKey);
      lastWaRetryAttemptRef.current.set(phoneKey, Date.now());

      void fetchWhatsAppAvatar({
        apiUrl,
        apiKey,
        phone,
        forceRefresh: false,
      })
        .then((res) => {
          if (res.status === 'found' || res.status === 'not_found') {
            applyFetchedWhatsAppAvatar(phone, res, clientId);
          }
          // On 'unavailable' (503/timeout/network): NEVER mark as no-avatar permanently!
        })
        .finally(() => {
          inFlightAvatarKeysRef.current.delete(phoneKey);
        });
    },
    [applyFetchedWhatsAppAvatar]
  );

  const triggerAutoFetchClientAvatar = useCallback(
    (client: Client) => {
      const apiUrl = settingsRef.current.waAvatarApiUrl || '';
      if (!shouldAutoFetchWhatsAppAvatar(client, apiUrl)) return;
      triggerAutoFetchPhoneAvatar(client.phone, client.id);
    },
    [triggerAutoFetchPhoneAvatar]
  );

  const handleForceRefreshClientAvatar = useCallback(
    async (
      client: Client
    ): Promise<'found' | 'not_found' | 'unavailable' | 'no_api' | 'no_phone'> => {
      const apiUrl = normalizeWaAvatarApiUrl(settingsRef.current.waAvatarApiUrl);
      if (!apiUrl) return 'no_api';
      const phone = String(client.phone || '').trim();
      const phoneKey = normalizePhoneKey(phone);
      if (!phoneKey) return 'no_phone';

      const res = await fetchWhatsAppAvatar({
        apiUrl,
        apiKey: settingsRef.current.waAvatarApiKey || '',
        phone,
        forceRefresh: true,
      });

      if (res.status === 'found' || res.status === 'not_found') {
        applyFetchedWhatsAppAvatar(phone, res, client.id);
      }
      return res.status;
    },
    [applyFetchedWhatsAppAvatar]
  );

  // Universal background WhatsApp avatar auto-fetch for all merged clients (manual + website) & online bookings
  useEffect(() => {
    if (!isAdminUser || !isOnline) return;
    if (isNativeApp && !nativeDataReady) return;
    const apiUrl = normalizeWaAvatarApiUrl(settings.waAvatarApiUrl);
    if (!apiUrl) return;

    let scheduled = 0;
    const MAX_BATCH = 4;

    for (const cli of mergedClients) {
      if (scheduled >= MAX_BATCH) break;
      if (!shouldAutoFetchWhatsAppAvatar(cli, apiUrl)) continue;
      const phoneKey = normalizePhoneKey(cli.phone);
      if (!phoneKey || inFlightAvatarKeysRef.current.has(phoneKey)) continue;
      const lastAttempt = lastWaRetryAttemptRef.current.get(phoneKey) || 0;
      if (Date.now() - lastAttempt < 30_000) continue;
      triggerAutoFetchPhoneAvatar(cli.phone, cli.id);
      scheduled += 1;
    }

    for (const booking of allPublicBookings) {
      if (scheduled >= MAX_BATCH) break;
      const phoneKey = normalizePhoneKey(booking.customerPhone);
      if (!phoneKey) continue;
      const cached = waAvatarsByPhone[phoneKey];
      if (cached?.dataUrl) continue;
      if (
        cached?.notFoundAt &&
        Date.now() - cached.notFoundAt < 14 * 24 * 60 * 60 * 1000
      ) {
        continue;
      }
      if (booking.userId && booking.userId !== 'guest') {
        const matchedProfile = customerProfiles.find((p) => p.uid === booking.userId);
        if (matchedProfile?.customAvatar) continue;
      }
      if (inFlightAvatarKeysRef.current.has(phoneKey)) continue;
      const lastAttempt = lastWaRetryAttemptRef.current.get(phoneKey) || 0;
      if (Date.now() - lastAttempt < 30_000) continue;
      triggerAutoFetchPhoneAvatar(booking.customerPhone);
      scheduled += 1;
    }
  }, [
    isAdminUser,
    isOnline,
    isNativeApp,
    nativeDataReady,
    settings.waAvatarApiUrl,
    mergedClients,
    allPublicBookings,
    customerProfiles,
    waAvatarsByPhone,
    triggerAutoFetchPhoneAvatar,
  ]);

  const handleChangeBackupFrequency = (frequency: BackupFrequency) => {
    persistSettingsChange({
      ...settingsRef.current,
      backupFrequency: frequency,
    });
  };

  const applyRestoredBackupPayload = useCallback(
    (backup: EkoNailsBackupPayload) => {
      const uid = firebaseUser?.uid;
      const ownerId = uid || backup.settings.ownerId || 'local-user';
      const restoredSettings = normalizeUserSettings(
        { ...backup.settings, ownerId },
        ownerId,
        backup.settings.theme
      );
      const restoredServices = backup.services.map((s) => ({ ...s, ownerId }));
      const rawClients = backup.clients.map((c) => ({ ...c, ownerId }));
      const rawAppointments = backup.appointments.map((a) => ({ ...a, ownerId }));
      const cleanedBackup = filterOutLegacyDemoRecords(rawClients, rawAppointments);
      const vikaRestored = migrateVitaToVika(cleanedBackup.clients, cleanedBackup.appointments);
      const reconciledRestored = reconcileClientsFromAppointments(
        vikaRestored.clients,
        vikaRestored.appointments,
        ownerId,
        getLocalIsoDate(0),
        deletedClientKeysRef.current
      );
      const restoredClients = reconciledRestored.clients;
      const restoredAppointments = reconciledRestored.appointments;

      persistSettingsChange(restoredSettings);
      setServices(restoredServices);
      setClients(restoredClients);
      setAppointments(restoredAppointments);

      if (uid) {
        restoredServices.forEach((srv) => {
          void saveServiceCloud(uid, srv, false).catch(console.error);
        });
        restoredClients.forEach((cli) => {
          void saveClientCloud(uid, cli, false).catch(console.error);
        });
        restoredAppointments.forEach((apt) => {
          void saveAppointmentCloud(uid, apt, false).catch(console.error);
        });
      }

      showToast(ka.settings.backupRestoredToast);
    },
    [firebaseUser, persistSettingsChange, showToast]
  );

  const promptRestoreConfirmation = useCallback(
    (backup: EkoNailsBackupPayload) => {
      const dateStr = formatBackupDateKa(backup.exportedAt) || backup.exportedAt.slice(0, 10);
      setConfirmDialog({
        title: ka.settings.backupRestoreConfirmTitle,
        message: ka.settings.backupRestoreConfirmMsg(
          dateStr,
          backup.clients.length,
          backup.appointments.length,
          backup.services.length
        ),
        confirmLabel: ka.settings.backupRestoreBtn,
        danger: true,
        onConfirm: () => applyRestoredBackupPayload(backup),
      });
    },
    [applyRestoredBackupPayload]
  );

  const ensureSignedInUserForBackup = async (): Promise<{
    user: User | null;
    redirected?: boolean;
    authError?: unknown;
  }> => {
    const existing = firebaseUser || getCurrentFirebaseUser();
    if (existing) {
      return { user: existing };
    }
    try {
      const { user, redirected } = await signInWithGoogle(true);
      if (redirected) return { user: null, redirected: true };
      return { user: user || getCurrentFirebaseUser() };
    } catch (err) {
      return { user: null, authError: err };
    }
  };

  const handleBackupNowDrive = async () => {
    setBackupBusy('saving');
    try {
      const { user, redirected, authError } = await ensureSignedInUserForBackup();
      if (redirected) {
        showToast('გადამისამართება Google-ით შესვლაზე...', 'info');
        return;
      }
      if (authError) {
        showToast(formatFirebaseAuthError(authError), 'error');
        return;
      }
      if (!user) {
        showToast(ka.settings.backupDriveAuthNeeded, 'error');
        return;
      }

      const payload = buildFullBackupPayload({
        settings: settingsRef.current,
        services: servicesRef.current,
        clients: clientsRef.current,
        appointments: appointmentsRef.current,
      });

      // 1. Always save full JSON backup reliably in Cloud Firestore (users/{uid}/backups/latest)
      const cloudSaved = await saveBackupCloud(user.uid, payload);

      // 2. Also mirror a copy to Google Drive appDataFolder whenever a valid Drive OAuth token is available
      let syncedDrive = false;
      const driveToken = getGoogleAccessToken();
      if (driveToken) {
        try {
          await uploadBackupToGoogleDrive(driveToken, payload);
          syncedDrive = true;
        } catch {
          // Firestore backup already succeeded; Drive sync is optional mirror
        }
      }

      persistSettingsChange({
        ...settingsRef.current,
        lastBackupAt: cloudSaved.updatedAtIso || payload.exportedAt,
      });
      showToast(syncedDrive ? ka.settings.backupSavedDriveToast : ka.settings.backupSavedCloudToast);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      showToast(msg || 'სარეზერვო შენახვა ვერ შესრულდა', 'error');
    } finally {
      setBackupBusy('idle');
    }
  };

  const handleRestoreDrive = async () => {
    setBackupBusy('restoring');
    try {
      const { user, redirected, authError } = await ensureSignedInUserForBackup();
      if (redirected) {
        showToast('გადამისამართება Google-ით შესვლაზე...', 'info');
        return;
      }
      if (authError) {
        showToast(formatFirebaseAuthError(authError), 'error');
        return;
      }
      if (!user) {
        showToast(ka.settings.backupDriveAuthNeeded, 'error');
        return;
      }

      const ownerId = user.uid || settingsRef.current.ownerId;
      let backup: EkoNailsBackupPayload | null = await loadBackupCloud(user.uid);

      // If a valid Drive token is present, check Google Drive as fallback or if newer
      const driveToken = getGoogleAccessToken();
      if (driveToken) {
        try {
          const driveBackup = await downloadLatestBackupFromGoogleDrive(driveToken, ownerId);
          if (
            !backup ||
            (driveBackup.exportedAt &&
              backup.exportedAt &&
              driveBackup.exportedAt > backup.exportedAt)
          ) {
            backup = driveBackup;
          }
        } catch {
          // Ignore Drive errors if Firestore backup is present
        }
      }

      if (!backup) {
        showToast(ka.settings.backupDriveNotFound, 'error');
        return;
      }
      promptRestoreConfirmation(backup);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'DRIVE_BACKUP_NOT_FOUND') {
        showToast(ka.settings.backupDriveNotFound, 'error');
      } else {
        showToast(msg || 'სარეზერვო ასლიდან აღდგენა ვერ შესრულდა', 'error');
      }
    } finally {
      setBackupBusy('idle');
    }
  };

  const handleDownloadLocalBackup = () => {
    const payload = buildFullBackupPayload({
      settings: settingsRef.current,
      services: servicesRef.current,
      clients: clientsRef.current,
      appointments: appointmentsRef.current,
    });
    downloadBackupJsonLocally(payload);
    persistSettingsChange({
      ...settingsRef.current,
      lastBackupAt: payload.exportedAt,
    });
    showToast(ka.settings.backupDownloadedLocalToast);
  };

  const handleUploadLocalBackupFile = async (file: File) => {
    try {
      const ownerId = firebaseUser?.uid || settingsRef.current.ownerId;
      const backup = await readLocalBackupJsonFile(file, ownerId);
      promptRestoreConfirmation(backup);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'სარეზერვო JSON ფაილი ვერ წაიკითხა',
        'error'
      );
    }
  };

  // Quietly run automatic cloud backup (Firestore + optional Google Drive mirror) when authorized admin is signed in and interval is due
  useEffect(() => {
    if (!firebaseUser || !isAdminUser || !adminAccessResolved || !isOnline || autoBackupAttemptedRef.current) return;
    if (isNativeApp && (!nativeDataReady || nativeGateState !== 'unlocked')) return;
    if (!isAutoBackupDue(settings.lastBackupAt, settings.backupFrequency)) return;

    autoBackupAttemptedRef.current = true;
    const payload = buildFullBackupPayload({
      settings: settingsRef.current,
      services: servicesRef.current,
      clients: clientsRef.current,
      appointments: appointmentsRef.current,
    });
    void saveBackupCloud(firebaseUser.uid, payload)
      .then((res) => {
        const token = getGoogleAccessToken();
        if (token) {
          void uploadBackupToGoogleDrive(token, payload).catch(() => {
            // Optional Drive mirror failure does not block cloud backup
          });
        }
        persistSettingsChange({
          ...settingsRef.current,
          lastBackupAt: res.updatedAtIso || payload.exportedAt,
        });
      })
      .catch(() => {
        // Silent fallback: user can trigger manual backup or offline JSON anytime
      });
  }, [
    firebaseUser,
    isAdminUser,
    adminAccessResolved,
    isNativeApp,
    nativeDataReady,
    nativeGateState,
    isOnline,
    settings.lastBackupAt,
    settings.backupFrequency,
    persistSettingsChange,
  ]);

  const handleSaveTransportSettings = (next: UserSettings) => {
    persistSettingsChange({
      ...next,
      theme: settingsRef.current.theme,
    });
    showToast(ka.transport.savedToast);
  };

  const handleAddServiceAtTop = (item: ServiceItem) => {
    const normalized = { ...item, ownerId: firebaseUser?.uid || settings.ownerId };
    const nextList = [normalized, ...servicesRef.current];
    setServices(nextList);
    if (firebaseUser) {
      void saveServiceCloud(firebaseUser.uid, normalized, true).catch(console.error);
      void syncPublicServicesCloud(nextList);
    }
  };

  const handleUpdateService = (item: ServiceItem) => {
    const normalized = { ...item, ownerId: firebaseUser?.uid || settings.ownerId };
    const nextList = servicesRef.current.map((s) => (s.id === item.id ? normalized : s));
    setServices(nextList);
    if (firebaseUser && normalized.name.trim()) {
      const uid = firebaseUser.uid;
      const existingTimer = serviceSaveTimersRef.current.get(normalized.id);
      if (existingTimer) window.clearTimeout(existingTimer);
      const timerId = window.setTimeout(() => {
        serviceSaveTimersRef.current.delete(normalized.id);
        void saveServiceCloud(uid, normalized, false).catch(console.error);
        void syncPublicServicesCloud(servicesRef.current);
      }, 300);
      serviceSaveTimersRef.current.set(normalized.id, timerId);
    }
  };

  const handleDeleteService = (serviceId: string) => {
    if (services.length <= 1) {
      showToast(ka.services.minOneService, 'error');
      return;
    }
    const existingTimer = serviceSaveTimersRef.current.get(serviceId);
    if (existingTimer) {
      window.clearTimeout(existingTimer);
      serviceSaveTimersRef.current.delete(serviceId);
    }
    const nextList = servicesRef.current.filter((s) => s.id !== serviceId);
    setServices(nextList);
    if (firebaseUser) {
      void deleteServiceCloud(firebaseUser.uid, serviceId).catch(console.error);
      void syncPublicServicesCloud(nextList);
    }
    showToast(ka.services.savedToast);
  };

  const createScheduledAppointmentForClient = useCallback(
    (client: Client, slot: ClientScheduleSlot, uid: string): Appointment => {
      const currentSettings = settingsRef.current;
      const regularServices =
        client.hasRegularServices && client.regularServiceIds?.length
          ? servicesRef.current.filter((s) => client.regularServiceIds?.includes(s.id))
          : [];
      const chosenServices =
        regularServices.length > 0
          ? regularServices
          : servicesRef.current[0]
            ? [servicesRef.current[0]]
            : [];
      const dur = chosenServices.reduce((sum, s) => sum + s.durationMinutes, 0) || 60;
      const buf = chosenServices.reduce((sum, s) => sum + s.bufferMinutes, 0) || 10;
      const price = chosenServices.reduce((sum, s) => sum + s.price, 0) || 55;
      const paidParking = currentSettings.transportMode === 'car';

      return {
        id: `apt-cli-${Date.now()}`,
        ownerId: uid,
        clientId: client.id,
        clientName: client.name,
        clientPhone: client.phone,
        city: client.city,
        district: client.district,
        street: client.street,
        apartment: client.apartment,
        accessNotes: client.accessNotes,
        lat: client.lat,
        lng: client.lng,
        date: slot.date,
        startMinutes: timeToMinutes(slot.time),
        serviceIds: chosenServices.map((s) => s.id),
        serviceNames: chosenServices.length
          ? chosenServices.map((s) => s.name)
          : ['გელ-ლაქი + მოხსნა'],
        baseDurationMinutes: dur,
        bufferMinutes: buf,
        useBuffer: false,
        totalDurationMinutes: dur,
        paidParking,
        parkingCost: calculateHourlyParking(
          dur,
          currentSettings.parkingRatePerHour,
          currentSettings.transportMode,
          paidParking
        ),
        price,
        travelKm: 4.5,
        travelMinutes: 15,
        travelCost: calculateTravelCost(4.5, currentSettings.transportMode, currentSettings),
        travelSource: 'offline',
        transportMode: currentSettings.transportMode,
        calendarEventId: '',
        notes: client.nailNotes,
        status: 'scheduled',
      };
    },
    []
  );

  const handleSaveClient = async (
    client: Client,
    isNew: boolean,
    onSaved?: () => void,
    scheduleSlot?: ClientScheduleSlot
  ): Promise<'saved' | 'duplicate' | 'error'> => {
    const existingMatch = findClientByPhone(
      clients,
      client.phone,
      isNew ? undefined : client.id
    );
    if (existingMatch) {
      const existingScheduled = getClientScheduledAppointments(appointments, existingMatch);
      setPendingDuplicate({
        kind: 'client',
        client,
        isNew,
        onSaved,
        scheduleSlot,
        existingClient: existingMatch,
        existingScheduledAppointments: existingScheduled,
        preview: {
          clientName: client.name,
          phone: client.phone,
          address: [client.city, client.district, client.street, client.apartment]
            .filter(Boolean)
            .join(', '),
          date: scheduleSlot?.date,
          startMinutes: scheduleSlot ? timeToMinutes(scheduleSlot.time) : undefined,
          hasAppointment: Boolean(scheduleSlot),
          notes: client.nailNotes,
        },
      });
      return 'duplicate';
    }

    const uid = firebaseUser?.uid || settings.ownerId;
    const prevRecord = clientsRef.current.find((c) => c.id === client.id);
    const actuallyNew = isNew || !prevRecord;
    const phoneChanged =
      Boolean(prevRecord) &&
      normalizePhoneKey(prevRecord?.phone) !== normalizePhoneKey(client.phone);
    const nowIso = new Date().toISOString();
    const normalized: Client = {
      ...client,
      ownerId: uid,
      updatedAt: nowIso,
      ...(phoneChanged && !client.customAvatar
        ? { avatarUpdatedAt: undefined }
        : {}),
    };

    // Identify any linked website customer_profiles document so Admin edits stay 100% in sync
    const derivedProfileUid =
      (normalized.customerUid || '').trim() ||
      (normalized.id.startsWith('web-user-') ? normalized.id.slice('web-user-'.length).trim() : '');
    const normalizedPhoneKey = normalizePhoneKey(normalized.phone);
    const normalizedEmailKey = (normalized.email || '').trim().toLowerCase();
    const linkedProfile = customerProfilesRef.current.find(
      (p) =>
        (derivedProfileUid && p.uid === derivedProfileUid) ||
        (normalizedPhoneKey && normalizePhoneKey(p.phone) === normalizedPhoneKey) ||
        (normalizedEmailKey && (p.email || '').trim().toLowerCase() === normalizedEmailKey)
    );
    const targetCustomerProfileUid = derivedProfileUid || linkedProfile?.uid || '';

    const prevClientsSnapshot = clientsRef.current;
    const prevProfilesSnapshot = customerProfilesRef.current;

    // Persist to Cloud Firestore FIRST when signed in so any failure shows a real error instead of silently reverting
    if (firebaseUser) {
      try {
        await saveClientCloud(firebaseUser.uid, normalized, actuallyNew);
        if (targetCustomerProfileUid) {
          await adminUpdateCustomerProfileCloud(targetCustomerProfileUid, {
            name: normalized.name,
            phone: normalized.phone,
            city: normalized.city,
            district: normalized.district,
            address: normalized.street,
            note: normalized.nailNotes,
            email: normalized.email,
          }).catch((profileErr) => {
            console.error('[handleSaveClient] Linked customer_profiles sync error:', profileErr);
          });
        }
      } catch (err) {
        console.error('[handleSaveClient] Firestore save failed:', err);
        setClients(prevClientsSnapshot);
        clientsRef.current = prevClientsSnapshot;
        setCustomerProfiles(prevProfilesSnapshot);
        customerProfilesRef.current = prevProfilesSnapshot;
        showToast(
          'ცვლილებების შენახვა ვერ მოხერხდა — შეამოწმეთ ინტერნეტი და სცადეთ კიდევ ერთხელ',
          'error'
        );
        return 'error';
      }
    }

    const nextClients = actuallyNew
      ? [normalized, ...clientsRef.current]
      : clientsRef.current.map((c) => (c.id === normalized.id ? normalized : c));
    clientsRef.current = nextClients;
    setClients(nextClients);

    if (targetCustomerProfileUid) {
      const nextProfiles = customerProfilesRef.current.map((p) =>
        p.uid === targetCustomerProfileUid
          ? {
              ...p,
              name: normalized.name || p.name,
              phone: normalized.phone || p.phone,
              city: normalized.city || p.city,
              district: normalized.district,
              address: normalized.street,
              note: normalized.nailNotes,
              updatedAt: nowIso,
            }
          : p
      );
      customerProfilesRef.current = nextProfiles;
      setCustomerProfiles(nextProfiles);
    }

    // If Admin intentionally re-adds/saves a previously deleted client, remove their tombstone keys
    const savedKeys = new Set(buildClientDeletionKeys(normalized));
    if (savedKeys.size > 0 && deletedClientKeysRef.current.size > 0) {
      const hasOverlap = Array.from(savedKeys).some((k) => deletedClientKeysRef.current.has(k));
      if (hasOverlap) {
        const pruned = Array.from(deletedClientKeysRef.current).filter((k) => !savedKeys.has(k));
        setDeletedClientIds(pruned);
        deletedClientKeysRef.current = new Set(pruned);
        void saveSharedDeletedClientIdsCloud(pruned).catch(console.error);
      }
    }

    if (actuallyNew || phoneChanged) {
      triggerAutoFetchClientAvatar(normalized);
    }

    if (scheduleSlot) {
      const apt = createScheduledAppointmentForClient(normalized, scheduleSlot, uid);
      setAppointments((prev) => [...prev, apt]);
      if (firebaseUser) {
        void saveAppointmentCloud(firebaseUser.uid, apt, true).catch(console.error);
      }
      setSelectedDate(apt.date);
    }

    onSaved?.();
    showToast(
      scheduleSlot
        ? 'მომხმარებელი და ვიზიტი დაემატა განრიგში'
        : isNew
          ? 'ახალი მომხმარებელი დაემატა'
          : 'მომხმარებელი განახლდა'
    );
    return 'saved';
  };

  const handleDeleteClient = (client: Client) => {
    setConfirmDialog({
      title: ka.districts.deleteClientTitle,
      message: ka.districts.deleteClientMsg(client.name),
      confirmLabel: ka.common.delete,
      danger: true,
      onConfirm: async () => {
        const targetKeys = new Set(buildClientDeletionKeys(client));
        const targetPhoneKey = normalizePhoneKey(client.phone);
        const targetEmailKey = (client.email || '').trim().toLowerCase();
        const derivedProfileUid =
          (client.customerUid || '').trim() ||
          (client.id.startsWith('web-user-') ? client.id.slice('web-user-'.length).trim() : '');

        // Match ALL linked client records (manual + synced) and customer_profiles docs
        const matchingClients = clientsRef.current.filter(
          (c) =>
            c.id === client.id ||
            (derivedProfileUid && c.customerUid === derivedProfileUid) ||
            (targetPhoneKey && normalizePhoneKey(c.phone) === targetPhoneKey) ||
            (targetEmailKey && (c.email || '').trim().toLowerCase() === targetEmailKey)
        );
        const matchingClientIds = new Set<string>([
          client.id,
          ...matchingClients.map((c) => c.id),
        ]);

        const matchingProfiles = customerProfilesRef.current.filter(
          (p) =>
            (derivedProfileUid && p.uid === derivedProfileUid) ||
            (targetPhoneKey && normalizePhoneKey(p.phone) === targetPhoneKey) ||
            (targetEmailKey && (p.email || '').trim().toLowerCase() === targetEmailKey)
        );
        const profileUidsToDelete = new Set<string>();
        if (derivedProfileUid) profileUidsToDelete.add(derivedProfileUid);
        matchingClients.forEach((c) => {
          if (c.customerUid?.trim()) profileUidsToDelete.add(c.customerUid.trim());
        });
        matchingProfiles.forEach((p) => {
          if (p.uid?.trim()) profileUidsToDelete.add(p.uid.trim());
        });

        // Collect all deletion tombstones so neither customer_profiles nor appointments resurrect them
        matchingClients.forEach((c) => {
          buildClientDeletionKeys(c).forEach((k) => targetKeys.add(k));
        });
        matchingProfiles.forEach((p) => {
          buildClientDeletionKeys({
            customerUid: p.uid,
            phone: p.phone,
            name: p.name,
            email: p.email,
          }).forEach((k) => targetKeys.add(k));
        });

        const prevDeletedListSnapshot = Array.from(deletedClientKeysRef.current);
        const prevClientsSnapshot = clientsRef.current;
        const prevProfilesSnapshot = customerProfilesRef.current;

        const nextDeletedList = Array.from(
          new Set([...prevDeletedListSnapshot, ...Array.from(targetKeys)])
        );
        deletedClientKeysRef.current = new Set(nextDeletedList);
        setDeletedClientIds(nextDeletedList);

        // Optimistically remove from local state + localStorage
        const nextClientsList = prevClientsSnapshot.filter(
          (c) => !matchingClientIds.has(c.id) && !isClientDeletedByKeys(c, deletedClientKeysRef.current)
        );
        setClients(nextClientsList);
        try {
          localStorage.setItem(LS_KEYS.clients, JSON.stringify(nextClientsList));
        } catch {
          // ignore
        }

        if (profileUidsToDelete.size > 0) {
          setCustomerProfiles((prev) => prev.filter((p) => !profileUidsToDelete.has(p.uid)));
        }

        // Await Firestore deletions + tombstones and rollback on failure
        try {
          const cloudTasks: Promise<unknown>[] = [
            saveSharedDeletedClientIdsCloud(nextDeletedList),
          ];
          if (firebaseUser) {
            matchingClientIds.forEach((cid) => {
              if (!cid.startsWith('web-user-')) {
                cloudTasks.push(deleteClientCloud(firebaseUser.uid, cid));
              }
            });
            profileUidsToDelete.forEach((puid) => {
              cloudTasks.push(deleteCustomerProfileCloud(puid));
            });
          }
          await Promise.all(cloudTasks);
          showToast('მომხმარებელი წაიშალა', 'success');
        } catch (err) {
          console.error('[EkoNails] handleDeleteClient cloud delete failed:', err);
          deletedClientKeysRef.current = new Set(prevDeletedListSnapshot);
          setDeletedClientIds(prevDeletedListSnapshot);
          setClients(prevClientsSnapshot);
          setCustomerProfiles(prevProfilesSnapshot);
          try {
            localStorage.setItem(LS_KEYS.clients, JSON.stringify(prevClientsSnapshot));
          } catch {
            // ignore
          }
          showToast(
            'მომხმარებლის წაშლა ვერ მოხერხდა. შეამოწმეთ კავშირი და სცადეთ თავიდან.',
            'error'
          );
        }
      },
    });
  };

  // Persist booking locally + Firestore, and optionally prompt explicit confirmation for Google Calendar sync
  const persistBooking = useCallback(
    async (
      payload: BookingResolutionPayload,
      syncCalendar: boolean,
      options?: { updatedClient?: Client; toastOverride?: string }
    ) => {
      const uid = firebaseUser?.uid;
      const prevAppointmentsSnapshot = appointmentsRef.current;
      const prevClientsSnapshot = clientsRef.current;
      const prevApt = payload.isEdit
        ? prevAppointmentsSnapshot.find((a) => a.id === payload.appointment.id)
        : undefined;
      const preservedPublicBookingId =
        payload.appointment.sourcePublicBookingId || prevApt?.sourcePublicBookingId;
      let savedApt: Appointment = {
        ...payload.appointment,
        ownerId: uid || payload.appointment.ownerId,
        ...(preservedPublicBookingId ? { sourcePublicBookingId: preservedPublicBookingId } : {}),
      };

      if (syncCalendar && getCalendarAccessToken()) {
        try {
          const eventId = payload.isEdit
            ? await updateCalendarEvent(savedApt, settings.autoReminders)
            : await createCalendarEvent(savedApt, settings.autoReminders);
          if (eventId) {
            savedApt = { ...savedApt, calendarEventId: eventId };
            showToast(ka.calendarConfirm.syncedToast);
          }
        } catch (err) {
          console.error(err);
          showToast(ka.calendarConfirm.syncErrorToast, 'error');
        }
      }

      const clientCloudWrites: Array<() => Promise<void>> = [];
      const clientsForAvatarFetch: Client[] = [];
      let nextClientsList = prevClientsSnapshot;

      if (options?.updatedClient) {
        const updatedCli: Client = {
          ...options.updatedClient,
          ownerId: uid || options.updatedClient.ownerId || settings.ownerId,
        };
        const existsInBase = prevClientsSnapshot.some((c) => c.id === updatedCli.id);
        nextClientsList = existsInBase
          ? prevClientsSnapshot.map((c) => (c.id === updatedCli.id ? updatedCli : c))
          : [updatedCli, ...prevClientsSnapshot];
        if (uid) {
          clientCloudWrites.push(() => saveClientCloud(uid, updatedCli, !existsInBase));
        }
        clientsForAvatarFetch.push(updatedCli);
      } else if (payload.newClient) {
        const newCli = { ...payload.newClient, ownerId: uid || settings.ownerId };
        nextClientsList = [newCli, ...prevClientsSnapshot];
        if (uid) {
          clientCloudWrites.push(() => saveClientCloud(uid, newCli, true));
        }
        clientsForAvatarFetch.push(newCli);
      } else {
        const reconciledSave = reconcileClientsFromAppointments(
          prevClientsSnapshot,
          [savedApt],
          uid || settings.ownerId,
          getLocalIsoDate(0),
          deletedClientKeysRef.current
        );
        if (reconciledSave.updatedAppointments[0]) {
          savedApt = reconciledSave.updatedAppointments[0];
        }
        if (reconciledSave.addedClients.length > 0 || reconciledSave.updatedClients.length > 0) {
          nextClientsList = reconciledSave.clients;
          if (uid) {
            reconciledSave.addedClients.forEach((cli) => {
              clientCloudWrites.push(() => saveClientCloud(uid, { ...cli, ownerId: uid }, true));
            });
            reconciledSave.updatedClients.forEach((cli) => {
              clientCloudWrites.push(() => saveClientCloud(uid, { ...cli, ownerId: uid }, false));
            });
          }
          clientsForAvatarFetch.push(...reconciledSave.addedClients);
        } else if (savedApt.clientId) {
          nextClientsList = prevClientsSnapshot.map((c) =>
            c.id === savedApt.clientId ? { ...c, status: 'scheduled' } : c
          );
        }
      }

      const appointmentCloudWrites: Array<() => Promise<void>> = [];
      const shiftedAptsToSync: Appointment[] = [];
      let movedAptToSync: Appointment | null = null;
      let removedUnscheduledApt: Appointment | null = null;

      let nextAppointmentsList = upsertAppointmentInList(prevAppointmentsSnapshot, savedApt);

      if (payload.cascadeShifts && payload.cascadeShifts.length > 0) {
        const shiftMap = new Map(
          payload.cascadeShifts.map((s) => [s.appointmentId, s.newStartMinutes])
        );
        nextAppointmentsList = nextAppointmentsList.map((a) => {
          const newStart = shiftMap.get(a.id);
          if (newStart === undefined) return a;
          const shifted = { ...a, startMinutes: newStart };
          shiftedAptsToSync.push(shifted);
          if (uid) {
            appointmentCloudWrites.push(() => saveAppointmentCloud(uid, shifted, false));
          }
          return shifted;
        });
      }

      if (payload.moveNextToDate) {
        const { appointmentId, newDate } = payload.moveNextToDate;
        nextAppointmentsList = nextAppointmentsList.map((a) => {
          if (a.id !== appointmentId) return a;
          const moved = { ...a, date: newDate };
          movedAptToSync = moved;
          if (uid) {
            appointmentCloudWrites.push(() => saveAppointmentCloud(uid, moved, false));
          }
          return moved;
        });
      }

      if (payload.unscheduleNextId) {
        removedUnscheduledApt =
          nextAppointmentsList.find((a) => a.id === payload.unscheduleNextId) || null;
        nextAppointmentsList = nextAppointmentsList.filter(
          (a) => a.id !== payload.unscheduleNextId
        );
        if (uid) {
          const delId = payload.unscheduleNextId;
          appointmentCloudWrites.push(() => deleteAppointmentCloud(uid, delId));
        }
        if (removedUnscheduledApt?.clientId) {
          const waitlistClientId = removedUnscheduledApt.clientId;
          nextClientsList = nextClientsList.map((c) =>
            c.id === waitlistClientId ? { ...c, status: 'waitlist' } : c
          );
        }
      }

      if (uid) {
        appointmentCloudWrites.unshift(() =>
          saveAppointmentCloud(uid, savedApt, !payload.isEdit)
        );
      }

      // Register pending mutations so stale onSnapshot echoes cannot revert the rescheduled date/time
      const mutTs = Date.now();
      const pendingIds: string[] = [savedApt.id];
      pendingAppointmentMutationsRef.current.set(savedApt.id, {
        type: 'upsert',
        apt: savedApt,
        ts: mutTs,
      });
      for (const shifted of shiftedAptsToSync) {
        pendingIds.push(shifted.id);
        pendingAppointmentMutationsRef.current.set(shifted.id, {
          type: 'upsert',
          apt: shifted,
          ts: mutTs,
        });
      }
      if (movedAptToSync) {
        const moved = movedAptToSync as Appointment;
        pendingIds.push(moved.id);
        pendingAppointmentMutationsRef.current.set(moved.id, {
          type: 'upsert',
          apt: moved,
          ts: mutTs,
        });
      }
      if (removedUnscheduledApt) {
        pendingIds.push(removedUnscheduledApt.id);
        pendingAppointmentMutationsRef.current.set(removedUnscheduledApt.id, {
          type: 'delete',
          ts: mutTs,
        });
      }

      // Optimistic UI update, followed by awaited Firestore persistence with rollback on failure
      setClients(nextClientsList);
      commitAppointmentsState(nextAppointmentsList);

      if (uid) {
        try {
          await Promise.all([
            ...clientCloudWrites.map((run) => run()),
            ...appointmentCloudWrites.map((run) => run()),
          ]);
        } catch (err) {
          console.error('[EkoNails] persistBooking cloud write failed:', err);
          pendingIds.forEach((id) => pendingAppointmentMutationsRef.current.delete(id));
          commitAppointmentsState(prevAppointmentsSnapshot);
          setClients(prevClientsSnapshot);
          showToast(
            'ვიზიტის შენახვა ვერ მოხერხდა. შეამოწმეთ კავშირი და სცადეთ თავიდან.',
            'error'
          );
          return;
        }
      }

      clientsForAvatarFetch.forEach((cli) => triggerAutoFetchClientAvatar(cli));

      // Automatic silent customer email notifications + linked public_bookings sync
      const explicitClientEmail = options?.updatedClient?.email || payload.newClient?.email || '';
      if (!payload.isEdit) {
        dispatchAppointmentEmail(savedApt, 'confirmed', {
          explicitEmail: explicitClientEmail,
        });
      } else {
        const scheduleOrDetailsChanged =
          !prevApt ||
          prevApt.date !== savedApt.date ||
          prevApt.startMinutes !== savedApt.startMinutes ||
          Boolean(prevApt.timeUnknown) !== Boolean(savedApt.timeUnknown) ||
          prevApt.serviceNames.join('|') !== savedApt.serviceNames.join('|') ||
          prevApt.street !== savedApt.street ||
          prevApt.district !== savedApt.district;
        if (scheduleOrDetailsChanged) {
          void syncLinkedPublicBookingOnUpdate(savedApt);
          dispatchAppointmentEmail(savedApt, 'rescheduled', {
            explicitEmail: explicitClientEmail,
            previousDate: prevApt?.date,
            previousTime: prevApt
              ? isTimeUnknown(prevApt)
                ? 'დრო დასაზუსტებელია'
                : minutesToTime(prevApt.startMinutes)
              : undefined,
          });
        }
      }

      if (shiftedAptsToSync.length > 0) {
        shiftedAptsToSync.forEach((shifted) => {
          void syncLinkedPublicBookingOnUpdate(shifted);
          const orig = prevAppointmentsSnapshot.find((a) => a.id === shifted.id);
          if (!orig) return;
          dispatchAppointmentEmail(shifted, 'rescheduled', {
            previousDate: orig.date,
            previousTime: isTimeUnknown(orig)
              ? 'დრო დასაზუსტებელია'
              : minutesToTime(orig.startMinutes),
          });
        });
      }

      if (movedAptToSync) {
        const moved = movedAptToSync as Appointment;
        void syncLinkedPublicBookingOnUpdate(moved);
        const orig = prevAppointmentsSnapshot.find((a) => a.id === moved.id);
        if (orig) {
          dispatchAppointmentEmail(moved, 'rescheduled', {
            previousDate: orig.date,
            previousTime: isTimeUnknown(orig)
              ? 'დრო დასაზუსტებელია'
              : minutesToTime(orig.startMinutes),
          });
        }
      }

      if (removedUnscheduledApt) {
        if (removedUnscheduledApt.sourcePublicBookingId) {
          void syncLinkedPublicBookingStatus(
            removedUnscheduledApt.sourcePublicBookingId,
            'cancelled'
          );
        }
        dispatchAppointmentEmail(removedUnscheduledApt, 'cancelled');
      }

      setSelectedDate(savedApt.date);
      setIsBookingOpen(false);
      setEditingAppointment(null);
      setPrefillClient(null);
      setGapStartMinutes(null);

      if (!syncCalendar) {
        showToast(
          options?.toastOverride || (payload.isEdit ? 'ვიზიტი განახლდა' : 'ვიზიტი დამატებულია')
        );
      }
    },
    [
      commitAppointmentsState,
      dispatchAppointmentEmail,
      firebaseUser,
      settings.autoReminders,
      settings.ownerId,
      showToast,
      syncLinkedPublicBookingOnUpdate,
      syncLinkedPublicBookingStatus,
    ]
  );

  const proceedBookingSave = useCallback(
    (
      payload: BookingResolutionPayload,
      options?: { updatedClient?: Client; toastOverride?: string }
    ) => {
      const canSyncCalendar = settings.googleCalendarSync && Boolean(getCalendarAccessToken());
      if (canSyncCalendar) {
        const startLabel = minutesToTime(payload.appointment.startMinutes);
        setConfirmDialog({
          title: payload.isEdit ? ka.calendarConfirm.updateTitle : ka.calendarConfirm.createTitle,
          message: payload.isEdit
            ? ka.calendarConfirm.updateMsg(
                payload.appointment.clientName,
                payload.appointment.date,
                startLabel
              )
            : ka.calendarConfirm.createMsg(
                payload.appointment.clientName,
                payload.appointment.date,
                startLabel
              ),
          confirmLabel: ka.calendarConfirm.confirm,
          cancelLabel: ka.calendarConfirm.skipCalendar,
          onConfirm: () => persistBooking(payload, true, options),
          onCancel: () => persistBooking(payload, false, options),
        });
      } else {
        void persistBooking(payload, false, options);
      }
    },
    [persistBooking, settings.googleCalendarSync]
  );

  const handleConfirmBookingSave = (payload: BookingResolutionPayload) => {
    const duplicateMatch = detectDuplicateForBooking({
      phone: payload.appointment.clientPhone,
      isEdit: payload.isEdit,
      isCreatingNewClient: Boolean(payload.newClient),
      editingAppointmentId: editingAppointment?.id || null,
      editingClientId: editingAppointment?.clientId || null,
      clients,
      appointments,
    });

    if (duplicateMatch) {
      const apt = payload.appointment;
      setPendingDuplicate({
        kind: 'booking',
        payload,
        existingClient: duplicateMatch.existingClient,
        existingScheduledAppointments: duplicateMatch.existingScheduledAppointments,
        preview: {
          clientName: apt.clientName,
          phone: apt.clientPhone,
          address: [apt.city, apt.district, apt.street, apt.apartment].filter(Boolean).join(', '),
          date: apt.date,
          startMinutes: apt.startMinutes,
          serviceNames: apt.serviceNames,
          price: apt.price,
          hasAppointment: true,
          notes: apt.notes,
        },
      });
      return;
    }

    proceedBookingSave(payload);
  };

  const handleDeleteAppointment = (apt: Appointment) => {
    const hasCalEvent = Boolean(apt.calendarEventId && getCalendarAccessToken());
    const timeDisplay = isTimeUnknown(apt) ? 'დრო დასაზუსტებელია' : minutesToTime(apt.startMinutes);
    setConfirmDialog({
      title: ka.schedule.deleteConfirmTitle,
      message: `${ka.schedule.deleteConfirmMsg(apt.clientName, timeDisplay)}${
        hasCalEvent ? ` ${ka.schedule.deleteCalendarNote}` : ''
      }`,
      confirmLabel: ka.common.delete,
      danger: true,
      onConfirm: async () => {
        if (hasCalEvent) {
          try {
            await deleteCalendarEvent(apt.calendarEventId);
          } catch (err) {
            console.error(err);
            showToast(ka.calendarConfirm.syncErrorToast, 'error');
          }
        }
        const prevAppointmentsSnapshot = appointmentsRef.current;
        pendingAppointmentMutationsRef.current.set(apt.id, {
          type: 'delete',
          ts: Date.now(),
        });
        commitAppointmentsState((prev) => prev.filter((a) => a.id !== apt.id));
        if (firebaseUser) {
          try {
            await deleteAppointmentCloud(firebaseUser.uid, apt.id);
          } catch (err) {
            console.error('[EkoNails] handleDeleteAppointment cloud delete failed:', err);
            pendingAppointmentMutationsRef.current.delete(apt.id);
            commitAppointmentsState(prevAppointmentsSnapshot);
            showToast(
              'ვიზიტის წაშლა ვერ მოხერხდა. შეამოწმეთ კავშირი და სცადეთ თავიდან.',
              'error'
            );
            return;
          }
        }
        if (apt.sourcePublicBookingId) {
          await syncLinkedPublicBookingStatus(apt.sourcePublicBookingId, 'cancelled');
        }
        dismissedDelayIdsRef.current.add(apt.id);
        setDelayAlert((curr) => (curr?.appointmentId === apt.id ? null : curr));
        dispatchAppointmentEmail(apt, 'cancelled');
        showToast('ვიზიტი წაიშალა', 'info');
      },
    });
  };

  const handleCompleteAppointment = useCallback(
    async (apt: Appointment, options?: { autoByGps?: boolean }) => {
      const prevAppointmentsSnapshot = appointmentsRef.current;
      const prevClientsSnapshot = clientsRef.current;
      const completed: Appointment = { ...apt, status: 'completed' };
      pendingAppointmentMutationsRef.current.set(completed.id, {
        type: 'upsert',
        apt: completed,
        ts: Date.now(),
      });
      commitAppointmentsState((prev) => upsertAppointmentInList(prev, completed));

      let intervalToastLabel: string | null = null;
      let prevClientStatus: Client['status'] = 'scheduled';
      let prevClientLastVisitDate = '';
      let updatedClientToSave: Client | null = null;

      if (apt.clientId) {
        const todayIso = getLocalIsoDate(0);
        const hasOtherUpcoming = appointmentsRef.current.some(
          (a) =>
            a.id !== apt.id &&
            a.status === 'scheduled' &&
            a.clientId === apt.clientId &&
            a.date >= todayIso
        );
        const targetClient = clientsRef.current.find((c) => c.id === apt.clientId);
        if (targetClient) {
          prevClientStatus = targetClient.status;
          prevClientLastVisitDate = targetClient.lastVisitDate;
          const updatedClient: Client = {
            ...targetClient,
            lastVisitDate: apt.date,
            status: hasOtherUpcoming ? targetClient.status : 'waitlist',
          };
          updatedClientToSave = updatedClient;
          setClients((prev) => prev.map((c) => (c.id === apt.clientId ? updatedClient : c)));
          if (!hasOtherUpcoming) {
            const eff = getClientEffectiveInterval(updatedClient, settingsRef.current);
            intervalToastLabel =
              eff.minDays === eff.maxDays
                ? `${eff.minDays} დღეში`
                : `${eff.minDays}–${eff.maxDays} დღეში`;
          }
        }
      }
      if (firebaseUser) {
        try {
          const writes: Promise<unknown>[] = [
            saveAppointmentCloud(firebaseUser.uid, completed, false),
          ];
          if (updatedClientToSave) {
            writes.push(saveClientCloud(firebaseUser.uid, updatedClientToSave, false));
          }
          await Promise.all(writes);
        } catch (err) {
          console.error('[EkoNails] handleCompleteAppointment cloud save failed:', err);
          pendingAppointmentMutationsRef.current.delete(completed.id);
          commitAppointmentsState(prevAppointmentsSnapshot);
          setClients(prevClientsSnapshot);
          showToast(
            'ვიზიტის დასრულების შენახვა ვერ მოხერხდა. შეამოწმეთ კავშირი და სცადეთ თავიდან.',
            'error'
          );
          return;
        }
      }
      if (apt.sourcePublicBookingId) {
        void syncLinkedPublicBookingStatus(apt.sourcePublicBookingId, 'completed');
      }

      if (options?.autoByGps) {
        const districtLabel = apt.district || apt.city;
        setAutoCompletedNotice({
          appointmentId: apt.id,
          clientId: apt.clientId,
          clientName: apt.clientName,
          district: districtLabel,
          previousClientStatus: prevClientStatus,
          previousClientLastVisitDate: prevClientLastVisitDate,
          completedAtMs: Date.now(),
        });
        void sendLocalNotification({
          title: ka.gps.autoCompletedNotifTitle,
          body: ka.gps.autoCompletedBanner(districtLabel),
        });
      } else {
        showToast(
          intervalToastLabel
            ? ka.districts.completedToWaitlistToast(apt.clientName, intervalToastLabel)
            : 'ვიზიტი დასრულებულად მოინიშნა'
        );
      }
    },
    [firebaseUser, showToast, syncLinkedPublicBookingStatus]
  );

  // Refresh GPS/Notification permissions on mount (gated on APK unlock)
  useEffect(() => {
    if (isNativeApp && nativeGateState !== 'unlocked') return;
    void checkGpsAndNotificationPermissions().then(setGpsPermissions);
  }, [isNativeApp, nativeGateState]);

  // Evaluate latest GPS coordinates against today's schedule
  const evaluateGpsCoords = useCallback(
    (coords: GpsCoordinates) => {
      lastGpsCoordsRef.current = coords;
      const now = new Date();
      const currentMinutes = now.getHours() * 60 + now.getMinutes();
      const todayIso = getLocalIsoDate(0, now);

      const result = evaluateGpsTrackingState({
        position: coords,
        todayIso,
        currentMinutes,
        appointments: appointmentsRef.current,
        activeCheckIn: activeCheckInRef.current,
        dismissedDelayIds: dismissedDelayIdsRef.current,
        alreadyAutoCompletedIds: autoCompletedIdsRef.current,
      });

      setActiveCheckIn(result.nextCheckIn);

      if (result.autoCompleteAppointment) {
        autoCompletedIdsRef.current.add(result.autoCompleteAppointment.id);
        handleCompleteAppointment(result.autoCompleteAppointment, { autoByGps: true });
      }

      if (result.delayAlert) {
        setDelayAlert(result.delayAlert);
        if (!notifiedDelayIdsRef.current.has(result.delayAlert.appointmentId)) {
          notifiedDelayIdsRef.current.add(result.delayAlert.appointmentId);
          void sendLocalNotification({
            title: ka.gps.delayNotifTitle,
            body: ka.gps.delayWarningBanner(
              result.delayAlert.clientName,
              result.delayAlert.district
            ),
          });
        }
      } else {
        setDelayAlert(null);
      }
    },
    [handleCompleteAppointment]
  );

  // Active GPS watcher when gpsTrackingEnabled is turned on (gated on APK unlock)
  useEffect(() => {
    if (!settings.gpsTrackingEnabled || (isNativeApp && nativeGateState !== 'unlocked')) {
      setActiveCheckIn(null);
      setDelayAlert(null);
      return;
    }

    let stopWatch: (() => void) | null = null;
    let disposed = false;

    void startGpsWatch((coords) => {
      if (!disposed) {
        evaluateGpsCoords(coords);
      }
    }).then((cleanup) => {
      if (disposed) {
        cleanup();
      } else {
        stopWatch = cleanup;
      }
    });

    // Re-evaluate every 60s so time-based delay alerts fire even if phone is stationary
    const intervalId = window.setInterval(() => {
      if (lastGpsCoordsRef.current) {
        evaluateGpsCoords({
          ...lastGpsCoordsRef.current,
          timestampMs: Date.now(),
        });
      }
    }, 60_000);

    return () => {
      disposed = true;
      stopWatch?.();
      window.clearInterval(intervalId);
    };
  }, [settings.gpsTrackingEnabled, isNativeApp, nativeGateState, evaluateGpsCoords]);

  const handleRequestGpsPermissions = useCallback(async () => {
    const nextPerms = await requestGpsAndNotificationPermissions();
    setGpsPermissions(nextPerms);
    if (nextPerms.location === 'denied') {
      showToast(ka.gps.permissionDeniedToast, 'error');
    } else if (nextPerms.microphone === 'denied') {
      showToast(
        'მიკროფონი დაბლოკილია — ჩართეთ: პარამეტრები → ეკოNail → უფლებები → მიკროფონი',
        'error'
      );
    } else if (nextPerms.microphone === 'granted' && nextPerms.location === 'granted') {
      showToast('ყველა უფლება დაშვებულია ✓');
    }
    return nextPerms;
  }, [showToast]);

  const handleRequestMicrophonePermission = useCallback(async () => {
    const micStatus = await requestMicrophonePermission();
    setGpsPermissions((prev) => ({ ...prev, microphone: micStatus }));
    if (micStatus === 'granted') {
      showToast('მიკროფონი დაშვებულია ✓');
    } else if (micStatus === 'denied') {
      showToast(
        'მიკროფონი დაბლოკილია — ჩართეთ: პარამეტრები → ეკოNail → უფლებები → მიკროფონი',
        'error'
      );
    }
  }, [showToast]);

  const handleRequestCameraPermission = useCallback(async () => {
    const cameraStatus = await requestCameraPermission();
    setGpsPermissions((prev) => ({ ...prev, camera: cameraStatus }));
    if (cameraStatus === 'granted') {
      showToast('კამერა დაშვებულია ✓');
    } else if (cameraStatus === 'denied') {
      showToast('ჩართეთ კამერა ტელეფონის პარამეტრებში', 'error');
    }
  }, [showToast]);

  const handleToggleGpsTracking = useCallback(
    async (nextVal: boolean) => {
      if (nextVal) {
        const perms = await requestGpsAndNotificationPermissions();
        setGpsPermissions(perms);
        if (perms.location === 'denied') {
          showToast(ka.gps.permissionDeniedToast, 'error');
          persistSettingsChange({ ...settingsRef.current, gpsTrackingEnabled: false });
          return;
        }
        persistSettingsChange({ ...settingsRef.current, gpsTrackingEnabled: true });
        showToast(ka.gps.enabledToast);
      } else {
        persistSettingsChange({ ...settingsRef.current, gpsTrackingEnabled: false });
        showToast(ka.gps.disabledToast, 'info');
      }
    },
    [persistSettingsChange, showToast]
  );

  const handleGpsOnboardingAllow = useCallback(async () => {
    try {
      localStorage.setItem(LS_KEYS.gpsOnboardingSeen, '1');
    } catch {
      // ignore
    }
    setIsGpsOnboardingOpen(false);
    await handleToggleGpsTracking(true);
  }, [handleToggleGpsTracking]);

  const handleGpsOnboardingLater = useCallback(() => {
    try {
      localStorage.setItem(LS_KEYS.gpsOnboardingSeen, '1');
    } catch {
      // ignore
    }
    setIsGpsOnboardingOpen(false);
  }, []);

  const handleUndoAutoComplete = useCallback(
    (notice: GpsAutoCompletedNotice) => {
      const targetApt = appointmentsRef.current.find((a) => a.id === notice.appointmentId);
      if (targetApt) {
        const restoredApt: Appointment = { ...targetApt, status: 'scheduled' };
        pendingAppointmentMutationsRef.current.set(restoredApt.id, {
          type: 'upsert',
          apt: restoredApt,
          ts: Date.now(),
        });
        commitAppointmentsState((prev) => upsertAppointmentInList(prev, restoredApt));
        if (firebaseUser) {
          void saveAppointmentCloud(firebaseUser.uid, restoredApt, false).catch(console.error);
        }
      }
      if (notice.clientId) {
        const targetClient = clientsRef.current.find((c) => c.id === notice.clientId);
        if (targetClient) {
          const restoredClient: Client = {
            ...targetClient,
            status: notice.previousClientStatus,
            lastVisitDate: notice.previousClientLastVisitDate,
          };
          setClients((prev) =>
            prev.map((c) => (c.id === restoredClient.id ? restoredClient : c))
          );
          if (firebaseUser) {
            void saveClientCloud(firebaseUser.uid, restoredClient, false).catch(console.error);
          }
        }
      }
      autoCompletedIdsRef.current.delete(notice.appointmentId);
      setAutoCompletedNotice(null);
      showToast(ka.gps.undoneToast, 'info');
    },
    [firebaseUser, showToast]
  );

  const openWhatsappLink = useCallback(
    (phone: string, text: string) => {
      const digits = phone.replace(/\D/g, '');
      if (!digits) {
        showToast(ka.assistant.actionNoPhoneToast, 'error');
        return;
      }
      const normalized = digits.startsWith('995')
        ? digits
        : digits.length === 9 && digits.startsWith('5')
          ? `995${digits}`
          : digits;
      const url = `https://wa.me/${normalized}?text=${encodeURIComponent(text)}`;
      const link = document.createElement('a');
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    },
    [showToast]
  );

  const handleShiftAppointmentMinutes = useCallback(
    async (appointmentId: string, deltaMinutes: number) => {
      const target = appointmentsRef.current.find(
        (a) => a.id === appointmentId && a.status === 'scheduled'
      );
      if (!target) return;

      const safeDelta = Math.max(5, Math.min(180, Math.round(deltaMinutes)));
      const shiftIsoDateByDays = (isoDate: string, deltaDays: number): string => {
        if (!deltaDays) return isoDate;
        const [y, m, d] = isoDate.split('-').map(Number);
        const dt = new Date(y, (m || 1) - 1, (d || 1) + deltaDays);
        const yy = dt.getFullYear();
        const mm = String(dt.getMonth() + 1).padStart(2, '0');
        const dd = String(dt.getDate()).padStart(2, '0');
        return `${yy}-${mm}-${dd}`;
      };

      const computeShiftedDateAndTime = (baseDate: string, rawMinutes: number) => {
        const dayOffset = Math.floor(rawMinutes / 1440);
        const wrappedMinutes = ((rawMinutes % 1440) + 1440) % 1440;
        const date = dayOffset === 0 ? baseDate : shiftIsoDateByDays(baseDate, dayOffset);
        return {
          date,
          startMinutes: wrappedMinutes,
          time: minutesToTime(wrappedMinutes),
        };
      };

      const rawTargetStart = target.startMinutes + safeDelta;
      const updates = new Map<string, { date: string; startMinutes: number; time: string }>();
      updates.set(target.id, computeShiftedDateAndTime(target.date, rawTargetStart));

      // Cascade subsequent overlapping same-day appointments cleanly
      const dayPeers = appointmentsRef.current
        .filter((a) => a.date === target.date && a.status === 'scheduled')
        .sort((a, b) => a.startMinutes - b.startMinutes);

      let prevEnd = rawTargetStart + Math.max(0, Number(target.totalDurationMinutes) || 0);
      for (const peer of dayPeers) {
        if (peer.id === target.id || peer.startMinutes < target.startMinutes) continue;
        const requiredStart = prevEnd + Math.max(5, peer.travelMinutes || 10);
        if (peer.startMinutes < requiredStart) {
          updates.set(peer.id, computeShiftedDateAndTime(peer.date, requiredStart));
          prevEnd = requiredStart + Math.max(0, Number(peer.totalDurationMinutes) || 0);
        } else {
          prevEnd = peer.startMinutes + Math.max(0, Number(peer.totalDurationMinutes) || 0);
        }
      }

      const prevAppointmentsSnapshot = appointmentsRef.current;
      const shiftTs = Date.now();
      const updatedAtIso = new Date(shiftTs).toISOString();
      const shiftedAppointments: Appointment[] = [];
      const updatedById = new Map<string, Appointment>();

      for (const a of prevAppointmentsSnapshot) {
        const shiftInfo = updates.get(a.id);
        if (!shiftInfo) continue;
        const updated: Appointment = {
          ...a,
          date: shiftInfo.date,
          startMinutes: shiftInfo.startMinutes,
          time: shiftInfo.time,
          timeUnknown: false,
          updatedAt: updatedAtIso,
        };
        shiftedAppointments.push(updated);
        updatedById.set(updated.id, updated);
        pendingAppointmentMutationsRef.current.set(updated.id, {
          type: 'upsert',
          apt: updated,
          ts: shiftTs,
        });
      }

      if (shiftedAppointments.length === 0) return;

      commitAppointmentsState((prev) => prev.map((a) => updatedById.get(a.id) ?? a));

      if (firebaseUser) {
        try {
          await Promise.all(
            shiftedAppointments.map((updated) =>
              saveAppointmentCloud(firebaseUser.uid, updated, false)
            )
          );
        } catch (err) {
          console.error('[EkoNails] handleShiftAppointmentMinutes cloud save failed:', err);
          shiftedAppointments.forEach((updated) => {
            pendingAppointmentMutationsRef.current.delete(updated.id);
          });
          commitAppointmentsState(prevAppointmentsSnapshot);
          showToast(
            'ვიზიტის გადაწევა ვერ შეინახა. შეამოწმეთ კავშირი და სცადეთ თავიდან.',
            'error'
          );
          return;
        }
      }

      const linkedPublicShifted = shiftedAppointments.filter((apt) =>
        Boolean(apt.sourcePublicBookingId)
      );
      if (linkedPublicShifted.length > 0) {
        await Promise.all(
          linkedPublicShifted.map((apt) => syncLinkedPublicBookingOnUpdate(apt))
        );
      }

      dismissedDelayIdsRef.current.add(appointmentId);
      setDelayAlert((curr) => (curr?.appointmentId === appointmentId ? null : curr));
      showToast(ka.assistant.actionShiftedToast(target.clientName, safeDelta));
    },
    [commitAppointmentsState, firebaseUser, showToast, syncLinkedPublicBookingOnUpdate]
  );

  const handleSendDelayWhatsapp = useCallback(
    (alert: GpsDelayAlert) => {
      const message = ka.gps.delayWhatsappMessage(alert.clientName, alert.district);
      openWhatsappLink(alert.clientPhone, message);
    },
    [openWhatsappLink]
  );

  const handleCancelAppointmentById = useCallback(
    (appointmentId: string) => {
      const target = appointmentsRef.current.find((a) => a.id === appointmentId);
      if (!target) return;
      handleDeleteAppointment(target);
    },
    [handleDeleteAppointment]
  );

  const handleExecuteAssistantAction = useCallback(
    (action: AssistantAction) => {
      const isDesktop =
        typeof window !== 'undefined' && window.matchMedia('(min-width: 768px)').matches;
      const minimizeAssistantOnMobile = () => {
        if (!isDesktop) {
          setIsAssistantMinimized(true);
        }
      };

      const p = action.payload || {};
      const resolvedDate = p.date || action.date;
      const resolvedTime = p.time || action.startTime;
      const resolvedClientName = p.clientName || action.clientName;
      const resolvedDistrict = p.district || action.district;
      const resolvedServiceIds = p.serviceIds || action.serviceIds;
      const resolvedAllowOutside =
        typeof p.allowOutsideHours === 'boolean'
          ? p.allowOutsideHours
          : Boolean(action.allowOutsideHours);
      const resolvedTimeUnknown =
        typeof p.timeUnknown === 'boolean'
          ? p.timeUnknown
          : Boolean(action.timeUnknown);
      const resolvedServiceUnknown =
        typeof p.serviceUnknown === 'boolean'
          ? p.serviceUnknown
          : Boolean(action.serviceUnknown);
      const resolvedAppointmentId = p.appointmentId || action.appointmentId;
      const resolvedSearch = p.search || action.search;
      const resolvedSection = p.section || action.section;

      switch (action.type) {
        case 'open_new_booking':
        case 'open_booking': {
          setIsSettingsOpen(false);
          setActiveTab('schedule');
          if (resolvedDate) setSelectedDate(resolvedDate);

          // Match existing client by name (exact first, then substring)
          let matchedClient: Client | null = null;
          if (resolvedClientName) {
            const needle = resolvedClientName.trim().toLowerCase();
            matchedClient =
              clientsRef.current.find((c) => c.name.trim().toLowerCase() === needle) ||
              clientsRef.current.find((c) => c.name.trim().toLowerCase().includes(needle)) ||
              null;
          }

          // Resolve serviceIds by ID or case-insensitive service name
          let matchedServiceIds: string[] | undefined;
          if (!resolvedServiceUnknown && resolvedServiceIds && resolvedServiceIds.length > 0) {
            const currentServices = servicesRef.current;
            const ids = resolvedServiceIds
              .map((raw) => {
                const exact = currentServices.find((s) => s.id === raw);
                if (exact) return exact.id;
                const lower = raw.toLowerCase();
                const byName = currentServices.find(
                  (s) =>
                    s.name.toLowerCase().includes(lower) || lower.includes(s.name.toLowerCase())
                );
                return byName?.id || null;
              })
              .filter((id): id is string => Boolean(id));
            if (ids.length > 0) matchedServiceIds = Array.from(new Set(ids));
          }

          setEditingAppointment(null);
          setPrefillClient(matchedClient);
          setAiBookingPrefill({
            clientName: resolvedClientName,
            district: resolvedDistrict,
            serviceIds: matchedServiceIds,
            allowOutsideHours: resolvedAllowOutside,
            timeUnknown: resolvedTimeUnknown,
            serviceUnknown: resolvedServiceUnknown,
          });
          setGapStartMinutes(!resolvedTimeUnknown && resolvedTime ? timeToMinutes(resolvedTime) : null);
          setIsBookingOpen(true);
          minimizeAssistantOnMobile();
          break;
        }
        case 'open_edit_booking': {
          const allActive = appointmentsRef.current.filter((a) => a.status !== 'cancelled');
          let target = resolvedAppointmentId
            ? allActive.find((a) => a.id === resolvedAppointmentId)
            : undefined;

          if (!target && resolvedClientName) {
            const needle = resolvedClientName.trim().toLowerCase();
            const byName = allActive.filter((a) =>
              a.clientName.trim().toLowerCase().includes(needle)
            );
            if (resolvedDate) {
              target = byName.find((a) => a.date === resolvedDate) || byName[0];
            } else {
              const today = getLocalIsoDate(0);
              target =
                byName.find((a) => a.date === today && a.status === 'scheduled') ||
                byName.find((a) => a.date >= today && a.status === 'scheduled') ||
                byName[0];
            }
          } else if (!target && resolvedDate) {
            target = allActive.find((a) => a.date === resolvedDate);
          }

          if (target) {
            setIsSettingsOpen(false);
            setActiveTab('schedule');
            setSelectedDate(target.date);
            setEditingAppointment(target);
            setPrefillClient(null);
            setAiBookingPrefill(null);
            setGapStartMinutes(null);
            setIsBookingOpen(true);
            minimizeAssistantOnMobile();
          } else {
            showToast('მითითებული ვიზიტი ვერ მოიძებნა', 'error');
          }
          break;
        }
        case 'open_schedule': {
          setIsBookingOpen(false);
          setIsSettingsOpen(false);
          setActiveTab('schedule');
          if (resolvedDate) setSelectedDate(resolvedDate);
          minimizeAssistantOnMobile();
          break;
        }
        case 'open_bookings': {
          setIsBookingOpen(false);
          setIsSettingsOpen(false);
          setActiveTab('bookings');
          minimizeAssistantOnMobile();
          break;
        }
        case 'open_clients': {
          setIsBookingOpen(false);
          setIsSettingsOpen(false);
          setActiveTab('clients');
          const filterQuery = resolvedSearch || resolvedDistrict || '';
          if (filterQuery) {
            setClientsExternalFilter({ query: filterQuery, nonce: Date.now() });
          }
          minimizeAssistantOnMobile();
          break;
        }
        case 'open_districts': {
          setIsBookingOpen(false);
          setIsSettingsOpen(false);
          setActiveTab('clients');
          const filterQuery = resolvedSearch || resolvedDistrict || '';
          if (filterQuery) {
            setClientsExternalFilter({ query: filterQuery, nonce: Date.now() });
          }
          minimizeAssistantOnMobile();
          break;
        }
        case 'open_stats': {
          setIsBookingOpen(false);
          setIsSettingsOpen(false);
          setActiveTab('analytics');
          minimizeAssistantOnMobile();
          break;
        }
        case 'open_settings': {
          setIsBookingOpen(false);
          setIsSettingsOpen(true);
          if (resolvedSection === 'transport') {
            setSettingsSubPage('transport');
          } else if (resolvedSection === 'import') {
            setSettingsSubPage('import');
          } else if (resolvedSection === 'services') {
            if (isDesktop) {
              setSettingsSubPage('hub');
              setSettingsExternalFocus({ section: 'services', nonce: Date.now() });
            } else {
              setSettingsSubPage('services');
            }
          } else if (resolvedSection === 'backup') {
            setSettingsSubPage('hub');
            setSettingsExternalFocus({ section: 'backup', nonce: Date.now() });
          } else {
            setSettingsSubPage('hub');
          }
          minimizeAssistantOnMobile();
          break;
        }
        case 'shift_appointment': {
          const aptId =
            resolvedAppointmentId ||
            appointmentsRef.current.find(
              (a) =>
                a.status === 'scheduled' &&
                a.date === getLocalIsoDate(0) &&
                (!resolvedClientName || a.clientName.includes(resolvedClientName))
            )?.id;
          if (aptId) {
            handleShiftAppointmentMinutes(aptId, p.shiftMinutes || action.shiftMinutes || 15);
          }
          break;
        }
        case 'open_whatsapp': {
          let phone = p.clientPhone || action.clientPhone || '';
          if (!phone && resolvedClientName) {
            const matchedCli = clientsRef.current.find((c) =>
              c.name.toLowerCase().includes(resolvedClientName.toLowerCase())
            );
            phone = matchedCli?.phone || '';
          }
          if (!phone && resolvedAppointmentId) {
            const matchedApt = appointmentsRef.current.find(
              (a) => a.id === resolvedAppointmentId
            );
            phone = matchedApt?.clientPhone || '';
          }
          openWhatsappLink(phone, p.whatsappText || action.whatsappText || 'გამარჯობა!');
          break;
        }
        case 'complete_appointment': {
          const target = appointmentsRef.current.find(
            (a) => a.id === resolvedAppointmentId && a.status === 'scheduled'
          );
          if (target) {
            handleCompleteAppointment(target);
          }
          break;
        }
        case 'cancel_appointment': {
          if (resolvedAppointmentId) {
            minimizeAssistantOnMobile();
            handleCancelAppointmentById(resolvedAppointmentId);
          }
          break;
        }
      }
    },
    [
      handleCancelAppointmentById,
      handleCompleteAppointment,
      handleShiftAppointmentMinutes,
      openWhatsappLink,
      showToast,
    ]
  );

  const executeAssistantRequest = useCallback(
    async (params: {
      text: string;
      safeAttachments: ChatAttachment[];
      prevHistory: AssistantMessage[];
    }) => {
      const { text, safeAttachments, prevHistory } = params;
      const firstImageUrl = safeAttachments.find((a) => a.kind === 'image' && a.dataUrl)?.dataUrl;

      setAssistantLoading(true);
      setAssistantError(null);
      setLastFailedAssistantRequest(null);

      try {
        const now = new Date();
        const snapshot = buildAssistantContextSnapshot({
          appointments: appointmentsRef.current,
          clients: clientsRef.current,
          services: servicesRef.current,
          settings: settingsRef.current,
          todayIso: getLocalIsoDate(0, now),
          currentMinutes: now.getHours() * 60 + now.getMinutes(),
          now,
        });

        const attachmentNotes: string[] = [];
        if (firstImageUrl) {
          attachmentNotes.push(
            '[მიმაგრებულია ფოტო — გამოიყენე საიტის პოსტის, გალერეის მონახაზის ან ანალიზისთვის]'
          );
        }
        const fileNames = safeAttachments.filter((a) => a.kind === 'file').map((a) => a.name);
        if (fileNames.length > 0) {
          attachmentNotes.push(`[მიმაგრებული ფაილები: ${fileNames.join(', ')}]`);
        }

        const promptMessage =
          attachmentNotes.length > 0 ? `${text}\n${attachmentNotes.join('\n')}` : text;

        const res = await sendAssistantMessage({
          message: promptMessage,
          history: prevHistory,
          context: snapshot,
          customGeminiApiKey: settingsRef.current.customGeminiApiKey,
          preferredModel: sharedGeminiModelRef.current,
          attachments: safeAttachments,
        });

        const hydratedDraft: AiCmsDraft | undefined = res.cmsDraft
          ? {
              ...res.cmsDraft,
              imageUrl: res.cmsDraft.imageUrl || firstImageUrl || '',
              status: 'pending',
            }
          : undefined;

        const assistantMsg: AssistantMessage = {
          id: `msg-a-${Date.now()}`,
          role: 'assistant',
          text: res.reply,
          actions: res.actions,
          cmsDraft: hydratedDraft,
          createdAt: new Date().toISOString(),
        };
        setAssistantMessages((prev) => [...prev, assistantMsg]);

        // Auto-execute requested workspace action immediately while Messenger floats unobtrusively
        if (res.action) {
          handleExecuteAssistantAction(res.action);
        }
      } catch (err) {
        setLastFailedAssistantRequest({
          text,
          attachments: safeAttachments,
          history: prevHistory,
        });
        setAssistantError(
          err instanceof Error ? err.message : 'AI ასისტენტთან დაკავშირება ვერ მოხერხდა.'
        );
      } finally {
        setAssistantLoading(false);
      }
    },
    [handleExecuteAssistantAction]
  );

  const handleSendAssistantMessage = useCallback(
    async (rawText: string, attachedFiles?: ChatAttachment[]) => {
      const text = rawText.trim();
      const safeAttachments = attachedFiles || [];
      const firstImageUrl = safeAttachments.find((a) => a.kind === 'image' && a.dataUrl)?.dataUrl;
      if (!text && safeAttachments.length === 0) return;

      const userMsg: AssistantMessage = {
        id: `msg-u-${Date.now()}`,
        role: 'user',
        text:
          text ||
          (firstImageUrl
            ? 'მიმაგრებული ფოტო'
            : `მიმაგრებული ფაილი (${safeAttachments.map((a) => a.name).join(', ')})`),
        imagePreviewUrl: firstImageUrl,
        attachments: safeAttachments.length > 0 ? safeAttachments : undefined,
        createdAt: new Date().toISOString(),
      };

      const prevHistory = assistantMessages;
      setAssistantMessages((prev) => [...prev, userMsg]);

      await executeAssistantRequest({
        text,
        safeAttachments,
        prevHistory,
      });
    },
    [assistantMessages, executeAssistantRequest]
  );

  const handleRetryAssistantMessage = useCallback(async () => {
    if (!lastFailedAssistantRequest || assistantLoading) return;
    await executeAssistantRequest({
      text: lastFailedAssistantRequest.text,
      safeAttachments: lastFailedAssistantRequest.attachments,
      prevHistory: lastFailedAssistantRequest.history,
    });
  }, [lastFailedAssistantRequest, assistantLoading, executeAssistantRequest]);

  const handleApproveAssistantCmsDraft = useCallback(
    async (messageId: string, draft: AiCmsDraft) => {
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      if (draft.kind === 'portfolio') {
        if (!draft.imageUrl) {
          showToast('გალერეის ნამუშევრისთვის მიამაგრეთ ფოტო ან ჩასვით ბმული.', 'error');
          return;
        }
        await savePublicPortfolioItemCloud(
          {
            id: `port-${nowMs}`,
            title: draft.title,
            category: draft.category || 'gel_polish',
            description: draft.description,
            imageUrl: draft.imageUrl,
            isSample: false,
            sortOrder: 0,
            createdAt: nowIso,
            updatedAt: nowIso,
          },
          true
        );
        showToast('✓ ნამუშევარი დაემატა საიტის გალერეაში!');
      } else {
        await savePublicPostCloud(
          {
            id: `post-${nowMs}`,
            title: draft.title,
            body: draft.body,
            imageUrl: draft.imageUrl || '',
            published: true,
            authorName: 'ეკოNail',
            createdAt: nowIso,
            updatedAt: nowIso,
          },
          true
        );
        showToast('✓ პოსტი გამოქვეყნდა საიტზე!');
      }

      const publishedDraft: AiCmsDraft =
        draft.kind === 'portfolio'
          ? { ...draft, status: 'published' }
          : { ...draft, status: 'published' };

      setAssistantMessages((prev) =>
        prev.map((m) =>
          m.id === messageId && m.cmsDraft ? { ...m, cmsDraft: publishedDraft } : m
        )
      );
    },
    [showToast]
  );

  const handleCancelAssistantCmsDraft = useCallback((messageId: string) => {
    setAssistantMessages((prev) =>
      prev.map((m) =>
        m.id === messageId && m.cmsDraft
          ? { ...m, cmsDraft: { ...m.cmsDraft, status: 'cancelled' } }
          : m
      )
    );
  }, []);

  const buildAiAppointment = useCallback(
    (
      item: ParsedNoteItem,
      client: Client,
      uid: string,
      existingAppointment?: Appointment
    ): Appointment => {
      const currentSettings = settingsRef.current;
      const currentServices = servicesRef.current;
      const matchedServices = currentServices.filter((s) =>
        item.services.some(
          (name) =>
            s.name.toLowerCase().includes(name.toLowerCase()) ||
            name.toLowerCase().includes(s.name.toLowerCase())
        )
      );
      const timeIsUnknown = !item.time || !item.time.trim();
      const serviceIsUnknown = matchedServices.length === 0 && item.services.length === 0;
      const dur = serviceIsUnknown
        ? 0
        : matchedServices.reduce((sum, s) => sum + s.durationMinutes, 0) || 75;
      const buf = serviceIsUnknown
        ? 0
        : matchedServices.reduce((sum, s) => sum + s.bufferMinutes, 0) || 15;
      const priceIsUnknown = item.price == null && matchedServices.length === 0;
      const price = priceIsUnknown
        ? 0
        : item.price ?? matchedServices.reduce((sum, s) => sum + s.price, 0);
      const paidParking = currentSettings.transportMode === 'car';

      return {
        id: existingAppointment?.id || `apt-ai-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        ownerId: uid,
        clientId: client.id,
        clientName: item.clientName || client.name,
        clientPhone: item.phone || client.phone,
        city: client.city,
        district: client.district,
        street: client.street,
        apartment: client.apartment,
        accessNotes: client.accessNotes,
        lat: client.lat,
        lng: client.lng,
        date: item.date,
        time: timeIsUnknown ? '' : item.time.trim(),
        timeUnknown: timeIsUnknown,
        serviceUnknown: serviceIsUnknown,
        priceUnknown: priceIsUnknown,
        startMinutes: timeIsUnknown ? 0 : timeToMinutes(item.time),
        serviceIds: serviceIsUnknown ? [] : matchedServices.map((s) => s.id),
        serviceNames: serviceIsUnknown ? [] : item.services,
        baseDurationMinutes: dur,
        bufferMinutes: buf,
        useBuffer: false,
        totalDurationMinutes: dur,
        paidParking,
        parkingCost:
          dur > 0
            ? calculateHourlyParking(
                dur,
                currentSettings.parkingRatePerHour,
                currentSettings.transportMode,
                paidParking
              )
            : 0,
        price,
        travelKm: 5.0,
        travelMinutes: 16,
        travelCost: calculateTravelCost(5.0, currentSettings.transportMode, currentSettings),
        travelSource: 'offline',
        transportMode: currentSettings.transportMode,
        calendarEventId: existingAppointment?.calendarEventId || '',
        notes: item.nailNotes,
        status: 'scheduled',
      };
    },
    []
  );

  const processAiImportQueue = useCallback(
    (
      queue: ParsedNoteItem[],
      workingClients: Client[],
      workingAppointments: Appointment[],
      savedCount: number,
      conflictIndex: number,
      conflictTotal: number
    ) => {
      const uid = firebaseUser?.uid || settingsRef.current.ownerId;
      let nextClients = [...workingClients];
      let nextAppointments = [...workingAppointments];
      let nextSaved = savedCount;
      const createdClients: Client[] = [];
      const createdAppointments: Appointment[] = [];

      for (let i = 0; i < queue.length; i++) {
        const item = queue[i];
        const existingMatch = findClientByPhone(nextClients, item.phone);

        if (existingMatch) {
          // Commit non-duplicate items processed before this conflict
          if (createdClients.length > 0) {
            setClients((prev) => [...createdClients, ...prev]);
          }
          if (createdAppointments.length > 0) {
            setAppointments((prev) => [...prev, ...createdAppointments]);
          }

          const existingScheduled = getClientScheduledAppointments(
            nextAppointments,
            existingMatch
          );
          const hasAppointment = Boolean(item.destination === 'schedule' && item.date);
          setPendingDuplicate({
            kind: 'ai_item',
            item,
            existingClient: existingMatch,
            existingScheduledAppointments: existingScheduled,
            preview: {
              clientName: item.clientName,
              phone: item.phone,
              address: [item.city, item.district, item.street, item.apartment]
                .filter(Boolean)
                .join(', '),
              date: hasAppointment ? item.date : undefined,
              startMinutes: hasAppointment
                ? item.time
                  ? timeToMinutes(item.time)
                  : 720
                : undefined,
              serviceNames: item.services,
              price: item.price,
              hasAppointment,
              notes: item.nailNotes,
            },
            remainingItems: queue.slice(i + 1),
            savedCount: nextSaved,
            conflictIndex,
            conflictTotal,
          });
          return;
        }

        const coords = resolveLocationCoords(item.city, item.district, item.street);
        const clientId = `cli-ai-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 5)}`;
        const cli: Client = {
          id: clientId,
          ownerId: uid,
          name: item.clientName,
          phone: item.phone,
          city: item.city || 'თბილისი',
          district: item.district,
          street: item.street,
          apartment: item.apartment,
          accessNotes: item.accessNotes,
          nailNotes: item.nailNotes,
          lat: coords.lat,
          lng: coords.lng,
          status: item.destination === 'schedule' ? 'scheduled' : 'waitlist',
          lastVisitDate: '',
        };
        createdClients.push(cli);
        nextClients = [cli, ...nextClients];
        if (firebaseUser) void saveClientCloud(firebaseUser.uid, cli, true).catch(console.error);

        if (item.destination === 'schedule' && item.date) {
          const apt = buildAiAppointment(item, cli, uid);
          createdAppointments.push(apt);
          nextAppointments = [...nextAppointments, apt];
          if (firebaseUser) void saveAppointmentCloud(firebaseUser.uid, apt, true).catch(console.error);
        }

        nextSaved += 1;
      }

      if (createdClients.length > 0) {
        setClients((prev) => [...createdClients, ...prev]);
        createdClients.forEach((cli) => triggerAutoFetchClientAvatar(cli));
      }
      if (createdAppointments.length > 0) {
        setAppointments((prev) => [...prev, ...createdAppointments]);
      }
      if (nextSaved > 0) {
        showToast(ka.importer.savedToast(nextSaved));
      }
    },
    [buildAiAppointment, firebaseUser, showToast, triggerAutoFetchClientAvatar]
  );

  const handleImportAiItems = (items: ParsedNoteItem[]) => {
    // Count how many items in this batch collide with existing or earlier-batch phones
    let simulatedClients = [...clients];
    let conflictTotal = 0;
    for (const item of items) {
      if (findClientByPhone(simulatedClients, item.phone)) {
        conflictTotal += 1;
      } else {
        simulatedClients = [
          {
            id: `sim-${conflictTotal}`,
            ownerId: settings.ownerId,
            name: item.clientName,
            phone: item.phone,
            city: item.city || 'თბილისი',
            district: item.district,
            street: item.street,
            apartment: item.apartment,
            accessNotes: item.accessNotes,
            nailNotes: item.nailNotes,
            lat: 41.7151,
            lng: 44.8271,
            status: 'active',
            lastVisitDate: '',
          },
          ...simulatedClients,
        ];
      }
    }

    processAiImportQueue(items, clients, appointments, 0, 0, Math.max(1, conflictTotal));
  };

  const handleResolveDuplicate = (
    choice: DuplicateResolutionChoice,
    replaceAppointmentId?: string
  ) => {
    const current = pendingDuplicate;
    if (!current) return;
    setPendingDuplicate(null);

    if (current.kind === 'booking') {
      if (choice === 'cancel') return;

      const { payload, existingClient, existingScheduledAppointments } = current;
      const incomingApt = payload.appointment;
      const mergedClient = mergeClientWithIncoming(existingClient, {
        name: incomingApt.clientName,
        phone: incomingApt.clientPhone,
        city: incomingApt.city,
        district: incomingApt.district,
        street: incomingApt.street,
        apartment: incomingApt.apartment,
        accessNotes: incomingApt.accessNotes,
        nailNotes: incomingApt.notes,
        lat: incomingApt.lat,
        lng: incomingApt.lng,
        status: 'scheduled',
      });

      if (choice === 'add_extra') {
        const resolvedPayload: BookingResolutionPayload = {
          ...payload,
          newClient: undefined,
          appointment: {
            ...incomingApt,
            clientId: existingClient.id,
          },
        };
        proceedBookingSave(resolvedPayload, {
          updatedClient: mergedClient,
          toastOverride: ka.duplicatePhone.addedExtraToast,
        });
        return;
      }

      // choice === 'replace'
      const targetOldApt =
        existingScheduledAppointments.find((a) => a.id === replaceAppointmentId) ||
        existingScheduledAppointments[0] ||
        null;

      if (targetOldApt) {
        const replacedApt: Appointment = {
          ...incomingApt,
          id: targetOldApt.id,
          clientId: existingClient.id,
          calendarEventId: targetOldApt.calendarEventId || incomingApt.calendarEventId,
        };
        const resolvedPayload: BookingResolutionPayload = {
          ...payload,
          isEdit: true,
          newClient: undefined,
          appointment: replacedApt,
        };
        proceedBookingSave(resolvedPayload, {
          updatedClient: mergedClient,
          toastOverride: ka.duplicatePhone.replacedToast,
        });
      } else {
        const resolvedPayload: BookingResolutionPayload = {
          ...payload,
          newClient: undefined,
          appointment: {
            ...incomingApt,
            clientId: existingClient.id,
          },
        };
        proceedBookingSave(resolvedPayload, {
          updatedClient: mergedClient,
          toastOverride: ka.duplicatePhone.replacedToast,
        });
      }
      return;
    }

    if (current.kind === 'client') {
      if (choice === 'cancel') return;

      const uid = firebaseUser?.uid || settings.ownerId;
      const mergedClient: Client = {
        ...mergeClientWithIncoming(current.existingClient, current.client),
        ownerId: uid,
      };
      setClients((prev) => prev.map((c) => (c.id === mergedClient.id ? mergedClient : c)));
      if (firebaseUser) {
        void saveClientCloud(firebaseUser.uid, mergedClient, false).catch(console.error);
      }

      if (current.scheduleSlot) {
        const newApt = createScheduledAppointmentForClient(
          mergedClient,
          current.scheduleSlot,
          uid
        );
        if (choice === 'replace') {
          const targetOldApt =
            current.existingScheduledAppointments.find((a) => a.id === replaceAppointmentId) ||
            current.existingScheduledAppointments[0] ||
            null;
          if (targetOldApt) {
            const replacedApt: Appointment = {
              ...newApt,
              id: targetOldApt.id,
              calendarEventId: targetOldApt.calendarEventId,
            };
            setAppointments((prev) =>
              prev.map((a) => (a.id === replacedApt.id ? replacedApt : a))
            );
            if (firebaseUser) {
              void saveAppointmentCloud(firebaseUser.uid, replacedApt, false).catch(console.error);
            }
          } else {
            setAppointments((prev) => [...prev, newApt]);
            if (firebaseUser) {
              void saveAppointmentCloud(firebaseUser.uid, newApt, true).catch(console.error);
            }
          }
        } else {
          setAppointments((prev) => [...prev, newApt]);
          if (firebaseUser) {
            void saveAppointmentCloud(firebaseUser.uid, newApt, true).catch(console.error);
          }
        }
        setSelectedDate(newApt.date);
      }

      current.onSaved?.();
      showToast(
        current.scheduleSlot
          ? choice === 'replace'
            ? ka.duplicatePhone.replacedToast
            : ka.duplicatePhone.addedExtraToast
          : ka.duplicatePhone.updatedClientToast
      );
      return;
    }

    if (current.kind === 'ai_item') {
      const uid = firebaseUser?.uid || settingsRef.current.ownerId;
      const {
        item,
        existingClient,
        existingScheduledAppointments,
        remainingItems,
        savedCount,
        conflictIndex,
        conflictTotal,
      } = current;

      let nextClients = [...clientsRef.current];
      let nextAppointments = [...appointmentsRef.current];
      let nextSaved = savedCount;

      if (choice !== 'cancel') {
        const coords = resolveLocationCoords(
          item.city || existingClient.city,
          item.district || existingClient.district,
          item.street || existingClient.street
        );
        const hasAppointment = Boolean(item.destination === 'schedule' && item.date);
        const mergedClient: Client = {
          ...mergeClientWithIncoming(existingClient, {
            name: item.clientName,
            phone: item.phone,
            city: item.city,
            district: item.district,
            street: item.street,
            apartment: item.apartment,
            accessNotes: item.accessNotes,
            nailNotes: item.nailNotes,
            lat: coords.lat,
            lng: coords.lng,
            status: hasAppointment ? 'scheduled' : existingClient.status,
          }),
          ownerId: uid,
        };

        nextClients = nextClients.map((c) => (c.id === mergedClient.id ? mergedClient : c));
        setClients(nextClients);
        if (firebaseUser) {
          void saveClientCloud(firebaseUser.uid, mergedClient, false).catch(console.error);
        }

        if (hasAppointment) {
          if (choice === 'replace') {
            const targetOldApt =
              existingScheduledAppointments.find((a) => a.id === replaceAppointmentId) ||
              existingScheduledAppointments[0] ||
              null;

            if (targetOldApt) {
              const replacedApt = buildAiAppointment(item, mergedClient, uid, targetOldApt);
              nextAppointments = nextAppointments.map((a) =>
                a.id === replacedApt.id ? replacedApt : a
              );
              setAppointments(nextAppointments);
              if (firebaseUser) {
                void saveAppointmentCloud(firebaseUser.uid, replacedApt, false).catch(console.error);
              }
            } else {
              const newApt = buildAiAppointment(item, mergedClient, uid);
              nextAppointments = [...nextAppointments, newApt];
              setAppointments(nextAppointments);
              if (firebaseUser) {
                void saveAppointmentCloud(firebaseUser.uid, newApt, true).catch(console.error);
              }
            }
          } else {
            // add_extra
            const newApt = buildAiAppointment(item, mergedClient, uid);
            nextAppointments = [...nextAppointments, newApt];
            setAppointments(nextAppointments);
            if (firebaseUser) {
              void saveAppointmentCloud(firebaseUser.uid, newApt, true).catch(console.error);
            }
          }
        }

        nextSaved += 1;
      }

      if (remainingItems.length > 0) {
        processAiImportQueue(
          remainingItems,
          nextClients,
          nextAppointments,
          nextSaved,
          conflictIndex + 1,
          conflictTotal
        );
      } else if (nextSaved > 0) {
        showToast(
          choice === 'replace'
            ? ka.duplicatePhone.replacedToast
            : choice === 'add_extra'
              ? ka.duplicatePhone.addedExtraToast
              : ka.importer.savedToast(nextSaved)
        );
      }
    }
  };

  const handleRefreshReleaseHistory = useCallback(async () => {
    setLoadingHistory(true);
    try {
      const { releases, source } = await fetchReleaseHistory(10);
      setReleaseHistory(releases);
      setReleaseSource(source);
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  const handleCheckUpdate = async () => {
    if (!updatePolicy.showManualCheckButton) return;
    setCheckingUpdate(true);
    try {
      const result = await checkForAppUpdate();
      setUpdateInfo(result);
      if (result.hasUpdate) {
        setOtaProgress({ stage: 'idle', percent: 0 });
        setIsUpdateModalOpen(true);
      } else {
        showToast(ka.settings.upToDateToast(getCurrentAppVersion()), 'info');
      }
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleDownloadApkFallback = () => {
    if (!updateInfo) return;
    const link = document.createElement('a');
    link.href = updateInfo.apkDownloadUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setIsUpdateModalOpen(false);
  };

  const handlePerformUpdate = async () => {
    if (!updatePolicy.showUpdateModal || !updateInfo) return;
    if (updateInfo.otaBundleUrl) {
      setIsUpdatingOta(true);
      setOtaProgress({ stage: 'downloading', percent: 0 });
      try {
        const applied = await applyOtaBundleWithProgress(
          updateInfo.otaBundleUrl,
          updateInfo.latestVersion,
          setOtaProgress,
          updateInfo.otaChecksum
        );
        if (applied) {
          showToast(ka.changelog.updatingOtaToast, 'info');
          return;
        }
        setOtaProgress({
          stage: 'error',
          percent: 0,
          errorMessage: ka.changelog.otaFailedFallbackHint,
        });
      } catch (err) {
        setOtaProgress({
          stage: 'error',
          percent: 0,
          errorMessage:
            err instanceof Error && err.message ? err.message : ka.changelog.otaFailedFallbackHint,
        });
      } finally {
        setIsUpdatingOta(false);
      }
      return;
    }

    handleDownloadApkFallback();
  };

  const handleDismissWhatsNew = () => {
    markVersionAsSeen(getCurrentAppVersion());
    setWhatsNewRelease(null);
    if (updatePolicy.showUpdateModal && updateInfo?.hasUpdate) {
      setIsUpdateModalOpen(true);
    }
  };

  const openSettings = () => {
    setIsSettingsOpen(true);
    setSettingsSubPage('hub');
    setSettingsExternalFocus(null);
  };

  const openServicesDirect = () => {
    if (!effectivePermissionsRef.current.canManageServices) return;
    setIsSettingsOpen(true);
    setSettingsSubPage('services');
    setSettingsExternalFocus(null);
  };

  const openTransportDirect = () => {
    if (!effectivePermissionsRef.current.canManageTransport) return;
    setIsSettingsOpen(true);
    setSettingsSubPage('transport');
    setSettingsExternalFocus(null);
  };

  const openImporterDirect = () => {
    if (!effectivePermissionsRef.current.canManageBackup) return;
    setIsSettingsOpen(true);
    setSettingsSubPage('import');
    setSettingsExternalFocus(null);
  };

  const openBackupDirect = () => {
    if (!effectivePermissionsRef.current.canManageBackup) return;
    setIsSettingsOpen(true);
    setSettingsSubPage('hub');
    setSettingsExternalFocus({ section: 'backup', nonce: Date.now() });
  };

  const openHomeBaseDirect = () => {
    if (!effectivePermissionsRef.current.canManageTransport) return;
    setIsSettingsOpen(true);
    setSettingsSubPage('hub');
    setSettingsExternalFocus({ section: 'homeBase', nonce: Date.now() });
  };

  const handleNavigateSettingsSubPage = (page: SettingsSubPage) => {
    const perms = effectivePermissionsRef.current;
    if (page === 'services' && !perms.canManageServices) return;
    if (page === 'transport' && !perms.canManageTransport) return;
    if ((page === 'import' || page === 'changelog') && !perms.canManageBackup) return;
    setSettingsSubPage(page);
    if (page === 'changelog') {
      void handleRefreshReleaseHistory();
    }
  };

  const handleSettingsBack = () => {
    if (settingsSubPage !== 'hub') {
      setSettingsSubPage('hub');
    } else {
      setIsSettingsOpen(false);
    }
  };

  const handleGoHome = () => {
    setIsMobileDrawerOpen(false);
    setIsSettingsOpen(false);
    setSettingsSubPage('hub');
    setSettingsExternalFocus(null);
    setIsAssistantOpen(false);
    setIsBookingOpen(false);
    closeClientsInspectorRef.current?.();
    const firstAllowed = getFirstAllowedTab(effectivePermissionsRef.current, isEffectiveSuperAdmin);
    if (firstAllowed) {
      setActiveTab(firstAllowed);
    } else {
      setIsSettingsOpen(true);
    }
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const settingsHeaderTitle =
    settingsSubPage === 'transport'
      ? ka.transport.title
      : settingsSubPage === 'services'
        ? ka.services.title
        : settingsSubPage === 'changelog'
          ? ka.changelog.historyTitle
          : settingsSubPage === 'import'
            ? ka.settings.importSubpageTitle
            : ka.settings.title;

  const pendingSiteBookingsCount = useMemo(
    () => allPublicBookings.filter((b) => b.status === 'pending').length,
    [allPublicBookings]
  );

  const sidebarCounts = useMemo(() => {
    const todayIso = getLocalIsoDate(0);
    let todayVisits = 0;
    let upcomingBookings = 0;
    for (const apt of appointments) {
      if (apt.status === 'cancelled') continue;
      if (apt.date === todayIso) {
        todayVisits += 1;
      }
      if (apt.status === 'scheduled' && apt.date >= todayIso) {
        upcomingBookings += 1;
      }
    }
    return {
      todayVisits,
      upcomingBookings,
      clientsCount: mergedClients.length,
      pendingSiteBookings: pendingSiteBookingsCount,
    };
  }, [appointments, mergedClients.length, pendingSiteBookingsCount]);

  const qrBackendUrl = useMemo(
    () => resolveQrLoginBackendUrl(settings.waAvatarApiUrl),
    [settings.waAvatarApiUrl]
  );

  // Record signed-in account metadata locally (ONLY name, email, photoURL — zero tokens/passwords)
  useEffect(() => {
    if (!firebaseUser?.email) return;
    setRecentAccounts(
      recordRecentAccount({
        name: customerProfile?.name || firebaseUser.displayName || '',
        email: firebaseUser.email,
        photoURL: firebaseUser.photoURL || '',
      })
    );
  }, [firebaseUser?.uid, firebaseUser?.email, firebaseUser?.displayName, firebaseUser?.photoURL, customerProfile?.name]);

  // --- Public Customer Website Auth, Profile & Booking Handlers ---
  const handlePublicGoogleSignIn = async (loginHint?: string) => {
    const res = await signInCustomerWithGoogle(loginHint ? { loginHint } : undefined);
    if (res.redirected) {
      showToast('გადამისამართება Google-ით შესვლაზე...', 'info');
    }
  };

  const handleQrLoginSuccess = useCallback(
    (rememberDevice: boolean) => {
      showToast(
        rememberDevice
          ? 'შესვლა QR კოდით წარმატებით შესრულდა — მოწყობილობა დამახსოვრებულია.'
          : 'შესვლა QR კოდით წარმატებით შესრულდა (დროებითი სესია).',
        'success'
      );
    },
    [showToast]
  );

  const handleQrApprovalComplete = useCallback(
    (outcome: 'approved' | 'rejected' | 'dismissed', rememberDevice?: boolean) => {
      clearQrLoginParamFromUrl();
      setPendingQrSessionId(null);
      if (outcome === 'approved') {
        showToast(
          rememberDevice
            ? 'შესვლა სხვა მოწყობილობაზე დადასტურდა (დამახსოვრებული).'
            : 'შესვლა სხვა მოწყობილობაზე დადასტურდა (დროებითი სესია).',
          'success'
        );
      } else if (outcome === 'rejected') {
        showToast('QR შესვლის მოთხოვნა უარყოფილია.', 'info');
      }
    },
    [showToast]
  );

  const handleOpenQrScanner = useCallback(() => {
    if (!firebaseUser) return;
    setIsQrScannerOpen(true);
  }, [firebaseUser]);

  const handleQrScannedSession = useCallback((sessionId: string) => {
    setIsQrScannerOpen(false);
    setPendingQrSessionId(sessionId);
  }, []);

  const handleQrScanInvalid = useCallback(() => {
    showToast('ეს QR კოდი ეკოNail შესვლის კოდი არ არის.', 'error');
  }, [showToast]);

  const handlePublicEmailSignIn = async (email: string, password: string) => {
    await signInWithEmailPassword(email, password);
  };

  const handlePublicEmailSignUp = async (params: {
    email: string;
    password: string;
    name: string;
    phone: string;
    city: string;
    district: string;
    address: string;
  }) => {
    const user = await signUpWithEmailPassword(params.email, params.password, params.name);
    const savedProfile = await saveCustomerProfileCloud({
      uid: user.uid,
      email: user.email || params.email,
      name: params.name,
      phone: params.phone,
      city: params.city,
      district: params.district,
      address: params.address,
      customAvatar: '',
      photoURL: user.photoURL || '',
      registeredVia: 'email',
    });
    setCustomerProfile(savedProfile);
    setCustomerProfileLoaded(true);

    void notifyTelegramEvent({
      apiBaseUrl: settingsRef.current.waAvatarApiUrl || '',
      apiKey: settingsRef.current.waAvatarApiKey || '',
      event: 'new_registration',
      vars: {
        name: savedProfile.name,
        phone: savedProfile.phone,
        district: savedProfile.district || savedProfile.city,
        address: savedProfile.address,
      },
      onStatus: handleTelegramDeliveryStatus,
    });
  };

  const handleSavePublicCustomerProfile = async (params: {
    name: string;
    phone: string;
    city: string;
    district: string;
    address: string;
    note?: string;
    customAvatar?: string;
  }) => {
    if (!firebaseUser) return;
    const wasNew = !customerProfile;
    const detectedRegisteredVia: 'email' | 'google' =
      customerProfile?.registeredVia ||
      (firebaseUser.providerData.some((p) => p.providerId === 'google.com') ? 'google' : 'email');
    const saved = await saveCustomerProfileCloud({
      uid: firebaseUser.uid,
      email: firebaseUser.email || '',
      name: params.name,
      phone: params.phone,
      city: params.city,
      district: params.district,
      address: params.address,
      note: params.note ?? customerProfile?.note ?? '',
      customAvatar:
        params.customAvatar !== undefined
          ? params.customAvatar
          : customerProfile?.customAvatar ?? '',
      photoURL: firebaseUser.photoURL || customerProfile?.photoURL || '',
      registeredVia: detectedRegisteredVia,
    });
    setCustomerProfile((prev) => ({
      ...saved,
      whatsappAvatar: prev?.whatsappAvatar || '',
      hiddenOrderIdsOnMain: prev?.hiddenOrderIdsOnMain,
      hiddenOrderIdsByCustomer: prev?.hiddenOrderIdsByCustomer,
    }));
    setCustomerProfileLoaded(true);

    if (wasNew) {
      void notifyTelegramEvent({
        apiBaseUrl: settingsRef.current.waAvatarApiUrl || '',
        apiKey: settingsRef.current.waAvatarApiKey || '',
        event: 'new_registration',
        vars: {
          name: saved.name,
          phone: saved.phone,
          district: saved.district || saved.city,
          address: saved.address,
        },
        onStatus: handleTelegramDeliveryStatus,
      });
    }
  };

  const handleUpdateCustomerHiddenOrders = async (patch: {
    hiddenOrderIdsOnMain?: string[];
    hiddenOrderIdsByCustomer?: string[];
  }) => {
    if (!firebaseUser) return;
    setCustomerProfile((prev) =>
      prev
        ? {
            ...prev,
            ...(patch.hiddenOrderIdsOnMain !== undefined
              ? { hiddenOrderIdsOnMain: patch.hiddenOrderIdsOnMain }
              : {}),
            ...(patch.hiddenOrderIdsByCustomer !== undefined
              ? { hiddenOrderIdsByCustomer: patch.hiddenOrderIdsByCustomer }
              : {}),
          }
        : prev
    );
    await updateCustomerHiddenOrdersCloud(firebaseUser.uid, patch);
  };

  const handleSubmitPublicBooking = async (params: {
    serviceId: string;
    serviceName: string;
    servicePrice: number;
    durationMinutes?: number;
    date: string;
    time: string;
    timeUnknown: boolean;
    city: string;
    district: string;
    address: string;
    note: string;
    guestName?: string;
    guestPhone?: string;
  }) => {
    const activePublicPerms = sanitizePublicSitePermissions(
      publicSiteSettingsRef.current.publicPermissions
    );
    if (!activePublicPerms.enableOnlineBooking) {
      throw new Error('ონლაინ ჩაწერა დროებით გამორთულია.');
    }
    const cleanDate = (params.date || '').trim();
    if (cleanDate && (publicAvailability.restDays || []).includes(cleanDate)) {
      throw new Error(
        `არჩეული თარიღი (${cleanDate}) დასვენების დღეა — გთხოვთ აირჩიოთ სხვა სამუშაო დღე.`
      );
    }

    let userId = '';
    let userEmail = '';
    let customerName = '';
    let customerPhone = '';

    if (firebaseUser) {
      if (!customerProfile || !normalizeGeorgianPhone(customerProfile.phone).valid) {
        throw new Error('გთხოვთ ჯერ შეინახოთ თქვენი მობილურის ნომერი (5XX XX XX XX).');
      }
      userId = firebaseUser.uid;
      userEmail = (firebaseUser.email || customerProfile.email || '').trim().toLowerCase();
      customerName = customerProfile.name || firebaseUser.displayName || 'მომხმარებელი';
      customerPhone = customerProfile.phone;
    } else {
      if (!publicSiteSettings.allowGuestBooking) {
        throw new Error('ონლაინ ჩაწერა შესაძლებელია მხოლოდ რეგისტრირებული მომხმარებლებისთვის.');
      }
      const cleanName = (params.guestName || '').trim();
      const phoneCheck = normalizeGeorgianPhone(params.guestPhone || '');
      if (!cleanName) {
        throw new Error('გთხოვთ მიუთითოთ თქვენი სახელი და გვარი.');
      }
      if (!phoneCheck.valid) {
        throw new Error('აუცილებელია ქართული მობილურის ნომერი (5XX XX XX XX).');
      }
      userId = 'guest';
      userEmail = '';
      customerName = cleanName;
      customerPhone = phoneCheck.formatted;
    }

    const created = await createPublicBookingCloud({
      id: `pbook-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      userId,
      userEmail,
      email: userEmail,
      customerName,
      customerPhone,
      serviceId: params.serviceId,
      serviceName: params.serviceName,
      servicePrice: params.servicePrice,
      durationMinutes: params.durationMinutes,
      date: params.date,
      time: params.time,
      timeUnknown: params.timeUnknown,
      city: params.city,
      district: params.district,
      address: params.address,
      note: params.note,
      source: 'web_form',
      isGuest: !firebaseUser,
    });

    const formattedTime =
      created.timeUnknown || !created.time ? 'დრო დასაზუსტებელია' : created.time;
    const formattedAddress = [created.city, created.district, created.address]
      .filter(Boolean)
      .join(', ');

    // Always notify Render backend in background (fire-and-forget); backend verifies bookingId in Firestore
    void notifyTelegramEvent({
      apiBaseUrl: settingsRef.current.waAvatarApiUrl || '',
      apiKey: settingsRef.current.waAvatarApiKey || '',
      bookingId: created.id,
      event: 'new_booking',
      vars: {
        name: created.customerName,
        phone: created.customerPhone,
        district: created.district || created.city,
        address: created.address,
        service: created.serviceName,
        date: created.date,
        time: formattedTime,
        note: created.note,
      },
      onStatus: handleTelegramDeliveryStatus,
    }).catch(() => {});

    const resolvedCustomerEmail = resolveCustomerEmailForNotification({
      explicitEmail: created.email || created.userEmail,
      userId: created.userId,
      phone: created.customerPhone,
      fallbackUserEmail: firebaseUser?.email || customerProfile?.email || '',
    });

    notifyCustomerBookingEmail({
      enabled: publicSiteSettingsRef.current.emailNotificationsEnabled !== false,
      bookingId: created.id,
      apiBaseUrl: settingsRef.current.waAvatarApiUrl || '',
      apiKey: settingsRef.current.waAvatarApiKey || '',
      to: resolvedCustomerEmail,
      name: created.customerName,
      event: 'booking_created',
      date: created.date,
      time: formattedTime,
      service: created.serviceName,
      address: formattedAddress,
      adminComment: created.note,
      onStatus: handleEmailDeliveryStatus,
    });

    notifyAdminOrderCopyEmails({
      enabled: publicSiteSettingsRef.current.emailNotificationsEnabled !== false,
      bookingId: created.id,
      excludeEmail: resolvedCustomerEmail,
      apiBaseUrl: settingsRef.current.waAvatarApiUrl || '',
      apiKey: settingsRef.current.waAvatarApiKey || '',
      customerName: created.customerName,
      customerPhone: created.customerPhone,
      customerEmail: resolvedCustomerEmail,
      date: created.date,
      time: formattedTime,
      service: created.serviceName,
      address: formattedAddress,
      note: created.note,
      onStatus: handleEmailDeliveryStatus,
    });
  };

  const handleSubmitAiChatBooking = async (draft: PublicAiBookingDraft) => {
    const activePublicPerms = sanitizePublicSitePermissions(
      publicSiteSettingsRef.current.publicPermissions
    );
    if (!activePublicPerms.enableOnlineBooking) {
      throw new Error('ონლაინ ჩაწერა დროებით გამორთულია.');
    }
    if (!publicAiConfig.enabled || !publicAiConfig.allowChatBooking) {
      throw new Error('ჩატით ჩაწერა დროებით გამორთულია.');
    }
    if (!firebaseUser && !publicSiteSettingsRef.current.allowGuestBooking) {
      throw new Error('ონლაინ ჩაწერა შესაძლებელია მხოლოდ რეგისტრირებული მომხმარებლებისთვის.');
    }
    const cleanName = draft.customerName.trim();
    const phoneCheck = normalizeGeorgianPhone(draft.customerPhone);
    if (!cleanName) {
      throw new Error('გთხოვთ მიუთითოთ თქვენი სახელი.');
    }
    if (!phoneCheck.valid) {
      throw new Error('აუცილებელია ქართული მობილურის ნომერი (5XX XX XX XX).');
    }

    const isGuest = !firebaseUser;
    const activeRestDays = publicAvailability.restDays || [];
    if (draft.date && activeRestDays.includes(draft.date)) {
      throw new Error(
        `არჩეული თარიღი (${draft.date}) დასვენების დღეა — გთხოვთ შეცვალოთ თარიღი.`
      );
    }
    const resolvedDate =
      draft.date && /^\d{4}-\d{2}-\d{2}$/.test(draft.date)
        ? draft.date
        : findNextAvailableIsoDate(getLocalIsoDate(1), activeRestDays);
    const dateTbdSuffix = !draft.date ? 'თარიღი დასაზუსტებელია' : '';
    const combinedNote = [draft.note.trim(), dateTbdSuffix].filter(Boolean).join(' · ');
    const capturedUserEmail = (firebaseUser?.email || customerProfile?.email || '')
      .trim()
      .toLowerCase();

    const created = await createPublicBookingCloud({
      id: `pbook-ai-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      userId: firebaseUser ? firebaseUser.uid : 'guest',
      userEmail: capturedUserEmail,
      email: capturedUserEmail,
      customerName: cleanName,
      customerPhone: phoneCheck.formatted,
      serviceId: draft.serviceId || '',
      serviceName: draft.serviceName.trim() || 'ჯერ არ ვიცი',
      servicePrice: Math.max(0, Number(draft.servicePrice) || 0),
      date: resolvedDate,
      time: draft.timeUnknown ? '' : draft.time,
      timeUnknown: Boolean(draft.timeUnknown || !draft.time),
      city: draft.city.trim() || 'თბილისი',
      district: draft.district.trim(),
      address: draft.address.trim(),
      note: combinedNote,
      source: 'ai_chat',
      isGuest,
    });

    const formattedAiDate = draft.date ? created.date : 'დასაზუსტებელია';
    const formattedAiTime =
      created.timeUnknown || !created.time ? 'დრო დასაზუსტებელია' : created.time;
    const formattedAiAddress = [created.city, created.district, created.address]
      .filter(Boolean)
      .join(', ');

    const telegramNote = combinedNote ? `[AI ჩატიდან] ${combinedNote}` : '[AI ჩატიდან]';
    // Always notify Render backend in background (fire-and-forget); backend verifies bookingId in Firestore
    void notifyTelegramEvent({
      apiBaseUrl: settingsRef.current.waAvatarApiUrl || '',
      apiKey: settingsRef.current.waAvatarApiKey || '',
      bookingId: created.id,
      event: 'new_booking',
      vars: {
        name: created.customerName,
        phone: created.customerPhone,
        district: created.district || created.city,
        address: created.address || 'დასაზუსტებელია',
        service: created.serviceName,
        date: formattedAiDate,
        time: created.timeUnknown || !created.time ? 'დასაზუსტებელია' : created.time,
        note: telegramNote,
      },
      onStatus: handleTelegramDeliveryStatus,
    }).catch(() => {});

    const resolvedAiCustomerEmail = resolveCustomerEmailForNotification({
      explicitEmail: created.email || created.userEmail,
      userId: created.userId,
      phone: created.customerPhone,
      fallbackUserEmail: firebaseUser?.email || customerProfile?.email || '',
    });

    notifyCustomerBookingEmail({
      enabled: publicSiteSettingsRef.current.emailNotificationsEnabled !== false,
      bookingId: created.id,
      apiBaseUrl: settingsRef.current.waAvatarApiUrl || '',
      apiKey: settingsRef.current.waAvatarApiKey || '',
      to: resolvedAiCustomerEmail,
      name: created.customerName,
      event: 'booking_created',
      date: formattedAiDate,
      time: formattedAiTime,
      service: created.serviceName,
      address: formattedAiAddress,
      adminComment: combinedNote,
      onStatus: handleEmailDeliveryStatus,
    });

    notifyAdminOrderCopyEmails({
      enabled: publicSiteSettingsRef.current.emailNotificationsEnabled !== false,
      bookingId: created.id,
      excludeEmail: resolvedAiCustomerEmail,
      apiBaseUrl: settingsRef.current.waAvatarApiUrl || '',
      apiKey: settingsRef.current.waAvatarApiKey || '',
      customerName: created.customerName,
      customerPhone: created.customerPhone,
      customerEmail: resolvedAiCustomerEmail,
      date: formattedAiDate,
      time: formattedAiTime,
      service: created.serviceName,
      address: formattedAiAddress,
      note: combinedNote,
      onStatus: handleEmailDeliveryStatus,
    });
  };

  const handleCancelPublicBooking = async (booking: PublicBooking) => {
    await updatePublicBookingStatusCloud(booking.id, 'cancelled');
    void notifyTelegramEvent({
      apiBaseUrl: settingsRef.current.waAvatarApiUrl || '',
      apiKey: settingsRef.current.waAvatarApiKey || '',
      event: 'booking_cancelled',
      vars: {
        name: booking.customerName,
        phone: booking.customerPhone,
        district: booking.district || booking.city,
        address: booking.address,
        service: booking.serviceName,
        date: booking.date,
        time: booking.timeUnknown || !booking.time ? 'დრო დასაზუსტებელია' : booking.time,
        note: booking.note,
      },
      onStatus: handleTelegramDeliveryStatus,
    });

    notifyCustomerBookingEmail({
      enabled: publicSiteSettingsRef.current.emailNotificationsEnabled !== false,
      apiBaseUrl: settingsRef.current.waAvatarApiUrl || '',
      apiKey: settingsRef.current.waAvatarApiKey || '',
      to: resolveCustomerEmailForNotification({
        explicitEmail: booking.email || booking.userEmail,
        userId: booking.userId,
        phone: booking.customerPhone,
        fallbackUserEmail: firebaseUser?.email || customerProfile?.email || '',
      }),
      name: booking.customerName,
      event: 'cancelled',
      date: booking.date,
      time: booking.timeUnknown || !booking.time ? 'დრო დასაზუსტებელია' : booking.time,
      service: booking.serviceName,
      address: [booking.city, booking.district, booking.address].filter(Boolean).join(', '),
      onStatus: handleEmailDeliveryStatus,
    });
  };

  // --- Admin Site CMS Handlers ---
  const createOrUpdateScheduleAppointmentFromPublicBooking = async (
    booking: PublicBooking
  ): Promise<{
    ok: boolean;
    resolvedConfirmEmail: string;
    isUnknownTime: boolean;
  }> => {
    const uid = firebaseUser?.uid || settingsRef.current.ownerId;
    let matchedClient = findClientByPhone(clientsRef.current, booking.customerPhone);
    const coords = resolveLocationCoords(
      booking.city || 'თბილისი',
      booking.district || '',
      booking.address || ''
    );
    const matchedProfile =
      booking.userId && booking.userId !== 'guest'
        ? customerProfiles.find((p) => p.uid === booking.userId)
        : undefined;
    const bookingPhoneKey = normalizePhoneKey(booking.customerPhone);
    const cachedWa = bookingPhoneKey ? waAvatarsByPhone[bookingPhoneKey]?.dataUrl || '' : '';

    const resolvedConfirmEmail = resolveCustomerEmailForNotification({
      explicitEmail: booking.email || booking.userEmail || matchedProfile?.email,
      clientId: matchedClient?.id,
      userId: booking.userId,
      phone: booking.customerPhone,
    });

    const prevClientsSnapshot = clientsRef.current;
    const prevAppointmentsSnapshot = appointmentsRef.current;
    let clientToPersist: { client: Client; isNew: boolean } | null = null;

    if (!matchedClient) {
      matchedClient = {
        id: `cli-web-${Date.now()}`,
        ownerId: uid,
        name: booking.customerName,
        phone: booking.customerPhone,
        city: booking.city || 'თბილისი',
        district: booking.district || '',
        street: booking.address || '',
        apartment: '',
        accessNotes: '',
        nailNotes: booking.note || '',
        lat: coords.lat,
        lng: coords.lng,
        status: 'scheduled',
        lastVisitDate: booking.date,
        email: resolvedConfirmEmail,
        customerUid:
          booking.userId && booking.userId !== 'guest' ? booking.userId : matchedProfile?.uid || '',
        source: 'website',
        registeredVia: matchedProfile?.registeredVia,
        customAvatar: matchedProfile?.customAvatar || '',
        photoURL: matchedProfile?.photoURL || '',
        ...(cachedWa ? { avatarDataUrl: cachedWa, avatarUpdatedAt: Date.now() } : {}),
      };
      setClients((prev) => [matchedClient!, ...prev]);
      clientToPersist = { client: matchedClient, isNew: true };
    } else if (
      matchedClient.status !== 'scheduled' ||
      (!matchedClient.avatarDataUrl && cachedWa) ||
      (resolvedConfirmEmail && !matchedClient.email) ||
      (booking.userId && booking.userId !== 'guest' && !matchedClient.customerUid)
    ) {
      const updatedCli: Client = {
        ...matchedClient,
        status: 'scheduled',
        source: 'website',
        ...(booking.userId && booking.userId !== 'guest' ? { customerUid: booking.userId } : {}),
        ...(resolvedConfirmEmail && !matchedClient.email ? { email: resolvedConfirmEmail } : {}),
        ...(matchedProfile?.customAvatar ? { customAvatar: matchedProfile.customAvatar } : {}),
        ...(matchedProfile?.photoURL && !matchedClient.photoURL
          ? { photoURL: matchedProfile.photoURL }
          : {}),
        ...(!matchedClient.avatarDataUrl && cachedWa
          ? { avatarDataUrl: cachedWa, avatarUpdatedAt: Date.now() }
          : {}),
      };
      matchedClient = updatedCli;
      setClients((prev) => prev.map((c) => (c.id === updatedCli.id ? updatedCli : c)));
      clientToPersist = { client: updatedCli, isNew: false };
    }

    const matchedService = booking.serviceId
      ? servicesRef.current.find((s) => s.id === booking.serviceId)
      : undefined;
    const isUnknownSvc = !matchedService;
    const isUnknownTime = Boolean(booking.timeUnknown || !booking.time);
    const startMins = isUnknownTime ? 0 : timeToMinutes(booking.time);
    const baseDur = isUnknownSvc ? 0 : matchedService.durationMinutes;
    const bufMins = isUnknownSvc ? 0 : matchedService.bufferMinutes;
    const totalDur = isUnknownSvc ? 0 : baseDur + bufMins;
    const price = isUnknownSvc ? 0 : matchedService.price;

    const existingLinkedApt = prevAppointmentsSnapshot.find(
      (a) => a.sourcePublicBookingId === booking.id
    );
    const newApt: Appointment = {
      id: existingLinkedApt?.id || `apt-web-${Date.now()}`,
      ownerId: uid,
      clientId: matchedClient.id,
      clientName: matchedClient.name,
      clientPhone: matchedClient.phone,
      city: booking.city || matchedClient.city || 'თბილისი',
      district: booking.district || matchedClient.district || '',
      street: booking.address || matchedClient.street || '',
      apartment: matchedClient.apartment || '',
      accessNotes: matchedClient.accessNotes || '',
      lat: coords.lat || matchedClient.lat,
      lng: coords.lng || matchedClient.lng,
      date: booking.date,
      startMinutes: startMins,
      time: isUnknownTime ? '' : booking.time,
      timeUnknown: isUnknownTime,
      serviceIds: isUnknownSvc ? [] : [matchedService.id],
      serviceNames: isUnknownSvc ? [] : [matchedService.name],
      serviceUnknown: isUnknownSvc,
      baseDurationMinutes: baseDur,
      bufferMinutes: bufMins,
      useBuffer: !isUnknownSvc && bufMins > 0,
      totalDurationMinutes: totalDur,
      paidParking: false,
      parkingCost: 0,
      price,
      priceUnknown: isUnknownSvc,
      travelKm: 0,
      travelMinutes: 0,
      travelCost: 0,
      travelSource: 'offline',
      transportMode: settingsRef.current.transportMode,
      calendarEventId: existingLinkedApt?.calendarEventId || '',
      sourcePublicBookingId: booking.id,
      notes: booking.note ? `საიტიდან: ${booking.note}` : 'ონლაინ ჩაწერა საიტიდან',
      status: 'scheduled',
    };

    pendingAppointmentMutationsRef.current.set(newApt.id, {
      type: 'upsert',
      apt: newApt,
      ts: Date.now(),
    });
    commitAppointmentsState((prev) => upsertAppointmentInList(prev, newApt));
    if (firebaseUser) {
      try {
        const tasks: Promise<void>[] = [
          saveAppointmentCloud(firebaseUser.uid, newApt, !existingLinkedApt),
        ];
        if (clientToPersist) {
          tasks.push(
            saveClientCloud(firebaseUser.uid, clientToPersist.client, clientToPersist.isNew)
          );
        }
        await Promise.all(tasks);
      } catch (err) {
        console.error('[EkoNails] Schedule save from public booking failed:', err);
        pendingAppointmentMutationsRef.current.delete(newApt.id);
        commitAppointmentsState(prevAppointmentsSnapshot);
        setClients(prevClientsSnapshot);
        showToast(
          'ვიზიტის განრიგში შენახვა ვერ მოხერხდა. შეკვეთა არ დადასტურებულა — სცადეთ თავიდან.',
          'error'
        );
        return { ok: false, resolvedConfirmEmail, isUnknownTime };
      }
    }

    if (clientToPersist) {
      triggerAutoFetchClientAvatar(clientToPersist.client);
    }

    return { ok: true, resolvedConfirmEmail, isUnknownTime };
  };

  const handleConfirmSiteBooking = async (booking: PublicBooking) => {
    // Persist appointment + user to schedule FIRST so a failed write never leaves public_bookings as 'confirmed'
    const scheduled = await createOrUpdateScheduleAppointmentFromPublicBooking(booking);
    if (!scheduled.ok) return;

    await updatePublicBookingStatusCloud(booking.id, 'confirmed');

    // Silent email notification hook (never blocks confirmation)
    notifyCustomerBookingEmail({
      enabled: publicSiteSettingsRef.current.emailNotificationsEnabled !== false,
      apiBaseUrl: settingsRef.current.waAvatarApiUrl || '',
      apiKey: settingsRef.current.waAvatarApiKey || '',
      to: scheduled.resolvedConfirmEmail,
      name: booking.customerName,
      event: 'confirmed',
      date: booking.date,
      time: scheduled.isUnknownTime ? 'დრო დასაზუსტებელია' : booking.time,
      service: booking.serviceName,
      address: [booking.city, booking.district, booking.address].filter(Boolean).join(', '),
      adminComment: booking.adminComment || '',
      onStatus: handleEmailDeliveryStatus,
    });

    showToast(`✓ „${booking.customerName}“ დაემატა განრიგში (${booking.date})`);
  };

  const handleRejectSiteBooking = async (booking: PublicBooking, adminComment?: string) => {
    const cleanReason = (adminComment || '').trim();
    await updatePublicBookingStatusCloud(booking.id, 'rejected', {
      adminComment: cleanReason,
      editedByAdmin: true,
    });
    const matchedProfile =
      booking.userId && booking.userId !== 'guest'
        ? customerProfiles.find((p) => p.uid === booking.userId)
        : undefined;
    notifyCustomerBookingEmail({
      enabled: publicSiteSettingsRef.current.emailNotificationsEnabled !== false,
      apiBaseUrl: settingsRef.current.waAvatarApiUrl || '',
      apiKey: settingsRef.current.waAvatarApiKey || '',
      to: resolveCustomerEmailForNotification({
        explicitEmail: booking.email || booking.userEmail || matchedProfile?.email,
        userId: booking.userId,
        phone: booking.customerPhone,
      }),
      name: booking.customerName,
      event: 'cancelled',
      date: booking.date,
      time: booking.timeUnknown || !booking.time ? 'დრო დასაზუსტებელია' : booking.time,
      service: booking.serviceName,
      address: [booking.city, booking.district, booking.address].filter(Boolean).join(', '),
      adminComment: cleanReason,
      onStatus: handleEmailDeliveryStatus,
    });
    showToast(`„${booking.customerName}“-ის შეკვეთა უარყოფილია`, 'info');
  };

  const handleEditSiteBooking = async (
    booking: PublicBooking,
    patch: AdminEditPublicBookingInput
  ) => {
    const linkedApt = appointmentsRef.current.find((a) => a.sourcePublicBookingId === booking.id);
    const isPromotingToConfirmed = !linkedApt && patch.status === 'confirmed';

    // When promoting pending -> confirmed via Edit modal, create the schedule visit FIRST
    // so the order is never confirmed without an appointment in the schedule.
    if (isPromotingToConfirmed) {
      const mergedBooking: PublicBooking = {
        ...booking,
        date: patch.date || booking.date,
        time: patch.timeUnknown ? '' : patch.time,
        timeUnknown: Boolean(patch.timeUnknown || !patch.time),
        serviceId: patch.serviceId !== undefined ? patch.serviceId : booking.serviceId,
        serviceName: patch.serviceName || booking.serviceName,
        adminComment: patch.adminComment ?? booking.adminComment,
        status: 'confirmed',
      };
      const scheduled = await createOrUpdateScheduleAppointmentFromPublicBooking(mergedBooking);
      if (!scheduled.ok) return;
    }

    await updatePublicBookingByAdminCloud(booking.id, patch);

    // Sync any linked schedule Appointment in-place so rescheduling/cancelling reflects immediately without refresh
    if (linkedApt) {
      if (patch.status === 'cancelled' || patch.status === 'rejected') {
        pendingAppointmentMutationsRef.current.set(linkedApt.id, {
          type: 'delete',
          ts: Date.now(),
        });
        commitAppointmentsState((prev) => prev.filter((a) => a.id !== linkedApt.id));
        if (firebaseUser) {
          await deleteAppointmentCloud(firebaseUser.uid, linkedApt.id).catch(console.error);
        }
      } else {
        const matchedService = patch.serviceId
          ? servicesRef.current.find((s) => s.id === patch.serviceId)
          : undefined;
        const isUnknownTime = Boolean(patch.timeUnknown || !patch.time);
        const startMins = isUnknownTime ? 0 : timeToMinutes(patch.time);
        const updatedApt: Appointment = {
          ...linkedApt,
          date: patch.date || linkedApt.date,
          startMinutes: startMins,
          time: isUnknownTime ? '' : patch.time,
          timeUnknown: isUnknownTime,
          ...(matchedService
            ? {
                serviceIds: [matchedService.id],
                serviceNames: [matchedService.name],
                serviceUnknown: false,
                baseDurationMinutes: matchedService.durationMinutes,
                bufferMinutes: matchedService.bufferMinutes,
                useBuffer: matchedService.bufferMinutes > 0,
                totalDurationMinutes:
                  matchedService.durationMinutes + matchedService.bufferMinutes,
                price: matchedService.price,
                priceUnknown: false,
              }
            : patch.serviceName
              ? { serviceNames: [patch.serviceName] }
              : {}),
        };
        pendingAppointmentMutationsRef.current.set(updatedApt.id, {
          type: 'upsert',
          apt: updatedApt,
          ts: Date.now(),
        });
        commitAppointmentsState((prev) => upsertAppointmentInList(prev, updatedApt));
        if (firebaseUser) {
          await saveAppointmentCloud(firebaseUser.uid, updatedApt, false).catch(console.error);
        }
      }
    }

    const matchedProfile =
      booking.userId && booking.userId !== 'guest'
        ? customerProfiles.find((p) => p.uid === booking.userId)
        : undefined;
    const nextEvent: CustomerEmailEventType =
      patch.status === 'cancelled' || patch.status === 'rejected'
        ? 'cancelled'
        : isPromotingToConfirmed
          ? 'confirmed'
          : 'rescheduled';
    notifyCustomerBookingEmail({
      enabled: publicSiteSettingsRef.current.emailNotificationsEnabled !== false,
      apiBaseUrl: settingsRef.current.waAvatarApiUrl || '',
      apiKey: settingsRef.current.waAvatarApiKey || '',
      to: resolveCustomerEmailForNotification({
        explicitEmail: booking.email || booking.userEmail || matchedProfile?.email,
        userId: booking.userId,
        phone: booking.customerPhone,
      }),
      name: booking.customerName,
      event: nextEvent,
      date: patch.date,
      time: patch.timeUnknown || !patch.time ? 'დრო დასაზუსტებელია' : patch.time,
      service: patch.serviceName,
      address: [booking.city, booking.district, booking.address].filter(Boolean).join(', '),
      previousDate: booking.date,
      previousTime: booking.timeUnknown || !booking.time ? 'დრო დასაზუსტებელია' : booking.time,
      adminComment: patch.adminComment,
      onStatus: handleEmailDeliveryStatus,
    });
    showToast(
      isPromotingToConfirmed
        ? `✓ „${booking.customerName}“ დადასტურდა და დაემატა განრიგში (${patch.date})`
        : `✓ „${booking.customerName}“-ის შეკვეთა დაკორექტირდა`
    );
  };

  const handleSavePublicPortfolioItem = async (item: PublicPortfolioItem, isNew: boolean) => {
    await savePublicPortfolioItemCloud(item, isNew);
    showToast(isNew ? 'ნამუშევარი დაემატა გალერეაში' : 'ნამუშევარი განახლდა');
  };

  const handleDeletePublicPortfolioItem = async (itemId: string) => {
    await deletePublicPortfolioItemCloud(itemId);
    showToast('ნამუშევარი წაიშალა', 'info');
  };

  const handleSavePublicPost = async (post: PublicPost, isNew: boolean) => {
    await savePublicPostCloud(post, isNew);
    showToast(isNew ? 'პოსტი შენახულია' : 'პოსტი განახლდა');
  };

  const handleDeletePublicPost = async (postId: string) => {
    await deletePublicPostCloud(postId);
    showToast('პოსტი წაიშალა', 'info');
  };

  const handleSaveTelegramConfig = async (cfg: TelegramConfig) => {
    const saved = await saveTelegramConfigCloud(cfg);
    setTelegramConfig(saved);
    showToast('Telegram პარამეტრები შენახულია');
  };

  const handleSaveAdminEmails = async (emails: string[]) => {
    const saved = await saveAdminEmailsCloud(emails);
    setAdminEmails(saved);
    showToast('ადმინისტრატორების სია განახლდა');
  };

  const handleSavePublicSiteSettings = async (next: typeof publicSiteSettings) => {
    const saved = await savePublicSiteSettingsCloud({
      ...next,
      workStart: next.workStart || settingsRef.current.workStartTime,
      workEnd: next.workEnd || settingsRef.current.workEndTime,
      emailNotificationsEnabled:
        next.emailNotificationsEnabled !== undefined
          ? next.emailNotificationsEnabled
          : publicSiteSettingsRef.current.emailNotificationsEnabled !== false,
      adminNotificationEmails:
        next.adminNotificationEmails !== undefined
          ? next.adminNotificationEmails
          : publicSiteSettingsRef.current.adminNotificationEmails || [],
    });
    setPublicSiteSettings(saved);
    showToast('საიტის პარამეტრები შენახულია და განახლდა');
  };

  const handleSaveAdminPermissions = async (next: AdminPermissions) => {
    if (!isRealSuperAdmin) return;
    const prevSettings = publicSiteSettingsRef.current;
    const sanitized = sanitizeAdminPermissions(next);
    setPublicSiteSettings((prev) => ({
      ...prev,
      adminPermissions: sanitized,
    }));
    try {
      const saved = await saveAdminPermissionsCloud(sanitized, prevSettings);
      setPublicSiteSettings((prev) => ({
        ...prev,
        adminPermissions: saved,
      }));
      showToast('ადმინის უფლებები შენახულია და ამოქმედდა');
    } catch (err) {
      setPublicSiteSettings(prevSettings);
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'უფლებების შენახვა ვერ მოხერხდა';
      showToast(msg, 'error');
    }
  };

  const handleSaveSuperAdminPublicControls = async (patch: SuperAdminPublicControlsPatch) => {
    if (!isRealSuperAdmin) return;
    const prevSettings = publicSiteSettingsRef.current;
    const prevAiConfig = publicAiConfig;
    const hasSitePatch =
      typeof patch.showPricesOnPublicSite === 'boolean' ||
      typeof patch.allowGuestBooking === 'boolean' ||
      patch.publicPermissions !== undefined;
    const hasAiPatch = typeof patch.enablePublicAi === 'boolean';

    if (hasSitePatch) {
      const nextPublicPerms = sanitizePublicSitePermissions(
        patch.publicPermissions ?? prevSettings.publicPermissions
      );
      setPublicSiteSettings((prev) => ({
        ...prev,
        ...(typeof patch.showPricesOnPublicSite === 'boolean'
          ? { showPricesOnPublicSite: patch.showPricesOnPublicSite }
          : {}),
        ...(typeof patch.allowGuestBooking === 'boolean'
          ? { allowGuestBooking: patch.allowGuestBooking }
          : {}),
        publicPermissions: nextPublicPerms,
      }));
    }
    if (hasAiPatch) {
      setPublicAiConfig((prev) => ({
        ...prev,
        enabled: patch.enablePublicAi as boolean,
      }));
    }

    try {
      const ops: Promise<unknown>[] = [];
      if (hasSitePatch) {
        ops.push(
          savePublicSiteControlsCloud(
            {
              showPricesOnPublicSite: patch.showPricesOnPublicSite,
              allowGuestBooking: patch.allowGuestBooking,
              publicPermissions: patch.publicPermissions,
            },
            prevSettings
          ).then((saved) => {
            setPublicSiteSettings(saved);
          })
        );
      }
      if (hasAiPatch) {
        ops.push(
          savePublicAiConfigCloud({
            ...prevAiConfig,
            enabled: patch.enablePublicAi as boolean,
          }).then((savedAi) => {
            setPublicAiConfig(savedAi);
          })
        );
      }
      await Promise.all(ops);
      showToast('საჯარო საიტის პარამეტრები შენახულია და ამოქმედდა');
    } catch (err) {
      setPublicSiteSettings(prevSettings);
      setPublicAiConfig(prevAiConfig);
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'საჯარო საიტის პარამეტრების შენახვა ვერ მოხერხდა';
      showToast(msg, 'error');
    }
  };

  const handleTogglePreviewAsRegularAdmin = () => {
    if (!isRealSuperAdmin) return;
    if (!previewAsRegularAdmin) {
      setPreviewAsRegularAdmin(true);
      setIsSettingsOpen(false);
      setSettingsSubPage('hub');
      const firstAllowed = getFirstAllowedTab(liveAdminPermissions, false);
      if (firstAllowed) {
        setActiveTab(firstAllowed);
      } else {
        setIsSettingsOpen(true);
      }
      showToast('ჩართულია ადმინის ხედი — ხედავთ ჩვეულებრივი ადმინის ინტერფეისს', 'info');
    } else {
      setPreviewAsRegularAdmin(false);
      setIsSettingsOpen(false);
      setSettingsSubPage('hub');
      setActiveTab('super_admin');
      showToast('დაბრუნდით სუპერ ადმინის რეჟიმში');
    }
  };

  const handleSavePublicAiConfig = async (next: PublicAiConfig) => {
    const saved = await savePublicAiConfigCloud(next);
    setPublicAiConfig(saved);
    showToast('საჯარო AI პარამეტრები შენახულია და განახლდა');
  };

  const handleSaveSharedGeminiModel = async (nextModel: string) => {
    const saved = await saveSharedGeminiModelCloud(nextModel);
    setSharedGeminiModel(saved);
    showToast('Gemini AI მოდელი შენახულია და გააქტიურდა');
  };

  const handleNativeLockGoogleConnect = useCallback(async () => {
    setNativeLockError(null);
    setIsSigningIn(true);
    try {
      await signInWithGoogle(false, false);
    } catch (err) {
      const msg = formatFirebaseAuthError(err);
      if (msg) {
        setNativeLockError(msg);
      }
    } finally {
      setIsSigningIn(false);
    }
  }, []);

  // STRICT SECURITY LOCK GATE — Native Android APK ONLY:
  // Before rendering ANY Admin UI, navbar, tabs, FAB, AI chat, calendar, clients, notes, or stats,
  // enforce authorized Admin Google account verification.
  if (nativeGateState === 'loading') {
    return (
      <NativeAdminLockScreen
        loading={true}
        isSigningIn={isSigningIn}
        errorMessage={null}
        onConnectGoogle={() => void handleNativeLockGoogleConnect()}
      />
    );
  }

  if (nativeGateState === 'locked') {
    return (
      <NativeAdminLockScreen
        loading={false}
        isSigningIn={isSigningIn}
        errorMessage={nativeLockError}
        onConnectGoogle={() => void handleNativeLockGoogleConnect()}
      />
    );
  }

  const showPublicWebsite = !isNativeApp && (!isAdminUser || webViewMode === 'public');

  if (showPublicWebsite) {
    return (
      <>
        <PublicWebsiteView
          firebaseUser={firebaseUser}
          isAdmin={isAdminUser}
          adminAccessResolved={adminAccessResolved}
          onOpenAdminPanel={() => setWebViewMode('admin')}
          theme={theme}
          onToggleTheme={handleToggleTheme}
          onOpenQrScanner={firebaseUser ? handleOpenQrScanner : undefined}
          siteSettings={publicSiteSettings}
          publicAiConfig={publicAiConfig}
          publicAvailability={publicAvailability}
          geminiModel={sharedGeminiModel}
          portfolioItems={publicPortfolio}
          posts={publicPosts}
          publicServices={publicServicesCatalog}
          customerProfile={customerProfile}
          customerProfileLoaded={customerProfileLoaded}
          myBookings={myPublicBookings}
          onSignInGoogle={handlePublicGoogleSignIn}
          onSignInEmail={handlePublicEmailSignIn}
          onSignUpEmail={handlePublicEmailSignUp}
          onSignOut={handleSignOutGoogle}
          qrBackendUrl={qrBackendUrl}
          recentAccounts={recentAccounts}
          onQrLoginSuccess={handleQrLoginSuccess}
          onSaveCustomerProfile={handleSavePublicCustomerProfile}
          onUpdateCustomerHiddenOrders={handleUpdateCustomerHiddenOrders}
          onSubmitPublicBooking={handleSubmitPublicBooking}
          onSubmitAiChatBooking={handleSubmitAiChatBooking}
          onCancelPublicBooking={handleCancelPublicBooking}
        />

        <QrScannerModal
          isOpen={isQrScannerOpen && Boolean(firebaseUser)}
          onClose={() => setIsQrScannerOpen(false)}
          onScanSessionId={handleQrScannedSession}
          onInvalidQr={handleQrScanInvalid}
        />

        <QrLoginApprovalModal
          sessionId={pendingQrSessionId}
          backendUrl={qrBackendUrl}
          firebaseUser={firebaseUser}
          onSignInGoogle={() => handlePublicGoogleSignIn()}
          onComplete={handleQrApprovalComplete}
        />

        <ToastBanner
          message={toast?.message || null}
          tone={toast?.tone}
          onDismiss={() => setToast(null)}
        />
      </>
    );
  }

  return (
    <div className="min-h-screen bg-surface text-on-surface flex flex-col">
      {updatePolicy.showUpdateBanner && effectivePermissions.canManageBackup && (
        <UpdateBanner
          updateInfo={updateInfo}
          onDismiss={() => setUpdateInfo(null)}
          onOpenDetails={() => setIsUpdateModalOpen(true)}
          onApplyOta={
            updateInfo?.otaBundleUrl
              ? () => void handlePerformUpdate()
              : undefined
          }
        />
      )}

      <TopBar
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onGoHome={handleGoHome}
        onOpenSettings={openSettings}
        onOpenMobileDrawer={() => setIsMobileDrawerOpen(true)}
        isSettingsOpen={isSettingsOpen}
        settingsTitle={settingsHeaderTitle}
        onSettingsBack={handleSettingsBack}
        isCloudSignedIn={Boolean(firebaseUser)}
        isOnline={isOnline}
        onSyncClick={effectivePermissions.canManageBackup ? openBackupDirect : undefined}
        isAssistantOpen={isAssistantOpen && !isAssistantMinimized}
        onToggleAssistant={handleToggleAssistant}
        assistantStatus={assistantStatus}
        onLongPressAssistantVoice={() => floatingMessengerRef.current?.startQuickVoice()}
        onCancelQuickVoice={() => floatingMessengerRef.current?.cancelQuickVoice()}
        unreadDirectCount={effectivePermissions.canUseAdminChat ? unreadDirectTotal : 0}
        onOpenPublicWebsite={!isNativeApp ? () => setWebViewMode('public') : undefined}
        onOpenQrScanner={firebaseUser ? handleOpenQrScanner : undefined}
        permissions={effectivePermissions}
      />

      <MobileNavigationDrawer
        isOpen={isMobileDrawerOpen}
        onClose={() => setIsMobileDrawerOpen(false)}
        activeTab={activeTab}
        onSelectTab={(tab) => {
          setIsSettingsOpen(false);
          setSettingsExternalFocus(null);
          setActiveTab(tab);
        }}
        onGoHome={handleGoHome}
        onOpenNewBooking={() => {
          if (!effectivePermissions.canManageBookings) return;
          setIsSettingsOpen(false);
          setEditingAppointment(null);
          setPrefillClient(null);
          setAiBookingPrefill(null);
          setGapStartMinutes(null);
          setIsBookingOpen(true);
        }}
        onOpenSettings={openSettings}
        onOpenServicesDirect={openServicesDirect}
        onOpenTransportDirect={openTransportDirect}
        onOpenImporterDirect={openImporterDirect}
        onOpenBackupDirect={openBackupDirect}
        isSettingsOpen={isSettingsOpen}
        settingsSubPage={settingsSubPage}
        activeSettingsFocus={settingsExternalFocus?.section || null}
        isAssistantOpen={isAssistantOpen && !isAssistantMinimized}
        onToggleAssistant={handleToggleAssistant}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        userEmail={firebaseUser?.email || null}
        isOnline={isOnline}
        counts={sidebarCounts}
        onOpenPublicWebsite={!isNativeApp ? () => setWebViewMode('public') : undefined}
        onOpenQrScanner={firebaseUser ? handleOpenQrScanner : undefined}
        permissions={effectivePermissions}
        isSuperAdminView={isEffectiveSuperAdmin}
      />

      <div className="flex-1 flex w-full">
        <DesktopSidebar
          activeTab={activeTab}
          onSelectTab={(tab) => {
            setIsSettingsOpen(false);
            setSettingsExternalFocus(null);
            setActiveTab(tab);
          }}
          onGoHome={handleGoHome}
          onOpenNewBooking={() => {
            if (!effectivePermissions.canManageBookings) return;
            setEditingAppointment(null);
            setPrefillClient(null);
            setAiBookingPrefill(null);
            setGapStartMinutes(null);
            setIsBookingOpen(true);
          }}
          onOpenSettings={openSettings}
          onOpenServicesDirect={openServicesDirect}
          onOpenTransportDirect={openTransportDirect}
          onOpenImporterDirect={openImporterDirect}
          onOpenBackupDirect={openBackupDirect}
          isSettingsOpen={isSettingsOpen}
          settingsSubPage={settingsSubPage}
          activeSettingsFocus={settingsExternalFocus?.section || null}
          isAssistantOpen={isAssistantOpen && !isAssistantMinimized}
          onToggleAssistant={handleToggleAssistant}
          theme={theme}
          onToggleTheme={handleToggleTheme}
          userEmail={firebaseUser?.email || null}
          isOnline={isOnline}
          counts={sidebarCounts}
          onOpenPublicWebsite={!isNativeApp ? () => setWebViewMode('public') : undefined}
          onOpenQrScanner={firebaseUser && isNativeApp ? handleOpenQrScanner : undefined}
          permissions={effectivePermissions}
          isSuperAdminView={isEffectiveSuperAdmin}
        />

        <main className="flex-1 min-w-0 px-4 py-4 pb-[calc(5.25rem+env(safe-area-inset-bottom))] md:px-5 lg:px-6 md:py-5 md:pb-10">
          <div className="eko-workspace-container md:max-w-[1440px] md:mx-auto">
          {!isNativeApp && (
            <div className="hidden md:flex items-center justify-end gap-2 mb-3">
              <button
                type="button"
                onClick={() => setWebViewMode('public')}
                data-testid="desktop-topbar-public-site-btn"
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-surface-card border border-outline text-xs font-semibold text-on-surface hover:border-primary/50 hover:text-primary-deep shadow-xs transition-colors cursor-pointer"
              >
                <Globe className="w-3.5 h-3.5 text-primary-deep shrink-0" />
                <span>მთავარი საიტი</span>
              </button>
            </div>
          )}
          {isSettingsOpen && (
            <div className="hidden md:flex items-center gap-3 mb-5">
              {settingsSubPage !== 'hub' && (
                <button
                  type="button"
                  onClick={handleSettingsBack}
                  aria-label={ka.nav.back}
                  className="w-9 h-9 rounded-xl bg-surface-card border border-outline flex items-center justify-center text-on-surface hover:bg-surface-variant transition-colors cursor-pointer shrink-0"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
              )}
              <div>
                <h1 className="text-[22px] font-bold tracking-tight text-on-surface leading-tight truncate">
                  {settingsHeaderTitle}
                </h1>
                {settingsSubPage === 'hub' && (
                  <p className="text-[13px] text-on-surface-variant mt-0.5">
                    ტრანსპორტი, ინტერვალები, რეზერვი და სერვისების კატალოგი
                  </p>
                )}
              </div>
            </div>
          )}

          {!isSettingsOpen && (
            <GpsSmartBanner
              activeCheckIn={activeCheckIn}
              autoCompletedNotice={autoCompletedNotice}
              delayAlert={delayAlert}
              onUndoAutoComplete={handleUndoAutoComplete}
              onDismissAutoCompleted={() => setAutoCompletedNotice(null)}
              onShiftDelayedVisit={handleShiftAppointmentMinutes}
              onSendDelayWhatsapp={handleSendDelayWhatsapp}
              onCancelDelayedVisit={handleCancelAppointmentById}
              onDismissDelayAlert={(aptId) => {
                dismissedDelayIdsRef.current.add(aptId);
                setDelayAlert(null);
              }}
            />
          )}

          {isSettingsOpen ? (
            settingsSubPage === 'hub' ? (
              <SettingsHubView
                settings={settings}
                services={services}
                ownerId={firebaseUser?.uid || settings.ownerId}
                servicesCount={services.length}
                userEmail={firebaseUser?.email || null}
                isSigningIn={isSigningIn}
                mapsConfigured={mapsConfigured}
                isNativeApp={isNativeApp}
                checkingUpdate={checkingUpdate}
                backupBusy={backupBusy}
                gpsPermissions={gpsPermissions}
                onNavigateSubPage={handleNavigateSettingsSubPage}
                onAddServiceAtTop={handleAddServiceAtTop}
                onUpdateService={handleUpdateService}
                onDeleteService={handleDeleteService}
                onSignInGoogle={handleSignInGoogle}
                onSignOutGoogle={handleSignOutGoogle}
                onToggleCalendarSync={handleToggleCalendarSync}
                onToggleAutoReminders={handleToggleAutoReminders}
                onToggleGpsTracking={(nextVal) => void handleToggleGpsTracking(nextVal)}
                onRequestGpsPermissions={() => void handleRequestGpsPermissions()}
                onRequestMicrophonePermission={() => void handleRequestMicrophonePermission()}
                onRequestCameraPermission={() => void handleRequestCameraPermission()}
                onUpdateRecurringInterval={handleUpdateRecurringInterval}
                onUpdateWorkingHours={handleUpdateWorkingHours}
                onUpdateWaAvatarConfig={handleUpdateWaAvatarConfig}
                emailNotificationsEnabled={publicSiteSettings.emailNotificationsEnabled !== false}
                adminNotificationEmails={adminNotificationEmails}
                onUpdateEmailNotifications={handleUpdateEmailNotifications}
                lastEmailStatus={lastEmailStatus}
                onEmailStatusChange={handleEmailDeliveryStatus}
                telegramConfig={telegramConfig}
                lastTelegramStatus={lastTelegramStatus}
                onSaveTelegramConfig={handleSaveTelegramConfig}
                onTelegramStatusChange={handleTelegramDeliveryStatus}
                onChangeBackupFrequency={handleChangeBackupFrequency}
                onBackupNowDrive={() => void handleBackupNowDrive()}
                onRestoreDrive={() => void handleRestoreDrive()}
                onDownloadLocalBackup={handleDownloadLocalBackup}
                onUploadLocalBackupFile={(file) => void handleUploadLocalBackupFile(file)}
                onCheckUpdate={handleCheckUpdate}
                externalFocusSection={settingsExternalFocus}
                adminEmails={adminEmails}
                onSaveAdminEmails={handleSaveAdminEmails}
                geminiModel={sharedGeminiModel}
                onSaveGeminiModel={handleSaveSharedGeminiModel}
                onSaveHomeBase={handleSaveHomeBase}
                permissions={effectivePermissions}
              />
            ) : settingsSubPage === 'transport' ? (
              <TransportSettingsView
                settings={settings}
                onSaveSettings={handleSaveTransportSettings}
              />
            ) : settingsSubPage === 'changelog' ? (
              <ChangelogHistoryView
                currentVersion={getCurrentAppVersion()}
                releases={releaseHistory}
                source={releaseSource}
                loading={loadingHistory}
                onRefresh={() => void handleRefreshReleaseHistory()}
              />
            ) : settingsSubPage === 'import' ? (
              <AiImporterView
                services={services}
                customGeminiApiKey={settings.customGeminiApiKey}
                geminiModel={sharedGeminiModel}
                onImportItems={handleImportAiItems}
              />
            ) : (
              <ServicesSettingsView
                services={services}
                ownerId={firebaseUser?.uid || settings.ownerId}
                onAddServiceAtTop={handleAddServiceAtTop}
                onUpdateService={handleUpdateService}
                onDeleteService={handleDeleteService}
              />
            )
          ) : activeTab === 'super_admin' && isEffectiveSuperAdmin ? (
            <SuperAdminView
              permissions={liveAdminPermissions}
              siteSettings={publicSiteSettings}
              publicAiConfig={publicAiConfig}
              adminEmails={adminEmails}
              previewAsRegularAdmin={previewAsRegularAdmin}
              onTogglePreviewAsRegularAdmin={handleTogglePreviewAsRegularAdmin}
              onUpdatePermissions={handleSaveAdminPermissions}
              onUpdatePublicControls={handleSaveSuperAdminPublicControls}
              appointments={appointments}
              clients={mergedClients}
              publicBookings={allPublicBookings}
              settings={settings}
              preferredGeminiModel={sharedGeminiModel}
              telegramConfig={telegramConfig}
            />
          ) : activeTab === 'schedule' ? (
            <ScheduleView
              selectedDate={selectedDate}
              onSelectDate={setSelectedDate}
              appointments={appointments}
              clients={mergedClients}
              settings={settings}
              onEditAppointment={(apt) => {
                setEditingAppointment(apt);
                setPrefillClient(null);
                setAiBookingPrefill(null);
                setGapStartMinutes(null);
                setIsBookingOpen(true);
              }}
              onDeleteAppointment={handleDeleteAppointment}
              onCompleteAppointment={handleCompleteAppointment}
              onOpenGapBooking={(date, startMins) => {
                setSelectedDate(date);
                setEditingAppointment(null);
                setPrefillClient(null);
                setAiBookingPrefill(null);
                setGapStartMinutes(startMins);
                setIsBookingOpen(true);
              }}
              onOpenNewBooking={() => {
                setEditingAppointment(null);
                setPrefillClient(null);
                setAiBookingPrefill(null);
                setGapStartMinutes(null);
                setIsBookingOpen(true);
              }}
              onOpenSettings={effectivePermissions.canManageTransport ? openHomeBaseDirect : undefined}
              onToggleDayOff={effectivePermissions.canManageRestDays ? handleToggleDayOff : undefined}
            />
          ) : activeTab === 'clients' ? (
            <ClientsDirectoryView
              clients={mergedClients}
              appointments={appointments}
              settings={settings}
              ownerId={firebaseUser?.uid || settings.ownerId}
              onSaveClient={handleSaveClient}
              onDeleteClient={handleDeleteClient}
              onBookClient={(client) => {
                if (!effectivePermissions.canManageBookings) return;
                setEditingAppointment(null);
                setPrefillClient(client);
                setAiBookingPrefill(null);
                setGapStartMinutes(null);
                setIsBookingOpen(true);
              }}
              onOpenWhatsapp={openWhatsappLink}
              onOpenDirectChat={
                effectivePermissions.canUseAdminChat ? handleOpenClientDirectChat : undefined
              }
              unreadByCustomerUid={effectivePermissions.canUseAdminChat ? unreadDirectByUid : {}}
              onAutoFetchClientAvatar={triggerAutoFetchClientAvatar}
              onForceRefreshClientAvatar={handleForceRefreshClientAvatar}
              closeInspectorRef={closeClientsInspectorRef}
              externalFilter={clientsExternalFilter}
            />
          ) : activeTab === 'bookings' ? (
            <BookingsListView
              appointments={appointments}
              clients={mergedClients}
              onEditAppointment={(apt) => {
                setEditingAppointment(apt);
                setPrefillClient(null);
                setAiBookingPrefill(null);
                setGapStartMinutes(null);
                setIsBookingOpen(true);
              }}
              onDeleteAppointment={handleDeleteAppointment}
            />
          ) : activeTab === 'site_cms' ? (
            <SiteCmsView
              bookings={allPublicBookings}
              services={services}
              customerAvatarsByUid={customerAvatarMaps.byUid}
              customerAvatarsByPhone={customerAvatarMaps.byPhone}
              portfolioItems={publicPortfolio}
              posts={publicPosts}
              siteSettings={publicSiteSettings}
              publicAiConfig={publicAiConfig}
              geminiModel={sharedGeminiModel}
              permissions={effectivePermissions}
              onConfirmBooking={handleConfirmSiteBooking}
              onRejectBooking={handleRejectSiteBooking}
              onEditBooking={handleEditSiteBooking}
              onSavePortfolioItem={handleSavePublicPortfolioItem}
              onDeletePortfolioItem={handleDeletePublicPortfolioItem}
              onSavePost={handleSavePublicPost}
              onDeletePost={handleDeletePublicPost}
              onSaveSiteSettings={handleSavePublicSiteSettings}
              onSavePublicAiConfig={handleSavePublicAiConfig}
              onOpenAiAssistantWithPrompt={(promptText) => {
                if (!effectivePermissions.canManageGemini) return;
                setAssistantPrefill({ text: promptText, nonce: Date.now() });
                setIsAssistantOpen(true);
                setIsAssistantMinimized(false);
              }}
              onOpenPublicWebsite={
                !isNativeApp
                  ? () => setWebViewMode('public')
                  : () => {
                      void openExternalUrl('https://ekonails.onrender.com');
                    }
              }
            />
          ) : (
            <AnalyticsView
              appointments={appointments}
              settings={settings}
              expenses={sharedExpenses}
              onSaveExpense={handleSaveSharedExpense}
              onDeleteExpense={handleDeleteSharedExpense}
            />
          )}
          </div>
        </main>
      </div>

      <MobileBottomNav
        activeTab={activeTab}
        onSelectTab={(tab) => {
          setIsSettingsOpen(false);
          setActiveTab(tab);
        }}
        onOpenNewBooking={() => {
          if (!effectivePermissions.canManageBookings) return;
          setIsSettingsOpen(false);
          setEditingAppointment(null);
          setPrefillClient(null);
          setAiBookingPrefill(null);
          setGapStartMinutes(null);
          setIsBookingOpen(true);
        }}
        isSettingsOpen={isSettingsOpen}
        permissions={effectivePermissions}
      />

      <BookingSheetModal
        isOpen={isBookingOpen}
        initialDate={selectedDate}
        initialStartMinutes={gapStartMinutes}
        editingAppointment={editingAppointment}
        prefillClient={prefillClient}
        aiPrefill={aiBookingPrefill}
        dockedBesideAssistant={false}
        clients={mergedClients}
        services={services}
        appointments={appointments}
        settings={settings}
        onClose={() => {
          setIsBookingOpen(false);
          setEditingAppointment(null);
          setPrefillClient(null);
          setAiBookingPrefill(null);
          setGapStartMinutes(null);
        }}
        onConfirmSave={handleConfirmBookingSave}
      />

      {updatePolicy.showUpdateModal && effectivePermissions.canManageBackup && (
        <UpdateAvailableModal
          updateInfo={updateInfo}
          isOpen={isUpdateModalOpen}
          isUpdatingOta={isUpdatingOta}
          otaProgress={otaProgress}
          onClose={() => {
            setIsUpdateModalOpen(false);
            setOtaProgress({ stage: 'idle', percent: 0 });
          }}
          onUpdateNow={() => void handlePerformUpdate()}
          onDownloadApkFallback={handleDownloadApkFallback}
        />
      )}

      <PostUpdateWhatsNewModal
        release={whatsNewRelease}
        onDismiss={handleDismissWhatsNew}
      />

      <DuplicatePhoneModal
        isOpen={Boolean(pendingDuplicate)}
        existingClient={pendingDuplicate?.existingClient || null}
        existingScheduledAppointments={pendingDuplicate?.existingScheduledAppointments || []}
        incoming={pendingDuplicate?.preview || null}
        batchIndex={pendingDuplicate?.kind === 'ai_item' ? pendingDuplicate.conflictIndex : undefined}
        batchTotal={pendingDuplicate?.kind === 'ai_item' ? pendingDuplicate.conflictTotal : undefined}
        onResolve={handleResolveDuplicate}
      />

      <FloatingMessenger
        ref={floatingMessengerRef}
        open={isAssistantOpen}
        minimized={isAssistantMinimized}
        onMinimizedChange={setIsAssistantMinimized}
        hideLauncher={isNativeApp}
        hasActiveWorkspaceModal={isBookingOpen}
        onOpenChange={(nextOpen) => {
          setIsAssistantOpen(nextOpen);
          if (!nextOpen) {
            setIsAssistantMinimized(false);
          }
        }}
        messages={assistantMessages}
        isLoading={assistantLoading}
        error={assistantError}
        prefillPrompt={assistantPrefill}
        openDirectChatTarget={directChatTarget}
        onlineCustomerUids={onlineCustomerUids}
        onUnreadCustomersCountChange={handleUnreadCustomersCountChange}
        onSendMessage={handleSendAssistantMessage}
        onRetryLastMessage={lastFailedAssistantRequest ? handleRetryAssistantMessage : undefined}
        onClearChat={() => {
          setAssistantMessages([]);
          setAssistantError(null);
          setLastFailedAssistantRequest(null);
        }}
        onExecuteAction={handleExecuteAssistantAction}
        onApproveCmsDraft={handleApproveAssistantCmsDraft}
        onCancelCmsDraft={handleCancelAssistantCmsDraft}
        currentUserUid={firebaseUser?.uid || null}
        currentUserName={firebaseUser?.displayName || 'ეკოNail'}
        isAdminAuthorized={isAdminUser}
        canUseAdminChat={effectivePermissions.canUseAdminChat}
        canUseAiAssistant={effectivePermissions.canManageGemini}
        adminChatOnline={adminChatOnline}
        onToggleAdminChatOnline={handleToggleAdminChatOnline}
        ttsApiBaseUrl={qrBackendUrl}
        ttsApiKey={settings.waAvatarApiKey || ''}
        onStatusChange={setAssistantStatus}
        onQuickVoiceError={(msg) => showToast(msg, 'error')}
      />

      <GpsOnboardingModal
        open={
          isNativeApp &&
          effectivePermissions.canManageTransport &&
          isGpsOnboardingOpen &&
          !settings.gpsTrackingEnabled &&
          !whatsNewRelease &&
          !isUpdateModalOpen
        }
        onAllowAndEnable={handleGpsOnboardingAllow}
        onLater={handleGpsOnboardingLater}
      />

      <ConfirmDialog config={confirmDialog} onClose={() => setConfirmDialog(null)} />

      <QrScannerModal
        isOpen={isQrScannerOpen && Boolean(firebaseUser)}
        onClose={() => setIsQrScannerOpen(false)}
        onScanSessionId={handleQrScannedSession}
        onInvalidQr={handleQrScanInvalid}
      />

      <QrLoginApprovalModal
        sessionId={pendingQrSessionId}
        backendUrl={qrBackendUrl}
        firebaseUser={firebaseUser}
        onSignInGoogle={() => handlePublicGoogleSignIn()}
        onComplete={handleQrApprovalComplete}
      />

      {/* Super Admin Preview Mode Sticky Exit Pill (visible ONLY to sarkmmg@gmail.com during Regular Admin Preview) */}
      {isRealSuperAdmin && previewAsRegularAdmin && (
        <button
          type="button"
          onClick={handleTogglePreviewAsRegularAdmin}
          data-testid="exit-regular-admin-preview-pill"
          className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] md:bottom-5 left-1/2 -translate-x-1/2 z-[90] h-10 px-4 rounded-full bg-amber-500 text-stone-950 font-bold text-xs shadow-[0_10px_28px_rgba(245,158,11,0.45)] border border-amber-300/80 inline-flex items-center gap-2 hover:brightness-105 active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap"
        >
          <Eye className="w-3.5 h-3.5 shrink-0" />
          <span>👁️ ადმინის ხედი · დაბრუნება სუპერ ადმინზე</span>
        </button>
      )}

      <ToastBanner
        message={toast?.message || null}
        tone={toast?.tone}
        onDismiss={() => setToast(null)}
      />
    </div>
  );
}

export default function App() {
  return (
    <AppErrorBoundary>
      <GeorgianKeyboardProvider>
        <EkoNailsWorkspace />
      </GeorgianKeyboardProvider>
    </AppErrorBoundary>
  );
}
