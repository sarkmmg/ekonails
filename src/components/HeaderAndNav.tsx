import React, { useEffect, useRef } from 'react';
import {
  CalendarDays,
  Users,
  Plus,
  ClipboardList,
  BarChart3,
  Settings,
  Moon,
  Sun,
  ArrowLeft,
  Sparkles,
  MapPin,
  Cloud,
  Menu,
  X,
  Flower2,
  Car,
  Bot,
  Globe,
  ExternalLink,
  ScanLine,
  Shield,
  Mic,
  Loader2,
} from 'lucide-react';
import { AdminPermissions, SettingsSubPage, TabId, ThemeMode } from '../types';
import { ka } from '../locales/ka';
import { getCurrentAppVersion } from '../services/updater';
import { isNativePlatformSafe, openExternalUrl } from '../utils/platform';
import { FULL_SUPER_ADMIN_PERMISSIONS } from '../utils/cmsUtils';
import { EkoLogo } from './EkoLogo';
import { AssistantLiveStatus } from './FloatingMessenger';

interface TopBarProps {
  theme: ThemeMode;
  onToggleTheme: () => void;
  onGoHome: () => void;
  onOpenSettings: () => void;
  onOpenMobileDrawer: () => void;
  isSettingsOpen: boolean;
  settingsTitle?: string;
  onSettingsBack?: () => void;
  isCloudSignedIn: boolean;
  isOnline: boolean;
  onSyncClick?: () => void;
  isAssistantOpen: boolean;
  onToggleAssistant: () => void;
  assistantStatus?: AssistantLiveStatus;
  onLongPressAssistantVoice?: () => void;
  onCancelQuickVoice?: () => void;
  unreadDirectCount?: number;
  onOpenPublicWebsite?: () => void;
  onOpenQrScanner?: () => void;
  permissions?: AdminPermissions;
}

/**
 * Mobile TopBar (< 768px ONLY).
 * Hidden on md+ (md:hidden) where the full-height Left Studio Sidebar owns brand, actions & account state.
 * Clean mobile layout: [☰] [logo]      [🌐 მთავარი საიტი (Web only)] [✨] [☀️/🌙] [⚙️]
 */
