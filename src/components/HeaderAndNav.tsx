import React from 'react';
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
} from 'lucide-react';
import { TabId, ThemeMode } from '../types';
import { ka } from '../locales/ka';
import { EkoLogo } from './EkoLogo';

interface TopBarProps {
  theme: ThemeMode;
  onToggleTheme: () => void;
  onGoHome: () => void;
  onOpenSettings: () => void;
  isSettingsOpen: boolean;
  settingsTitle?: string;
  onSettingsBack?: () => void;
  isCloudSignedIn: boolean;
  isOnline: boolean;
  onSyncClick: () => void;
}

/**
 * Mobile TopBar (< 768px ONLY).
 * Hidden on md+ (md:hidden) where the full-height Left Studio Sidebar owns brand, actions & account state.
 */
export const TopBar: React.FC<TopBarProps> = ({
  theme,
  onToggleTheme,
  onGoHome,
  onOpenSettings,
  isSettingsOpen,
  settingsTitle,
  onSettingsBack,
  isCloudSignedIn,
  isOnline,
  onSyncClick,
}) => {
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
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={onSettingsBack}
              aria-label={ka.nav.back}
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-surface-card border border-outline flex items-center justify-center text-on-surface hover:bg-surface-variant transition-colors shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h1 className="text-[17px] sm:text-lg font-bold tracking-tight text-on-surface truncate">
              {settingsTitle || ka.settings.title}
            </h1>
          </div>
        ) : (
          <button
            type="button"
            onClick={onGoHome}
            aria-label="მთავარ გვერდზე დაბრუნება — EkoNails"
            className="flex items-center gap-2.5 min-w-0 flex-1 text-left rounded-xl py-1 pr-2 -ml-1 pl-1 cursor-pointer hover:opacity-85 active:scale-[0.98] transition-all"
          >
            <EkoLogo className="w-9 h-9 sm:w-10 sm:h-10 shrink-0" />
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-[20px] sm:text-[22px] font-extrabold tracking-[-0.025em] leading-none shrink-0 bg-gradient-to-r from-[#8E4B3E] via-[#C87D6B] to-[#D49B72] dark:from-[#E9ACA0] dark:via-[#DA8F7D] dark:to-[#F0C7A4] bg-clip-text text-transparent">
                {ka.app.brand}
              </span>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-primary-container/90 text-on-primary-container border border-primary/20 shrink-0">
                {ka.app.subtitle}
              </span>
            </div>
          </button>
        )}

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={ka.nav.toggleTheme}
            className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-surface-card border border-outline flex items-center justify-center text-on-surface hover:bg-surface-variant transition-colors"
          >
            {theme === 'dark' ? <Sun className="w-[18px] h-[18px]" /> : <Moon className="w-[18px] h-[18px]" />}
          </button>

          {!isSettingsOpen && (
            <button
              type="button"
              onClick={onSyncClick || onOpenSettings}
              aria-label={`${ka.nav.settings} (${syncLabel})`}
              title={`${ka.nav.settings} • ${syncLabel}`}
              className="relative w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-surface-card border border-outline flex items-center justify-center text-on-surface hover:bg-surface-variant transition-colors"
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
    </header>
  );
};

interface DesktopSidebarProps {
  activeTab: TabId;
  onSelectTab: (tab: TabId) => void;
  onGoHome: () => void;
  onOpenNewBooking: () => void;
  onOpenSettings: () => void;
  isSettingsOpen: boolean;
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
  };
}

interface MobileNavProps {
  activeTab: TabId;
  onSelectTab: (tab: TabId) => void;
  onOpenNewBooking: () => void;
  isSettingsOpen: boolean;
}

const MOBILE_NAV_ITEMS: Array<{
  id: TabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'schedule', label: ka.nav.schedule, icon: CalendarDays },
  { id: 'clients', label: ka.nav.districts, icon: Users },
  { id: 'bookings', label: ka.nav.bookings, icon: ClipboardList },
  { id: 'analytics', label: ka.nav.analytics, icon: BarChart3 },
];

