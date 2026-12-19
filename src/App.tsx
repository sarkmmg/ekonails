import React, { useCallback, useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Appointment,
  Client,
  ConfirmDialogConfig,
  ParsedNoteItem,
  ServiceItem,
  SettingsSubPage,
  TabId,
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
  deleteAppointmentCloud,
  deleteClientCloud,
  deleteServiceCloud,
  getCalendarAccessToken,
  loadUserSettingsCloud,
  saveAppointmentCloud,
  saveClientCloud,
  saveServiceCloud,
  saveUserSettingsCloud,
  signInWithGoogle,
  signOutGoogle,
  subscribeAuth,
  subscribeUserCollections,
  subscribeUserSettingsCloud,
} from './services/firebase';
import {
  createCalendarEvent,
  deleteCalendarEvent,
  updateCalendarEvent,
} from './services/calendar';
import { checkMapsApiStatus } from './services/routing';
import {
  applyOtaBundle,
  checkForAppUpdate,
  CURRENT_APP_VERSION,
  fetchReleaseHistory,
  getLocalOrCachedReleases,
  getReleaseForVersion,
  markVersionAsSeen,
  notifyOtaReady,
  shouldShowPostUpdateModal,
} from './services/updater';
import type { ReleaseEntry } from './utils/changelogParser';
import {
  calculateHourlyParking,
  calculateTravelCost,
  minutesToTime,
  resolveLocationCoords,
  timeToMinutes,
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
} from './utils/phoneMatch';
import { DesktopSidebar, MobileBottomNav, TopBar } from './components/HeaderAndNav';
import { ScheduleView } from './components/ScheduleView';
import { DistrictsView } from './components/DistrictsView';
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
import { AppErrorBoundary, ConfirmDialog, ToastBanner, UpdateBanner } from './components/CommonUI';

const LS_KEYS = {
  theme: THEME_STORAGE_KEY,
  settings: SETTINGS_STORAGE_KEY,
  services: 'ekonails_services_v1',
  clients: 'ekonails_clients_v1',
  appointments: 'ekonails_appointments_v1',
} as const;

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

function readStorage<T>(key: string, fallback: () => T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback();
    return JSON.parse(raw) as T;
  } catch {
    return fallback();
  }
}

