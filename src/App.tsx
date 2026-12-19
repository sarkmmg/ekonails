import React, { useCallback, useEffect, useState } from 'react';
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
  notifyOtaReady,
} from './services/updater';
import {
  calculateHourlyParking,
  calculateTravelCost,
  minutesToTime,
  resolveLocationCoords,
  timeToMinutes,
} from './utils/scheduling';
import { DesktopSidebar, MobileBottomNav, TopBar } from './components/HeaderAndNav';
import { ScheduleView } from './components/ScheduleView';
import { DistrictsView } from './components/DistrictsView';
import { BookingResolutionPayload, BookingSheetModal } from './components/BookingSheetModal';
import { AiImporterView } from './components/AiImporterView';
import { AnalyticsView } from './components/AnalyticsView';
import { SettingsHubView } from './components/SettingsHubView';
import { TransportSettingsView } from './components/TransportSettingsView';
import { ServicesSettingsView } from './components/ServicesSettingsView';
import { AppErrorBoundary, ConfirmDialog, ToastBanner, UpdateBanner } from './components/CommonUI';

const LS_KEYS = {
  theme: 'ekonails_theme',
  settings: 'ekonails_settings_v1',
  services: 'ekonails_services_v1',
  clients: 'ekonails_clients_v1',
  appointments: 'ekonails_appointments_v1',
} as const;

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
  const [theme, setTheme] = useState<ThemeMode>(() => {
    const stored = localStorage.getItem(LS_KEYS.theme);
    return stored === 'dark' ? 'dark' : 'light';
  });

  const [activeTab, setActiveTab] = useState<TabId>('schedule');
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [settingsSubPage, setSettingsSubPage] = useState<SettingsSubPage>('hub');
  const [selectedDate, setSelectedDate] = useState<string>(() => getLocalIsoDate(0));

  const [settings, setSettings] = useState<UserSettings>(() =>
    readStorage(LS_KEYS.settings, () => createDefaultSettings())
  );
  const [services, setServices] = useState<ServiceItem[]>(() =>
    readStorage(LS_KEYS.services, () => createDefaultServices())
  );
  const [clients, setClients] = useState<Client[]>(() =>
    readStorage(LS_KEYS.clients, () => createDefaultClients())
  );
  const [appointments, setAppointments] = useState<Appointment[]>(() =>
    readStorage(LS_KEYS.appointments, () => createDefaultAppointments())
  );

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

  // Dialogs, Toast, & Update checker
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogConfig | null>(null);
  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'error' | 'info' } | null>(
    null
  );
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);

  const showToast = useCallback((message: string, tone: 'success' | 'error' | 'info' = 'success') => {
    setToast({ message, tone });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Apply theme to <html>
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

  // Online/Offline listener + OTA ready + Maps status check
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    void notifyOtaReady();
    void checkMapsApiStatus().then(setMapsConfigured);

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Subscribe to Firebase Auth & Per-user Firestore Collections
  useEffect(() => {
    let unsubData: (() => void) | null = null;
    const unsubAuth = subscribeAuth((user) => {
      setFirebaseUser(user);
      if (unsubData) {
        unsubData();
        unsubData = null;
      }

      if (user) {
        void loadUserSettingsCloud(user.uid)
          .then((cloudSettings) => {
            if (cloudSettings) {
              setSettings(cloudSettings);
            } else {
              void saveUserSettingsCloud(user.uid, { ...settings, ownerId: user.uid });
            }
          })
          .catch(() => {
            // Keep local offline cache if offline
          });

        unsubData = subscribeUserCollections(user.uid, {
          onServices: (cloudServices) => {
            if (cloudServices.length > 0) setServices(cloudServices);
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
    };
  }, []);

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
    const nextSettings: UserSettings = {
      ...settings,
      ownerId: firebaseUser?.uid || settings.ownerId,
      googleCalendarSync: nextVal,
    };
    setSettings(nextSettings);
    if (firebaseUser) {
      void saveUserSettingsCloud(firebaseUser.uid, nextSettings).catch(console.error);
    }
  };

  const handleToggleAutoReminders = (nextVal: boolean) => {
    const nextSettings: UserSettings = {
      ...settings,
      ownerId: firebaseUser?.uid || settings.ownerId,
      autoReminders: nextVal,
    };
    setSettings(nextSettings);
    if (firebaseUser) {
      void saveUserSettingsCloud(firebaseUser.uid, nextSettings).catch(console.error);
    }
  };

  const handleSaveTransportSettings = (next: UserSettings) => {
    const normalized: UserSettings = {
      ...next,
      ownerId: firebaseUser?.uid || next.ownerId,
    };
    setSettings(normalized);
    if (firebaseUser) {
      void saveUserSettingsCloud(firebaseUser.uid, normalized).catch(console.error);
    }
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
      void saveServiceCloud(firebaseUser.uid, normalized, false).catch(console.error);
    }
  };

  const handleDeleteService = (serviceId: string) => {
    if (services.length <= 1) {
      showToast(ka.services.minOneService, 'error');
      return;
    }
    setServices((prev) => prev.filter((s) => s.id !== serviceId));
    if (firebaseUser) {
      void deleteServiceCloud(firebaseUser.uid, serviceId).catch(console.error);
    }
    showToast(ka.services.savedToast);
  };

  const handleSaveClient = (client: Client, isNew: boolean) => {
    const normalized = { ...client, ownerId: firebaseUser?.uid || settings.ownerId };
    setClients((prev) =>
      isNew ? [normalized, ...prev] : prev.map((c) => (c.id === normalized.id ? normalized : c))
    );
    if (firebaseUser) {
      void saveClientCloud(firebaseUser.uid, normalized, isNew).catch(console.error);
    }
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
    async (payload: BookingResolutionPayload, syncCalendar: boolean) => {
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

      if (payload.newClient) {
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
        showToast(payload.isEdit ? 'ვიზიტი განახლდა' : 'ვიზიტი დამატებულია');
      }
    },
    [firebaseUser, settings.autoReminders, settings.ownerId, showToast]
  );

  const handleConfirmBookingSave = (payload: BookingResolutionPayload) => {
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
        onConfirm: () => persistBooking(payload, true),
      });
    } else {
      void persistBooking(payload, false);
    }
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

  const handleImportAiItems = (items: ParsedNoteItem[]) => {
    const uid = firebaseUser?.uid || settings.ownerId;
    const newClients: Client[] = [];
    const newApts: Appointment[] = [];

    items.forEach((item, idx) => {
      const coords = resolveLocationCoords(item.city, item.district, item.street);
      const clientId = `cli-ai-${Date.now()}-${idx}`;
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
      newClients.push(cli);
      if (firebaseUser) void saveClientCloud(firebaseUser.uid, cli, true).catch(console.error);

      if (item.destination === 'schedule' && item.date) {
        const matchedServices = services.filter((s) =>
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
          services[0]?.price ||
          65;
        const paidParking = settings.transportMode === 'car';
        const apt: Appointment = {
          id: `apt-ai-${Date.now()}-${idx}`,
          ownerId: uid,
          clientId,
          clientName: item.clientName,
          clientPhone: item.phone,
          city: cli.city,
          district: cli.district,
          street: cli.street,
          apartment: cli.apartment,
          accessNotes: cli.accessNotes,
          lat: coords.lat,
          lng: coords.lng,
          date: item.date,
          startMinutes: item.time ? timeToMinutes(item.time) : 720,
          serviceIds: matchedServices.length ? matchedServices.map((s) => s.id) : [services[0]?.id || 'srv-1'],
          serviceNames: item.services.length ? item.services : [services[0]?.name || 'გელ-ლაქი + მოხსნა'],
          baseDurationMinutes: dur,
          bufferMinutes: buf,
          useBuffer: false,
          totalDurationMinutes: dur,
          paidParking,
          parkingCost: calculateHourlyParking(dur, settings.parkingRatePerHour, settings.transportMode, paidParking),
          price,
          travelKm: 5.0,
          travelMinutes: 16,
          travelCost: calculateTravelCost(5.0, settings.transportMode, settings),
          travelSource: 'offline',
          transportMode: settings.transportMode,
          calendarEventId: '',
          notes: item.nailNotes,
          status: 'scheduled',
        };
        newApts.push(apt);
        if (firebaseUser) void saveAppointmentCloud(firebaseUser.uid, apt, true).catch(console.error);
      }
    });

    setClients((prev) => [...newClients, ...prev]);
    if (newApts.length > 0) {
      setAppointments((prev) => [...prev, ...newApts]);
    }
    showToast(ka.importer.savedToast(items.length));
  };

  const handleCheckUpdate = async () => {
    setCheckingUpdate(true);
    try {
      const result = await checkForAppUpdate();
      setUpdateInfo(result);
      if (!result.hasUpdate) {
        showToast(ka.settings.upToDateToast(CURRENT_APP_VERSION), 'info');
      }
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleResetSampleData = () => {
    setConfirmDialog({
      title: ka.settings.resetConfirmTitle,
      message: ka.settings.resetConfirmMsg,
      confirmLabel: ka.common.confirm,
      onConfirm: () => {
        setSettings(createDefaultSettings(firebaseUser?.uid || 'local-user'));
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
        : ka.settings.title;

  return (
    <div className="min-h-screen bg-surface text-on-surface flex flex-col">
      <UpdateBanner
        updateInfo={updateInfo}
        onDismiss={() => setUpdateInfo(null)}
        onApplyOta={
          updateInfo?.otaBundleUrl
            ? () => void applyOtaBundle(updateInfo.otaBundleUrl!, updateInfo.latestVersion)
            : undefined
        }
      />

      <TopBar
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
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
                onNavigateSubPage={setSettingsSubPage}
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
