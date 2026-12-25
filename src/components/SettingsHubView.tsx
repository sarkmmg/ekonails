import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Car,
  ChevronDown,
  ChevronRight,
  Flower2,
  RefreshCw,
  Check,
  Download,
  LogOut,
  MapPin,
  History,
  Repeat,
  Clock,
  HardDrive,
  CloudUpload,
  CloudDownload,
  FileDown,
  FileUp,
  Navigation,
  Bell,
  Mic,
  Camera,
  ExternalLink,
  Sparkles,
  Pencil,
  X,
  Image as ImageIcon,
  ShieldCheck,
  Plus,
  Trash2,
  Lock,
  Home,
  LocateFixed,
  Loader2,
  Mail,
  Send,
  Volume2,
  Square,
} from 'lucide-react';
import {
  AI_TTS_MAX_SPEED,
  AI_TTS_MIN_SPEED,
  AI_TTS_SETTINGS_EVENT,
  AI_TTS_SPEED_STEP,
  AI_TTS_TEST_PHRASE,
  AiTtsVoiceId,
  AzureTtsPlayer,
  createAzureTtsPlayer,
  formatAiTtsSpeedLabel,
  formatAiTtsVoiceShortName,
  loadAiTtsEnabled,
  loadAiTtsSpeed,
  loadAiTtsVoice,
  saveAiTtsEnabled,
  saveAiTtsSpeed,
  saveAiTtsVoice,
} from '../services/azureTts';
import {
  FULL_SUPER_ADMIN_PERMISSIONS,
  SUPER_ADMIN_EMAIL,
  sanitizeAdminEmailsList,
} from '../utils/cmsUtils';
import {
  GEMINI_FALLBACK_MODELS,
  GEMINI_MODEL_AUTO,
  GEMINI_MODEL_PRESETS,
  resolveGeminiModelChain,
  sanitizeGeminiModelSelection,
} from '../utils/geminiFallback';
import {
  AdminPermissions,
  BackupFrequency,
  EmailDeliveryEventType,
  EmailDeliveryStatus,
  GpsPermissionsState,
  GpsPermissionStatus,
  HomeBaseConfig,
  ServiceItem,
  SettingsSubPage,
  TelegramConfig,
  TelegramDeliveryStatus,
  UserSettings,
} from '../types';
import { ka } from '../locales/ka';
import { getActiveCar } from '../utils/scheduling';
import { formatBackupDateKa } from '../utils/backupUtils';
import { CustomSelect } from './CustomSelect';
import { getPlatformUpdatePolicy, isNativePlatformSafe } from '../utils/platform';
import {
  extractHomeBaseFromSettings,
  formatHomeBaseLabel,
  hasConfiguredHomeBase,
} from '../utils/settingsSync';
import { getCurrentGpsPositionOnce } from '../services/gpsService';
import { reverseGeocodeCoords } from '../services/routing';
import { SmartAddressPicker } from './SmartAddressPicker';
import { TelegramSettingsPanel } from './TelegramSettingsPanel';
import { TouchTimePicker } from './TouchDateTimePickers';
import { getCurrentAppVersion, LATEST_RELEASE_URL } from '../services/updater';
import {
  parseNotificationEmailsInput,
  sanitizeNotificationEmailsList,
  sendTestCustomerEmail,
} from '../services/emailNotifications';
import { NumericInput } from './CommonUI';
import { ServicesSettingsView } from './ServicesSettingsView';

interface SettingsHubViewProps {
  settings: UserSettings;
  services: ServiceItem[];
  ownerId: string;
  servicesCount: number;
  userEmail: string | null;
  isSigningIn: boolean;
  mapsConfigured: boolean;
  isNativeApp?: boolean;
  checkingUpdate: boolean;
  backupBusy: 'idle' | 'saving' | 'restoring';
  gpsPermissions: GpsPermissionsState;
  onNavigateSubPage: (page: SettingsSubPage) => void;
  onAddServiceAtTop: (service: ServiceItem) => void;
  onUpdateService: (service: ServiceItem) => void;
  onDeleteService: (serviceId: string) => void;
  onSignInGoogle: () => void;
  onSignOutGoogle: () => void;
  onToggleCalendarSync: (nextVal: boolean) => void;
  onToggleAutoReminders: (nextVal: boolean) => void;
  onToggleGpsTracking: (nextVal: boolean) => void;
  onRequestGpsPermissions: () => void;
  onRequestMicrophonePermission: () => void;
  onRequestCameraPermission?: () => void;
  onUpdateRecurringInterval: (minDays: number, maxDays: number) => void;
  onUpdateWorkingHours: (workStartTime: string, workEndTime: string) => void;
  onUpdateWaAvatarConfig: (waAvatarApiUrl: string, waAvatarApiKey: string) => void;
  emailNotificationsEnabled?: boolean;
  adminNotificationEmails?: string[];
  onUpdateEmailNotifications?: (
    enabled: boolean,
    adminNotificationEmails?: string[]
  ) => Promise<void> | void;
  lastEmailStatus?: EmailDeliveryStatus | null;
  onEmailStatusChange?: (status: EmailDeliveryStatus) => void;
  telegramConfig?: TelegramConfig;
  lastTelegramStatus?: TelegramDeliveryStatus | null;
  onSaveTelegramConfig?: (config: TelegramConfig) => Promise<void>;
  onTelegramStatusChange?: (status: TelegramDeliveryStatus) => void;
  onChangeBackupFrequency: (frequency: BackupFrequency) => void;
  onBackupNowDrive: () => void;
  onRestoreDrive: () => void;
  onDownloadLocalBackup: () => void;
  onUploadLocalBackupFile: (file: File) => void;
  onCheckUpdate: () => void;
  externalFocusSection?: { section: 'services' | 'backup' | 'homeBase'; nonce: number } | null;
  adminEmails?: string[];
  onSaveAdminEmails?: (emails: string[]) => Promise<void>;
  geminiModel?: string;
  onSaveGeminiModel?: (model: string) => Promise<void>;
  onSaveHomeBase?: (home: HomeBaseConfig) => Promise<void> | void;
  permissions?: AdminPermissions;
}

type CollapsiblePanelKey =
  | 'homeBase'
  | 'recurring'
  | 'workingHours'
  | 'gps'
  | 'backup'
  | 'notifications'
  | 'integrations';

const BACKUP_FREQ_OPTIONS: BackupFrequency[] = ['1w', '2w', '1m', '2m', '6m', '1y'];

const EMAIL_EVENT_LABELS: Record<EmailDeliveryEventType, string> = {
  booking_created: 'ახალი შეკვეთა',
  confirmed: 'დადასტურება',
  rescheduled: 'გადატანა / განახლება',
  cancelled: 'გაუქმება',
  admin_copy: 'ადმინის ასლი',
  test: 'სატესტო წერილი',
};

function formatPermLabel(status: GpsPermissionStatus): string {
  switch (status) {
    case 'granted':
      return ka.gps.permGranted;
    case 'denied':
      return ka.gps.permDenied;
    case 'unsupported':
      return ka.gps.permUnsupported;
    default:
      return ka.gps.permPrompt;
  }
}

function getPermBadgeClass(status: GpsPermissionStatus): string {
  if (status === 'granted') return 'bg-fits-container text-on-fits-container';
  if (status === 'denied') return 'bg-conflict-container text-on-conflict-container';
  return 'bg-surface-variant text-on-surface-variant';
}