function EkoNailsWorkspace() {
  const [theme, setTheme] = useState<ThemeMode>(() => readStoredTheme());

  const [activeTab, setActiveTab] = useState<TabId>('schedule');
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [settingsSubPage, setSettingsSubPage] = useState<SettingsSubPage>('hub');
  const [selectedDate, setSelectedDate] = useState<string>(() => getLocalIsoDate(0));

  const [settings, setSettings] = useState<UserSettings>(() => {
    const initialTheme = readStoredTheme();
    const stored = readStorage<Partial<UserSettings>>(LS_KEYS.settings, () =>
      createDefaultSettings()
    );
    return normalizeUserSettings(stored, stored.ownerId || 'local-user', initialTheme);
  });
  const [services, setServices] = useState<ServiceItem[]>(() =>
    readStorage(LS_KEYS.services, () => createDefaultServices())
  );
  const [clients, setClients] = useState<Client[]>(() =>
    readStorage(LS_KEYS.clients, () => createDefaultClients())
  );
  const [appointments, setAppointments] = useState<Appointment[]>(() =>
    readStorage(LS_KEYS.appointments, () => createDefaultAppointments())
  );

  // Latest state refs to prevent stale closures inside Firebase auth/snapshot callbacks
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const servicesRef = useRef(services);
  servicesRef.current = services;
  const clientsRef = useRef(clients);
  clientsRef.current = clients;
  const appointmentsRef = useRef(appointments);
  appointmentsRef.current = appointments;
  const serviceSaveTimersRef = useRef<Map<string, number>>(new Map());

  // Cloud Auth & Network status
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(() => navigator.onLine);
  const [mapsConfigured, setMapsConfigured] = useState(false);

  // Booking sheet modal state
  const [isBookingOpen, setIsBookingOpen] = useState(false);
  const [editingAppointment, setEditingAppointment] = useState<Appointment | null>(null);
  const [prefillClient, setPrefillClient] = useState<Client | null>(null);
  const [gapStartMinutes, setGapStartMinutes] = useState<number | null>(null);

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
  const [checkingUpdate, setCheckingUpdate] = useState(false);

  // Post-Update What's New & Changelog History state
  const [releaseHistory, setReleaseHistory] = useState<ReleaseEntry[]>(() =>
    getLocalOrCachedReleases()
  );
  const [releaseSource, setReleaseSource] = useState<'github' | 'local'>('local');
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [whatsNewRelease, setWhatsNewRelease] = useState<ReleaseEntry | null>(() =>
    shouldShowPostUpdateModal(CURRENT_APP_VERSION)
      ? getReleaseForVersion(CURRENT_APP_VERSION)
      : null
  );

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

  // Persist local state to localStorage for instant offline fallback
  useEffect(() => {
    localStorage.setItem(LS_KEYS.settings, JSON.stringify(settings));
  }, [settings]);
  useEffect(() => {
    localStorage.setItem(LS_KEYS.services, JSON.stringify(services));
  }, [services]);
  useEffect(() => {
    localStorage.setItem(LS_KEYS.clients, JSON.stringify(clients));
  }, [clients]);
  useEffect(() => {
    localStorage.setItem(LS_KEYS.appointments, JSON.stringify(appointments));
  }, [appointments]);

  // Online/Offline listener + OTA ready + Maps status + Background Releases & Update check
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    void notifyOtaReady();
    void checkMapsApiStatus().then(setMapsConfigured);

    let cancelled = false;
    void fetchReleaseHistory(10).then(({ releases, source }) => {
      if (cancelled) return;
      setReleaseHistory(releases);
      setReleaseSource(source);
      setWhatsNewRelease((current) =>
        current ? getReleaseForVersion(CURRENT_APP_VERSION, releases) : null
      );
    });

    void checkForAppUpdate().then((result) => {
      if (cancelled) return;
      if (result.hasUpdate) {
        setUpdateInfo(result);
        if (!shouldShowPostUpdateModal(CURRENT_APP_VERSION)) {
          setIsUpdateModalOpen(true);
        }
      }
    });

    return () => {
      cancelled = true;
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Subscribe to Firebase Auth, Live Preferences (including theme), & Per-user Firestore Collections
  useEffect(() => {
    let unsubData: (() => void) | null = null;
    let unsubSettings: (() => void) | null = null;

    const unsubAuth = subscribeAuth((user) => {
      setFirebaseUser(user);
      if (unsubData) {
        unsubData();
        unsubData = null;
      }
      if (unsubSettings) {
        unsubSettings();
        unsubSettings = null;
      }

      if (user) {
        const localCurrent = settingsRef.current;
        void loadUserSettingsCloud(user.uid, localCurrent.theme)
          .then((loaded) => {
            if (loaded) {
              setSettings(loaded.settings);
              setTheme(loaded.settings.theme);
              localStorage.setItem(LS_KEYS.theme, loaded.settings.theme);
              localStorage.setItem(LS_KEYS.settings, JSON.stringify(loaded.settings));
              if (loaded.migratedFromLegacy) {
                void saveUserSettingsCloud(user.uid, loaded.settings).catch(console.error);
              }
            } else {
              const initialCloud = normalizeUserSettings(
                { ...settingsRef.current, ownerId: user.uid },
                user.uid,
                settingsRef.current.theme
              );
              setSettings(initialCloud);
              void saveUserSettingsCloud(user.uid, initialCloud).catch(console.error);
            }
          })
          .catch(() => {
            // Keep local offline cache if offline
          });

        unsubSettings = subscribeUserSettingsCloud(
          user.uid,
          (liveSettings) => {
            setSettings(liveSettings);
            setTheme(liveSettings.theme);
            localStorage.setItem(LS_KEYS.theme, liveSettings.theme);
            localStorage.setItem(LS_KEYS.settings, JSON.stringify(liveSettings));
          },
          (err) => {
            console.error(err);
          },
          localCurrent.theme
        );

        let syncedLocalServicesOnce = false;
        unsubData = subscribeUserCollections(user.uid, {
          onServices: (cloudServices) => {
            if (cloudServices.length > 0) {
              setServices(cloudServices);
            } else if (!syncedLocalServicesOnce && servicesRef.current.length > 0) {
              syncedLocalServicesOnce = true;
              servicesRef.current.forEach((srv) => {
                void saveServiceCloud(user.uid, { ...srv, ownerId: user.uid }, true).catch(
                  console.error
                );
              });
            }
          },
          onClients: (cloudClients) => {
            if (cloudClients.length > 0) setClients(cloudClients);
          },
          onAppointments: (cloudApts) => {
            if (cloudApts.length > 0) setAppointments(cloudApts);
          },
          onError: (err) => {
            console.error(err);
          },
        });
      }
    });

    return () => {
      unsubAuth();
      if (unsubData) unsubData();
      if (unsubSettings) unsubSettings();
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
      localStorage.setItem(LS_KEYS.settings, JSON.stringify(normalized));
      if (uid) {
        void saveUserSettingsCloud(uid, normalized).catch(console.error);
      }
    },
    [firebaseUser]
  );

  const handleToggleTheme = () => {
    const nextTheme: ThemeMode = theme === 'dark' ? 'light' : 'dark';
    persistSettingsChange({
      ...settingsRef.current,
      theme: nextTheme,
    });
  };

  const handleSignInGoogle = async () => {
    setIsSigningIn(true);
    try {
      const { user } = await signInWithGoogle(true);
      showToast(`${ka.settings.googleConnected}: ${user.email || ''}`);
    } catch {
      showToast('Google-ით შესვლა გაუქმდა ან დაიბლოკა.', 'error');
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleSignOutGoogle = async () => {
    await signOutGoogle();
    setSettings((prev) => ({ ...prev, googleCalendarSync: false }));
    showToast('გამოსვლა შესრულდა', 'info');
  };

  const handleToggleCalendarSync = async (nextVal: boolean) => {
    if (nextVal && (!firebaseUser || !getCalendarAccessToken())) {
      await handleSignInGoogle();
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

  const handleSaveTransportSettings = (next: UserSettings) => {
    persistSettingsChange({
      ...next,
      theme: settingsRef.current.theme,
    });
    showToast(ka.transport.savedToast);
    setSettingsSubPage('hub');
  };

  const handleAddServiceAtTop = (item: ServiceItem) => {
    const normalized = { ...item, ownerId: firebaseUser?.uid || settings.ownerId };
    setServices((prev) => [normalized, ...prev]);
    if (firebaseUser) {
      void saveServiceCloud(firebaseUser.uid, normalized, true).catch(console.error);
    }
  };

  const handleUpdateService = (item: ServiceItem) => {
    const normalized = { ...item, ownerId: firebaseUser?.uid || settings.ownerId };
    setServices((prev) => prev.map((s) => (s.id === item.id ? normalized : s)));
    if (firebaseUser && normalized.name.trim()) {
      const uid = firebaseUser.uid;
      const existingTimer = serviceSaveTimersRef.current.get(normalized.id);
      if (existingTimer) window.clearTimeout(existingTimer);
      const timerId = window.setTimeout(() => {
        serviceSaveTimersRef.current.delete(normalized.id);
        void saveServiceCloud(uid, normalized, false).catch(console.error);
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
    setServices((prev) => prev.filter((s) => s.id !== serviceId));
    if (firebaseUser) {
      void deleteServiceCloud(firebaseUser.uid, serviceId).catch(console.error);
    }
    showToast(ka.services.savedToast);
  };

  const handleSaveClient = (client: Client, isNew: boolean, onSaved?: () => void) => {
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
        existingClient: existingMatch,
        existingScheduledAppointments: existingScheduled,
        preview: {
          clientName: client.name,
          phone: client.phone,
          address: [client.city, client.district, client.street, client.apartment]
            .filter(Boolean)
            .join(', '),
          hasAppointment: false,
          notes: client.nailNotes,
        },
      });
      return;
    }

    const normalized = { ...client, ownerId: firebaseUser?.uid || settings.ownerId };
    setClients((prev) =>
      isNew ? [normalized, ...prev] : prev.map((c) => (c.id === normalized.id ? normalized : c))
    );
    if (firebaseUser) {
      void saveClientCloud(firebaseUser.uid, normalized, isNew).catch(console.error);
    }
    onSaved?.();
    showToast(isNew ? 'ახალი კლიენტი დაემატა' : 'კლიენტი განახლდა');
  };

  const handleDeleteClient = (client: Client) => {
    setConfirmDialog({
      title: ka.districts.deleteClientTitle,
      message: ka.districts.deleteClientMsg(client.name),
      confirmLabel: ka.common.delete,
      danger: true,
      onConfirm: () => {
        setClients((prev) => prev.filter((c) => c.id !== client.id));
        if (firebaseUser) {
          void deleteClientCloud(firebaseUser.uid, client.id).catch(console.error);
        }
        showToast('კლიენტი წაიშალა', 'info');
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
      let savedApt: Appointment = {
        ...payload.appointment,
        ownerId: uid || payload.appointment.ownerId,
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

      if (options?.updatedClient) {
        const updatedCli: Client = {
          ...options.updatedClient,
          ownerId: uid || options.updatedClient.ownerId || settings.ownerId,
        };
        setClients((prev) => prev.map((c) => (c.id === updatedCli.id ? updatedCli : c)));
        if (uid) void saveClientCloud(uid, updatedCli, false).catch(console.error);
      } else if (payload.newClient) {
        const newCli = { ...payload.newClient, ownerId: uid || settings.ownerId };
        setClients((prev) => [newCli, ...prev]);
        if (uid) void saveClientCloud(uid, newCli, true).catch(console.error);
      } else if (savedApt.clientId) {
        setClients((prev) =>
          prev.map((c) => (c.id === savedApt.clientId ? { ...c, status: 'scheduled' } : c))
        );
      }

      setAppointments((prev) => {
        let nextList = payload.isEdit
          ? prev.map((a) => (a.id === savedApt.id ? savedApt : a))
          : [...prev, savedApt];

        if (payload.cascadeShifts && payload.cascadeShifts.length > 0) {
          const shiftMap = new Map(payload.cascadeShifts.map((s) => [s.appointmentId, s.newStartMinutes]));
          nextList = nextList.map((a) => {
            const newStart = shiftMap.get(a.id);
            if (newStart === undefined) return a;
            const shifted = { ...a, startMinutes: newStart };
            if (uid) void saveAppointmentCloud(uid, shifted, false).catch(console.error);
            return shifted;
          });
        }

        if (payload.moveNextToDate) {
          const { appointmentId, newDate } = payload.moveNextToDate;
          nextList = nextList.map((a) => {
            if (a.id !== appointmentId) return a;
            const moved = { ...a, date: newDate };
            if (uid) void saveAppointmentCloud(uid, moved, false).catch(console.error);
            return moved;
          });
        }

        if (payload.unscheduleNextId) {
          const removed = nextList.find((a) => a.id === payload.unscheduleNextId);
          nextList = nextList.filter((a) => a.id !== payload.unscheduleNextId);
          if (uid) void deleteAppointmentCloud(uid, payload.unscheduleNextId).catch(console.error);
          if (removed?.clientId) {
            setClients((cPrev) =>
              cPrev.map((c) => (c.id === removed.clientId ? { ...c, status: 'waitlist' } : c))
            );
          }
        }

        return nextList;
      });

      if (uid) {
        void saveAppointmentCloud(uid, savedApt, !payload.isEdit).catch(console.error);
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
    [firebaseUser, settings.autoReminders, settings.ownerId, showToast]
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
    setConfirmDialog({
      title: ka.schedule.deleteConfirmTitle,
      message: `${ka.schedule.deleteConfirmMsg(apt.clientName, minutesToTime(apt.startMinutes))}${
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
        setAppointments((prev) => prev.filter((a) => a.id !== apt.id));
        if (firebaseUser) {
          void deleteAppointmentCloud(firebaseUser.uid, apt.id).catch(console.error);
        }
        showToast('ვიზიტი წაიშალა', 'info');
      },
    });
  };

  const handleCompleteAppointment = (apt: Appointment) => {
    const completed: Appointment = { ...apt, status: 'completed' };
    setAppointments((prev) => prev.map((a) => (a.id === apt.id ? completed : a)));
    if (apt.clientId) {
      setClients((prev) =>
        prev.map((c) => (c.id === apt.clientId ? { ...c, lastVisitDate: apt.date } : c))
      );
    }
    if (firebaseUser) {
      void saveAppointmentCloud(firebaseUser.uid, completed, false).catch(console.error);
    }
    showToast('ვიზიტი დასრულებულად მოინიშნა');
  };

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
      const dur = matchedServices.reduce((sum, s) => sum + s.durationMinutes, 0) || 75;
      const buf = matchedServices.reduce((sum, s) => sum + s.bufferMinutes, 0) || 15;
      const price =
        item.price ||
        matchedServices.reduce((sum, s) => sum + s.price, 0) ||
        currentServices[0]?.price ||
        65;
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
        startMinutes: item.time ? timeToMinutes(item.time) : 720,
        serviceIds: matchedServices.length
          ? matchedServices.map((s) => s.id)
          : [currentServices[0]?.id || 'srv-1'],
        serviceNames: item.services.length
          ? item.services
          : [currentServices[0]?.name || 'გელ-ლაქი + მოხსნა'],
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
      }
      if (createdAppointments.length > 0) {
        setAppointments((prev) => [...prev, ...createdAppointments]);
      }
      if (nextSaved > 0) {
        showToast(ka.importer.savedToast(nextSaved));
      }
    },
    [buildAiAppointment, firebaseUser, showToast]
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
      current.onSaved?.();
      showToast(ka.duplicatePhone.updatedClientToast);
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
    setCheckingUpdate(true);
    try {
      const result = await checkForAppUpdate();
      setUpdateInfo(result);
      if (result.hasUpdate) {
        setIsUpdateModalOpen(true);
      } else {
        showToast(ka.settings.upToDateToast(CURRENT_APP_VERSION), 'info');
      }
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handlePerformUpdate = async () => {
    if (!updateInfo) return;
    if (updateInfo.otaBundleUrl) {
      setIsUpdatingOta(true);
      try {
        const applied = await applyOtaBundle(updateInfo.otaBundleUrl, updateInfo.latestVersion);
        if (applied) {
          showToast(ka.changelog.updatingOtaToast, 'info');
          setIsUpdateModalOpen(false);
          return;
        }
      } catch {
        // Fallback to APK download link below
      } finally {
        setIsUpdatingOta(false);
      }
    }

    const link = document.createElement('a');
    link.href = updateInfo.apkDownloadUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setIsUpdateModalOpen(false);
  };

  const handleDismissWhatsNew = () => {
    markVersionAsSeen(CURRENT_APP_VERSION);
    setWhatsNewRelease(null);
    if (updateInfo?.hasUpdate) {
      setIsUpdateModalOpen(true);
    }
  };

  const handleResetSampleData = () => {
    setConfirmDialog({
      title: ka.settings.resetConfirmTitle,
      message: ka.settings.resetConfirmMsg,
      confirmLabel: ka.common.confirm,
      onConfirm: () => {
        const nextDefaults = {
          ...createDefaultSettings(firebaseUser?.uid || 'local-user'),
          theme,
        };
        persistSettingsChange(nextDefaults);
        setServices(createDefaultServices(firebaseUser?.uid || 'local-user'));
        setClients(createDefaultClients(firebaseUser?.uid || 'local-user'));
        setAppointments(createDefaultAppointments(firebaseUser?.uid || 'local-user'));
        showToast('საწყისი მონაცემები აღდგა', 'info');
      },
    });
  };

  const openSettings = () => {
    setIsSettingsOpen(true);
    setSettingsSubPage('hub');
  };

  const handleNavigateSettingsSubPage = (page: SettingsSubPage) => {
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

  const settingsHeaderTitle =
    settingsSubPage === 'transport'
      ? ka.transport.title
      : settingsSubPage === 'services'
        ? ka.services.title
        : settingsSubPage === 'changelog'
          ? ka.changelog.historyTitle
          : ka.settings.title;

  return (
    <div className="min-h-screen bg-surface text-on-surface flex flex-col">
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

      <TopBar
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onOpenSettings={openSettings}
        isSettingsOpen={isSettingsOpen}
        settingsTitle={settingsHeaderTitle}
        onSettingsBack={handleSettingsBack}
        isCloudSignedIn={Boolean(firebaseUser)}
        isOnline={isOnline}
        onSyncClick={openSettings}
      />

      <div className="flex-1 flex max-w-6xl w-full mx-auto">
        <DesktopSidebar
          activeTab={activeTab}
          onSelectTab={(tab) => {
            setIsSettingsOpen(false);
            setActiveTab(tab);
          }}
          onOpenNewBooking={() => {
            setEditingAppointment(null);
            setPrefillClient(null);
            setGapStartMinutes(null);
            setIsBookingOpen(true);
          }}
          onOpenSettings={openSettings}
          isSettingsOpen={isSettingsOpen}
        />

        <main className="flex-1 min-w-0 px-4 py-4 pb-24 lg:px-8 lg:py-6 lg:pb-10">
          {isSettingsOpen ? (
            settingsSubPage === 'hub' ? (
              <SettingsHubView
                settings={settings}
                servicesCount={services.length}
                userEmail={firebaseUser?.email || null}
                isSigningIn={isSigningIn}
                mapsConfigured={mapsConfigured}
                checkingUpdate={checkingUpdate}
                onNavigateSubPage={handleNavigateSettingsSubPage}
                onSignInGoogle={handleSignInGoogle}
                onSignOutGoogle={handleSignOutGoogle}
                onToggleCalendarSync={handleToggleCalendarSync}
                onToggleAutoReminders={handleToggleAutoReminders}
                onCheckUpdate={handleCheckUpdate}
                onResetSampleData={handleResetSampleData}
              />
            ) : settingsSubPage === 'transport' ? (
              <TransportSettingsView
                settings={settings}
                onSaveSettings={handleSaveTransportSettings}
              />
            ) : settingsSubPage === 'changelog' ? (
              <ChangelogHistoryView
                currentVersion={CURRENT_APP_VERSION}
                releases={releaseHistory}
                source={releaseSource}
                loading={loadingHistory}
                onRefresh={() => void handleRefreshReleaseHistory()}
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
          ) : activeTab === 'schedule' ? (
            <ScheduleView
              selectedDate={selectedDate}
              onSelectDate={setSelectedDate}
              appointments={appointments}
              settings={settings}
              onEditAppointment={(apt) => {
                setEditingAppointment(apt);
                setPrefillClient(null);
                setGapStartMinutes(null);
                setIsBookingOpen(true);
              }}
              onDeleteAppointment={handleDeleteAppointment}
              onCompleteAppointment={handleCompleteAppointment}
              onOpenGapBooking={(date, startMins) => {
                setSelectedDate(date);
                setEditingAppointment(null);
                setPrefillClient(null);
                setGapStartMinutes(startMins);
                setIsBookingOpen(true);
              }}
              onOpenNewBooking={() => {
                setEditingAppointment(null);
                setPrefillClient(null);
                setGapStartMinutes(null);
                setIsBookingOpen(true);
              }}
            />
          ) : activeTab === 'districts' ? (
            <DistrictsView
              clients={clients}
              onSaveClient={handleSaveClient}
              onDeleteClient={handleDeleteClient}
              onBookClient={(client) => {
                setEditingAppointment(null);
                setPrefillClient(client);
                setGapStartMinutes(null);
                setIsBookingOpen(true);
              }}
            />
          ) : activeTab === 'import' ? (
            <AiImporterView services={services} onImportItems={handleImportAiItems} />
          ) : (
            <AnalyticsView appointments={appointments} settings={settings} />
          )}
        </main>
      </div>

      {!isSettingsOpen && (
        <MobileBottomNav
          activeTab={activeTab}
          onSelectTab={(tab) => {
            setIsSettingsOpen(false);
            setActiveTab(tab);
          }}
          onOpenNewBooking={() => {
            setEditingAppointment(null);
            setPrefillClient(null);
            setGapStartMinutes(null);
            setIsBookingOpen(true);
          }}
          isSettingsOpen={isSettingsOpen}
        />
      )}

      <BookingSheetModal
        isOpen={isBookingOpen}
        initialDate={selectedDate}
        initialStartMinutes={gapStartMinutes}
        editingAppointment={editingAppointment}
        prefillClient={prefillClient}
        clients={clients}
        services={services}
        appointments={appointments}
        settings={settings}
        onClose={() => {
          setIsBookingOpen(false);
          setEditingAppointment(null);
          setPrefillClient(null);
          setGapStartMinutes(null);
        }}
        onConfirmSave={handleConfirmBookingSave}
      />

      <UpdateAvailableModal
        updateInfo={updateInfo}
        isOpen={isUpdateModalOpen}
        isUpdatingOta={isUpdatingOta}
        onClose={() => setIsUpdateModalOpen(false)}
        onUpdateNow={() => void handlePerformUpdate()}
      />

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

      <ConfirmDialog config={confirmDialog} onClose={() => setConfirmDialog(null)} />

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
      <EkoNailsWorkspace />
    </AppErrorBoundary>
  );
}