export const DesktopSidebar: React.FC<DesktopSidebarProps> = ({
  activeTab,
  onSelectTab,
  onGoHome,
  onOpenNewBooking,
  onOpenSettings,
  isSettingsOpen,
  isAssistantOpen,
  onToggleAssistant,
  theme,
  onToggleTheme,
  userEmail,
  isOnline,
}) => {
  const isCloudSignedIn = Boolean(userEmail);
  const syncLabel = !isOnline
    ? ka.app.syncOffline
    : isCloudSignedIn
      ? 'Google Sync'
      : ka.app.syncLocal;

  const navItems: Array<{
    key: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    active: boolean;
    onClick: () => void;
  }> = [
    {
      key: 'schedule',
      label: ka.nav.schedule,
      icon: CalendarDays,
      active: !isSettingsOpen && activeTab === 'schedule',
      onClick: () => onSelectTab('schedule'),
    },
    {
      key: 'bookings',
      label: ka.nav.bookings,
      icon: ClipboardList,
      active: !isSettingsOpen && activeTab === 'bookings',
      onClick: () => onSelectTab('bookings'),
    },
    {
      key: 'clients',
      label: ka.nav.clients,
      icon: Users,
      active: !isSettingsOpen && activeTab === 'clients',
      onClick: () => onSelectTab('clients'),
    },
    {
      key: 'districts',
      label: 'უბნები',
      icon: MapPin,
      active: !isSettingsOpen && activeTab === 'districts',
      onClick: () => onSelectTab('districts'),
    },
    {
      key: 'analytics',
      label: ka.nav.analytics,
      icon: BarChart3,
      active: !isSettingsOpen && activeTab === 'analytics',
      onClick: () => onSelectTab('analytics'),
    },
    {
      key: 'settings',
      label: ka.nav.settings,
      icon: Settings,
      active: isSettingsOpen,
      onClick: onOpenSettings,
    },
  ];

  return (
    <aside className="hidden md:flex flex-col w-[224px] shrink-0 sticky top-0 h-screen border-r border-outline bg-[#FFFFFF] dark:bg-[#161210] px-3.5 py-5 justify-between select-none">
      {/* Top: Brand + Primary CTA + Vertical Nav */}
      <div className="space-y-5 overflow-y-auto no-scrollbar">
        {/* Top brand row: clickable miniature EkoNails rose-gold icon + EkoNails + soft blush pill ეკო */}
        <button
          type="button"
          onClick={onGoHome}
          aria-label="მთავარ გვერდზე დაბრუნება — EkoNails"
          className="w-full flex items-center gap-2.5 px-1.5 py-1 rounded-xl text-left cursor-pointer hover:bg-surface-variant/70 active:scale-[0.98] transition-all"
        >
          <EkoLogo className="w-8 h-8 shrink-0" />
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-[17px] font-extrabold tracking-[-0.02em] leading-none text-on-surface truncate">
              {ka.app.brand}
            </span>
            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#F9EDE9] dark:bg-[#2B1F1B] text-[#9E5242] dark:text-[#F2B5A7] shrink-0">
              {ka.app.subtitle}
            </span>
          </div>
        </button>

        {/* Prominent full-width terracotta CTA button: + ახალი ჩაწერა */}
        <button
          type="button"
          onClick={onOpenNewBooking}
          className="w-full py-2.5 px-3.5 rounded-xl bg-[#9E5242] hover:bg-[#8A4436] text-white font-semibold text-[13.5px] flex items-center justify-center gap-2 shadow-[0_2px_8px_rgba(158,82,66,0.25)] active:scale-[0.99] transition-all cursor-pointer"
        >
          <Plus className="w-4 h-4 stroke-[2.5] shrink-0" />
          <span className="whitespace-nowrap">{ka.nav.addBooking}</span>
        </button>

        {/* 5 Vertical Studio Nav Items */}
        <nav aria-label="მთავარი მენიუ" className="space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                onClick={item.onClick}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13.5px] font-semibold transition-colors cursor-pointer ${
                  item.active
                    ? 'bg-[#F9EDE9] dark:bg-[#2B1F1B] text-[#9E5242] dark:text-[#F2B5A7]'
                    : 'text-on-surface-variant hover:bg-surface-variant/80 hover:text-on-surface'
                }`}
              >
                <Icon className="w-[17px] h-[17px] shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Bottom Footer: Compact AI Assistant trigger + Google Sync pill & square theme switcher */}
      <div className="pt-3.5 border-t border-outline space-y-2.5">
        <button
          type="button"
          onClick={onToggleAssistant}
          aria-pressed={isAssistantOpen}
          className={`w-full px-3 py-2 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 border transition-colors cursor-pointer ${
            isAssistantOpen
              ? 'bg-[#9E5242] text-white border-[#9E5242]'
              : 'bg-[#FAF7F4] dark:bg-[#211B18] text-on-surface border-outline hover:border-[#9E5242]/45'
          }`}
        >
          <span className="flex items-center gap-2 min-w-0">
            <Sparkles
              className={`w-3.5 h-3.5 shrink-0 ${
                isAssistantOpen ? 'text-white' : 'text-[#9E5242] dark:text-[#F2B5A7]'
              }`}
            />
            <span className="truncate">{ka.nav.aiAssistant}</span>
          </span>
          <span
            className={`text-[10px] font-bold tracking-wide shrink-0 ${
              isAssistantOpen ? 'text-white/85' : 'text-[#9E5242] dark:text-[#F2B5A7]'
            }`}
          >
            AI
          </span>
        </button>

        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onOpenSettings}
            title={userEmail || syncLabel}
            className={`flex-1 min-w-0 h-9 px-2.5 rounded-xl text-[11.5px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              !isOnline
                ? 'bg-tight-container text-on-tight-container'
                : isCloudSignedIn
                  ? 'bg-fits-container text-on-fits-container'
                  : 'bg-fits-container/80 text-on-fits-container'
            }`}
          >
            <Cloud className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{syncLabel}</span>
          </button>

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
      </div>
    </aside>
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
}) => {
  const leftItems = MOBILE_NAV_ITEMS.slice(0, 2);
  const rightItems = MOBILE_NAV_ITEMS.slice(2, 4);

  return (
    <nav
      aria-label="ქვედა ნავიგაცია"
      className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-surface-card/95 backdrop-blur-md border-t border-outline pt-1.5 pb-[max(6px,env(safe-area-inset-bottom))]"
    >
      <div className="max-w-md mx-auto h-12 px-1 flex items-center justify-between gap-0.5">
        <div className="flex-1 min-w-0 flex items-center">
          {leftItems.map((item) => {
            const Icon = item.icon;
            const active = !isSettingsOpen && activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`flex-1 min-w-0 px-0 flex flex-col items-center justify-center gap-0.5 py-0.5 rounded-xl transition-colors ${
                  active ? 'text-primary-deep' : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                <Icon className="w-[19px] h-[19px] shrink-0" />
                <span className="text-[10px] tracking-tight leading-tight font-semibold whitespace-nowrap truncate max-w-full">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>

        {/* Elevated Center + FAB — neatly proportioned for the compact bar */}
        <div className="w-[56px] shrink-0 flex items-center justify-center">
          <button
            type="button"
            onClick={onOpenNewBooking}
            aria-label={ka.nav.addBooking}
            className="-mt-3 w-12 h-12 shrink-0 rounded-full bg-primary-deep text-on-primary-deep flex items-center justify-center shadow-[0_6px_16px_rgba(158,86,69,0.35)] border-4 border-surface active:scale-95 transition-transform"
          >
            <Plus className="w-[22px] h-[22px] stroke-[2.5]" />
          </button>
        </div>

        {/* Cleanly separated right slots ("ჩაწერები" and "სტატისტიკა") */}
        <div className="flex-1 min-w-0 flex items-center">
          {rightItems.map((item) => {
            const Icon = item.icon;
            const active = !isSettingsOpen && activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`flex-1 min-w-0 px-0 flex flex-col items-center justify-center gap-0.5 py-0.5 rounded-xl transition-colors ${
                  active ? 'text-primary-deep' : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                <Icon className="w-[19px] h-[19px] shrink-0" />
                <span className="text-[10px] tracking-tight leading-tight font-semibold whitespace-nowrap truncate max-w-full">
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