export const SettingsHubView: React.FC<SettingsHubViewProps> = ({
  settings,
  services,
  ownerId,
  servicesCount,
  userEmail,
  isSigningIn,
  mapsConfigured,
  isNativeApp = isNativePlatformSafe(),
  checkingUpdate,
  backupBusy,
  gpsPermissions,
  onNavigateSubPage,
  onAddServiceAtTop,
  onUpdateService,
  onDeleteService,
  onSignInGoogle,
  onSignOutGoogle,
  onToggleCalendarSync,
  onToggleAutoReminders,
  onToggleGpsTracking,
  onRequestGpsPermissions,
  onRequestMicrophonePermission,
  onRequestCameraPermission,
  onUpdateRecurringInterval,
  onUpdateWorkingHours,
  onUpdateWaAvatarConfig,
  emailNotificationsEnabled,
  adminNotificationEmails,
  onUpdateEmailNotifications,
  lastEmailStatus = null,
  onEmailStatusChange,
  telegramConfig,
  lastTelegramStatus = null,
  onSaveTelegramConfig,
  onTelegramStatusChange,
  onChangeBackupFrequency,
  onBackupNowDrive,
  onRestoreDrive,
  onDownloadLocalBackup,
  onUploadLocalBackupFile,
  onCheckUpdate,
  externalFocusSection,
  adminEmails = [],
  onSaveAdminEmails,
  geminiModel = GEMINI_MODEL_AUTO,
  onSaveGeminiModel,
  onSaveHomeBase,
  permissions = FULL_SUPER_ADMIN_PERMISSIONS,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const backupSectionRef = useRef<HTMLElement>(null);
  const homeBaseSectionRef = useRef<HTMLElement>(null);
  const updatePolicy = getPlatformUpdatePolicy(isNativeApp);
  const effectiveVersion = getCurrentAppVersion();

  // Collapsed by default on mobile (< 768px); Desktop (md+) always displays panels expanded via md:block.
  const [expandedPanels, setExpandedPanels] = useState<Record<CollapsiblePanelKey, boolean>>({
    homeBase: false,
    recurring: false,
    workingHours: false,
    gps: false,
    backup: false,
    notifications: false,
    integrations: false,
  });

  // Desktop right-column Services panel is strictly on-demand (closed by default)
  const [desktopServicesOpen, setDesktopServicesOpen] = useState(false);

  // Compact collapsible AI Voice Assistant card (collapsed by default on all viewports)
  const [aiVoiceCardOpen, setAiVoiceCardOpen] = useState(false);
  const [aiTtsEnabled, setAiTtsEnabled] = useState<boolean>(() => loadAiTtsEnabled());
  const [aiTtsVoice, setAiTtsVoice] = useState<AiTtsVoiceId>(() => loadAiTtsVoice());
  const [aiTtsSpeed, setAiTtsSpeed] = useState<number>(() => loadAiTtsSpeed());
  const [aiTtsTesting, setAiTtsTesting] = useState(false);
  const [aiTtsTestSpeaking, setAiTtsTestSpeaking] = useState(false);
  const [aiTtsTestError, setAiTtsTestError] = useState<string | null>(null);
  const aiTestPlayerRef = useRef<AzureTtsPlayer | null>(null);

  useEffect(() => {
    const player = createAzureTtsPlayer((speaking) => {
      setAiTtsTestSpeaking(speaking);
    });
    aiTestPlayerRef.current = player;
    return () => {
      player.stop();
      aiTestPlayerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const syncLocalTts = () => {
      setAiTtsEnabled(loadAiTtsEnabled());
      setAiTtsVoice(loadAiTtsVoice());
      setAiTtsSpeed(loadAiTtsSpeed());
    };
    window.addEventListener(AI_TTS_SETTINGS_EVENT, syncLocalTts);
    window.addEventListener('storage', syncLocalTts);
    return () => {
      window.removeEventListener(AI_TTS_SETTINGS_EVENT, syncLocalTts);
      window.removeEventListener('storage', syncLocalTts);
    };
  }, []);

  const handleToggleAiTtsEnabled = () => {
    const next = !aiTtsEnabled;
    setAiTtsEnabled(next);
    saveAiTtsEnabled(next);
    setAiTtsTestError(null);
    if (!next) {
      aiTestPlayerRef.current?.stop();
    }
  };

  const handleSelectAiTtsVoice = (voice: AiTtsVoiceId) => {
    setAiTtsVoice(voice);
    saveAiTtsVoice(voice);
    setAiTtsTestError(null);
  };

  const handleChangeAiTtsSpeed = (speed: number) => {
    setAiTtsSpeed(speed);
    saveAiTtsSpeed(speed);
    setAiTtsTestError(null);
  };

  const handleTestAiTts = async () => {
    setAiTtsTestError(null);
    const player = aiTestPlayerRef.current;
    if (!player) return;
    if (aiTtsTestSpeaking || aiTtsTesting) {
      player.stop();
      setAiTtsTesting(false);
      return;
    }
    player.unlock();
    setAiTtsTesting(true);
    try {
      const ok = await player.speak({
        text: AI_TTS_TEST_PHRASE,
        voice: aiTtsVoice,
        speed: aiTtsSpeed,
        apiBaseUrl: settings.waAvatarApiUrl,
        apiKey: settings.waAvatarApiKey,
      });
      if (!ok) {
        setAiTtsTestError('ხმოვანი სერვისი დროებით მიუწვდომელია.');
      }
    } finally {
      setAiTtsTesting(false);
    }
  };

  const aiVoiceSummarySubtitle = aiTtsEnabled
    ? `${formatAiTtsVoiceShortName(aiTtsVoice)} · ${formatAiTtsSpeedLabel(aiTtsSpeed)}`
    : `გამორთულია · ${formatAiTtsVoiceShortName(aiTtsVoice)} · ${formatAiTtsSpeedLabel(aiTtsSpeed)}`;

  useEffect(() => {
    if (!permissions.canManageServices) {
      setDesktopServicesOpen(false);
    }
  }, [permissions.canManageServices]);

  useEffect(() => {
    if (!externalFocusSection) return;
    if (externalFocusSection.section === 'services' && permissions.canManageServices) {
      setDesktopServicesOpen(true);
    } else if (externalFocusSection.section === 'backup' && permissions.canManageBackup) {
      setDesktopServicesOpen(false);
      setExpandedPanels((prev) => ({ ...prev, backup: true }));
      window.setTimeout(() => {
        backupSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    } else if (externalFocusSection.section === 'homeBase' && permissions.canManageTransport) {
      setDesktopServicesOpen(false);
      setExpandedPanels((prev) => ({ ...prev, homeBase: true }));
      window.setTimeout(() => {
        homeBaseSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    }
  }, [
    externalFocusSection,
    permissions.canManageServices,
    permissions.canManageBackup,
    permissions.canManageTransport,
  ]);

  // Read-only by default protection for Recurring Interval & Working Hours
  const [editingRecurring, setEditingRecurring] = useState(false);
  const [draftMinDays, setDraftMinDays] = useState(settings.recurringMinDays);
  const [draftMaxDays, setDraftMaxDays] = useState(settings.recurringMaxDays);

  const [editingWorkingHours, setEditingWorkingHours] = useState(false);
  const [draftWorkStart, setDraftWorkStart] = useState(settings.workStartTime);
  const [draftWorkEnd, setDraftWorkEnd] = useState(settings.workEndTime);

  const [editingWaAvatar, setEditingWaAvatar] = useState(false);
  const [draftWaAvatarUrl, setDraftWaAvatarUrl] = useState(settings.waAvatarApiUrl || '');
  const [draftWaAvatarKey, setDraftWaAvatarKey] = useState(settings.waAvatarApiKey || '');

  const currentEmailNotifyEnabled =
    emailNotificationsEnabled !== undefined
      ? emailNotificationsEnabled !== false
      : settings.emailNotificationsEnabled !== false;
  const currentAdminNotifyEmails = useMemo(
    () =>
      sanitizeNotificationEmailsList(
        adminNotificationEmails !== undefined
          ? adminNotificationEmails
          : settings.adminNotificationEmails
      ),
    [adminNotificationEmails, settings.adminNotificationEmails]
  );
  const [editingEmailNotify, setEditingEmailNotify] = useState(false);
  const [savingEmailNotify, setSavingEmailNotify] = useState(false);
  const [draftEmailNotifyEnabled, setDraftEmailNotifyEnabled] = useState<boolean>(
    currentEmailNotifyEnabled
  );
  const [draftAdminNotifyEmails, setDraftAdminNotifyEmails] = useState<string[]>(
    currentAdminNotifyEmails
  );
  const [newAdminNotifyEmailInput, setNewAdminNotifyEmailInput] = useState('');

  useEffect(() => {
    if (!editingEmailNotify) {
      setDraftEmailNotifyEnabled(currentEmailNotifyEnabled);
      setDraftAdminNotifyEmails(currentAdminNotifyEmails);
    }
  }, [currentEmailNotifyEnabled, currentAdminNotifyEmails, editingEmailNotify]);
  const [testEmailTarget, setTestEmailTarget] = useState<string>(
    userEmail || SUPER_ADMIN_EMAIL
  );
  const [sendingTestEmail, setSendingTestEmail] = useState(false);
  const [testEmailFeedback, setTestEmailFeedback] = useState<{
    type: 'ok' | 'error';
    text: string;
  } | null>(null);

  const [editingAdmins, setEditingAdmins] = useState(false);
  const [draftAdminEmails, setDraftAdminEmails] = useState<string[]>(adminEmails);
  const [newAdminEmailInput, setNewAdminEmailInput] = useState('');
  const [savingAdmins, setSavingAdmins] = useState(false);

  const normalizedGeminiModel = sanitizeGeminiModelSelection(geminiModel);
  const isPresetGeminiModel = (GEMINI_MODEL_PRESETS as readonly string[]).includes(
    normalizedGeminiModel
  );
  const [editingGeminiModel, setEditingGeminiModel] = useState(false);
  const [draftGeminiPreset, setDraftGeminiPreset] = useState<string>(
    isPresetGeminiModel ? normalizedGeminiModel : '__custom__'
  );
  const [draftGeminiCustom, setDraftGeminiCustom] = useState<string>(
    isPresetGeminiModel ? '' : normalizedGeminiModel
  );
  const [savingGeminiModel, setSavingGeminiModel] = useState(false);
  const [geminiModelError, setGeminiModelError] = useState<string | null>(null);

  useEffect(() => {
    if (!editingAdmins) {
      setDraftAdminEmails(adminEmails);
    }
  }, [adminEmails, editingAdmins]);

  // Read-only by default protection for Home / Starting Address (ათვლის წერტილი)
  const currentHomeBase = useMemo(() => extractHomeBaseFromSettings(settings), [settings]);
  const [editingHomeBase, setEditingHomeBase] = useState(false);
  const [draftHomeCity, setDraftHomeCity] = useState(currentHomeBase.city);
  const [draftHomeDistrict, setDraftHomeDistrict] = useState(currentHomeBase.district);
  const [draftHomeAddress, setDraftHomeAddress] = useState(currentHomeBase.address);
  const [draftHomeLat, setDraftHomeLat] = useState<number | null>(currentHomeBase.lat);
  const [draftHomeLng, setDraftHomeLng] = useState<number | null>(currentHomeBase.lng);
  const [draftHomeLatText, setDraftHomeLatText] = useState<string>(
    typeof currentHomeBase.lat === 'number' ? String(currentHomeBase.lat) : ''
  );
  const [draftHomeLngText, setDraftHomeLngText] = useState<string>(
    typeof currentHomeBase.lng === 'number' ? String(currentHomeBase.lng) : ''
  );
  const [draftIncludeReturnTrip, setDraftIncludeReturnTrip] = useState<boolean>(
    currentHomeBase.includeReturnTrip
  );
  const [gpsDetectBusy, setGpsDetectBusy] = useState(false);
  const [gpsDetectMessage, setGpsDetectMessage] = useState<string | null>(null);
  const [gpsDetectError, setGpsDetectError] = useState<string | null>(null);
  const [savingHomeBase, setSavingHomeBase] = useState(false);

  useEffect(() => {
    if (!editingHomeBase) {
      setDraftHomeCity(currentHomeBase.city);
      setDraftHomeDistrict(currentHomeBase.district);
      setDraftHomeAddress(currentHomeBase.address);
      setDraftHomeLat(currentHomeBase.lat);
      setDraftHomeLng(currentHomeBase.lng);
      setDraftHomeLatText(
        typeof currentHomeBase.lat === 'number' ? String(currentHomeBase.lat) : ''
      );
      setDraftHomeLngText(
        typeof currentHomeBase.lng === 'number' ? String(currentHomeBase.lng) : ''
      );
      setDraftIncludeReturnTrip(currentHomeBase.includeReturnTrip);
      setGpsDetectMessage(null);
      setGpsDetectError(null);
    }
  }, [currentHomeBase, editingHomeBase]);

  const handleStartEditHomeBase = () => {
    setDraftHomeCity(currentHomeBase.city);
    setDraftHomeDistrict(currentHomeBase.district);
    setDraftHomeAddress(currentHomeBase.address);
    setDraftHomeLat(currentHomeBase.lat);
    setDraftHomeLng(currentHomeBase.lng);
    setDraftHomeLatText(
      typeof currentHomeBase.lat === 'number' ? String(currentHomeBase.lat) : ''
    );
    setDraftHomeLngText(
      typeof currentHomeBase.lng === 'number' ? String(currentHomeBase.lng) : ''
    );
    setDraftIncludeReturnTrip(currentHomeBase.includeReturnTrip);
    setGpsDetectMessage(null);
    setGpsDetectError(null);
    setEditingHomeBase(true);
  };

  const handleCancelHomeBase = () => {
    setDraftHomeCity(currentHomeBase.city);
    setDraftHomeDistrict(currentHomeBase.district);
    setDraftHomeAddress(currentHomeBase.address);
    setDraftHomeLat(currentHomeBase.lat);
    setDraftHomeLng(currentHomeBase.lng);
    setDraftIncludeReturnTrip(currentHomeBase.includeReturnTrip);
    setGpsDetectMessage(null);
    setGpsDetectError(null);
    setEditingHomeBase(false);
  };

  const handleDetectHomeGps = async () => {
    setGpsDetectBusy(true);
    setGpsDetectMessage(null);
    setGpsDetectError(null);
    try {
      const coords = await getCurrentGpsPositionOnce();
      const roundedLat = Number(coords.lat.toFixed(6));
      const roundedLng = Number(coords.lng.toFixed(6));
      setDraftHomeLat(roundedLat);
      setDraftHomeLng(roundedLng);
      setDraftHomeLatText(String(roundedLat));
      setDraftHomeLngText(String(roundedLng));

      const geocoded = await reverseGeocodeCoords(roundedLat, roundedLng);
      if (geocoded.city) setDraftHomeCity(geocoded.city);
      if (geocoded.district) setDraftHomeDistrict(geocoded.district);
      if (geocoded.address) {
        setDraftHomeAddress(geocoded.address);
      }
      setGpsDetectMessage(
        geocoded.source === 'google'
          ? 'მდებარეობა და ზუსტი მისამართი GPS-ით დადგენილია'
          : 'GPS კოორდინატები და უახლოესი უბანი შევსებულია — სურვილისამებრ დააზუსტე ქუჩა'
      );
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'GPS მდებარეობის მიღება ვერ მოხერხდა. შეამოწმეთ მდებარეობის უფლება.';
      setGpsDetectError(msg);
    } finally {
      setGpsDetectBusy(false);
    }
  };

  const handleSaveHomeBaseClick = async () => {
    if (!onSaveHomeBase) {
      setEditingHomeBase(false);
      return;
    }

    const latClean = draftHomeLatText.trim().replace(',', '.');
    const lngClean = draftHomeLngText.trim().replace(',', '.');
    let parsedLat: number | null = draftHomeLat;
    let parsedLng: number | null = draftHomeLng;

    if (latClean || lngClean) {
      const nLat = Number(latClean);
      const nLng = Number(lngClean);
      if (
        !latClean ||
        !lngClean ||
        !Number.isFinite(nLat) ||
        !Number.isFinite(nLng) ||
        nLat < -90 ||
        nLat > 90 ||
        nLng < -180 ||
        nLng > 180
      ) {
        setGpsDetectError(
          'შეიყვანეთ სწორი GPS კოორდინატები (მაგ.: 41.7151, 44.7830) ან დატოვეთ ცარიელი.'
        );
        return;
      }
      parsedLat = Number(nLat.toFixed(6));
      parsedLng = Number(nLng.toFixed(6));
    } else {
      parsedLat = null;
      parsedLng = null;
    }

    setSavingHomeBase(true);
    setGpsDetectError(null);
    try {
      await onSaveHomeBase({
        city: draftHomeCity.trim(),
        district: draftHomeDistrict.trim(),
        address: draftHomeAddress.trim(),
        lat: parsedLat,
        lng: parsedLng,
        includeReturnTrip: draftIncludeReturnTrip,
      });
      setEditingHomeBase(false);
    } catch {
      setGpsDetectError('შენახვა ვერ მოხერხდა. სცადეთ კიდევ ერთხელ.');
    } finally {
      setSavingHomeBase(false);
    }
  };

  const handleClearHomeBaseClick = async () => {
    if (!onSaveHomeBase) return;
    setSavingHomeBase(true);
    setGpsDetectError(null);
    try {
      await onSaveHomeBase({
        city: '',
        district: '',
        address: '',
        lat: null,
        lng: null,
        includeReturnTrip: draftIncludeReturnTrip,
      });
      setDraftHomeCity('');
      setDraftHomeDistrict('');
      setDraftHomeAddress('');
      setDraftHomeLat(null);
      setDraftHomeLng(null);
      setDraftHomeLatText('');
      setDraftHomeLngText('');
      setEditingHomeBase(false);
    } catch {
      setGpsDetectError('გასუფთავება ვერ მოხერხდა.');
    } finally {
      setSavingHomeBase(false);
    }
  };

  useEffect(() => {
    if (!editingGeminiModel) {
      const clean = sanitizeGeminiModelSelection(geminiModel);
      const isPreset = (GEMINI_MODEL_PRESETS as readonly string[]).includes(clean);
      setDraftGeminiPreset(isPreset ? clean : '__custom__');
      setDraftGeminiCustom(isPreset ? '' : clean);
      setGeminiModelError(null);
    }
  }, [geminiModel, editingGeminiModel]);

  const togglePanel = (key: CollapsiblePanelKey) => {
    setExpandedPanels((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleOpenServices = () => {
    if (typeof window !== 'undefined' && window.matchMedia('(min-width: 768px)').matches) {
      setDesktopServicesOpen((v) => !v);
    } else {
      onNavigateSubPage('services');
    }
  };

  const handleStartEditRecurring = () => {
    setDraftMinDays(settings.recurringMinDays);
    setDraftMaxDays(settings.recurringMaxDays);
    setEditingRecurring(true);
  };

  const handleSaveRecurring = () => {
    const nextMin = Math.max(1, Math.min(365, Math.round(draftMinDays || 20)));
    const nextMax = Math.max(nextMin, Math.min(365, Math.round(draftMaxDays || 25)));
    onUpdateRecurringInterval(nextMin, nextMax);
    setEditingRecurring(false);
  };

  const handleCancelRecurring = () => {
    setDraftMinDays(settings.recurringMinDays);
    setDraftMaxDays(settings.recurringMaxDays);
    setEditingRecurring(false);
  };

  const handleStartEditWorkingHours = () => {
    setDraftWorkStart(settings.workStartTime);
    setDraftWorkEnd(settings.workEndTime);
    setEditingWorkingHours(true);
  };

  const handleSaveWorkingHours = () => {
    const nextStart = draftWorkStart || settings.workStartTime || '09:00';
    const nextEnd = draftWorkEnd || settings.workEndTime || '21:00';
    onUpdateWorkingHours(nextStart, nextEnd);
    setEditingWorkingHours(false);
  };

  const handleCancelWorkingHours = () => {
    setDraftWorkStart(settings.workStartTime);
    setDraftWorkEnd(settings.workEndTime);
    setEditingWorkingHours(false);
  };

  const handleStartEditWaAvatar = () => {
    setDraftWaAvatarUrl(settings.waAvatarApiUrl || '');
    setDraftWaAvatarKey(settings.waAvatarApiKey || '');
    setEditingWaAvatar(true);
  };

  const handleSaveWaAvatar = () => {
    onUpdateWaAvatarConfig(
      draftWaAvatarUrl.trim().replace(/\/+$/, ''),
      draftWaAvatarKey.trim()
    );
    setEditingWaAvatar(false);
  };

  const handleCancelWaAvatar = () => {
    setDraftWaAvatarUrl(settings.waAvatarApiUrl || '');
    setDraftWaAvatarKey(settings.waAvatarApiKey || '');
    setEditingWaAvatar(false);
  };

  const handleStartEditEmailNotify = () => {
    setDraftEmailNotifyEnabled(currentEmailNotifyEnabled);
    setDraftAdminNotifyEmails(currentAdminNotifyEmails);
    setNewAdminNotifyEmailInput('');
    setTestEmailFeedback(null);
    setEditingEmailNotify(true);
  };

  const handleAddDraftAdminNotifyEmail = () => {
    const parsed = parseNotificationEmailsInput(newAdminNotifyEmailInput);
    if (parsed.length === 0) return;
    setDraftAdminNotifyEmails((prev) => sanitizeNotificationEmailsList([...prev, ...parsed]));
    setNewAdminNotifyEmailInput('');
  };

  const handleRemoveDraftAdminNotifyEmail = (emailToRemove: string) => {
    setDraftAdminNotifyEmails((prev) => prev.filter((e) => e !== emailToRemove));
  };

  const handleSaveEmailNotify = async () => {
    const extra = parseNotificationEmailsInput(newAdminNotifyEmailInput);
    const nextAdminEmails = sanitizeNotificationEmailsList([
      ...draftAdminNotifyEmails,
      ...extra,
    ]);
    setSavingEmailNotify(true);
    try {
      await onUpdateEmailNotifications?.(draftEmailNotifyEnabled, nextAdminEmails);
      setDraftAdminNotifyEmails(nextAdminEmails);
      setNewAdminNotifyEmailInput('');
      setEditingEmailNotify(false);
    } catch {
      // Error toast is surfaced by parent; keep edit mode open so admin does not lose draft
    } finally {
      setSavingEmailNotify(false);
    }
  };

  const handleCancelEmailNotify = () => {
    setDraftEmailNotifyEnabled(currentEmailNotifyEnabled);
    setDraftAdminNotifyEmails(currentAdminNotifyEmails);
    setNewAdminNotifyEmailInput('');
    setEditingEmailNotify(false);
  };

  const handleSendTestEmail = async () => {
    const target = (testEmailTarget || userEmail || SUPER_ADMIN_EMAIL).trim();
    setSendingTestEmail(true);
    setTestEmailFeedback(null);
    try {
      const res = await sendTestCustomerEmail({
        to: target,
        apiBaseUrl: settings.waAvatarApiUrl,
        apiKey: settings.waAvatarApiKey,
        onStatus: onEmailStatusChange,
      });
      if (res.ok) {
        setTestEmailFeedback({ type: 'ok', text: res.message });
      } else {
        setTestEmailFeedback({ type: 'error', text: res.error });
      }
    } finally {
      setSendingTestEmail(false);
    }
  };

  const handleAddDraftAdminEmail = () => {
    const clean = newAdminEmailInput.trim().toLowerCase();
    if (!clean || !clean.includes('@') || clean === SUPER_ADMIN_EMAIL) return;
    setDraftAdminEmails((prev) => sanitizeAdminEmailsList([...prev, clean]));
    setNewAdminEmailInput('');
  };

  const handleRemoveDraftAdminEmail = (emailToRemove: string) => {
    setDraftAdminEmails((prev) => prev.filter((e) => e !== emailToRemove));
  };

  const handleSaveAdmins = async () => {
    if (!onSaveAdminEmails) return;
    setSavingAdmins(true);
    try {
      const next = sanitizeAdminEmailsList([
        ...draftAdminEmails,
        ...(newAdminEmailInput.trim().includes('@') ? [newAdminEmailInput.trim()] : []),
      ]);
      await onSaveAdminEmails(next);
      setNewAdminEmailInput('');
      setEditingAdmins(false);
    } finally {
      setSavingAdmins(false);
    }
  };

  const handleStartEditGeminiModel = () => {
    const clean = sanitizeGeminiModelSelection(geminiModel);
    const isPreset = (GEMINI_MODEL_PRESETS as readonly string[]).includes(clean);
    setDraftGeminiPreset(isPreset ? clean : '__custom__');
    setDraftGeminiCustom(isPreset ? '' : clean);
    setGeminiModelError(null);
    setEditingGeminiModel(true);
  };

  const handleCancelGeminiModel = () => {
    const clean = sanitizeGeminiModelSelection(geminiModel);
    const isPreset = (GEMINI_MODEL_PRESETS as readonly string[]).includes(clean);
    setDraftGeminiPreset(isPreset ? clean : '__custom__');
    setDraftGeminiCustom(isPreset ? '' : clean);
    setGeminiModelError(null);
    setEditingGeminiModel(false);
  };

  const handleSaveGeminiModel = async () => {
    if (!onSaveGeminiModel) return;
    setGeminiModelError(null);
    let nextModel = draftGeminiPreset;
    if (draftGeminiPreset === '__custom__') {
      const rawCustom = draftGeminiCustom.trim();
      if (!rawCustom) {
        setGeminiModelError('შეიყვანეთ Gemini მოდელის ID (მაგ.: gemini-4-flash).');
        return;
      }
      const sanitizedCustom = sanitizeGeminiModelSelection(rawCustom);
      if (sanitizedCustom === GEMINI_MODEL_AUTO) {
        setGeminiModelError(
          'მოდელის ID არასწორია ან მოძველებულია. გამოიყენეთ მხოლოდ ლათინური ასოები, ციფრები, წერტილი და ტირე.'
        );
        return;
      }
      nextModel = sanitizedCustom;
    }

    setSavingGeminiModel(true);
    try {
      await onSaveGeminiModel(nextModel);
      setEditingGeminiModel(false);
    } catch {
      setGeminiModelError('შენახვა ვერ მოხერხდა. სცადეთ კიდევ ერთხელ.');
    } finally {
      setSavingGeminiModel(false);
    }
  };

  const geminiModelDisplayLabel =
    normalizedGeminiModel === GEMINI_MODEL_AUTO
      ? 'ავტომატური (gemini-3.5-flash-lite ➔ gemini-helium)'
      : normalizedGeminiModel;
  const activeGeminiChainLabel = resolveGeminiModelChain(normalizedGeminiModel).join(' ➔ ');

  const activeCar = getActiveCar(settings);
  const transportSummary =
    settings.transportMode === 'car'
      ? `${activeCar.name} · ${activeCar.consumptionPer100Km} ${ka.units.per100Km}`
      : settings.transportMode === 'taxi'
        ? `${ka.transport.modeTaxi} · ${settings.taxiAvgFare} ${ka.units.gel}`
        : `${ka.transport.modeTransit} · ${settings.transitFare} ${ka.units.gel}`;

  const homeBaseConfigured = hasConfiguredHomeBase(settings);
  const homeBaseDisplayLabel = formatHomeBaseLabel(settings);
  const homeBaseSubtitle = homeBaseConfigured
    ? `${homeBaseDisplayLabel}${currentHomeBase.includeReturnTrip ? ' · უკან გზით' : ''}`
    : 'მიუთითებელია · მხოლოდ ვიზიტებს შორის';

  const lastBackupFormatted = formatBackupDateKa(settings.lastBackupAt);
  const recurringSubtitle = `${settings.recurringMinDays}–${settings.recurringMaxDays} დღე`;
  const workingHoursSubtitle = `${settings.workStartTime} – ${settings.workEndTime}`;
  const grantedPermissionsCount = [
    gpsPermissions.location,
    gpsPermissions.notifications,
    gpsPermissions.microphone,
    gpsPermissions.camera,
  ].filter((status) => status === 'granted').length;
  const gpsSubtitle = `${grantedPermissionsCount}/4 დაშვებულია`;
  const backupSubtitle = lastBackupFormatted
    ? lastBackupFormatted
    : userEmail
      ? ka.settings.googleConnected
      : ka.settings.backupNever;
  const integrationsSubtitle = userEmail
    ? `${ka.settings.googleConnected} · ${userEmail}`
    : ka.settings.googleDisconnected;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onUploadLocalBackupFile(file);
    }
    e.target.value = '';
  };

  const renderMobileAccordionHeader = (
    key: CollapsiblePanelKey,
    icon: React.ReactNode,
    title: string,
    subtitle: string
  ) => {
    const isOpen = expandedPanels[key];
    return (
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={() => togglePanel(key)}
        className="md:hidden w-full p-4 flex items-center justify-between gap-3 text-left hover:bg-surface-variant/40 transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-12 h-12 rounded-2xl bg-primary-container text-primary-deep flex items-center justify-center shrink-0">
            {icon}
          </div>
          <div className="min-w-0">
            <div className="text-[15px] font-bold text-on-surface leading-snug">
              {title}
            </div>
            <div className="text-xs text-on-surface-variant mt-0.5 truncate tabular-nums">
              {subtitle}
            </div>
          </div>
        </div>
        <ChevronDown
          className={`w-5 h-5 text-on-surface-variant shrink-0 transition-transform duration-200 ${
            isOpen ? 'rotate-180' : ''
          }`}
        />
      </button>
    );
  };

  return (
    <div className="space-y-3 md:space-y-0 max-w-2xl mx-auto md:max-w-none md:mx-0 md:grid md:grid-cols-2 md:gap-4 lg:gap-5 md:items-start">
      {/* LEFT COLUMN (and Full Stack on Mobile): Transport, Services (mobile), Importer, Recurring, Hours, GPS (native only), Backup, Integrations */}
      <div className="space-y-3 md:space-y-4 min-w-0">
        {/* Compact Sub-page Navigation Card 1: Transport & Costs */}
        {permissions.canManageTransport && (
        <button
          type="button"
          onClick={() => onNavigateSubPage('transport')}
          className="w-full rounded-3xl md:rounded-2xl bg-surface-card border border-outline p-4 flex items-center justify-between gap-3 text-left shadow-[0_1px_2px_rgba(44,34,30,0.04)] hover:bg-surface-variant/40 transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-12 h-12 rounded-2xl bg-primary-container text-primary-deep flex items-center justify-center shrink-0">
              <Car className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-[15px] font-bold text-on-surface">
                {ka.settings.transportCardTitle}
              </div>
              <div className="text-xs text-on-surface-variant mt-0.5 truncate tabular-nums">
                {transportSummary}
              </div>
            </div>
          </div>
          <ChevronRight className="w-5 h-5 text-on-surface-variant shrink-0" />
        </button>
        )}

        {/* Compact Navigation Card 2: Services & Pricing (On-Demand on BOTH Desktop & Mobile) */}
        {permissions.canManageServices && (
        <button
          type="button"
          onClick={handleOpenServices}
          aria-expanded={desktopServicesOpen}
          className={`w-full rounded-3xl md:rounded-2xl border p-4 flex items-center justify-between gap-3 text-left shadow-[0_1px_2px_rgba(44,34,30,0.04)] transition-colors cursor-pointer ${
            desktopServicesOpen
              ? 'bg-surface-card border-outline md:bg-[#F9EDE9]/70 dark:md:bg-[#2B1F1B]/70 md:border-[#9E5242]'
              : 'bg-surface-card border-outline hover:bg-surface-variant/40'
          }`}
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-12 h-12 rounded-2xl bg-primary-container text-primary-deep flex items-center justify-center shrink-0">
              <Flower2 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-[15px] font-bold text-on-surface">
                {ka.settings.servicesCardTitle}
              </div>
              <div className="text-xs text-on-surface-variant mt-0.5">
                {ka.settings.servicesActiveCount(servicesCount)}
              </div>
            </div>
          </div>
          <ChevronRight
            className={`w-5 h-5 shrink-0 transition-transform ${
              desktopServicesOpen ? 'text-[#9E5242] dark:text-[#F2B5A7]' : 'text-on-surface-variant'
            }`}
          />
        </button>
        )}

        {/* Compact Sub-page Navigation Card 3: AI Notes Importer */}
        {permissions.canManageBackup && (
        <button
          type="button"
          onClick={() => onNavigateSubPage('import')}
          className="w-full rounded-3xl md:rounded-2xl bg-surface-card border border-outline p-4 flex items-center justify-between gap-3 text-left shadow-[0_1px_2px_rgba(44,34,30,0.04)] hover:bg-surface-variant/40 transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-12 h-12 rounded-2xl bg-primary-container text-primary-deep flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-[15px] font-bold text-on-surface leading-snug">
                {ka.settings.importCardTitle}
              </div>
              <div className="text-xs text-on-surface-variant mt-0.5 line-clamp-2">
                {ka.settings.importCardHint}
              </div>
            </div>
          </div>
          <ChevronRight className="w-5 h-5 text-on-surface-variant shrink-0" />
        </button>
        )}

        {/* Panel 0: Starting / Home Address (ათვლის წერტილი — Collapsible on Mobile < 768px, Expanded on md+, Read-Only by default) */}
        {permissions.canManageTransport && (
        <section
          ref={homeBaseSectionRef}
          className="rounded-3xl md:rounded-2xl bg-surface-card border border-outline overflow-hidden shadow-[0_1px_2px_rgba(44,34,30,0.04)]"
        >
          {renderMobileAccordionHeader(
            'homeBase',
            <Home className="w-5 h-5" />,
            'საწყისი მისამართი / ათვლის წერტილი',
            homeBaseSubtitle
          )}

          <div
            className={`${
              expandedPanels.homeBase ? 'block border-t border-outline/60' : 'hidden'
            } md:block md:border-t-0 p-4 md:p-5 space-y-3.5`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="hidden md:flex items-center gap-2 text-primary-deep font-bold text-sm min-w-0">
                <Home className="w-4 h-4 shrink-0" />
                <span className="leading-snug">საწყისი მისამართი / ათვლის წერტილი</span>
              </div>
              <span className="md:hidden text-xs font-semibold text-on-surface-variant">
                მარშრუტის ათვლის წერტილი
              </span>
              {!editingHomeBase && (
                <button
                  type="button"
                  onClick={handleStartEditHomeBase}
                  className="h-8 px-2.5 rounded-xl bg-surface-variant hover:bg-primary-container hover:text-primary-deep text-on-surface text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
                >
                  <Pencil className="w-3.5 h-3.5 shrink-0" />
                  <span>{ka.common.edit}</span>
                </button>
              )}
            </div>

            <p className="text-xs text-on-surface-variant leading-relaxed">
              გამოიყენება ყოველდღიური მარშრუტის, მანძილის, საწვავის ხარჯისა და წმინდა მოგების ზუსტი გამოთვლისთვის (სახლი → ვიზიტები → სახლი).
            </p>

            {editingHomeBase ? (
              <div className="space-y-3">
                {/* GPS Auto-Detect Button */}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleDetectHomeGps()}
                    disabled={gpsDetectBusy || savingHomeBase}
                    className="h-10 px-3.5 rounded-xl bg-primary-container hover:bg-primary/20 text-primary-deep text-xs font-bold inline-flex items-center gap-2 border border-primary/25 transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {gpsDetectBusy ? (
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    ) : (
                      <LocateFixed className="w-4 h-4 shrink-0" />
                    )}
                    <span>{gpsDetectBusy ? 'მდებარეობა დგინდება...' : '📍 GPS-ით დადგენა'}</span>
                  </button>

                  {typeof draftHomeLat === 'number' && typeof draftHomeLng === 'number' && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-fits-container/80 text-on-fits-container text-[11px] font-semibold tabular-nums">
                      <MapPin className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {draftHomeLat.toFixed(5)}, {draftHomeLng.toFixed(5)}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setDraftHomeLat(null);
                          setDraftHomeLng(null);
                          setDraftHomeLatText('');
                          setDraftHomeLngText('');
                          setGpsDetectMessage(null);
                        }}
                        title="კოორდინატების წაშლა"
                        className="ml-0.5 w-4 h-4 rounded-full hover:bg-black/10 inline-flex items-center justify-center cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  )}
                </div>

                {gpsDetectMessage && (
                  <div className="rounded-xl bg-fits-container/70 text-on-fits-container px-3 py-2 text-xs font-medium">
                    ✓ {gpsDetectMessage}
                  </div>
                )}
                {gpsDetectError && (
                  <div className="rounded-xl bg-conflict-container/80 text-on-conflict-container px-3 py-2 text-xs font-medium">
                    {gpsDetectError}
                  </div>
                )}

                {/* Unified SmartAddressPicker for Home Base */}
                <SmartAddressPicker
                  variant="admin"
                  compact
                  address={draftHomeAddress}
                  city={draftHomeCity}
                  district={draftHomeDistrict}
                  addressLabel="მისამართი / ქუჩა"
                  addressPlaceholder="მაგ.: პეკინის გამზირი 24 ან კოორდინატები"
                  cityLabel="ქალაქი"
                  districtLabel="უბანი / რაიონი"
                  onChange={(next) => {
                    setDraftHomeAddress(next.address);
                    setDraftHomeCity(next.city);
                    setDraftHomeDistrict(next.district);
                    if (typeof next.lat === 'number' && typeof next.lng === 'number') {
                      setDraftHomeLat(next.lat);
                      setDraftHomeLng(next.lng);
                      setDraftHomeLatText(String(next.lat));
                      setDraftHomeLngText(String(next.lng));
                    } else {
                      setDraftHomeLat(null);
                      setDraftHomeLng(null);
                      setDraftHomeLatText('');
                      setDraftHomeLngText('');
                    }
                  }}
                />

                {/* Optional Saved Coordinates (lat, lng) */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="min-w-0">
                    <label className="block text-[11px] font-semibold text-on-surface-variant mb-1">
                      განედი / Lat (არასავალდებულო)
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={draftHomeLatText}
                      onChange={(e) => {
                        const v = e.target.value;
                        setDraftHomeLatText(v);
                        const num = Number(v.trim().replace(',', '.'));
                        setDraftHomeLat(v.trim() && Number.isFinite(num) ? num : null);
                      }}
                      placeholder="41.71510"
                      className="w-full h-10 px-3 rounded-xl bg-surface border border-outline text-xs text-on-surface tabular-nums outline-none focus:border-primary-deep transition-colors"
                    />
                  </div>
                  <div className="min-w-0">
                    <label className="block text-[11px] font-semibold text-on-surface-variant mb-1">
                      გრძედი / Lng (არასავალდებულო)
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={draftHomeLngText}
                      onChange={(e) => {
                        const v = e.target.value;
                        setDraftHomeLngText(v);
                        const num = Number(v.trim().replace(',', '.'));
                        setDraftHomeLng(v.trim() && Number.isFinite(num) ? num : null);
                      }}
                      placeholder="44.78300"
                      className="w-full h-10 px-3 rounded-xl bg-surface border border-outline text-xs text-on-surface tabular-nums outline-none focus:border-primary-deep transition-colors"
                    />
                  </div>
                </div>

                {/* Return Trip Toggle */}
                <label className="flex items-center justify-between gap-3 rounded-xl bg-surface-variant/75 border border-outline/60 px-3.5 py-2.5 cursor-pointer select-none">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-on-surface leading-snug">
                      უკან დაბრუნების გზის ჩათვლა (ბოლო ვიზიტი → სახლი)
                    </div>
                    <div className="text-[11px] text-on-surface-variant mt-0.5">
                      ჩართულზე ემატება დღის ბოლო ვიზიტიდან სახლში დაბრუნების მანძილი და საწვავი
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={draftIncludeReturnTrip}
                    onChange={(e) => setDraftIncludeReturnTrip(e.target.checked)}
                    className="w-5 h-5 accent-[#9E5242] rounded cursor-pointer shrink-0"
                  />
                </label>

                {/* Save / Cancel / Clear Actions */}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={savingHomeBase}
                    onClick={() => void handleSaveHomeBaseClick()}
                    className="flex-1 h-10 px-3 rounded-xl bg-[#9E5242] hover:bg-[#8A4436] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
                  >
                    <Check className="w-4 h-4 shrink-0" />
                    <span>{savingHomeBase ? 'ინახება...' : ka.common.save}</span>
                  </button>
                  <button
                    type="button"
                    disabled={savingHomeBase}
                    onClick={handleCancelHomeBase}
                    className="flex-1 h-10 px-3 rounded-xl bg-surface-variant hover:bg-outline/60 text-on-surface text-xs font-semibold inline-flex items-center justify-center gap-1.5 border border-outline/70 transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4 shrink-0" />
                    <span>{ka.common.cancel}</span>
                  </button>
                  {homeBaseConfigured && (
                    <button
                      type="button"
                      disabled={savingHomeBase}
                      onClick={() => void handleClearHomeBaseClick()}
                      title="საწყისი მისამართის წაშლა"
                      className="h-10 px-3 rounded-xl bg-conflict-container/70 hover:bg-conflict-container text-on-conflict-container text-xs font-semibold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="rounded-xl bg-surface-variant/75 border border-outline/60 px-3.5 py-2.5">
                  <div className="text-[11px] font-semibold text-on-surface-variant">
                    შენახული ათვლის წერტილი
                  </div>
                  {homeBaseConfigured ? (
                    <div className="mt-1 space-y-1">
                      <div className="text-sm font-bold text-on-surface leading-snug">
                        🏠 {homeBaseDisplayLabel}
                      </div>
                      {typeof currentHomeBase.lat === 'number' &&
                        typeof currentHomeBase.lng === 'number' && (
                          <div className="text-[11px] text-on-surface-variant tabular-nums">
                            GPS: {currentHomeBase.lat.toFixed(5)}, {currentHomeBase.lng.toFixed(5)}
                          </div>
                        )}
                    </div>
                  ) : (
                    <div className="text-xs text-on-surface-variant mt-1">
                      მიუთითებელია — მარშრუტი გამოითვლება მხოლოდ ვიზიტებს შორის
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 rounded-xl bg-surface-variant/50 border border-outline/50 px-3.5 py-2 text-xs">
                  <span className="text-on-surface-variant font-medium">
                    უკან დაბრუნების გზა (ბოლო ვიზიტი → სახლი)
                  </span>
                  <span
                    className={`font-bold shrink-0 ${
                      currentHomeBase.includeReturnTrip
                        ? 'text-on-fits-container'
                        : 'text-on-surface-variant'
                    }`}
                  >
                    {currentHomeBase.includeReturnTrip ? 'ჩართულია' : 'გამორთულია'}
                  </span>
                </div>
              </div>
            )}
          </div>
        </section>
        )}

        {/* Panel 1: Recurring Client Visit Interval (Collapsible on Mobile < 768px, Expanded on md+) */}
        {(permissions.canManageClients || permissions.canManageBookings) && (
        <section className="rounded-3xl md:rounded-2xl bg-surface-card border border-outline overflow-hidden shadow-[0_1px_2px_rgba(44,34,30,0.04)]">
          {renderMobileAccordionHeader(
            'recurring',
            <Repeat className="w-5 h-5" />,
            ka.settings.recurringCardTitle,
            recurringSubtitle
          )}

          <div
            className={`${
              expandedPanels.recurring ? 'block border-t border-outline/60' : 'hidden'
            } md:block md:border-t-0 p-4 md:p-5 space-y-3.5`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="hidden md:flex items-center gap-2 text-primary-deep font-bold text-sm min-w-0">
                <Repeat className="w-4 h-4 shrink-0" />
                <span className="leading-snug">{ka.settings.recurringCardTitle}</span>
              </div>
              <span className="md:hidden text-xs font-semibold text-on-surface-variant">
                მიმდინარე პარამეტრები
              </span>
              {!editingRecurring && (
                <button
                  type="button"
                  onClick={handleStartEditRecurring}
                  className="h-8 px-2.5 rounded-xl bg-surface-variant hover:bg-primary-container hover:text-primary-deep text-on-surface text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
                >
                  <Pencil className="w-3.5 h-3.5 shrink-0" />
                  <span>{ka.common.edit}</span>
                </button>
              )}
            </div>
            <p className="text-xs text-on-surface-variant leading-relaxed">
              {ka.settings.recurringCardHint}
            </p>

            {editingRecurring ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3 items-end">
                  <div className="min-w-0">
                    <label
                      htmlFor="settings-recurring-min"
                      className="block text-[11px] leading-snug font-semibold text-on-surface-variant mb-1.5"
                    >
                      {ka.settings.recurringMinDaysLabel}
                    </label>
                    <NumericInput
                      id="settings-recurring-min"
                      min={1}
                      max={365}
                      fallback={20}
                      value={draftMinDays}
                      onChange={setDraftMinDays}
                      className="w-full h-11 px-3 rounded-xl bg-surface-variant text-sm font-bold text-on-surface tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/40"
                    />
                  </div>
                  <div className="min-w-0">
                    <label
                      htmlFor="settings-recurring-max"
                      className="block text-[11px] leading-snug font-semibold text-on-surface-variant mb-1.5"
                    >
                      {ka.settings.recurringMaxDaysLabel}
                    </label>
                    <NumericInput
                      id="settings-recurring-max"
                      min={1}
                      max={365}
                      fallback={25}
                      value={draftMaxDays}
                      onChange={setDraftMaxDays}
                      className="w-full h-11 px-3 rounded-xl bg-surface-variant text-sm font-bold text-on-surface tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/40"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleSaveRecurring}
                    className="h-10 px-3 rounded-xl bg-[#9E5242] hover:bg-[#8A4436] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Check className="w-4 h-4 shrink-0" />
                    <span>{ka.common.save}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCancelRecurring}
                    className="h-10 px-3 rounded-xl bg-surface-variant hover:bg-outline/60 text-on-surface text-xs font-semibold inline-flex items-center justify-center gap-1.5 border border-outline/70 transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4 shrink-0" />
                    <span>{ka.common.cancel}</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-surface-variant/75 border border-outline/60 px-3.5 py-2.5">
                  <div className="text-[11px] font-semibold text-on-surface-variant">
                    {ka.settings.recurringMinDaysLabel}
                  </div>
                  <div className="text-base font-bold text-on-surface tabular-nums mt-0.5">
                    {settings.recurringMinDays} დღე
                  </div>
                </div>
                <div className="rounded-xl bg-surface-variant/75 border border-outline/60 px-3.5 py-2.5">
                  <div className="text-[11px] font-semibold text-on-surface-variant">
                    {ka.settings.recurringMaxDaysLabel}
                  </div>
                  <div className="text-base font-bold text-on-surface tabular-nums mt-0.5">
                    {settings.recurringMaxDays} დღე
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>
        )}

        {/* Panel 2: Working Hours (Collapsible on Mobile < 768px, Expanded on md+, Read-Only by default) */}
        {permissions.canManageRestDays && (
        <section className="rounded-3xl md:rounded-2xl bg-surface-card border border-outline overflow-hidden shadow-[0_1px_2px_rgba(44,34,30,0.04)]">
          {renderMobileAccordionHeader(
            'workingHours',
            <Clock className="w-5 h-5" />,
            ka.settings.workingHoursCardTitle,
            workingHoursSubtitle
          )}

          <div
            className={`${
              expandedPanels.workingHours ? 'block border-t border-outline/60' : 'hidden'
            } md:block md:border-t-0 p-4 md:p-5 space-y-3.5`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="hidden md:flex items-center gap-2 text-primary-deep font-bold text-sm min-w-0">
                <Clock className="w-4 h-4 shrink-0" />
                <span className="leading-snug">{ka.settings.workingHoursCardTitle}</span>
              </div>
              <span className="md:hidden text-xs font-semibold text-on-surface-variant">
                მიმდინარე საათები
              </span>
              {!editingWorkingHours && (
                <button
                  type="button"
                  onClick={handleStartEditWorkingHours}
                  className="h-8 px-2.5 rounded-xl bg-surface-variant hover:bg-primary-container hover:text-primary-deep text-on-surface text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
                >
                  <Pencil className="w-3.5 h-3.5 shrink-0" />
                  <span>{ka.common.edit}</span>
                </button>
              )}
            </div>
            <p className="text-xs text-on-surface-variant leading-relaxed">
              {ka.settings.workingHoursHint}
            </p>

            {editingWorkingHours ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3 items-start">
                  <div className="min-w-0">
                    <label className="block text-[11px] leading-snug font-semibold text-on-surface-variant mb-1.5">
                      {ka.settings.workStartLabel}
                    </label>
                    <TouchTimePicker
                      value={draftWorkStart}
                      onChange={setDraftWorkStart}
                      minHour={6}
                      maxHour={22}
                      compact
                      variant="admin"
                    />
                  </div>
                  <div className="min-w-0">
                    <label className="block text-[11px] leading-snug font-semibold text-on-surface-variant mb-1.5">
                      {ka.settings.workEndLabel}
                    </label>
                    <TouchTimePicker
                      value={draftWorkEnd}
                      onChange={setDraftWorkEnd}
                      minHour={8}
                      maxHour={23}
                      compact
                      variant="admin"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleSaveWorkingHours}
                    className="h-10 px-3 rounded-xl bg-[#9E5242] hover:bg-[#8A4436] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Check className="w-4 h-4 shrink-0" />
                    <span>{ka.common.save}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCancelWorkingHours}
                    className="h-10 px-3 rounded-xl bg-surface-variant hover:bg-outline/60 text-on-surface text-xs font-semibold inline-flex items-center justify-center gap-1.5 border border-outline/70 transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4 shrink-0" />
                    <span>{ka.common.cancel}</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-surface-variant/75 border border-outline/60 px-3.5 py-2.5">
                  <div className="text-[11px] font-semibold text-on-surface-variant">
                    {ka.settings.workStartLabel}
                  </div>
                  <div className="text-base font-bold text-on-surface tabular-nums mt-0.5">
                    {settings.workStartTime}
                  </div>
                </div>
                <div className="rounded-xl bg-surface-variant/75 border border-outline/60 px-3.5 py-2.5">
                  <div className="text-[11px] font-semibold text-on-surface-variant">
                    {ka.settings.workEndLabel}
                  </div>
                  <div className="text-base font-bold text-on-surface tabular-nums mt-0.5">
                    {settings.workEndTime}
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>
        )}

        {/* Panel 3: Unified Permissions & Smart GPS — NATIVE ANDROID ONLY (hidden completely on Web) */}
        {isNativeApp && permissions.canManageTransport && (
          <section className="rounded-3xl md:rounded-2xl bg-surface-card border border-outline overflow-hidden shadow-[0_1px_2px_rgba(44,34,30,0.04)]">
            {renderMobileAccordionHeader(
              'gps',
              <ShieldCheck className="w-5 h-5" />,
              ka.gps.permissionsSectionTitle,
              gpsSubtitle
            )}

            <div
              className={`${
                expandedPanels.gps ? 'block border-t border-outline/60' : 'hidden'
              } md:block md:border-t-0 p-4 md:p-5 space-y-4`}
            >
              {/* Desktop Section Heading */}
              <div className="hidden md:flex items-center justify-between gap-2 pb-2 border-b border-outline/60">
                <div className="flex items-center gap-2 text-primary-deep font-bold text-sm">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>{ka.gps.permissionsSectionTitle}</span>
                </div>
                <span className="text-[11px] font-semibold text-on-surface-variant tabular-nums">
                  {gpsSubtitle}
                </span>
              </div>

              {/* Separate Smart GPS Control Switch Block at Top */}
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-on-surface font-bold text-sm leading-snug">
                    <Navigation className="w-4 h-4 text-primary-deep shrink-0" />
                    <span>{ka.gps.settingsCardTitle}</span>
                  </div>
                  <p className="text-xs text-on-surface-variant leading-relaxed">
                    {ka.gps.settingsCardHint}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.gpsTrackingEnabled}
                  aria-label={ka.gps.toggleLabel}
                  onClick={() => onToggleGpsTracking(!settings.gpsTrackingEnabled)}
                  className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors shrink-0 mt-0.5 cursor-pointer ${
                    settings.gpsTrackingEnabled
                      ? 'bg-primary-deep text-on-primary-deep'
                      : 'bg-surface-variant text-transparent border border-outline'
                  }`}
                >
                  <Check className="w-4 h-4 stroke-[2.6]" />
                </button>
              </div>

              {/* Divider + All 4 System Permissions */}
              <div className="space-y-2.5 pt-3 border-t border-outline/70">
                <button
                  type="button"
                  onClick={() => {
                    if (gpsPermissions.location !== 'granted') {
                      onRequestGpsPermissions();
                    }
                  }}
                  className="w-full flex items-center justify-between gap-2 text-left rounded-xl py-1 -mx-1 px-1 hover:bg-surface-variant/60 active:scale-[0.99] transition-all cursor-pointer"
                >
                  <span className="flex items-center gap-2 min-w-0 flex-1">
                    <MapPin className="w-4 h-4 text-primary-deep shrink-0" />
                    <span className="min-w-0 flex-1 text-sm leading-tight font-medium text-on-surface">
                      {ka.gps.locationPermLabel}
                    </span>
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold shrink-0 whitespace-nowrap ${getPermBadgeClass(
                      gpsPermissions.location
                    )}`}
                  >
                    {formatPermLabel(gpsPermissions.location)}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (gpsPermissions.notifications !== 'granted') {
                      onRequestGpsPermissions();
                    }
                  }}
                  className="w-full flex items-center justify-between gap-2 text-left rounded-xl py-1 -mx-1 px-1 hover:bg-surface-variant/60 active:scale-[0.99] transition-all cursor-pointer"
                >
                  <span className="flex items-center gap-2 min-w-0 flex-1">
                    <Bell className="w-4 h-4 text-primary-deep shrink-0" />
                    <span className="min-w-0 flex-1 text-sm leading-tight font-medium text-on-surface">
                      {ka.gps.notificationsPermLabel}
                    </span>
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold shrink-0 whitespace-nowrap ${getPermBadgeClass(
                      gpsPermissions.notifications
                    )}`}
                  >
                    {formatPermLabel(gpsPermissions.notifications)}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={onRequestMicrophonePermission}
                  className="w-full flex items-center justify-between gap-2 text-left rounded-xl py-1 -mx-1 px-1 hover:bg-surface-variant/60 active:scale-[0.99] transition-all cursor-pointer"
                >
                  <span className="flex items-center gap-2 min-w-0 flex-1">
                    <Mic className="w-4 h-4 text-primary-deep shrink-0" />
                    <span className="min-w-0 flex-1 text-sm leading-tight font-medium text-on-surface">
                      {ka.gps.microphonePermLabel}
                    </span>
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold shrink-0 whitespace-nowrap ${getPermBadgeClass(
                      gpsPermissions.microphone
                    )}`}
                  >
                    {formatPermLabel(gpsPermissions.microphone)}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (gpsPermissions.camera !== 'granted') {
                      onRequestCameraPermission?.();
                    }
                  }}
                  data-testid="settings-camera-permission-row"
                  className="w-full flex items-center justify-between gap-2 text-left rounded-xl py-1 -mx-1 px-1 hover:bg-surface-variant/60 active:scale-[0.99] transition-all cursor-pointer"
                >
                  <span className="flex items-center gap-2 min-w-0 flex-1">
                    <Camera className="w-4 h-4 text-primary-deep shrink-0" />
                    <span className="min-w-0 flex-1 leading-tight">
                      <span className="block text-sm font-medium text-on-surface leading-tight">
                        {ka.gps.cameraPermLabel}
                      </span>
                      <span className="block text-[11px] text-on-surface-variant leading-tight mt-0.5">
                        QR სკანერისთვის
                      </span>
                    </span>
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold shrink-0 whitespace-nowrap ${getPermBadgeClass(
                      gpsPermissions.camera
                    )}`}
                  >
                    {formatPermLabel(gpsPermissions.camera)}
                  </span>
                </button>

                {(gpsPermissions.location !== 'granted' ||
                  gpsPermissions.notifications !== 'granted' ||
                  gpsPermissions.microphone !== 'granted' ||
                  gpsPermissions.camera !== 'granted') && (
                  <div className="space-y-2 pt-1">
                    {(gpsPermissions.location !== 'granted' ||
                      gpsPermissions.notifications !== 'granted' ||
                      gpsPermissions.microphone !== 'granted') && (
                      <button
                        type="button"
                        onClick={onRequestGpsPermissions}
                        className="w-full h-10 rounded-xl bg-surface-variant hover:bg-outline/60 text-on-surface text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors border border-outline/60 cursor-pointer"
                      >
                        <ShieldCheck className="w-3.5 h-3.5 text-primary-deep" />
                        <span>{ka.gps.requestPermsBtn}</span>
                      </button>
                    )}
                    {gpsPermissions.location === 'denied' && (
                      <p className="text-[11px] text-on-surface-variant leading-relaxed">
                        თუ სისტემა აღარ გიჩვენებთ მოთხოვნას, გახსენით: პარამეტრები → ეკოNail → უფლებები → ლოკაცია.
                      </p>
                    )}
                    {gpsPermissions.microphone === 'denied' && (
                      <p className="text-[11px] text-on-surface-variant leading-relaxed">
                        მიკროფონი დაბლოკილია — ჩართეთ: პარამეტრები → ეკოNail → უფლებები → მიკროფონი.
                      </p>
                    )}
                    {gpsPermissions.camera === 'denied' && (
                      <p className="text-[11px] text-on-surface-variant leading-relaxed">
                        ჩართეთ კამერა ტელეფონის პარამეტრებში.
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>
          </section>
        )}

        {/* Compact Collapsible Accordion: AI Voice Assistant (collapsed by default on all screens) */}
        <section className="rounded-3xl md:rounded-2xl bg-surface-card border border-outline overflow-hidden shadow-[0_1px_2px_rgba(44,34,30,0.04)]">
          <button
            type="button"
            onClick={() => setAiVoiceCardOpen((prev) => !prev)}
            aria-expanded={aiVoiceCardOpen}
            className="w-full px-4 py-3.5 md:px-5 md:py-4 flex items-center justify-between gap-3 text-left hover:bg-surface-variant/50 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-10 h-10 rounded-2xl bg-primary-container/80 text-primary-deep flex items-center justify-center shrink-0">
                <Volume2 className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <div className="text-sm font-bold text-on-surface leading-snug truncate">
                  AI ხმოვანი ასისტენტი
                </div>
                <div className="text-xs text-on-surface-variant mt-0.5 truncate tabular-nums">
                  {aiVoiceSummarySubtitle}
                </div>
              </div>
            </div>
            <ChevronDown
              className={`w-5 h-5 text-on-surface-variant shrink-0 transition-transform duration-200 ${
                aiVoiceCardOpen ? 'rotate-180 text-primary-deep' : ''
              }`}
            />
          </button>

          {aiVoiceCardOpen && (
            <div className="border-t border-outline/60 p-4 md:p-5 space-y-4">
              {/* 1. Voice reply master toggle (ekonail_ai_tts_enabled) */}
              <div className="flex items-center justify-between gap-3 rounded-2xl bg-surface-variant/75 border border-outline/60 px-3.5 py-2.5">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-on-surface leading-snug">
                    ხმოვანი პასუხი
                  </div>
                  <div className="text-[11px] text-on-surface-variant leading-tight mt-0.5">
                    ეკოNail-ის ასისტენტის პასუხების ავტომატური გახმოვანება
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={aiTtsEnabled}
                  aria-label="ხმოვანი პასუხი"
                  onClick={handleToggleAiTtsEnabled}
                  className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                    aiTtsEnabled ? 'bg-primary-deep' : 'bg-outline'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform ${
                      aiTtsEnabled ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              {/* 2. Voice selector (Eka / Giorgi — per-device localStorage) */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold text-on-surface-variant">
                  ხმის არჩევა
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { id: 'ka-GE-EkaNeural' as const, label: 'ქალი (ეკა)' },
                      { id: 'ka-GE-GiorgiNeural' as const, label: 'კაცი (გიორგი)' },
                    ] as const
                  ).map((opt) => {
                    const active = aiTtsVoice === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleSelectAiTtsVoice(opt.id)}
                        className={`h-11 px-2.5 rounded-2xl text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap ${
                          active
                            ? 'bg-primary-deep text-on-primary-deep border-primary-deep shadow-xs'
                            : 'bg-surface-variant text-on-surface border-outline/60 hover:border-primary/50'
                        }`}
                      >
                        {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                        <span className="truncate">{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 3. Playback speed slider (0.8 - 1.5, step 0.05, default 1.15) */}
              <div className="space-y-2 rounded-2xl bg-surface-variant/65 border border-outline/50 px-3.5 py-3">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="settings-ai-tts-speed"
                    className="text-xs font-semibold text-on-surface"
                  >
                    ხმის სიჩქარე
                  </label>
                  <span className="px-2 py-0.5 rounded-lg bg-primary-container text-primary-deep text-xs font-bold tabular-nums">
                    {formatAiTtsSpeedLabel(aiTtsSpeed)}
                  </span>
                </div>
                <input
                  id="settings-ai-tts-speed"
                  type="range"
                  min={AI_TTS_MIN_SPEED}
                  max={AI_TTS_MAX_SPEED}
                  step={AI_TTS_SPEED_STEP}
                  value={aiTtsSpeed}
                  onChange={(e) => handleChangeAiTtsSpeed(Number.parseFloat(e.target.value))}
                  className="w-full h-2 accent-[#9E5242] cursor-pointer"
                />
                <div className="flex items-center justify-between text-[10px] font-medium text-on-surface-variant tabular-nums">
                  <span>0.8x</span>
                  <span>1.15x</span>
                  <span>1.5x</span>
                </div>
              </div>

              {/* 4. Test Playback Button */}
              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={() => void handleTestAiTts()}
                  className={`w-full h-11 px-4 rounded-2xl text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                    aiTtsTestSpeaking
                      ? 'bg-conflict-container text-on-conflict-container border border-conflict/30'
                      : 'bg-primary-container hover:bg-primary-container/80 text-primary-deep border border-primary/20'
                  }`}
                >
                  {aiTtsTesting && !aiTtsTestSpeaking ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                      <span>იტვირთება...</span>
                    </>
                  ) : aiTtsTestSpeaking ? (
                    <>
                      <Square className="w-3.5 h-3.5 fill-current shrink-0" />
                      <span>შეჩერება</span>
                    </>
                  ) : (
                    <span>▶ ტესტ მოსმენა</span>
                  )}
                </button>
                {aiTtsTestError && (
                  <p className="text-[11px] font-medium text-on-conflict-container text-center">
                    {aiTtsTestError}
                  </p>
                )}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* RIGHT COLUMN (Desktop md+ shows Backup & Integrations by default, or On-Demand Services when clicked; Mobile flows directly below) */}
      <div className="space-y-3 md:space-y-4 min-w-0">
        {desktopServicesOpen && permissions.canManageServices && (
          <div className="hidden md:block rounded-2xl bg-surface-card border border-outline p-5 min-w-0">
            <ServicesSettingsView
              embeddedDesktop
              services={services}
              ownerId={ownerId}
              onAddServiceAtTop={onAddServiceAtTop}
              onUpdateService={onUpdateService}
              onDeleteService={onDeleteService}
              onCloseDesktopPanel={() => setDesktopServicesOpen(false)}
            />
          </div>
        )}

        <div className={desktopServicesOpen ? 'space-y-3 md:hidden' : 'space-y-3 md:space-y-4'}>
        {/* Panel 4: Cloud / Google Drive & Offline JSON Backup (Collapsible on Mobile < 768px, Expanded on md+) */}
        {permissions.canManageBackup && (
        <section
          ref={backupSectionRef}
          className="rounded-3xl md:rounded-2xl bg-surface-card border border-outline overflow-hidden shadow-[0_1px_2px_rgba(44,34,30,0.04)]"
        >
          {renderMobileAccordionHeader(
            'backup',
            <HardDrive className="w-5 h-5" />,
            ka.settings.backupCardTitle,
            backupSubtitle
          )}

          <div
            className={`${
              expandedPanels.backup ? 'block border-t border-outline/60' : 'hidden'
            } md:block md:border-t-0 p-4 md:p-5 space-y-4`}
          >
            <div className="space-y-1">
              <div className="hidden md:flex items-center gap-2 text-primary-deep font-bold text-sm">
                <HardDrive className="w-4 h-4 shrink-0" />
                <span>{ka.settings.backupCardTitle}</span>
              </div>
              <div className="text-[11.5px] font-semibold text-on-surface-variant tabular-nums">
                {ka.settings.backupLastLabel}: {lastBackupFormatted || ka.settings.backupNever}
              </div>
            </div>

            <p className="text-xs text-on-surface-variant leading-relaxed">
              {ka.settings.backupCardHint}
            </p>

            {/* Auto-backup Frequency Selector */}
            <div className="space-y-2">
              <div className="text-[11px] font-semibold text-on-surface-variant">
                {ka.settings.backupFrequencyLabel}
              </div>
              <div className="grid grid-cols-3 gap-2">
                {BACKUP_FREQ_OPTIONS.map((freq) => {
                  const active = settings.backupFrequency === freq;
                  return (
                    <button
                      key={freq}
                      type="button"
                      onClick={() => onChangeBackupFrequency(freq)}
                      className={`h-9 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                        active
                          ? 'bg-primary-deep text-on-primary-deep border-primary-deep shadow-xs'
                          : 'bg-surface-variant text-on-surface-variant border-transparent hover:border-outline'
                      }`}
                    >
                      {ka.settings.backupFreq[freq]}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Cloud & Google Drive Primary Backup & Restore Actions */}
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={backupBusy !== 'idle'}
                onClick={onBackupNowDrive}
                className="h-11 px-2.5 rounded-2xl bg-primary-deep text-on-primary-deep text-xs font-bold flex items-center justify-center gap-1.5 hover:opacity-95 transition-opacity disabled:opacity-60 cursor-pointer whitespace-nowrap"
              >
                <CloudUpload className="w-4 h-4 shrink-0" />
                <span>
                  {backupBusy === 'saving'
                    ? ka.settings.backupSaving
                    : ka.settings.backupSaveNowBtn}
                </span>
              </button>
              <button
                type="button"
                disabled={backupBusy !== 'idle'}
                onClick={onRestoreDrive}
                className="h-11 px-2.5 rounded-2xl bg-surface-variant hover:bg-outline/60 text-on-surface text-xs font-bold flex items-center justify-center gap-1.5 transition-colors border border-outline/60 disabled:opacity-60 cursor-pointer whitespace-nowrap"
              >
                <CloudDownload className="w-4 h-4 text-primary-deep shrink-0" />
                <span>
                  {backupBusy === 'restoring'
                    ? ka.settings.backupRestoring
                    : ka.settings.backupRestoreBtn}
                </span>
              </button>
            </div>

            {/* Local / Offline JSON Backup Row */}
            <div className="pt-3 border-t border-outline/70 space-y-2">
              <div className="text-[11px] font-semibold text-on-surface-variant">
                {ka.settings.backupLocalTitle}
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={onDownloadLocalBackup}
                  className="h-10 px-2.5 rounded-xl bg-surface-card hover:bg-surface-variant text-on-surface text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors border border-outline cursor-pointer whitespace-nowrap"
                >
                  <FileDown className="w-3.5 h-3.5 text-primary-deep shrink-0" />
                  <span>{ka.settings.backupDownloadJsonBtn}</span>
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="h-10 px-2.5 rounded-xl bg-surface-card hover:bg-surface-variant text-on-surface text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors border border-outline cursor-pointer whitespace-nowrap"
                >
                  <FileUp className="w-3.5 h-3.5 text-primary-deep shrink-0" />
                  <span>{ka.settings.backupUploadJsonBtn}</span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  aria-label={ka.settings.backupUploadJsonBtn}
                  onChange={handleFileChange}
                  className="hidden"
                />
              </div>
            </div>
          </div>
        </section>
        )}

        {/* Unified Panel: Notifications (Telegram + Brevo Email) */}
        {(permissions.canManageTelegram || permissions.canManageEmail) && (
          <section
            data-testid="unified-notifications-settings-section"
            className="rounded-3xl md:rounded-2xl bg-surface-card border border-outline overflow-hidden shadow-[0_1px_2px_rgba(44,34,30,0.04)]"
          >
            {renderMobileAccordionHeader(
              'notifications',
              <Bell className="w-5 h-5" />,
              'შეტყობინებები',
              [
                permissions.canManageTelegram
                  ? `Telegram: ${telegramConfig?.enabled ? 'ჩართულია' : 'გამორთულია'}`
                  : null,
                permissions.canManageEmail
                  ? `Email: ${currentEmailNotifyEnabled ? 'ჩართულია' : 'გამორთულია'}`
                  : null,
              ]
                .filter(Boolean)
                .join(' · ')
            )}

            <div
              className={`${
                expandedPanels.notifications ? 'block border-t border-outline/60' : 'hidden'
              } md:block md:border-t-0 p-4 md:p-5 space-y-4`}
            >
              <div className="hidden md:flex items-center gap-2 text-primary-deep font-bold text-sm">
                <Bell className="w-4 h-4" />
                <span>შეტყობინებები (Telegram და Email)</span>
              </div>

              {permissions.canManageTelegram && telegramConfig && onSaveTelegramConfig && (
                <TelegramSettingsPanel
                  telegramConfig={telegramConfig}
                  lastTelegramStatus={lastTelegramStatus}
                  waApiBaseUrl={settings.waAvatarApiUrl || ''}
                  waApiKey={settings.waAvatarApiKey || ''}
                  onSaveTelegramConfig={onSaveTelegramConfig}
                  onTelegramStatusChange={onTelegramStatusChange}
                />
              )}

              {permissions.canManageEmail && (
                <div
                  data-testid="email-notifications-settings-card"
                  data-readonly={editingEmailNotify ? 'false' : 'true'}
                  className="rounded-2xl bg-surface-variant/45 border border-outline/80 p-3.5 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-on-surface font-bold text-xs sm:text-[13px] min-w-0">
                      <Mail className="w-4 h-4 text-primary-deep shrink-0" />
                      <span className="truncate">📧 იმეილ შეტყობინებები (Brevo)</span>
                    </div>
                    {!editingEmailNotify && (
                      <button
                        type="button"
                        data-testid="email-notify-edit-btn"
                        onClick={handleStartEditEmailNotify}
                        className="h-7 px-2.5 rounded-lg bg-surface-card border border-outline/80 hover:bg-primary-container hover:text-primary-deep text-on-surface text-[11px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer shrink-0"
                      >
                        <Pencil className="w-3 h-3 shrink-0" />
                        <span>{ka.common.edit}</span>
                      </button>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-3 rounded-xl bg-surface-card/85 border border-outline/60 px-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-bold text-on-surface">
                          ავტომატური იმეილ შეტყობინებები
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold ${
                            (editingEmailNotify ? draftEmailNotifyEnabled : currentEmailNotifyEnabled)
                              ? 'bg-fits-container text-on-fits-container'
                              : 'bg-surface-variant text-on-surface-variant'
                          }`}
                        >
                          {(editingEmailNotify ? draftEmailNotifyEnabled : currentEmailNotifyEnabled)
                            ? 'ჩართულია'
                            : 'გამორთულია'}
                        </span>
                      </div>
                      <p className="text-[11px] text-on-surface-variant leading-snug mt-0.5">
                        მომხმარებელს ავტომატურად ეგზავნება ქართული წერილი ჩაწერის, გადატანის ან გაუქმებისას.
                      </p>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={
                        editingEmailNotify ? draftEmailNotifyEnabled : currentEmailNotifyEnabled
                      }
                      aria-label="იმეილ შეტყობინებების ჩართვა ან გამორთვა"
                      disabled={!editingEmailNotify}
                      onClick={() => setDraftEmailNotifyEnabled((prev) => !prev)}
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                        (editingEmailNotify ? draftEmailNotifyEnabled : currentEmailNotifyEnabled)
                          ? 'bg-[#9E5242]'
                          : 'bg-outline'
                      } ${editingEmailNotify ? 'cursor-pointer' : 'cursor-not-allowed opacity-75'}`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                          (editingEmailNotify ? draftEmailNotifyEnabled : currentEmailNotifyEnabled)
                            ? 'translate-x-6'
                            : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  {/* Optional Admin Copy Emails */}
                  <div className="rounded-xl bg-surface-card/85 border border-outline/60 p-3 space-y-2">
                    <div>
                      <p className="text-xs font-bold text-on-surface">
                        ადმინის მეილები (ახალი შეკვეთის ასლი)
                      </p>
                      <p className="text-[11px] text-on-surface-variant leading-snug mt-0.5">
                        არასავალდებულო — ახალი შეკვეთის შემოსვლისას ასლი გაეგზავნება მითითებულ ელ.ფოსტებზე Telegram-თან ერთად.
                      </p>
                    </div>

                    {(editingEmailNotify ? draftAdminNotifyEmails : currentAdminNotifyEmails).length > 0 ? (
                      <div className="space-y-1.5">
                        {(editingEmailNotify ? draftAdminNotifyEmails : currentAdminNotifyEmails).map(
                          (email) => (
                            <div
                              key={email}
                              className="flex items-center justify-between gap-2 rounded-lg bg-surface-variant/45 border border-outline/60 px-2.5 py-1.5 text-xs"
                            >
                              <span className="text-on-surface truncate">{email}</span>
                              {editingEmailNotify && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveDraftAdminNotifyEmail(email)}
                                  className="p-1 rounded-md text-conflict hover:bg-conflict-container transition-colors cursor-pointer shrink-0"
                                  aria-label={`${email} წაშლა`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          )
                        )}
                      </div>
                    ) : (
                      <p className="text-[11px] text-on-surface-variant/80">
                        მეილები ჯერ არ არის დამატებული (გაგზავნა მხოლოდ მომხმარებელთან).
                      </p>
                    )}

                    {editingEmailNotify && (
                      <div className="flex gap-1.5 pt-1">
                        <input
                          type="email"
                          data-no-ka="true"
                          value={newAdminNotifyEmailInput}
                          onChange={(e) => setNewAdminNotifyEmailInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleAddDraftAdminNotifyEmail();
                            }
                          }}
                          placeholder="მაგ: eko@gmail.com"
                          className="flex-1 min-w-0 h-9 px-3 rounded-xl bg-surface-card border border-outline text-xs text-on-surface focus:outline-none focus:border-primary-deep"
                        />
                        <button
                          type="button"
                          onClick={handleAddDraftAdminNotifyEmail}
                          className="h-9 px-3 rounded-xl bg-surface-card border border-outline hover:bg-primary-container hover:text-primary-deep text-on-surface text-xs font-bold inline-flex items-center gap-1 transition-colors cursor-pointer shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>დამატება</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {editingEmailNotify && (
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        data-testid="email-notify-save-btn"
                        disabled={savingEmailNotify}
                        onClick={() => void handleSaveEmailNotify()}
                        className="h-9 px-3 rounded-xl bg-[#9E5242] hover:bg-[#8A4436] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5 shrink-0" />
                        <span>{savingEmailNotify ? 'ინახება...' : ka.common.save}</span>
                      </button>
                      <button
                        type="button"
                        data-testid="email-notify-cancel-btn"
                        disabled={savingEmailNotify}
                        onClick={handleCancelEmailNotify}
                        className="h-9 px-3 rounded-xl bg-surface-card hover:bg-surface-variant disabled:opacity-60 text-on-surface text-xs font-semibold inline-flex items-center justify-center gap-1.5 border border-outline transition-colors cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5 shrink-0" />
                        <span>{ka.common.cancel}</span>
                      </button>
                    </div>
                  )}

                  {/* Visible Last Email Delivery Status */}
                  <div
                    data-testid="last-email-status-card"
                    className="rounded-xl bg-surface-card/85 border border-outline/60 p-3 space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-on-surface">
                        ბოლო იმეილის სტატუსი
                      </span>
                      {lastEmailStatus ? (
                        <span
                          className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10.5px] font-bold ${
                            lastEmailStatus.status === 'sent'
                              ? 'bg-fits-container text-on-fits-container'
                              : lastEmailStatus.status === 'skipped'
                                ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                : 'bg-conflict-container text-on-conflict-container'
                          }`}
                        >
                          {lastEmailStatus.status === 'sent'
                            ? '✓ გაიგზავნა'
                            : lastEmailStatus.status === 'skipped'
                              ? 'გამოტოვებულია'
                              : '✕ შეცდომა'}
                        </span>
                      ) : (
                        <span className="rounded-md bg-surface-variant px-2 py-0.5 text-[10.5px] font-semibold text-on-surface-variant">
                          ჩანაწერი ჯერ არ არის
                        </span>
                      )}
                    </div>

                    {lastEmailStatus ? (
                      <div className="space-y-1 text-[11.5px] text-on-surface-variant">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                          <span className="min-w-0 break-all">
                            <strong className="text-on-surface">მიმღები:</strong>{' '}
                            {lastEmailStatus.to || 'ელ.ფოსტა არ არის მითითებული'}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                          <span>
                            <strong className="text-on-surface">მოვლენა:</strong>{' '}
                            {EMAIL_EVENT_LABELS[lastEmailStatus.event] || lastEmailStatus.event}
                          </span>
                          <span>
                            <strong className="text-on-surface">დრო:</strong>{' '}
                            {(() => {
                              try {
                                return new Date(lastEmailStatus.timestamp).toLocaleString('ka-GE', {
                                  month: 'short',
                                  day: 'numeric',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                });
                              } catch {
                                return lastEmailStatus.timestamp;
                              }
                            })()}
                          </span>
                          {typeof lastEmailStatus.httpStatus === 'number' && (
                            <span className="font-mono text-[10.5px]">
                              HTTP {lastEmailStatus.httpStatus}
                            </span>
                          )}
                        </div>
                        {lastEmailStatus.reason && (
                          <p className="text-[11px] leading-snug text-on-surface-variant break-words">
                            {lastEmailStatus.reason}
                          </p>
                        )}
                      </div>
                    ) : (
                      <p className="text-[11px] text-on-surface-variant leading-snug">
                        როგორც კი ჩაწერაზე, დადასტურებაზე, გადატანაზე, გაუქმებაზე ან ტესტზე იმეილი გაიგზავნება, ზუსტი სტატუსი აქ გამოჩნდება.
                      </p>
                    )}
                  </div>

                  {/* Test Email Action */}
                  <div className="space-y-2 pt-1 border-t border-outline/60">
                    <div>
                      <label
                        htmlFor="settings-test-email-to"
                        className="block text-[11px] font-semibold text-on-surface-variant mb-1"
                      >
                        სატესტო მიმღების ელ.ფოსტა
                      </label>
                      <input
                        id="settings-test-email-to"
                        type="email"
                        data-no-ka="true"
                        value={testEmailTarget}
                        onChange={(e) => setTestEmailTarget(e.target.value)}
                        placeholder={userEmail || SUPER_ADMIN_EMAIL}
                        className="w-full h-9 px-3 rounded-xl bg-surface-card border border-outline text-xs text-on-surface focus:outline-none focus:border-primary-deep"
                      />
                    </div>

                    <button
                      type="button"
                      data-testid="email-notify-test-btn"
                      disabled={sendingTestEmail}
                      onClick={() => void handleSendTestEmail()}
                      className="w-full h-9 px-3 rounded-xl bg-surface-card hover:bg-primary-container hover:text-primary-deep border border-outline text-on-surface text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
                    >
                      {sendingTestEmail ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      ) : (
                        <Send className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>
                        {sendingTestEmail ? 'იგზავნება...' : '✉️ ტესტ წერილის გაგზავნა'}
                      </span>
                    </button>

                    {testEmailFeedback && (
                      <p
                        role="status"
                        className={`rounded-xl px-3 py-2 text-[11.5px] font-medium leading-snug border ${
                          testEmailFeedback.type === 'ok'
                            ? 'bg-fits-container/70 border-fits/30 text-on-fits-container'
                            : 'bg-conflict-container/70 border-conflict/30 text-on-conflict-container'
                        }`}
                      >
                        {testEmailFeedback.text}
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>
          </section>
        )}

        {/* Panel 5: Integrations & Auto-Update (Collapsible on Mobile < 768px, Expanded on md+) */}
        <section className="rounded-3xl md:rounded-2xl bg-surface-card border border-outline overflow-hidden shadow-[0_1px_2px_rgba(44,34,30,0.04)]">
          {renderMobileAccordionHeader(
            'integrations',
            <RefreshCw className="w-5 h-5" />,
            ka.settings.integrationsTitle,
            integrationsSubtitle
          )}

          <div
            className={`${
              expandedPanels.integrations ? 'block border-t border-outline/60' : 'hidden'
            } md:block md:border-t-0 p-4 md:p-5 space-y-4`}
          >
            <div className="hidden md:flex items-center gap-2 text-primary-deep font-bold text-sm">
              <RefreshCw className="w-4 h-4" />
              <span>{ka.settings.integrationsTitle}</span>
            </div>

            {/* Google Account Row */}
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-outline">
              <div className="min-w-0">
                <div className="text-sm font-bold text-on-surface">
                  {ka.settings.googleAccountTitle}
                </div>
                <div className="text-xs text-on-surface-variant mt-0.5 truncate">
                  {userEmail || ka.settings.googleDisconnected}
                </div>
              </div>

              {userEmail ? (
                <div className="flex items-center gap-2">
                  <span className="px-3 py-1 rounded-full bg-fits-container text-on-fits-container text-xs font-semibold">
                    {ka.settings.googleConnected}
                  </span>
                  <button
                    type="button"
                    onClick={onSignOutGoogle}
                    aria-label={ka.settings.signOutGoogle}
                    className="h-8 px-2.5 rounded-xl bg-surface-variant text-on-surface-variant hover:text-conflict text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>{ka.settings.signOutGoogle}</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={isSigningIn}
                  onClick={onSignInGoogle}
                  className="h-10 px-3.5 rounded-xl bg-surface-card border border-outline shadow-xs hover:bg-surface-variant transition-colors inline-flex items-center gap-2 text-xs font-semibold text-on-surface disabled:opacity-60 cursor-pointer"
                >
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
                    <path
                      fill="#EA4335"
                      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                    />
                    <path
                      fill="#4285F4"
                      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                    />
                    <path
                      fill="#34A853"
                      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                    />
                  </svg>
                  <span>{isSigningIn ? ka.common.loading : ka.settings.signInGoogle}</span>
                </button>
              )}
            </div>

            {/* Toggle Rows */}
            {(permissions.canManageBookings ||
              permissions.canManageBackup ||
              permissions.canManageTransport) && (
            <div className="space-y-3">
              {(permissions.canManageBookings || permissions.canManageBackup) && (
              <>
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-medium text-on-surface">
                  {ka.settings.calendarSyncLabel}
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.googleCalendarSync}
                  aria-label={ka.settings.calendarSyncLabel}
                  onClick={() => onToggleCalendarSync(!settings.googleCalendarSync)}
                  className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                    settings.googleCalendarSync
                      ? 'bg-primary-deep text-on-primary-deep'
                      : 'bg-surface-variant text-transparent border border-outline'
                  }`}
                >
                  <Check className="w-4 h-4 stroke-[2.6]" />
                </button>
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-medium text-on-surface">
                  {ka.settings.autoRemindersLabel}
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.autoReminders}
                  aria-label={ka.settings.autoRemindersLabel}
                  onClick={() => onToggleAutoReminders(!settings.autoReminders)}
                  className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                    settings.autoReminders
                      ? 'bg-primary-deep text-on-primary-deep'
                      : 'bg-surface-variant text-transparent border border-outline'
                  }`}
                >
                  <Check className="w-4 h-4 stroke-[2.6]" />
                </button>
              </div>
              </>
              )}

              {permissions.canManageTransport && (
              <div className="flex items-center justify-between gap-3 pt-1">
                <span className="text-sm font-medium text-on-surface flex items-center gap-1.5">
                  <MapPin className="w-4 h-4 text-primary-deep" />
                  <span>{ka.settings.mapsStatusLabel}</span>
                </span>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                    mapsConfigured
                      ? 'bg-fits-container text-on-fits-container'
                      : 'bg-surface-variant text-on-surface-variant'
                  }`}
                >
                  {mapsConfigured ? ka.settings.mapsActive : ka.settings.mapsFallback}
                </span>
              </div>
              )}
            </div>
            )}

            {/* Compact Read-Only Card: Remote Gemini AI Model Selector */}
            {permissions.canManageGemini && onSaveGeminiModel && (
              <div
                data-testid="gemini-model-settings-card"
                data-readonly={editingGeminiModel ? 'false' : 'true'}
                className="rounded-2xl bg-surface-variant/45 border border-outline/80 p-3.5 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-on-surface font-bold text-xs sm:text-[13px] min-w-0">
                    <Sparkles className="w-4 h-4 text-primary-deep shrink-0" />
                    <span className="truncate">Gemini AI მოდელი</span>
                  </div>
                  {!editingGeminiModel && (
                    <button
                      type="button"
                      data-testid="gemini-model-edit-btn"
                      onClick={handleStartEditGeminiModel}
                      className="h-7 px-2.5 rounded-lg bg-surface-card border border-outline/80 hover:bg-primary-container hover:text-primary-deep text-on-surface text-[11px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer shrink-0"
                    >
                      <Pencil className="w-3 h-3 shrink-0" />
                      <span>{ka.common.edit}</span>
                    </button>
                  )}
                </div>

                {editingGeminiModel ? (
                  <div className="space-y-2.5">
                    <div>
                      <label
                        htmlFor="settings-gemini-model-select"
                        className="block text-[11px] font-semibold text-on-surface-variant mb-1"
                      >
                        აირჩიეთ Gemini მოდელი
                      </label>
                      <CustomSelect
                        id="settings-gemini-model-select"
                        ariaLabel="აირჩიეთ Gemini მოდელი"
                        size="sm"
                        triggerClassName="h-10 bg-surface-card"
                        value={draftGeminiPreset}
                        onChange={(val) => {
                          setDraftGeminiPreset(val);
                          setGeminiModelError(null);
                        }}
                        options={[
                          {
                            value: GEMINI_MODEL_AUTO,
                            label: 'ავტომატური (gemini-3.5-flash-lite ➔ gemini-helium)',
                          },
                          ...GEMINI_FALLBACK_MODELS.map((modelId) => ({
                            value: modelId,
                            label: modelId,
                          })),
                          {
                            value: '__custom__',
                            label: 'სხვა მოდელი (ხელით შეყვანა)',
                          },
                        ]}
                      />
                    </div>

                    {draftGeminiPreset === '__custom__' && (
                      <div>
                        <label
                          htmlFor="settings-gemini-model-custom"
                          className="block text-[11px] font-semibold text-on-surface-variant mb-1"
                        >
                          მოდელის ID (მაგ.: gemini-4-flash)
                        </label>
                        <input
                          id="settings-gemini-model-custom"
                          type="text"
                          data-no-ka="true"
                          value={draftGeminiCustom}
                          onChange={(e) => {
                            setDraftGeminiCustom(e.target.value);
                            setGeminiModelError(null);
                          }}
                          placeholder="gemini-4-flash"
                          className="w-full h-10 px-3 rounded-xl bg-surface-card border border-outline text-xs sm:text-sm text-on-surface focus:outline-none focus:border-primary-deep"
                        />
                      </div>
                    )}

                    {geminiModelError && (
                      <p className="text-[11px] font-medium text-conflict break-words">
                        {geminiModelError}
                      </p>
                    )}

                    <p className="text-[11px] text-on-surface-variant leading-snug">
                      პრიორიტეტით გამოყენებული იქნება არჩეული მოდელი, შეფერხებისას კი ავტომატურად გადაერთვება სარეზერვო მოდელებზე.
                    </p>

                    <div className="grid grid-cols-2 gap-2 pt-0.5">
                      <button
                        type="button"
                        data-testid="gemini-model-save-btn"
                        disabled={savingGeminiModel}
                        onClick={() => void handleSaveGeminiModel()}
                        className="h-9 px-3 rounded-xl bg-[#9E5242] hover:bg-[#8A4436] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5 shrink-0" />
                        <span>{savingGeminiModel ? 'ინახება...' : ka.common.save}</span>
                      </button>
                      <button
                        type="button"
                        data-testid="gemini-model-cancel-btn"
                        onClick={handleCancelGeminiModel}
                        className="h-9 px-3 rounded-xl bg-surface-card hover:bg-surface-variant text-on-surface text-xs font-semibold inline-flex items-center justify-center gap-1.5 border border-outline transition-colors cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5 shrink-0" />
                        <span>{ka.common.cancel}</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <input
                      type="text"
                      disabled
                      value={geminiModelDisplayLabel}
                      className="w-full h-9 px-2.5 rounded-lg bg-surface-card/85 border border-outline/60 text-xs font-semibold text-on-surface disabled:opacity-100 cursor-default truncate"
                    />
                    <p className="text-[11px] text-on-surface-variant leading-snug break-words">
                      აქტიური ჯაჭვი: {activeGeminiChainLabel}
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Compact Read-Only Card: WhatsApp Avatars (API) */}
            {permissions.canManageWhatsApp && (
            <div
              data-testid="wa-avatar-settings-card"
              data-readonly={editingWaAvatar ? 'false' : 'true'}
              className="rounded-2xl bg-surface-variant/45 border border-outline/80 p-3.5 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-on-surface font-bold text-xs sm:text-[13px] min-w-0">
                  <ImageIcon className="w-4 h-4 text-primary-deep shrink-0" />
                  <span className="truncate">WhatsApp ავატარები (API)</span>
                </div>
                {!editingWaAvatar && (
                  <button
                    type="button"
                    data-testid="wa-avatar-edit-btn"
                    onClick={handleStartEditWaAvatar}
                    className="h-7 px-2.5 rounded-lg bg-surface-card border border-outline/80 hover:bg-primary-container hover:text-primary-deep text-on-surface text-[11px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer shrink-0"
                  >
                    <Pencil className="w-3 h-3 shrink-0" />
                    <span>{ka.common.edit}</span>
                  </button>
                )}
              </div>

              {editingWaAvatar ? (
                <div className="space-y-2.5">
                  <div>
                    <label
                      htmlFor="settings-wa-avatar-url"
                      className="block text-[11px] font-semibold text-on-surface-variant mb-1"
                    >
                      API სერვერის მისამართი
                    </label>
                    <input
                      id="settings-wa-avatar-url"
                      type="url"
                      data-no-ka="true"
                      value={draftWaAvatarUrl}
                      onChange={(e) => setDraftWaAvatarUrl(e.target.value)}
                      placeholder="https://ekonails-app.onrender.com"
                      className="w-full h-10 px-3 rounded-xl bg-surface-card border border-outline text-xs sm:text-sm text-on-surface focus:outline-none focus:border-primary-deep"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="settings-wa-avatar-key"
                      className="block text-[11px] font-semibold text-on-surface-variant mb-1"
                    >
                      API გასაღები (Key)
                    </label>
                    <input
                      id="settings-wa-avatar-key"
                      type="password"
                      data-no-ka="true"
                      autoComplete="off"
                      value={draftWaAvatarKey}
                      onChange={(e) => setDraftWaAvatarKey(e.target.value)}
                      placeholder="შეიყვანეთ API გასაღები..."
                      className="w-full h-10 px-3 rounded-xl bg-surface-card border border-outline text-xs sm:text-sm text-on-surface focus:outline-none focus:border-primary-deep"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2 pt-0.5">
                    <button
                      type="button"
                      data-testid="wa-avatar-save-btn"
                      onClick={handleSaveWaAvatar}
                      className="h-9 px-3 rounded-xl bg-[#9E5242] hover:bg-[#8A4436] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5 shrink-0" />
                      <span>{ka.common.save}</span>
                    </button>
                    <button
                      type="button"
                      data-testid="wa-avatar-cancel-btn"
                      onClick={handleCancelWaAvatar}
                      className="h-9 px-3 rounded-xl bg-surface-card hover:bg-surface-variant text-on-surface text-xs font-semibold inline-flex items-center justify-center gap-1.5 border border-outline transition-colors cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5 shrink-0" />
                      <span>{ka.common.cancel}</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-on-surface-variant mb-0.5">
                      API სერვერის მისამართი
                    </label>
                    <input
                      type="text"
                      disabled
                      value={settings.waAvatarApiUrl || 'არ არის მითითებული'}
                      className="w-full h-9 px-2.5 rounded-lg bg-surface-card/85 border border-outline/60 text-xs text-on-surface disabled:opacity-100 cursor-default truncate"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-on-surface-variant mb-0.5">
                      API გასაღები (Key)
                    </label>
                    <input
                      type="password"
                      disabled
                      value={settings.waAvatarApiKey ? '••••••••••••' : ''}
                      placeholder="არ არის მითითებული"
                      className="w-full h-9 px-2.5 rounded-lg bg-surface-card/85 border border-outline/60 text-xs text-on-surface placeholder:text-on-surface-variant/75 disabled:opacity-100 cursor-default"
                    />
                  </div>
                </div>
              )}
            </div>
            )}

            {/* Compact Read-Only Card: Administrators (Multi-Admin Management) */}
            {permissions.canManageAdmins && onSaveAdminEmails && (
              <div
                data-testid="admins-settings-card"
                data-readonly={editingAdmins ? 'false' : 'true'}
                className="rounded-2xl bg-surface-variant/45 border border-outline/80 p-3.5 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-on-surface font-bold text-xs sm:text-[13px] min-w-0">
                    <ShieldCheck className="w-4 h-4 text-primary-deep shrink-0" />
                    <span className="truncate">ადმინისტრატორები</span>
                  </div>
                  {!editingAdmins && (
                    <button
                      type="button"
                      onClick={() => {
                        setDraftAdminEmails(adminEmails);
                        setNewAdminEmailInput('');
                        setEditingAdmins(true);
                      }}
                      className="h-7 px-2.5 rounded-lg bg-surface-card border border-outline/80 hover:bg-primary-container hover:text-primary-deep text-on-surface text-[11px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer shrink-0"
                    >
                      <Pencil className="w-3 h-3 shrink-0" />
                      <span>{ka.common.edit}</span>
                    </button>
                  )}
                </div>

                <div className="space-y-1.5">
                  {/* Immutable Super Admin */}
                  <div className="flex items-center justify-between gap-2 rounded-xl bg-surface-card border border-outline/70 px-3 py-2 text-xs">
                    <span className="font-semibold text-on-surface truncate">
                      {SUPER_ADMIN_EMAIL}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-primary-deep shrink-0">
                      <Lock className="w-3 h-3" />
                      <span>შემქმნელი</span>
                    </span>
                  </div>

                  {/* Dynamic Admin Emails */}
                  {(editingAdmins ? draftAdminEmails : adminEmails).map((email) => (
                    <div
                      key={email}
                      className="flex items-center justify-between gap-2 rounded-xl bg-surface-card/85 border border-outline/60 px-3 py-2 text-xs"
                    >
                      <span className="text-on-surface truncate">{email}</span>
                      {editingAdmins ? (
                        <button
                          type="button"
                          onClick={() => handleRemoveDraftAdminEmail(email)}
                          className="p-1 rounded-lg text-conflict hover:bg-conflict-container cursor-pointer shrink-0"
                          title="წაშლა"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      ) : (
                        <span className="text-[11px] text-on-surface-variant shrink-0">ადმინი</span>
                      )}
                    </div>
                  ))}
                </div>

                {editingAdmins && (
                  <div className="space-y-2.5 pt-1">
                    <div className="flex gap-1.5">
                      <input
                        type="email"
                        value={newAdminEmailInput}
                        onChange={(e) => setNewAdminEmailInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddDraftAdminEmail();
                          }
                        }}
                        placeholder="დამატება: admin@gmail.com"
                        className="flex-1 min-w-0 h-9 px-3 rounded-xl bg-surface-card border border-outline text-xs text-on-surface focus:outline-none focus:border-primary-deep"
                      />
                      <button
                        type="button"
                        onClick={handleAddDraftAdminEmail}
                        className="h-9 px-3 rounded-xl bg-surface-card border border-outline hover:bg-surface-variant text-on-surface text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>დამატება</span>
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={savingAdmins}
                        onClick={() => void handleSaveAdmins()}
                        className="h-9 px-3 rounded-xl bg-[#9E5242] hover:bg-[#8A4436] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5 shrink-0" />
                        <span>{savingAdmins ? 'ინახება...' : ka.common.save}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDraftAdminEmails(adminEmails);
                          setNewAdminEmailInput('');
                          setEditingAdmins(false);
                        }}
                        className="h-9 px-3 rounded-xl bg-surface-card hover:bg-surface-variant text-on-surface text-xs font-semibold inline-flex items-center justify-center gap-1.5 border border-outline transition-colors cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5 shrink-0" />
                        <span>{ka.common.cancel}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Update Status / Check for Updates & Version History */}
            {permissions.canManageBackup && (
            <div className="space-y-2.5 pt-1">
              {updatePolicy.showManualCheckButton ? (
                <button
                  type="button"
                  disabled={checkingUpdate}
                  onClick={onCheckUpdate}
                  className="w-full h-11 rounded-2xl bg-surface-variant hover:bg-outline/60 text-on-surface text-sm font-semibold flex items-center justify-center gap-2 transition-colors border border-outline/60 cursor-pointer"
                >
                  <Download className="w-4 h-4 text-primary-deep" />
                  <span>
                    {checkingUpdate
                      ? ka.settings.checkingUpdates
                      : ka.settings.checkUpdatesBtn(effectiveVersion)}
                  </span>
                </button>
              ) : (
                <div className="space-y-2">
                  {updatePolicy.showWebUpToDateStatus && (
                    <div className="rounded-2xl bg-surface-variant/65 border border-outline/60 px-3.5 py-2.5 flex items-center justify-between gap-2.5">
                      <span className="text-xs font-medium text-on-surface leading-snug min-w-0">
                        {ka.settings.webVersionAutoUpdated}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full bg-fits-container text-on-fits-container text-[11px] font-semibold shrink-0 whitespace-nowrap">
                        {ka.settings.webVersionUpToDateBadge}
                      </span>
                    </div>
                  )}

                  {updatePolicy.showAndroidApkDownloadLink && (
                    <a
                      href={LATEST_RELEASE_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full h-10 rounded-xl bg-surface-card hover:bg-surface-variant/70 text-on-surface-variant hover:text-on-surface text-xs font-semibold flex items-center justify-between px-3.5 transition-colors border border-outline/80"
                    >
                      <span className="truncate">{ka.settings.downloadAndroidApkLink}</span>
                      <ExternalLink className="w-3.5 h-3.5 text-primary-deep shrink-0" />
                    </a>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={() => onNavigateSubPage('changelog')}
                className="w-full h-11 rounded-2xl bg-surface-card hover:bg-surface-variant/70 text-on-surface text-sm font-semibold flex items-center justify-between px-4 transition-colors border border-outline cursor-pointer"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <History className="w-4 h-4 text-primary-deep shrink-0" />
                  <span className="truncate">{ka.settings.changelogHistoryBtn}</span>
                </span>
                <ChevronRight className="w-4 h-4 text-on-surface-variant shrink-0" />
              </button>
            </div>
            )}
          </div>
        </section>
        </div>
      </div>
    </div>
  );
};
