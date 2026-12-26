import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bot,
  CalendarDays,
  Car,
  Check,
  CheckCircle2,
  Clock,
  Cloud,
  Copy,
  Database,
  Eye,
  FileText,
  Flower2,
  Globe,
  Image as ImageIcon,
  Loader2,
  Lock,
  LogIn,
  Mail,
  MessageCircle,
  Phone,
  Play,
  RotateCcw,
  Send,
  Server,
  Shield,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Stethoscope,
  Store,
  Tag,
  Trash2,
  UserCheck,
  UserCog,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  AdminPermissions,
  Appointment,
  Client,
  PublicAiConfig,
  PublicBooking,
  PublicSitePermissions,
  PublicSiteSettings,
  TelegramConfig,
  UserSettings,
} from '../types';
import {
  DEFAULT_ADMIN_PERMISSIONS,
  SUPER_ADMIN_EMAIL,
  sanitizePublicSitePermissions,
} from '../utils/cmsUtils';
import {
  clearDiagnosticErrors,
  getDiagnosticErrors,
} from '../services/diagnosticsBuffer';
import {
  DiagnosticCategory,
  DiagnosticStatus,
  loadLastDiagnosticsReportCloud,
  runSelfDiagnostics,
  saveLastDiagnosticsReportCloud,
  SelfDiagnosticsReport,
} from '../services/selfDiagnostics';

export interface SuperAdminPublicControlsPatch {
  showPricesOnPublicSite?: boolean;
  allowGuestBooking?: boolean;
  enablePublicAi?: boolean;
  publicPermissions?: PublicSitePermissions;
}

interface SuperAdminViewProps {
  permissions: AdminPermissions;
  siteSettings: PublicSiteSettings;
  publicAiConfig: PublicAiConfig;
  adminEmails: string[];
  previewAsRegularAdmin: boolean;
  onTogglePreviewAsRegularAdmin: () => void;
  onUpdatePermissions: (next: AdminPermissions) => Promise<void>;
  onUpdatePublicControls: (patch: SuperAdminPublicControlsPatch) => Promise<void>;
  appointments: Appointment[];
  clients: Client[];
  publicBookings: PublicBooking[];
  settings: UserSettings;
  preferredGeminiModel?: string;
  telegramConfig?: TelegramConfig | null;
}

interface PermissionToggleMeta {
  key: keyof AdminPermissions;
  title: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}

const WORK_PERMISSION_ITEMS: PermissionToggleMeta[] = [
  {
    key: 'canManageBookings',
    title: 'განრიგი და ჩანაწერები',
    description: 'განრიგისა და ჩანაწერების დამატება, რედაქტირება, გადატანა და წაშლა',
    icon: CalendarDays,
  },
  {
    key: 'canManageClients',
    title: 'მომხმარებლები',
    description: 'მომხმარებლების დამატება, რედაქტირება, წაშლა და ვიზიტების ისტორია',
    icon: Users,
  },
  {
    key: 'canManageServices',
    title: 'სერვისები და ფასები',
    description: 'პროცედურების, ხანგრძლივობისა და ფასების მართვა',
    icon: Flower2,
  },
  {
    key: 'canManageRestDays',
    title: 'დასვენების დღეები და სამუშაო საათები',
    description: 'დასვენების დღეებისა და ყოველდღიური სამუშაო გრაფიკის რედაქტირება',
    icon: Clock,
  },
  {
    key: 'canViewStats',
    title: 'სტატისტიკა',
    description: 'შემოსავლების, ხარჯებისა და ვიზიტების ანალიტიკის ნახვა',
    icon: BarChart3,
  },
  {
    key: 'canUseAdminChat',
    title: 'ეკოსთან ჩატი და ონლაინ/ოფლაინ',
    description: 'მომხმარებლებთან პირდაპირი ჩატი და ონლაინ/ოფლაინ გადამრთველი',
    icon: MessageCircle,
  },
];

const TECHNICAL_PERMISSION_ITEMS: PermissionToggleMeta[] = [
  {
    key: 'canManageSiteContent',
    title: 'საიტის მართვა',
    description: 'ტექსტები, ფოტოები, პოსტები და საჯარო საიტზე ფასების ჩვენება',
    icon: Globe,
  },
  {
    key: 'canManageGemini',
    title: 'Gemini AI პარამეტრები',
    description: 'Gemini API გასაღები, მოდელები, საჯარო AI და AI პარამეტრები',
    icon: Bot,
  },
  {
    key: 'canManageWhatsApp',
    title: 'WhatsApp Avatar API',
    description: 'WhatsApp Avatar API, QR და სერვერის პარამეტრები',
    icon: ImageIcon,
  },
  {
    key: 'canManageTelegram',
    title: 'Telegram მართვა',
    description: 'Telegram ბოტი, Chat ID და შეტყობინებების შაბლონები',
    icon: Send,
  },
  {
    key: 'canManageEmail',
    title: 'Brevo იმეილები',
    description: 'Brevo იმეილ შეტყობინებები და ადმინის ასლების მართვა',
    icon: Mail,
  },
  {
    key: 'canManageBackup',
    title: 'რეზერვი და APK განახლებები',
    description: 'Google Drive რეზერვი, სინქი, ტექნიკური იმპორტი და APK განახლებები',
    icon: Cloud,
  },
  {
    key: 'canManageTransport',
    title: 'ტრანსპორტი და საწყისი მისამართი',
    description: 'ტრანსპორტის, საწვავისა და საწყისი მისამართის ტექნიკური პარამეტრები',
    icon: Car,
  },
  {
    key: 'canManageAdmins',
    title: 'ადმინისტრატორების მართვა',
    description: 'ადმინისტრატორების დამატება და წაშლა',
    icon: UserCog,
  },
];

type PublicToggleKey =
  | 'enableOnlineBooking'
  | 'allowGuestBooking'
  | 'showPricesOnPublicSite'
  | 'enablePublicAi'
  | 'enableDirectChat'
  | 'enableCustomerAuth'
  | 'showAvailabilityOnPublicSite'
  | 'showDirectContacts';