export const TopBar: React.FC<TopBarProps> = ({
  theme,
  onToggleTheme,
  onGoHome,
  onOpenSettings,
  onOpenMobileDrawer,
  isSettingsOpen,
  settingsTitle,
  onSettingsBack,
  isCloudSignedIn,
  isOnline,
  onSyncClick,
  isAssistantOpen,
  onToggleAssistant,
  assistantStatus,
  onLongPressAssistantVoice,
  onCancelQuickVoice,
  unreadDirectCount = 0,
  onOpenPublicWebsite,
  onOpenQrScanner,
  permissions = FULL_SUPER_ADMIN_PERMISSIONS,
}) => {
  const showMessengerBtn = permissions.canUseAdminChat || permissions.canManageGemini;
  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef(false);

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearLongPressTimer();
    };
  }, []);

  const handleAiPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (!permissions.canManageGemini || !onLongPressAssistantVoice) return;
    longPressTriggeredRef.current = false;
    clearLongPressTimer();
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null;
      longPressTriggeredRef.current = true;
      try {
        navigator.vibrate?.(35);
      } catch {
        // ignore if vibration is unsupported
      }
      onLongPressAssistantVoice();
    }, 450);
  };

  const handleAiPointerEnd = () => {
    clearLongPressTimer();
  };

  const handleAiClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (longPressTriggeredRef.current) {
      e.preventDefault();
      e.stopPropagation();
      longPressTriggeredRef.current = false;
      return;
    }
    onToggleAssistant();
  };

  const handleAiContextMenu = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
  };

  const aiIsListening = Boolean(assistantStatus?.isListening);
  const aiIsLoading = Boolean(assistantStatus?.isLoading);
  const aiIsSpeaking = Boolean(assistantStatus?.isSpeaking);
  const aiHasUnreadReply = Boolean(assistantStatus?.hasUnreadReply) && !isAssistantOpen;
  const quickVoiceListening = Boolean(assistantStatus?.quickVoiceListening);
  const quickVoiceTranscript = assistantStatus?.quickVoiceTranscript || '';

  const syncLabel = !isOnline
    ? ka.app.syncOffline
    : isCloudSignedIn
      ? ka.settings.googleConnected
      : ka.app.syncLocal;

  const syncDotClass = !isOnline
    ? 'bg-tight'
    : isCloudSignedIn
      ? 'bg-fits'
      : 'bg-primary/65';

  return (
    <header className="md:hidden sticky top-0 z-30 bg-surface/95 backdrop-blur-md border-b border-outline pt-[var(--app-safe-top)]">
      <div className="max-w-6xl mx-auto px-3 sm:px-4 h-16 flex items-center justify-between gap-2">
        {isSettingsOpen ? (
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <button
              type="button"
              onClick={onSettingsBack}
              aria-label={ka.nav.back}
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-surface-card border border-outline flex items-center justify-center text-on-surface hover:bg-surface-variant transition-colors shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h1 className="text-[15px] min-[390px]:text-[17px] sm:text-lg font-bold tracking-tight text-on-surface truncate">
              {settingsTitle || ka.settings.title}
            </h1>
          </div>
        ) : (
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <button
              type="button"
              onClick={onOpenMobileDrawer}
              aria-label="მენიუს გახსნა"
              data-testid="mobile-drawer-open-btn"
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-surface-card border border-outline flex items-center justify-center text-on-surface hover:bg-surface-variant active:scale-[0.96] transition-all shrink-0 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={onGoHome}
              aria-label="მთავარ გვერდზე დაბრუნება — ეკოNail"
              title="ეკოNail"
              className="flex items-center justify-center rounded-xl p-1 cursor-pointer hover:opacity-85 active:scale-[0.96] transition-all shrink-0"
            >
              <EkoLogo className="w-8 h-8 sm:w-9 sm:h-9 shrink-0" />
            </button>
          </div>
        )}

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {!isNativePlatformSafe() && onOpenPublicWebsite && (
            <button
              type="button"
              onClick={onOpenPublicWebsite}
              title="მთავარი საიტი"
              aria-label="მთავარი საიტი"
              data-testid="mobile-topbar-public-site-btn"
              className="h-9 sm:h-10 px-2.5 sm:px-3 rounded-xl bg-surface-card border border-outline flex items-center justify-center gap-1.5 text-xs font-semibold text-on-surface hover:border-primary/50 hover:text-primary-deep transition-colors shrink-0 cursor-pointer whitespace-nowrap"
            >
              <Globe className="w-4 h-4 text-primary-deep shrink-0" />
              <span className="hidden min-[380px]:inline">მთავარი საიტი</span>
            </button>
          )}

          {isSettingsOpen && (
            <button
              type="button"
              onClick={onOpenMobileDrawer}
              aria-label="მენიუს გახსნა"
              data-testid="mobile-drawer-open-settings-btn"
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-surface-card border border-outline flex items-center justify-center text-on-surface hover:bg-surface-variant transition-colors shrink-0 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
          )}

          {showMessengerBtn && (
            <button
              type="button"
              onPointerDown={handleAiPointerDown}
              onPointerUp={handleAiPointerEnd}
              onPointerCancel={handleAiPointerEnd}
              onPointerLeave={handleAiPointerEnd}
              onContextMenu={handleAiContextMenu}
              onClick={handleAiClick}
              aria-label={ka.assistant.launcherAria}
              title={
                permissions.canManageGemini
                  ? `${ka.assistant.title} • დიდხანს დაჭერა: ხმოვანი ბრძანება`
                  : ka.assistant.title
              }
              data-testid="mobile-topbar-ai-btn"
              className={`relative w-9 h-9 sm:w-10 sm:h-10 rounded-xl border flex items-center justify-center transition-all shrink-0 cursor-pointer select-none touch-manipulation ${
                aiIsListening
                  ? 'bg-rose-500 text-white border-rose-500 ring-4 ring-rose-500/25 animate-pulse shadow-sm'
                  : isAssistantOpen || aiIsSpeaking
                    ? 'bg-primary-deep text-on-primary-deep border-primary-deep shadow-sm'
                    : aiIsLoading
                      ? 'bg-primary-container border-primary/50 text-primary-deep'
                      : 'bg-surface-card border-outline text-primary-deep hover:bg-surface-variant'
              }`}
            >
              {aiIsListening ? (
                <Mic className="w-[18px] h-[18px]" />
              ) : aiIsSpeaking ? (
                <span
                  className="flex items-end gap-[2px] h-4 w-4.5 justify-center"
                  aria-hidden="true"
                  data-testid="topbar-ai-audio-wave"
                >
                  <span className="w-[2.5px] h-2 rounded-full bg-current animate-pulse" />
                  <span
                    className="w-[2.5px] h-4 rounded-full bg-current animate-pulse"
                    style={{ animationDelay: '150ms' }}
                  />
                  <span
                    className="w-[2.5px] h-2.5 rounded-full bg-current animate-pulse"
                    style={{ animationDelay: '300ms' }}
                  />
                </span>
              ) : aiIsLoading ? (
                <Loader2 className="w-[18px] h-[18px] animate-spin" />
              ) : (
                <Sparkles className="w-[18px] h-[18px]" />
              )}

              {aiHasUnreadReply && (
                <span
                  data-testid="topbar-ai-unread-dot"
                  className="absolute -top-1 -right-1 flex h-2.5 w-2.5"
                >
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75" />
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-amber-400 ring-2 ring-surface" />
                </span>
              )}

              {!aiHasUnreadReply && permissions.canUseAdminChat && unreadDirectCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[9.5px] font-bold flex items-center justify-center ring-2 ring-surface tabular-nums">
                  {unreadDirectCount > 9 ? '9+' : unreadDirectCount}
                </span>
              )}
            </button>
          )}

          {isCloudSignedIn && onOpenQrScanner && (
            <button
              type="button"
              onClick={onOpenQrScanner}
              title="QR სკანერი"
              aria-label="QR სკანერი"
              data-testid="mobile-topbar-qr-scanner-btn"
              className={`${
                isNativePlatformSafe() ? 'flex' : 'flex md:hidden'
              } w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-surface-card border border-outline items-center justify-center text-on-surface hover:bg-surface-variant transition-colors shrink-0 cursor-pointer`}
            >
              <ScanLine className="w-[18px] h-[18px]" />
            </button>
          )}

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={ka.nav.toggleTheme}
            className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-surface-card border border-outline flex items-center justify-center text-on-surface hover:bg-surface-variant transition-colors shrink-0 cursor-pointer"
          >
            {theme === 'dark' ? (
              <Sun className="w-[18px] h-[18px]" />
            ) : (
              <Moon className="w-[18px] h-[18px]" />
            )}
          </button>

          {!isSettingsOpen && (
            <button
              type="button"
              onClick={permissions.canManageBackup ? onSyncClick || onOpenSettings : onOpenSettings}
              aria-label={`${ka.nav.settings} (${syncLabel})`}
              title={`${ka.nav.settings} • ${syncLabel}`}
              className="relative w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-surface-card border border-outline flex items-center justify-center text-on-surface hover:bg-surface-variant transition-colors shrink-0 cursor-pointer"
            >
              <Settings className="w-[18px] h-[18px]" />
              <span
                aria-hidden="true"
                className={`absolute top-1.5 right-1.5 w-2 h-2 rounded-full ring-2 ring-surface-card ${syncDotClass}`}
              />
            </button>
          )}
        </div>
      </div>

      {/* Compact Long-Press Quick-Voice Listening Indicator right below TopBar */}
      {quickVoiceListening && (
        <div
          data-testid="topbar-quick-voice-bar"
          className="border-t border-rose-500/25 bg-rose-500/10 dark:bg-rose-500/15 px-3 py-1.5 flex items-center justify-between gap-2 min-w-0"
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <span className="relative flex h-2.5 w-2.5 shrink-0">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-500 opacity-75" />
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-rose-500" />
            </span>
            <span className="text-xs font-bold text-rose-600 dark:text-rose-300 shrink-0">
              გისმენთ…
            </span>
            {quickVoiceTranscript && (
              <span className="text-xs text-on-surface truncate min-w-0 flex-1">
                {quickVoiceTranscript}
              </span>
            )}
          </div>
          {onCancelQuickVoice && (
            <button
              type="button"
              onClick={onCancelQuickVoice}
              aria-label="გაუქმება"
              title="გაუქმება"
              data-testid="topbar-quick-voice-cancel-btn"
              className="w-7 h-7 rounded-lg flex items-center justify-center text-rose-600 dark:text-rose-300 hover:bg-rose-500/15 transition-colors shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      )}
    </header>
  );
};

export interface UnifiedNavProps {
  activeTab: TabId;
  onSelectTab: (tab: TabId) => void;
  onGoHome: () => void;
  onOpenNewBooking: () => void;
  onOpenSettings: () => void;
  onOpenServicesDirect: () => void;
  onOpenTransportDirect: () => void;
  onOpenImporterDirect: () => void;
  onOpenBackupDirect: () => void;
  isSettingsOpen: boolean;
  settingsSubPage: SettingsSubPage;
  activeSettingsFocus?: 'services' | 'backup' | 'homeBase' | null;
  isAssistantOpen: boolean;
  onToggleAssistant: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  userEmail: string | null;
  isOnline: boolean;
  counts: {
    todayVisits: number;
    upcomingBookings: number;
    clientsCount: number;
    pendingSiteBookings?: number;
  };
  onOpenPublicWebsite?: () => void;
  onOpenQrScanner?: () => void;
  permissions?: AdminPermissions;
  isSuperAdminView?: boolean;
}

interface MobileNavigationDrawerProps extends UnifiedNavProps {
  isOpen: boolean;
  onClose: () => void;
}

interface MobileNavProps {
  activeTab: TabId;
  onSelectTab: (tab: TabId) => void;
  onOpenNewBooking: () => void;
  isSettingsOpen: boolean;
  permissions?: AdminPermissions;
}

const MOBILE_NAV_ITEMS: Array<{
  id: TabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'schedule', label: ka.nav.schedule, icon: CalendarDays },
  { id: 'clients', label: ka.nav.clients, icon: Users },
  { id: 'bookings', label: ka.nav.bookings, icon: ClipboardList },
  { id: 'analytics', label: ka.nav.analytics, icon: BarChart3 },
];

interface NavigationMenuContentProps extends UnifiedNavProps {
  onAfterNavigate?: () => void;
  showCloseButton?: boolean;
  onClose?: () => void;
}

const NavigationMenuContent: React.FC<NavigationMenuContentProps> = ({
  activeTab,
  onSelectTab,
  onGoHome,
  onOpenNewBooking,
  onOpenSettings,
  onOpenServicesDirect,
  onOpenTransportDirect,
  onOpenImporterDirect,
  onOpenBackupDirect,
  isSettingsOpen,
  settingsSubPage,
  activeSettingsFocus,
  isAssistantOpen,
  onToggleAssistant,
  theme,
  onToggleTheme,
  userEmail,
  isOnline,
  counts,
  onOpenPublicWebsite,
  onOpenQrScanner,
  permissions = FULL_SUPER_ADMIN_PERMISSIONS,
  isSuperAdminView = false,
  onAfterNavigate,
  showCloseButton,
  onClose,
}) => {
  const isCloudSignedIn = Boolean(userEmail);
  const appVersion = getCurrentAppVersion();
  const syncLabel = !isOnline
    ? ka.app.syncOffline
    : isCloudSignedIn
      ? 'Google სინქი'
      : ka.app.syncLocal;

  const wrap = (fn: () => void) => () => {
    fn();
    onAfterNavigate?.();
  };

  const canOpenSiteCms =
    permissions.canManageSiteContent || permissions.canManageGemini;

  const mainNavItems: Array<{
    key: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    active: boolean;
    onClick: () => void;
    badgeCount?: number;
  }> = [
    ...(permissions.canManageBookings
      ? [
          {
            key: 'schedule',
            label: ka.nav.schedule,
            icon: CalendarDays,
            active: !isSettingsOpen && activeTab === 'schedule',
            onClick: wrap(() => onSelectTab('schedule')),
          },
          {
            key: 'bookings',
            label: ka.nav.bookings,
            icon: ClipboardList,
            active: !isSettingsOpen && activeTab === 'bookings',
            onClick: wrap(() => onSelectTab('bookings')),
          },
        ]
      : []),
    ...(permissions.canManageClients
      ? [
          {
            key: 'clients',
            label: ka.nav.clients,
            icon: Users,
            active: !isSettingsOpen && activeTab === 'clients',
            onClick: wrap(() => onSelectTab('clients')),
          },
        ]
      : []),
    ...(permissions.canViewStats
      ? [
          {
            key: 'analytics',
            label: ka.nav.analytics,
            icon: BarChart3,
            active: !isSettingsOpen && activeTab === 'analytics',
            onClick: wrap(() => onSelectTab('analytics')),
          },
        ]
      : []),
  ];

  const managementNavItems: Array<{
    key: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    active: boolean;
    onClick: () => void;
    badgeCount?: number;
    isExternal?: boolean;
  }> = [
    ...(permissions.canManageServices
      ? [
          {
            key: 'shortcut-services',
            label: 'სერვისები და ფასები',
            icon: Flower2,
            active: isSettingsOpen && settingsSubPage === 'services',
            onClick: wrap(onOpenServicesDirect),
          },
        ]
      : []),
    ...(canOpenSiteCms
      ? [
          {
            key: 'site_cms',
            label: 'საიტის მართვა',
            icon: Globe,
            active: !isSettingsOpen && activeTab === 'site_cms',
            onClick: wrap(() => onSelectTab('site_cms')),
            badgeCount: permissions.canManageBookings ? counts.pendingSiteBookings || 0 : 0,
          },
        ]
      : []),
    {
      key: 'shortcut-settings',
      label: ka.nav.settings,
      icon: Settings,
      active:
        isSettingsOpen &&
        settingsSubPage !== 'services',
      onClick: wrap(onOpenSettings),
    },
    ...(isSuperAdminView
      ? [
          {
            key: 'super_admin',
            label: '🛡️ სუპერ ადმინი',
            icon: Shield,
            active: !isSettingsOpen && activeTab === 'super_admin',
            onClick: wrap(() => onSelectTab('super_admin')),
          },
        ]
      : []),
    {
      key: 'view_public_site',
      label: '🌐 საიტის ნახვა',
      icon: Globe,
      active: false,
      isExternal: true,
      onClick: wrap(() => {
        const publicSiteUrl = 'https://ekonails.onrender.com';
        if (isNativePlatformSafe()) {
          void openExternalUrl(publicSiteUrl);
          return;
        }
        if (onOpenPublicWebsite) {
          onOpenPublicWebsite();
        } else {
          void openExternalUrl(publicSiteUrl);
        }
      }),
    },
  ];

  return (
    <div className="flex flex-col h-full justify-between select-none">
      {/* Top: Brand + Primary CTA + Sections */}
      <div className="space-y-4 overflow-y-auto no-scrollbar pr-0.5">
        {/* Brand Row */}
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={wrap(onGoHome)}
            aria-label="მთავარ გვერდზე დაბრუნება — ეკოNail"
            className="flex-1 min-w-0 flex items-center gap-2.5 px-1.5 py-1 rounded-xl text-left cursor-pointer hover:bg-surface-variant/70 active:scale-[0.98] transition-all"
          >
            <EkoLogo className="w-8 h-8 shrink-0" />
            <span className="text-[17px] font-extrabold tracking-[-0.02em] leading-none text-on-surface truncate">
              {ka.app.brand}
            </span>
          </button>

          {showCloseButton && onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="მენიუს დახურვა"
              data-testid="mobile-drawer-close-btn"
              className="w-9 h-9 rounded-xl bg-surface-variant/80 hover:bg-surface-variant text-on-surface-variant hover:text-on-surface flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Prominent full-width terracotta CTA button: + ახალი ჩაწერა */}
        {permissions.canManageBookings && (
          <button
            type="button"
            onClick={wrap(onOpenNewBooking)}
            className="w-full py-2.5 px-3.5 rounded-xl bg-[#9E5242] hover:bg-[#8A4436] text-white font-semibold text-[13.5px] flex items-center justify-center gap-2 shadow-[0_2px_8px_rgba(158,82,66,0.25)] active:scale-[0.99] transition-all cursor-pointer"
          >
            <Plus className="w-4 h-4 stroke-[2.5] shrink-0" />
            <span className="whitespace-nowrap">{ka.nav.addBooking}</span>
          </button>
        )}

        {/* Section 1: მთავარი */}
        {mainNavItems.length > 0 && (
          <nav aria-label="მთავარი მენიუ" className="space-y-0.5">
            <div className="px-2.5 pb-1 text-[10.5px] font-bold uppercase tracking-wider text-on-surface-variant/80">
              მთავარი
            </div>
            {mainNavItems.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={item.onClick}
                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-[13px] font-semibold transition-colors cursor-pointer text-left ${
                    item.active
                      ? 'bg-[#F9EDE9] dark:bg-[#2B1F1B] text-[#9E5242] dark:text-[#F2B5A7]'
                      : 'text-on-surface-variant hover:bg-surface-variant/80 hover:text-on-surface'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon className="w-[16px] h-[16px] shrink-0" />
                    <span className="leading-snug whitespace-normal break-words">{item.label}</span>
                  </span>
                  {item.badgeCount && item.badgeCount > 0 ? (
                    <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-600 text-white shrink-0">
                      {item.badgeCount}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </nav>
        )}

        {/* Section 2: მართვა */}
        <nav aria-label="მართვის მენიუ" className="space-y-0.5 pt-2 border-t border-outline/75">
          <div className="px-2.5 pb-1 text-[10.5px] font-bold uppercase tracking-wider text-on-surface-variant/80">
            მართვა
          </div>
          {managementNavItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                onClick={item.onClick}
                data-testid={item.key}
                className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-[12.5px] font-semibold transition-colors cursor-pointer text-left ${
                  item.active
                    ? 'bg-[#F9EDE9] dark:bg-[#2B1F1B] text-[#9E5242] dark:text-[#F2B5A7]'
                    : 'text-on-surface-variant hover:bg-surface-variant/80 hover:text-on-surface'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-[15px] h-[15px] shrink-0" />
                  <span className="leading-snug whitespace-normal break-words">{item.label}</span>
                </span>
                {item.badgeCount && item.badgeCount > 0 ? (
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-600 text-white shrink-0">
                    {item.badgeCount}
                  </span>
                ) : item.isExternal ? (
                  <ExternalLink className="w-3.5 h-3.5 opacity-60 shrink-0" />
                ) : null}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Bottom Footer: Google account status, theme toggle, app version */}
      <div className="pt-3 mt-3 border-t border-outline space-y-2 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={wrap(permissions.canManageBackup ? onOpenBackupDirect : onOpenSettings)}
            title={userEmail || syncLabel}
            className={`flex-1 min-w-0 h-9 px-2.5 rounded-xl text-[11.5px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              !isOnline
                ? 'bg-tight-container text-on-tight-container'
                : isCloudSignedIn
                  ? 'bg-fits-container text-on-fits-container'
                  : 'bg-surface-variant text-on-surface-variant hover:text-on-surface'
            }`}
          >
            <Cloud className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{userEmail ? userEmail : syncLabel}</span>
          </button>

          {isCloudSignedIn && onOpenQrScanner && (
            <button
              type="button"
              onClick={wrap(onOpenQrScanner)}
              aria-label="QR სკანერი"
              title="QR სკანერი"
              data-testid="sidebar-qr-scanner-btn"
              className={`${
                isNativePlatformSafe() ? 'flex' : 'flex md:hidden'
              } w-9 h-9 shrink-0 rounded-xl bg-surface-variant border border-outline items-center justify-center text-on-surface hover:bg-outline/50 transition-colors cursor-pointer`}
            >
              <ScanLine className="w-4 h-4" />
            </button>
          )}

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={ka.nav.toggleTheme}
            title={theme === 'dark' ? ka.nav.lightMode : ka.nav.darkMode}
            className="w-9 h-9 shrink-0 rounded-xl bg-surface-variant border border-outline flex items-center justify-center text-on-surface hover:bg-outline/50 transition-colors cursor-pointer"
          >
            {theme === 'dark' ? (
              <Sun className="w-4 h-4 text-primary" />
            ) : (
              <Moon className="w-4 h-4 text-on-surface-variant" />
            )}
          </button>
        </div>

        <div className="flex items-center justify-between px-1 text-[11px] text-on-surface-variant/80">
          <span className="truncate">
            {isCloudSignedIn ? 'Google ანგარიში ჩართულია' : 'ლოკალური რეჟიმი'}
          </span>
          <span className="font-semibold tabular-nums shrink-0">v{appVersion}</span>
        </div>
      </div>
    </div>
  );
};

export const DesktopSidebar: React.FC<UnifiedNavProps> = (props) => {
  return (
    <aside
      aria-label="გვერდითი ნავიგაცია"
      className="hidden md:flex flex-col w-[248px] shrink-0 sticky top-0 h-screen border-r border-outline bg-[#FFFFFF] dark:bg-[#161210] px-3 py-4"
    >
      <NavigationMenuContent {...props} />
    </aside>
  );
};

/**
 * Mobile Left Slide-Out Navigation Drawer ('გარმოშკა', < 768px ONLY).
 */
export const MobileNavigationDrawer: React.FC<MobileNavigationDrawerProps> = ({
  isOpen,
  onClose,
  ...navProps
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  return (
    <div
      aria-hidden={!isOpen}
      data-testid="mobile-navigation-drawer"
      className={`md:hidden fixed inset-0 z-50 transition-opacity duration-200 ${
        isOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
      }`}
    >
      {/* Dimmed Backdrop */}
      <div
        onClick={onClose}
        data-testid="mobile-drawer-backdrop"
        className="absolute inset-0 bg-black/50 backdrop-blur-[2px]"
      />

      {/* Slide-out Left Drawer Panel */}
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="მთავარი მენიუ"
        className={`relative h-full w-[286px] max-w-[85vw] bg-[#FFFFFF] dark:bg-[#161210] border-r border-outline shadow-2xl px-3.5 pb-[max(14px,env(safe-area-inset-bottom))] pt-[calc(14px+var(--app-safe-top))] transform transition-transform duration-200 ease-out ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <NavigationMenuContent
          {...navProps}
          onAfterNavigate={onClose}
          showCloseButton
          onClose={onClose}
        />
      </aside>
    </div>
  );
};

/**
 * Mobile Bottom Navigation (< 768px ONLY).
 */
export const MobileBottomNav: React.FC<MobileNavProps> = ({
  activeTab,
  onSelectTab,
  onOpenNewBooking,
  isSettingsOpen,
  permissions = FULL_SUPER_ADMIN_PERMISSIONS,
}) => {
  const allowedItems = MOBILE_NAV_ITEMS.filter((item) => {
    if (item.id === 'schedule' || item.id === 'bookings') return permissions.canManageBookings;
    if (item.id === 'clients') return permissions.canManageClients;
    if (item.id === 'analytics') return permissions.canViewStats;
    return true;
  });

  if (allowedItems.length === 0 && !permissions.canManageBookings) {
    return null;
  }

  const splitIndex = Math.ceil(allowedItems.length / 2);
  const leftItems = allowedItems.slice(0, splitIndex);
  const rightItems = allowedItems.slice(splitIndex);

  return (
    <nav
      aria-label="ქვედა ნავიგაცია"
      className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-surface-card/95 backdrop-blur-md border-t border-outline pt-1.5 pb-[max(6px,env(safe-area-inset-bottom))]"
    >
      <div className="max-w-md mx-auto h-12 px-1.5 flex items-center justify-between gap-1">
        <div className="flex-1 min-w-0 flex items-center gap-1.5 pr-1">
          {leftItems.map((item) => {
            const Icon = item.icon;
            const active = !isSettingsOpen && activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`${
                  item.id === 'clients' ? 'flex-[1.35]' : 'flex-1'
                } min-w-0 px-1 flex flex-col items-center justify-center gap-0.5 py-0.5 rounded-xl transition-colors cursor-pointer ${
                  active ? 'text-primary-deep' : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                <Icon className="w-[18px] h-[18px] shrink-0" />
                <span className="text-[9px] min-[375px]:text-[9.5px] tracking-tighter leading-tight font-semibold whitespace-nowrap truncate max-w-full">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>

        {/* Elevated Center + FAB — neatly proportioned for the compact bar */}
        {permissions.canManageBookings && (
          <div className="w-[50px] shrink-0 flex items-center justify-center">
            <button
              type="button"
              onClick={onOpenNewBooking}
              aria-label={ka.nav.addBooking}
              className="-mt-3 w-12 h-12 shrink-0 rounded-full bg-primary-deep text-on-primary-deep flex items-center justify-center shadow-[0_6px_16px_rgba(158,86,69,0.35)] border-4 border-surface active:scale-95 transition-transform cursor-pointer"
            >
              <Plus className="w-[22px] h-[22px] stroke-[2.5]" />
            </button>
          </div>
        )}

        {/* Cleanly separated right slots ("ჩაწერები" and "სტატისტიკა") */}
        <div className="flex-1 min-w-0 flex items-center gap-1.5 pl-1">
          {rightItems.map((item) => {
            const Icon = item.icon;
            const active = !isSettingsOpen && activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`flex-1 min-w-0 px-1 flex flex-col items-center justify-center gap-0.5 py-0.5 rounded-xl transition-colors cursor-pointer ${
                  active ? 'text-primary-deep' : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                <Icon className="w-[18px] h-[18px] shrink-0" />
                <span className="text-[9px] min-[375px]:text-[9.5px] tracking-tighter leading-tight font-semibold whitespace-nowrap truncate max-w-full">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </nav>
  );
};
