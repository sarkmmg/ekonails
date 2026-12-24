import React, { useState } from 'react';
import {
  BarChart3,
  Bot,
  CalendarDays,
  Car,
  Clock,
  Cloud,
  Eye,
  Flower2,
  Globe,
  Image as ImageIcon,
  Lock,
  Mail,
  MessageCircle,
  RotateCcw,
  Send,
  Shield,
  ShieldCheck,
  Sparkles,
  UserCog,
  Users,
} from 'lucide-react';
import { AdminPermissions } from '../types';
import { DEFAULT_ADMIN_PERMISSIONS, SUPER_ADMIN_EMAIL } from '../utils/cmsUtils';

interface SuperAdminViewProps {
  permissions: AdminPermissions;
  adminEmails: string[];
  previewAsRegularAdmin: boolean;
  onTogglePreviewAsRegularAdmin: () => void;
  onUpdatePermissions: (next: AdminPermissions) => Promise<void>;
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

export const SuperAdminView: React.FC<SuperAdminViewProps> = ({
  permissions,
  adminEmails,
  previewAsRegularAdmin,
  onTogglePreviewAsRegularAdmin,
  onUpdatePermissions,
}) => {
  const [savingKey, setSavingKey] = useState<string | null>(null);

  const workEnabledCount = WORK_PERMISSION_ITEMS.filter((item) => permissions[item.key]).length;
  const techEnabledCount = TECHNICAL_PERMISSION_ITEMS.filter(
    (item) => permissions[item.key]
  ).length;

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

  const handleResetDefaults = async () => {
    if (savingKey || isDefaultConfig) return;
    setSavingKey('__reset__');
    try {
      await onUpdatePermissions({ ...DEFAULT_ADMIN_PERMISSIONS });
    } finally {
      setSavingKey(null);
    }
  };

  const renderToggleList = (items: PermissionToggleMeta[]) => (
    <div className="divide-y divide-outline/65">
      {items.map((item) => {
        const Icon = item.icon;
        const checked = permissions[item.key];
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
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="space-y-4 md:space-y-5 max-w-5xl mx-auto">
      {/* Header Banner + Live Preview Switch */}
      <section className="rounded-3xl md:rounded-2xl bg-surface-card border border-outline p-4 sm:p-5 shadow-[0_1px_2px_rgba(44,34,30,0.04)] space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <div className="w-10 h-10 rounded-2xl bg-[#F9EDE9] dark:bg-[#2B1F1B] text-[#9E5242] dark:text-[#F2B5A7] flex items-center justify-center shrink-0">
                <Shield className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h1 className="text-lg sm:text-xl font-extrabold tracking-tight text-on-surface leading-tight">
                  🛡️ სუპერ ადმინი
                </h1>
                <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#9E5242] dark:text-[#F2B5A7]">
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
              მართეთ ჩვეულებრივი ადმინის უფლებები რეალურ დროში. გამორთული პუნქტები მყისიერად იმალება მენიუდან, პარამეტრებიდან და ღილაკებიდან — თქვენს ანგარიშს ყოველთვის რჩება 100% წვდომა.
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
                  : '👁️ ადმინის ხედით ნახვა'}
              </span>
            </button>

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
          </div>
        </div>

        {/* Active regular admins strip */}
        <div className="pt-3 border-t border-outline/70 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1.5 font-bold text-on-surface">
              <ShieldCheck className="w-4 h-4 text-primary-deep shrink-0" />
              <span>ადმინები ({adminEmails.length}):</span>
            </span>
            {adminEmails.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5">
                {adminEmails.map((email) => (
                  <span
                    key={email}
                    className="px-2.5 py-0.5 rounded-lg bg-surface-variant border border-outline/70 text-[11px] font-medium text-on-surface truncate max-w-[240px]"
                  >
                    {email}
                  </span>
                ))}
              </div>
            ) : (
              <span className="text-on-surface-variant">
                დამატებითი ადმინი ჯერ არ არის დამატებული (პარამეტრები → ადმინისტრატორები)
              </span>
            )}
          </div>
          <span className="text-[11px] font-semibold text-on-surface-variant tabular-nums shrink-0">
            ჩართულია {workEnabledCount + techEnabledCount} / 14
          </span>
        </div>
      </section>

      {/* Two Permission Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 md:gap-5 items-start">
        {/* Card 1: Work / Nails Permissions */}
        <section className="rounded-3xl md:rounded-2xl bg-surface-card border border-outline p-4 sm:p-5 shadow-[0_1px_2px_rgba(44,34,30,0.04)] space-y-3">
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
              {workEnabledCount} / {WORK_PERMISSION_ITEMS.length}
            </span>
          </div>

          {renderToggleList(WORK_PERMISSION_ITEMS)}
        </section>

        {/* Card 2: Technical / Site Permissions */}
        <section className="rounded-3xl md:rounded-2xl bg-surface-card border border-outline p-4 sm:p-5 shadow-[0_1px_2px_rgba(44,34,30,0.04)] space-y-3">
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
      </div>
    </div>
  );
};