interface PublicToggleMeta {
  key: PublicToggleKey;
  title: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}

const PUBLIC_SITE_PERMISSION_ITEMS: PublicToggleMeta[] = [
  {
    key: 'enableOnlineBooking',
    title: 'ონლაინ ჩანაწერი და კალათა',
    description: 'გამორთვისას საიტი მუშაობს ვიტრინის რეჟიმში — იმალება კალათა და ჩაწერის ფორმები',
    icon: ShoppingBag,
  },
  {
    key: 'allowGuestBooking',
    title: 'სტუმრისთვის ჩაწერის უფლება',
    description: 'გამორთვისას ჩაწერა შეუძლიათ მხოლოდ ავტორიზებულ მომხმარებლებს',
    icon: UserCheck,
  },
  {
    key: 'showPricesOnPublicSite',
    title: 'ფასების ჩვენება საიტზე',
    description: 'ფასების ჩვენება ან დამალვა სერვისებზე, კალათასა და AI კონსულტანტში',
    icon: Tag,
  },
  {
    key: 'enablePublicAi',
    title: 'AI კონსულტანტი საიტზე',
    description: 'საჯარო AI კონსულტანტის ტაბის ჩვენება და სინქრონიზაცია AI პარამეტრებთან',
    icon: Bot,
  },
  {
    key: 'enableDirectChat',
    title: 'ეკოსთან ჩატი',
    description: 'მომხმარებლებთან პირდაპირი მიმოწერის ტაბი საჯარო საიტის ვიჯეტში',
    icon: MessageCircle,
  },
  {
    key: 'enableCustomerAuth',
    title: 'შესვლა, რეგისტრაცია და კაბინეტი',
    description: 'ავტორიზაციის ღილაკები და მომხმარებლის პირადი კაბინეტი საიტზე',
    icon: LogIn,
  },
  {
    key: 'showAvailabilityOnPublicSite',
    title: 'თავისუფალი დროები და დასვენების დღეები',
    description: 'საჯარო კალენდარში თავისუფალი სლოტებისა და დასვენების დღეების ჩვენება',
    icon: CalendarDays,
  },
  {
    key: 'showDirectContacts',
    title: 'საკონტაქტო ღილაკები',
    description: 'პირდაპირი დაკავშირებისა და საკონტაქტო ღილაკების ჩვენება საიტზე',
    icon: Phone,
  },
];

async function copyTextWithFallback(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to Android WebView textarea fallback
    }
  }

  if (typeof document === 'undefined' || !document.body) return false;
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', 'true');
  textarea.style.position = 'fixed';
  textarea.style.top = '-9999px';
  textarea.style.left = '-9999px';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);

  try {
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, textarea.value.length);
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    document.body.removeChild(textarea);
  }
}

function getCategoryIcon(category: DiagnosticCategory): React.ComponentType<{ className?: string }> {
  switch (category) {
    case 'firebase':
      return Database;
    case 'integrity':
      return Activity;
    case 'backend':
      return Server;
    case 'gemini':
      return Bot;
    case 'runtime':
      return Smartphone;
  }
}

function getStatusBadgeClasses(status: DiagnosticStatus): {
  cardBorder: string;
  pillBg: string;
  dot: string;
  label: string;
} {
  if (status === 'ok') {
    return {
      cardBorder: 'border-emerald-200/80 dark:border-emerald-900/60',
      pillBg: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300',
      dot: '🟢',
      label: 'გამართული',
    };
  }
  if (status === 'warn') {
    return {
      cardBorder: 'border-amber-200/90 dark:border-amber-900/60',
      pillBg: 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300',
      dot: '🟡',
      label: 'ყურადღება',
    };
  }
  return {
    cardBorder: 'border-rose-200/90 dark:border-rose-900/60',
    pillBg: 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300',
    dot: '🔴',
    label: 'ხარვეზი',
  };
}

export const SuperAdminView: React.FC<SuperAdminViewProps> = ({
  permissions,
  siteSettings,
  publicAiConfig,
  adminEmails,
  previewAsRegularAdmin,
  onTogglePreviewAsRegularAdmin,
  onUpdatePermissions,
  onUpdatePublicControls,
  appointments,
  clients,
  publicBookings,
  settings,
  preferredGeminiModel,
  telegramConfig,
}) => {
  const [activeSection, setActiveSection] = useState<'permissions' | 'diagnostics'>('permissions');
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [confirmShowcasePreset, setConfirmShowcasePreset] = useState(false);

  // Self-diagnostics state
  const [diagRunning, setDiagRunning] = useState(false);
  const [diagStageLabel, setDiagStageLabel] = useState('');
  const [diagProgress, setDiagProgress] = useState(0);
  const [diagReport, setDiagReport] = useState<SelfDiagnosticsReport | null>(null);
  const [diagCopyState, setDiagCopyState] = useState<'idle' | 'copied' | 'error'>('idle');
  const [diagCloudLoading, setDiagCloudLoading] = useState(false);
  const [diagCloudSaved, setDiagCloudSaved] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [logModalOpen, setLogModalOpen] = useState(false);
  const [bufferVersion, setBufferVersion] = useState(0);
  const cloudFetchAttemptedRef = useRef(false);
  const logTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const liveBufferErrors = diagReport ? diagReport.runtimeErrors : getDiagnosticErrors();
  void bufferVersion;

  // Auto-load the latest cross-device sanitized report when opening the Diagnostics tab
  useEffect(() => {
    if (
      activeSection !== 'diagnostics' ||
      previewAsRegularAdmin ||
      diagReport ||
      cloudFetchAttemptedRef.current
    ) {
      return;
    }
    cloudFetchAttemptedRef.current = true;
    let cancelled = false;
    setDiagCloudLoading(true);
    void loadLastDiagnosticsReportCloud()
      .then((cloudReport) => {
        if (!cancelled && cloudReport) {
          setDiagReport((prev) => prev || cloudReport);
        }
      })
      .finally(() => {
        if (!cancelled) setDiagCloudLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeSection, previewAsRegularAdmin, diagReport]);

  // Close log viewer modal on Escape
  useEffect(() => {
    if (!logModalOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setLogModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [logModalOpen]);

  const publicPerms = sanitizePublicSitePermissions(siteSettings.publicPermissions);

  const publicToggleValues: Record<PublicToggleKey, boolean> = {
    enableOnlineBooking: publicPerms.enableOnlineBooking,
    allowGuestBooking: siteSettings.allowGuestBooking === true,
    showPricesOnPublicSite: siteSettings.showPricesOnPublicSite === true,
    enablePublicAi: publicAiConfig.enabled !== false,
    enableDirectChat: publicPerms.enableDirectChat,
    enableCustomerAuth: publicPerms.enableCustomerAuth,
    showAvailabilityOnPublicSite: publicPerms.showAvailabilityOnPublicSite,
    showDirectContacts: publicPerms.showDirectContacts,
  };

  const workEnabledCount = WORK_PERMISSION_ITEMS.filter((item) => permissions[item.key]).length;
  const techEnabledCount = TECHNICAL_PERMISSION_ITEMS.filter(
    (item) => permissions[item.key]
  ).length;
  const publicEnabledCount = PUBLIC_SITE_PERMISSION_ITEMS.filter(
    (item) => publicToggleValues[item.key]
  ).length;

  const isShowcaseModeActive =
    !publicToggleValues.enableOnlineBooking &&
    !publicToggleValues.allowGuestBooking &&
    !publicToggleValues.enablePublicAi &&
    !publicToggleValues.enableDirectChat;

  const isDefaultConfig = (
    Object.keys(DEFAULT_ADMIN_PERMISSIONS) as Array<keyof AdminPermissions>
  ).every((k) => permissions[k] === DEFAULT_ADMIN_PERMISSIONS[k]);

  const handleToggle = async (key: keyof AdminPermissions) => {
    if (savingKey) return;
    setSavingKey(key);
    try {
      await onUpdatePermissions({
        ...permissions,
        [key]: !permissions[key],
      });
    } finally {
      setSavingKey(null);
    }
  };

  const handlePublicToggle = async (key: PublicToggleKey) => {
    if (savingKey) return;
    setSavingKey(`pub:${key}`);
    setConfirmShowcasePreset(false);
    try {
      const nextVal = !publicToggleValues[key];
      if (key === 'showPricesOnPublicSite') {
        await onUpdatePublicControls({ showPricesOnPublicSite: nextVal });
      } else if (key === 'allowGuestBooking') {
        await onUpdatePublicControls({ allowGuestBooking: nextVal });
      } else if (key === 'enablePublicAi') {
        await onUpdatePublicControls({ enablePublicAi: nextVal });
      } else {
        await onUpdatePublicControls({
          publicPermissions: {
            ...publicPerms,
            [key]: nextVal,
          },
        });
      }
    } finally {
      setSavingKey(null);
    }
  };

  const handleApplyShowcasePreset = async () => {
    if (savingKey) return;
    setSavingKey('pub:__showcase__');
    setConfirmShowcasePreset(false);
    try {
      await onUpdatePublicControls({
        allowGuestBooking: false,
        enablePublicAi: false,
        publicPermissions: {
          ...publicPerms,
          enableOnlineBooking: false,
          enableDirectChat: false,
        },
      });
    } finally {
      setSavingKey(null);
    }
  };

  const handleResetDefaults = async () => {
    if (savingKey || isDefaultConfig) return;
    setSavingKey('__reset__');
    try {
      await onUpdatePermissions({ ...DEFAULT_ADMIN_PERMISSIONS });
    } finally {
      setSavingKey(null);
    }
  };

  const handleRunDiagnostics = async () => {
    if (diagRunning || previewAsRegularAdmin) return;
    setDiagRunning(true);
    setDiagCopyState('idle');
    setDiagCloudSaved('idle');
    setDiagProgress(5);
    setDiagStageLabel('მიმდინარეობს დიაგნოსტიკის დაწყება...');
    try {
      const report = await runSelfDiagnostics({
        appointments,
        clients,
        publicBookings,
        settings,
        preferredGeminiModel,
        telegramConfig,
        onProgress: (label, percent) => {
          setDiagStageLabel(label);
          setDiagProgress(percent);
        },
      });
      setDiagReport(report);
      // Persist sanitized snapshot in Firestore for cross-device access (non-blocking)
      setDiagCloudSaved('saving');
      void saveLastDiagnosticsReportCloud(report).then((ok) => {
        setDiagCloudSaved(ok ? 'saved' : 'error');
      });
    } finally {
      setDiagRunning(false);
    }
  };

  const handleCopyMarkdownLog = async () => {
    if (!diagReport) return;
    const ok = await copyTextWithFallback(diagReport.markdownReport);
    setDiagCopyState(ok ? 'copied' : 'error');
    window.setTimeout(() => setDiagCopyState('idle'), 2600);
  };

  const handleSelectAllLogText = () => {
    const el = logTextareaRef.current;
    if (!el) return;
    el.focus();
    el.select();
    try {
      el.setSelectionRange(0, el.value.length);
    } catch {
      // Ignore selection range errors in restricted browsers
    }
  };

  const handleClearErrorBuffer = () => {
    clearDiagnosticErrors();
    setBufferVersion((v) => v + 1);
    if (diagReport) {
      setDiagReport({
        ...diagReport,
        runtimeErrors: [],
      });
    }
  };

  const renderToggleList = (items: PermissionToggleMeta[], options?: { alwaysEnabled?: boolean }) => (
    <div className="divide-y divide-outline/65">
      {items.map((item) => {
        const Icon = item.icon;
        const lockedOn = options?.alwaysEnabled === true;
        const checked = lockedOn ? true : permissions[item.key];
        const busy = savingKey === item.key || savingKey === '__reset__';
        return (
          <div
            key={item.key}
            className="py-3.5 first:pt-1 last:pb-1 flex items-center justify-between gap-3.5"
          >
            <div className="flex items-start gap-3 min-w-0 flex-1">
              <div
                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5 transition-colors ${
                  checked
                    ? 'bg-primary-container text-primary-deep'
                    : 'bg-surface-variant text-on-surface-variant'
                }`}
              >
                <Icon className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13.5px] font-bold text-on-surface leading-snug">
                    {item.title}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                      checked
                        ? 'bg-fits-container text-on-fits-container'
                        : 'bg-surface-variant text-on-surface-variant'
                    }`}
                  >
                    {lockedOn ? 'მუდმივად ჩართული' : checked ? 'ჩართულია' : 'დამალულია'}
                  </span>
                </div>
                <p className="text-xs text-on-surface-variant leading-relaxed mt-0.5">
                  {item.description}
                </p>
              </div>
            </div>

            {lockedOn ? (
              <span
                data-testid={`super-admin-perm-${item.key}`}
                aria-label={`${item.title} — მუდმივად ჩართული`}
                className="px-2.5 py-1 rounded-xl bg-fits-container/80 text-on-fits-container text-[11px] font-bold shrink-0 select-none"
              >
                მუდმივად ჩართული
              </span>
            ) : (
              <button
                type="button"
                role="switch"
                aria-checked={checked}
                aria-label={item.title}
                data-testid={`super-admin-perm-${item.key}`}
                disabled={busy}
                onClick={() => void handleToggle(item.key)}
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-primary/40 ${
                  checked ? 'bg-[#9E5242]' : 'bg-outline'
                } ${busy ? 'cursor-wait opacity-60' : 'cursor-pointer'}`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${
                    checked ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );

  const renderPublicToggleList = (items: PublicToggleMeta[]) => (
    <div className="divide-y divide-outline/65">
      {items.map((item) => {
        const Icon = item.icon;
        const checked = publicToggleValues[item.key];
        const busy = savingKey === `pub:${item.key}` || savingKey === 'pub:__showcase__';
        return (
          <div
            key={item.key}
            className="py-3.5 first:pt-1 last:pb-1 flex items-center justify-between gap-3.5"
          >
            <div className="flex items-start gap-3 min-w-0 flex-1">
              <div
                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5 transition-colors ${
                  checked
                    ? 'bg-primary-container text-primary-deep'
                    : 'bg-surface-variant text-on-surface-variant'
                }`}
              >
                <Icon className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13.5px] font-bold text-on-surface leading-snug">
                    {item.title}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                      checked
                        ? 'bg-fits-container text-on-fits-container'
                        : 'bg-surface-variant text-on-surface-variant'
                    }`}
                  >
                    {checked ? 'ჩართულია' : 'დამალულია'}
                  </span>
                </div>
                <p className="text-xs text-on-surface-variant leading-relaxed mt-0.5">
                  {item.description}
                </p>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={checked}
              aria-label={item.title}
              data-testid={`super-admin-public-${item.key}`}
              disabled={busy}
              onClick={() => void handlePublicToggle(item.key)}
              className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-primary/40 ${
                checked ? 'bg-[#9E5242]' : 'bg-outline'
              } ${busy ? 'cursor-wait opacity-60' : 'cursor-pointer'}`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${
                  checked ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="space-y-4 md:space-y-5 max-w-7xl mx-auto min-w-0 max-w-full pb-[max(1.25rem,env(safe-area-inset-bottom))]">
      {/* Header Banner + Live Preview Switch */}
      <section className="rounded-3xl md:rounded-2xl bg-surface-card border border-outline p-4 sm:p-5 shadow-[0_1px_2px_rgba(44,34,30,0.04)] space-y-4 min-w-0 max-w-full overflow-hidden">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <div className="w-10 h-10 rounded-2xl bg-[#F9EDE9] dark:bg-[#2B1F1B] text-[#9E5242] dark:text-[#F2B5A7] flex items-center justify-center shrink-0">
                <Shield className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h1 className="text-lg sm:text-xl font-extrabold tracking-tight text-on-surface leading-tight">
                  სუპერ ადმინი
                </h1>
                <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#9E5242] dark:text-[#F2B5A7] break-all">
                    <Lock className="w-3 h-3 shrink-0" />
                    <span>{SUPER_ADMIN_EMAIL}</span>
                  </span>
                  <span className="text-[11px] text-on-surface-variant">
                    · სრული წვდომა (100%, შეუზღუდავი)
                  </span>
                </div>
              </div>
            </div>
            <p className="text-xs sm:text-[13px] text-on-surface-variant leading-relaxed">
              მართეთ ჩვეულებრივი ადმინისა და საჯარო საიტის უფლებები რეალურ დროში და შეამოწმეთ ეკოNail-ის სისტემური გამართულობა წაკითხვის რეჟიმში.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="super-admin-preview-toggle-btn"
              onClick={onTogglePreviewAsRegularAdmin}
              className="h-11 px-4 rounded-xl bg-[#9E5242] hover:bg-[#8A4436] text-white text-xs sm:text-[13px] font-bold inline-flex items-center justify-center gap-2 shadow-[0_2px_10px_rgba(158,82,66,0.28)] active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap"
            >
              <Eye className="w-4 h-4 shrink-0" />
              <span>
                {previewAsRegularAdmin
                  ? 'დაბრუნება სუპერ ადმინზე'
                  : 'ადმინის ხედით ნახვა'}
              </span>
            </button>

            {activeSection === 'permissions' && (
              <button
                type="button"
                disabled={isDefaultConfig || Boolean(savingKey)}
                onClick={() => void handleResetDefaults()}
                title="სტანდარტულ უფლებებზე დაბრუნება"
                className="h-11 px-3.5 rounded-xl bg-surface-variant hover:bg-outline/60 text-on-surface text-xs font-semibold inline-flex items-center justify-center gap-1.5 border border-outline/70 transition-colors disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                <span>სტანდარტული</span>
              </button>
            )}
          </div>
        </div>

        {/* Section Tabs: Responsive 2-column grid on narrow mobile/APK so Diagnostics never clips */}
        <div className="pt-3 border-t border-outline/70 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 min-w-0">
          <div
            className={`${
              !previewAsRegularAdmin
                ? 'grid grid-cols-2 sm:inline-flex'
                : 'inline-flex'
            } w-full sm:w-auto rounded-2xl bg-surface-variant p-1 gap-1.5 sm:gap-1 self-stretch sm:self-start min-w-0`}
          >
            <button
              type="button"
              onClick={() => setActiveSection('permissions')}
              className={`min-w-0 h-9 px-2.5 sm:px-3.5 rounded-xl text-[11.5px] sm:text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                activeSection === 'permissions'
                  ? 'bg-surface-card text-[#9E5242] dark:text-[#F2B5A7] shadow-xs border border-outline/70'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">უფლებების მართვა</span>
            </button>

            {!previewAsRegularAdmin && (
              <button
                type="button"
                data-testid="super-admin-diagnostics-tab"
                onClick={() => setActiveSection('diagnostics')}
                className={`min-w-0 h-9 px-2.5 sm:px-3.5 rounded-xl text-[11.5px] sm:text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  activeSection === 'diagnostics'
                    ? 'bg-surface-card text-[#9E5242] dark:text-[#F2B5A7] shadow-xs border border-outline/70'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                <Stethoscope className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">თვითდიაგნოსტიკა</span>
                {diagReport && diagReport.counts.fail > 0 && (
                  <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold inline-flex items-center justify-center tabular-nums shrink-0">
                    {diagReport.counts.fail}
                  </span>
                )}
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs min-w-0">
            <span className="inline-flex items-center gap-1.5 font-bold text-on-surface shrink-0">
              <ShieldCheck className="w-4 h-4 text-primary-deep shrink-0" />
              <span>ადმინები ({adminEmails.length}):</span>
            </span>
            {adminEmails.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                {adminEmails.map((email) => (
                  <span
                    key={email}
                    className="px-2.5 py-0.5 rounded-lg bg-surface-variant border border-outline/70 text-[11px] font-medium text-on-surface truncate max-w-full sm:max-w-[200px]"
                  >
                    {email}
                  </span>
                ))}
              </div>
            ) : (
              <span className="text-on-surface-variant">დამატებითი ადმინი არ არის</span>
            )}
          </div>
        </div>
      </section>

      {/* ================= SECTION 1: PERMISSIONS (3 RESPONSIVE CARDS) ================= */}
      {activeSection === 'permissions' && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 md:gap-5 items-start">
          {/* Card 1: Work / Nails Permissions */}
          <section className="rounded-3xl md:rounded-2xl bg-surface-card border border-outline p-4 sm:p-5 shadow-[0_1px_2px_rgba(44,34,30,0.04)] space-y-3 min-w-0">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-outline/70">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#9E5242] dark:text-[#F2B5A7] shrink-0" />
                  <h2 className="text-[15px] font-extrabold text-on-surface">
                    სამუშაო უფლებები
                  </h2>
                </div>
                <p className="text-[11.5px] text-on-surface-variant mt-0.5">
                  ყოველდღიური საქმიანობა · სტანდარტულად ჩართულია ადმინისთვის
                </p>
              </div>
              <span className="px-2.5 py-1 rounded-xl bg-fits-container text-on-fits-container text-[11px] font-bold tabular-nums shrink-0">
                {WORK_PERMISSION_ITEMS.length} / {WORK_PERMISSION_ITEMS.length}
              </span>
            </div>

            {renderToggleList(WORK_PERMISSION_ITEMS, { alwaysEnabled: true })}
          </section>

          {/* Card 2: Technical / Site Permissions */}
          <section className="rounded-3xl md:rounded-2xl bg-surface-card border border-outline p-4 sm:p-5 shadow-[0_1px_2px_rgba(44,34,30,0.04)] space-y-3 min-w-0">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-outline/70">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Shield className="w-4 h-4 text-primary-deep shrink-0" />
                  <h2 className="text-[15px] font-extrabold text-on-surface">
                    ტექნიკური / საიტის უფლებები
                  </h2>
                </div>
                <p className="text-[11.5px] text-on-surface-variant mt-0.5">
                  სისტემური პარამეტრები · სტანდარტულად მხოლოდ სუპერ ადმინისთვის
                </p>
              </div>
              <span className="px-2.5 py-1 rounded-xl bg-surface-variant text-on-surface-variant text-[11px] font-bold tabular-nums shrink-0">
                {techEnabledCount} / {TECHNICAL_PERMISSION_ITEMS.length}
              </span>
            </div>

            {renderToggleList(TECHNICAL_PERMISSION_ITEMS)}
          </section>

          {/* Card 3: Public Website / Customers Permissions */}
          <section
            data-testid="super-admin-public-site-card"
            className="md:col-span-2 xl:col-span-1 rounded-3xl md:rounded-2xl bg-surface-card border border-outline p-4 sm:p-5 shadow-[0_1px_2px_rgba(44,34,30,0.04)] space-y-3 min-w-0"
          >
            <div className="space-y-2.5 pb-3 border-b border-outline/70">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Globe className="w-4 h-4 text-[#9E5242] dark:text-[#F2B5A7] shrink-0" />
                    <h2 className="text-[15px] font-extrabold text-on-surface leading-snug">
                      საჯარო საიტი / მომხმარებლები
                    </h2>
                  </div>
                  <p className="text-[11.5px] text-on-surface-variant mt-0.5">
                    აკონტროლეთ რას ხედავენ სტუმრები და რეგისტრირებული მომხმარებლები
                  </p>
                </div>
                <span className="px-2.5 py-1 rounded-xl bg-fits-container text-on-fits-container text-[11px] font-bold tabular-nums shrink-0">
                  {publicEnabledCount} / {PUBLIC_SITE_PERMISSION_ITEMS.length}
                </span>
              </div>

              {/* 1-Tap Showcase Mode Preset */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                {!confirmShowcasePreset ? (
                  <button
                    type="button"
                    data-testid="super-admin-showcase-preset-btn"
                    disabled={Boolean(savingKey) || isShowcaseModeActive}
                    onClick={() => setConfirmShowcasePreset(true)}
                    className={`h-8 px-3 rounded-xl text-[11.5px] font-bold inline-flex items-center gap-1.5 border transition-colors cursor-pointer disabled:cursor-not-allowed ${
                      isShowcaseModeActive
                        ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900/60 opacity-85'
                        : 'bg-[#F9EDE9] dark:bg-[#2B1F1B] hover:bg-[#F3DDD6] dark:hover:bg-[#382722] text-[#9E5242] dark:text-[#F2B5A7] border-[#E7CFC6] dark:border-[#4A342E]'
                    }`}
                  >
                    <Store className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {isShowcaseModeActive ? 'ვიტრინის რეჟიმი აქტიურია' : 'ვიტრინის რეჟიმი'}
                    </span>
                  </button>
                ) : (
                  <div className="w-full rounded-xl bg-[#FAF4F1] dark:bg-[#241B18] border border-[#E7CFC6] dark:border-[#4A342E] p-2.5 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11.5px] font-bold text-on-surface">
                      გამოირთოს ჩაწერა, სტუმარი, AI და ჩატი?
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={Boolean(savingKey)}
                        onClick={() => void handleApplyShowcasePreset()}
                        className="h-7 px-2.5 rounded-lg bg-[#9E5242] hover:bg-[#8A4436] text-white text-[11px] font-bold cursor-pointer"
                      >
                        კი, ჩართვა
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmShowcasePreset(false)}
                        className="h-7 px-2.5 rounded-lg bg-surface-variant text-on-surface text-[11px] font-semibold cursor-pointer"
                      >
                        გაუქმება
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {renderPublicToggleList(PUBLIC_SITE_PERMISSION_ITEMS)}
          </section>
        </div>
      )}

      {/* ================= SECTION 2: READ-ONLY SELF-DIAGNOSTICS ================= */}
      {activeSection === 'diagnostics' && !previewAsRegularAdmin && (
        <div className="space-y-4 md:space-y-5" data-testid="super-admin-diagnostics-panel">
          {/* Controls & Privacy Card */}
          <section className="rounded-3xl md:rounded-2xl bg-surface-card border border-outline p-4 sm:p-5 shadow-[0_1px_2px_rgba(44,34,30,0.04)] space-y-4">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3.5">
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2">
                  <div className="w-9 h-9 rounded-xl bg-primary-container text-primary-deep flex items-center justify-center shrink-0">
                    <Stethoscope className="w-4.5 h-4.5" />
                  </div>
                  <div>
                    <h2 className="text-[15px] sm:text-base font-extrabold text-on-surface leading-tight">
                      თვითდიაგნოსტიკა (მხოლოდ წაკითხვის რეჟიმი)
                    </h2>
                    <p className="text-xs text-on-surface-variant mt-0.5">
                      ამოწმებს Firestore-ს, მონაცემთა მთლიანობას, Render სერვერს, Gemini AI-ს და APK/UI გარემოს მონაცემების შეცვლის გარეშე.
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  data-testid="diagnostics-run-btn"
                  disabled={diagRunning}
                  onClick={() => void handleRunDiagnostics()}
                  className="h-11 px-4 rounded-xl bg-[#9E5242] hover:bg-[#8A4436] text-white text-xs sm:text-[13px] font-bold inline-flex items-center justify-center gap-2 shadow-[0_2px_10px_rgba(158,82,66,0.28)] active:scale-[0.98] transition-all disabled:opacity-65 cursor-pointer whitespace-nowrap"
                >
                  {diagRunning ? (
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  ) : (
                    <Play className="w-4 h-4 shrink-0" />
                  )}
                  <span>{diagRunning ? 'მიმდინარეობს...' : 'დიაგნოსტიკის გაშვება'}</span>
                </button>

                <button
                  type="button"
                  data-testid="diagnostics-copy-log-btn"
                  disabled={!diagReport || diagRunning}
                  onClick={() => void handleCopyMarkdownLog()}
                  className={`h-11 px-4 rounded-xl text-xs sm:text-[13px] font-bold inline-flex items-center justify-center gap-2 border transition-all disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap ${
                    diagCopyState === 'copied'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-surface-variant hover:bg-outline/60 text-on-surface border-outline'
                  }`}
                >
                  {diagCopyState === 'copied' ? (
                    <Check className="w-4 h-4 shrink-0" />
                  ) : (
                    <Copy className="w-4 h-4 shrink-0" />
                  )}
                  <span>
                    {diagCopyState === 'copied'
                      ? 'ლოგი დაკოპირდა!'
                      : diagCopyState === 'error'
                        ? 'კოპირება ვერ მოხერხდა'
                        : 'ლოგის კოპირება'}
                  </span>
                </button>

                <button
                  type="button"
                  data-testid="diagnostics-view-log-btn"
                  disabled={!diagReport || diagRunning}
                  onClick={() => setLogModalOpen(true)}
                  className="h-11 px-4 rounded-xl bg-surface-variant hover:bg-outline/60 text-on-surface border border-outline text-xs sm:text-[13px] font-bold inline-flex items-center justify-center gap-2 transition-all disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                >
                  <FileText className="w-4 h-4 shrink-0" />
                  <span>ლოგის ნახვა</span>
                </button>
              </div>
            </div>

            {/* Cloud Loading Banner (on initial open across devices) */}
            {diagCloudLoading && !diagReport && !diagRunning && (
              <div className="flex items-center gap-2 rounded-2xl bg-surface-variant/75 border border-outline/70 px-3.5 py-2.5 text-xs font-medium text-on-surface-variant">
                <Loader2 className="w-4 h-4 animate-spin text-primary-deep shrink-0" />
                <span>იტვირთება ბოლო შენახული დიაგნოსტიკის ანგარიში...</span>
              </div>
            )}

            {/* Live Progress Bar */}
            {diagRunning && (
              <div className="rounded-2xl bg-primary-container/50 border border-primary/25 p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs font-bold text-primary-deep">
                  <span className="truncate">{diagStageLabel}</span>
                  <span className="tabular-nums shrink-0">{diagProgress}%</span>
                </div>
                <div className="w-full h-2 rounded-full bg-surface-card overflow-hidden border border-outline/60">
                  <div
                    className="h-full rounded-full bg-[#9E5242] transition-all duration-300"
                    style={{ width: `${Math.max(8, Math.min(100, diagProgress))}%` }}
                  />
                </div>
              </div>
            )}

            {/* Privacy Note */}
            <div className="flex items-center gap-2 rounded-xl bg-surface-variant/75 border border-outline/70 px-3 py-2 text-[11.5px] text-on-surface-variant">
              <Lock className="w-3.5 h-3.5 text-primary-deep shrink-0" />
              <span>
                ლოგში არ ხვდება API გასაღებები, ტოკენები და მომხმარებლების პირადი მონაცემები.
              </span>
            </div>

            {/* Summary Metrics Bar + Last Run Cross-Device Info */}
            {diagReport && (
              <div className="pt-1 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200/80 dark:border-rose-900/60 font-bold tabular-nums">
                    <span>🔴 კრიტიკული: {diagReport.counts.fail}</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200/80 dark:border-amber-900/60 font-bold tabular-nums">
                    <span>🟡 ყურადღება: {diagReport.counts.warn}</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-900/60 font-bold tabular-nums">
                    <span>🟢 გამართული: {diagReport.counts.ok}</span>
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-on-surface-variant tabular-nums">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-surface-variant border border-outline/70 text-on-surface font-semibold">
                    <Cloud className="w-3 h-3 text-primary-deep shrink-0" />
                    <span>
                      ბოლო გაშვება: {diagReport.generatedAtLabelKa} ·{' '}
                      {diagReport.environment.deviceLabel || diagReport.environment.platformLabelKa}
                    </span>
                  </span>
                  <span>
                    · {diagReport.totalDurationMs} ms · v{diagReport.environment.appVersion}
                  </span>
                  {diagReport.source === 'cloud' && (
                    <span className="px-1.5 py-0.5 rounded-md bg-primary-container/70 text-primary-deep text-[10px] font-bold">
                      ღრუბლიდან
                    </span>
                  )}
                  {diagReport.source === 'live' && diagCloudSaved === 'saved' && (
                    <span className="px-1.5 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
                      შენახულია ღრუბელში
                    </span>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* AI / System Verdict Card */}
          {diagReport && (
            <section
              data-testid="diagnostics-verdict-card"
              className="rounded-3xl md:rounded-2xl bg-surface-card border border-outline p-4 sm:p-5 shadow-[0_1px_2px_rgba(44,34,30,0.04)] space-y-3.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-outline/70">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#9E5242] dark:text-[#F2B5A7] shrink-0" />
                  <h3 className="text-[15px] font-extrabold text-on-surface">
                    AI / სისტემის დასკვნა
                  </h3>
                </div>
                <span className="px-2.5 py-0.5 rounded-lg bg-surface-variant border border-outline/70 text-[11px] font-semibold text-on-surface-variant">
                  {diagReport.aiVerdictSource === 'gemini'
                    ? `Gemini AI (${diagReport.aiVerdictModel || 'auto'})`
                    : 'სისტემური წესების დასკვნა'}
                </span>
              </div>

              {diagReport.aiVerdict && (
                <div className="rounded-2xl bg-[#FAF4F1] dark:bg-[#231B18] border border-[#E7CFC6] dark:border-[#42302A] p-3.5 text-xs sm:text-[13px] text-on-surface leading-relaxed whitespace-pre-line">
                  {diagReport.aiVerdict}
                </div>
              )}

              {/* Structured Deterministic Breakdown */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="rounded-2xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200/80 dark:border-rose-900/50 p-3 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-xs font-extrabold text-rose-700 dark:text-rose-300">
                    <XCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>კრიტიკული</span>
                  </div>
                  <ul className="space-y-1 text-[11.5px] text-on-surface-variant leading-relaxed">
                    {diagReport.deterministicVerdict.critical.map((item, idx) => (
                      <li key={idx} className="break-words">
                        • {item}
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-2xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/50 p-3 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-xs font-extrabold text-amber-800 dark:text-amber-300">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>გასაუმჯობესებელი</span>
                  </div>
                  <ul className="space-y-1 text-[11.5px] text-on-surface-variant leading-relaxed">
                    {diagReport.deterministicVerdict.improvements.map((item, idx) => (
                      <li key={idx} className="break-words">
                        • {item}
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-900/50 p-3 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-xs font-extrabold text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>გამართული</span>
                  </div>
                  <ul className="space-y-1 text-[11.5px] text-on-surface-variant leading-relaxed">
                    {diagReport.deterministicVerdict.healthy.map((item, idx) => (
                      <li key={idx} className="break-words">
                        • {item}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </section>
          )}

          {/* Individual Live Check Cards */}
          {diagReport && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {diagReport.checks.map((check) => {
                const badge = getStatusBadgeClasses(check.status);
                const CatIcon = getCategoryIcon(check.category);
                return (
                  <article
                    key={check.id}
                    data-testid={`diag-check-${check.id}`}
                    className={`rounded-2xl bg-surface-card border p-4 shadow-[0_1px_2px_rgba(44,34,30,0.03)] space-y-2.5 ${badge.cardBorder}`}
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-xl bg-surface-variant text-on-surface-variant flex items-center justify-center shrink-0 mt-0.5">
                          <CatIcon className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <span className="text-[10.5px] font-bold uppercase tracking-wide text-on-surface-variant">
                            {check.categoryLabelKa}
                          </span>
                          <h4 className="text-[13.5px] font-bold text-on-surface leading-snug">
                            {check.titleKa}
                          </h4>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {check.latencyMs !== null && (
                          <span className="px-2 py-0.5 rounded-lg bg-surface-variant text-[10.5px] font-semibold text-on-surface-variant tabular-nums">
                            {check.latencyMs} ms
                          </span>
                        )}
                        <span
                          className={`px-2 py-0.5 rounded-lg text-[10.5px] font-bold whitespace-nowrap ${badge.pillBg}`}
                        >
                          {badge.dot} {badge.label}
                        </span>
                      </div>
                    </div>

                    <p className="text-xs text-on-surface-variant leading-relaxed break-words">
                      {check.summaryKa}
                    </p>
                  </article>
                );
              })}
            </div>
          )}

          {/* Sanitized Runtime Error Buffer Card */}
          <section className="rounded-3xl md:rounded-2xl bg-surface-card border border-outline p-4 sm:p-5 shadow-[0_1px_2px_rgba(44,34,30,0.04)] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <h3 className="text-sm font-extrabold text-on-surface">
                  Runtime შეცდომების ბუფერი ({liveBufferErrors.length} / 25)
                </h3>
              </div>

              {liveBufferErrors.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearErrorBuffer}
                  className="h-8 px-3 rounded-xl bg-surface-variant hover:bg-outline/60 text-on-surface-variant text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>გასუფთავება</span>
                </button>
              )}
            </div>

            {liveBufferErrors.length === 0 ? (
              <p className="text-xs text-on-surface-variant">
                მიმდინარე სესიაში runtime შეცდომები არ დაფიქსირებულა.
              </p>
            ) : (
              <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                {liveBufferErrors
                  .slice()
                  .reverse()
                  .map((err) => (
                    <div
                      key={err.id}
                      className="rounded-xl bg-surface-variant/70 border border-outline/70 px-3 py-2 text-[11.5px] space-y-0.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-[10.5px] text-on-surface-variant tabular-nums">
                        <span className="font-bold text-rose-700 dark:text-rose-300">
                          {err.source}
                        </span>
                        <span>{err.timestamp.slice(11, 19)}</span>
                      </div>
                      <p className="text-on-surface break-words [overflow-wrap:anywhere]">
                        {err.message}
                      </p>
                      {err.detail && (
                        <p className="text-[10.5px] text-on-surface-variant break-words [overflow-wrap:anywhere]">
                          {err.detail}
                        </p>
                      )}
                    </div>
                  ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Full-Screen Dark Log Viewer Modal (Tesla / Restricted Browsers & Mobile Safe Area) */}
      {logModalOpen && diagReport && !previewAsRegularAdmin && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="დიაგნოსტიკის ლოგი"
          data-testid="diagnostics-log-modal"
          className="fixed inset-0 z-[9999] bg-black/85 backdrop-blur-sm flex flex-col p-3 sm:p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
        >
          <div className="w-full max-w-4xl mx-auto flex-1 min-h-0 flex flex-col rounded-2xl bg-[#141211] border border-white/15 shadow-2xl overflow-hidden text-white">
            {/* Modal Header */}
            <div className="px-4 py-3.5 border-b border-white/10 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[#9E5242]/25 text-[#F2B5A7] flex items-center justify-center shrink-0">
                  <FileText className="w-4.5 h-4.5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-extrabold text-white leading-tight truncate">
                    დიაგნოსტიკის ლოგი (Markdown)
                  </h3>
                  <p className="text-[11px] text-white/65 truncate tabular-nums">
                    {diagReport.generatedAtLabelKa} ·{' '}
                    {diagReport.environment.deviceLabel || diagReport.environment.platformLabelKa}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleCopyMarkdownLog()}
                  className={`h-9 px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                    diagCopyState === 'copied'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-[#9E5242] hover:bg-[#8A4436] text-white'
                  }`}
                >
                  {diagCopyState === 'copied' ? (
                    <Check className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>
                    {diagCopyState === 'copied'
                      ? 'დაკოპირდა!'
                      : diagCopyState === 'error'
                        ? 'ვერ დაკოპირდა'
                        : 'კოპირება'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setLogModalOpen(false)}
                  aria-label="დახურვა"
                  className="h-9 px-3 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4 shrink-0" />
                  <span className="hidden sm:inline">დახურვა</span>
                </button>
              </div>
            </div>

            {/* Selectable Monospace Log Body */}
            <div className="flex-1 min-h-0 p-3 sm:p-4 flex flex-col">
              <textarea
                ref={logTextareaRef}
                readOnly
                value={diagReport.markdownReport}
                onFocus={(e) => e.currentTarget.select()}
                spellCheck={false}
                data-no-ka="true"
                aria-label="სრული დიაგნოსტიკის ლოგი"
                className="w-full flex-1 min-h-0 rounded-xl bg-[#0B0A0A] border border-white/10 p-3.5 font-mono text-[12px] sm:text-[13px] leading-relaxed text-emerald-100/95 focus:outline-none focus:border-[#9E5242] resize-none select-all"
              />
            </div>

            {/* Modal Footer (Easy Tap Targets for Tesla / Mobile) */}
            <div className="px-4 py-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 shrink-0 bg-[#181514]">
              <button
                type="button"
                onClick={handleSelectAllLogText}
                className="h-10 px-3.5 rounded-xl bg-white/10 hover:bg-white/15 text-white/90 text-xs font-semibold transition-colors cursor-pointer"
              >
                ყველას მონიშვნა
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyMarkdownLog()}
                  className={`h-10 px-4 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                    diagCopyState === 'copied'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-[#9E5242] hover:bg-[#8A4436] text-white'
                  }`}
                >
                  {diagCopyState === 'copied' ? (
                    <Check className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>{diagCopyState === 'copied' ? 'დაკოპირდა!' : 'კოპირება'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLogModalOpen(false)}
                  className="h-10 px-4 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold transition-colors cursor-pointer"
                >
                  დახურვა
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
