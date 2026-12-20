import React from 'react';
import {
  CalendarDays,
  Users,
  Plus,
  Sparkles,
  BarChart3,
  Settings,
  Moon,
  Sun,
  ArrowLeft,
} from 'lucide-react';
import { TabId, ThemeMode } from '../types';
import { ka } from '../locales/ka';
import { EkoLogo } from './EkoLogo';

interface TopBarProps {
  theme: ThemeMode;
  onToggleTheme: () => void;
  onOpenSettings: () => void;
  isSettingsOpen: boolean;
  settingsTitle?: string;
  onSettingsBack?: () => void;
  isCloudSignedIn: boolean;
  isOnline: boolean;
  onSyncClick: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  theme,
  onToggleTheme,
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
    <header className="sticky top-0 z-30 bg-surface/95 backdrop-blur-md border-b border-outline pt-[var(--app-safe-top)]">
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
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <EkoLogo className="w-9 h-9 sm:w-10 sm:h-10 shrink-0" />
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-[20px] sm:text-[22px] font-extrabold tracking-[-0.025em] leading-none shrink-0 bg-gradient-to-r from-[#8E4B3E] via-[#C87D6B] to-[#D49B72] dark:from-[#E9ACA0] dark:via-[#DA8F7D] dark:to-[#F0C7A4] bg-clip-text text-transparent">
                {ka.app.brand}
              </span>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-primary-container/90 text-on-primary-container border border-primary/20 shrink-0">
                {ka.app.subtitle}
              </span>
            </div>
          </div>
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

interface NavigationProps {
  activeTab: TabId;
  onSelectTab: (tab: TabId) => void;
  onOpenNewBooking: () => void;
  onOpenSettings: () => void;
  isSettingsOpen: boolean;
}

const NAV_ITEMS: Array<{ id: TabId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'schedule', label: ka.nav.schedule, icon: CalendarDays },
  { id: 'districts', label: ka.nav.districts, icon: Users },
  { id: 'import', label: ka.nav.import, icon: Sparkles },
  { id: 'analytics', label: ka.nav.analytics, icon: BarChart3 },
];

export const DesktopSidebar: React.FC<NavigationProps> = ({
  activeTab,
  onSelectTab,
  onOpenNewBooking,
  onOpenSettings,
  isSettingsOpen,
}) => {
  return (
    <aside className="hidden lg:flex flex-col w-64 shrink-0 sticky top-16 h-[calc(100vh-4rem)] border-r border-outline bg-surface-card/60 px-4 py-5 justify-between">
      <div className="space-y-2">
        <button
          type="button"
          onClick={onOpenNewBooking}
          className="w-full mb-4 h-12 rounded-2xl bg-primary-deep text-on-primary-deep font-semibold text-sm flex items-center justify-center gap-2 shadow-sm hover:opacity-95 transition-opacity"
        >
          <Plus className="w-5 h-5" />
          <span>{ka.nav.addBooking}</span>
        </button>

        <nav aria-label="მთავარი მენიუ" className="space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = !isSettingsOpen && activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-3 rounded-xl text-sm font-semibold transition-colors ${
                  active
                    ? 'bg-primary-container text-on-primary-container'
                    : 'text-on-surface-variant hover:bg-surface-variant hover:text-on-surface'
                }`}
              >
                <Icon className="w-5 h-5 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <button
        type="button"
        onClick={onOpenSettings}
        className={`w-full flex items-center gap-3 px-3.5 py-3 rounded-xl text-sm font-semibold transition-colors ${
          isSettingsOpen
            ? 'bg-primary-container text-on-primary-container'
            : 'text-on-surface-variant hover:bg-surface-variant hover:text-on-surface'
        }`}
      >
        <Settings className="w-5 h-5 shrink-0" />
        <span>{ka.nav.settings}</span>
      </button>
    </aside>
  );
};

export const MobileBottomNav: React.FC<Omit<NavigationProps, 'onOpenSettings'>> = ({
  activeTab,
  onSelectTab,
  onOpenNewBooking,
  isSettingsOpen,
}) => {
  const leftItems = NAV_ITEMS.slice(0, 2);
  const rightItems = NAV_ITEMS.slice(2, 4);

  return (
    <nav
      aria-label="ქვედა ნავიგაცია"
      className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-surface-card/95 backdrop-blur-md border-t border-outline pb-[var(--app-safe-bottom)]"
    >
      <div className="max-w-md mx-auto min-h-[68px] py-1 px-1 grid grid-cols-[1fr_1fr_56px_1fr_1.15fr] gap-0.5 items-center">
        {leftItems.map((item) => {
          const Icon = item.icon;
          const active = !isSettingsOpen && activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`min-w-0 flex flex-col items-center justify-center gap-1 py-1 px-0.5 rounded-xl transition-colors ${
                active ? 'text-primary-deep' : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <Icon className="w-5 h-5 shrink-0" />
              <span className="text-[9.5px] leading-tight font-semibold tracking-[-0.02em] truncate max-w-full">
                {item.label}
              </span>
            </button>
          );
        })}

        {/* Elevated Center + FAB — fixed px dimensions prevent oval distortion under enlarged OS fonts */}
        <div className="flex items-center justify-center">
          <button
            type="button"
            onClick={onOpenNewBooking}
            aria-label={ka.nav.addBooking}
            className="-mt-6 w-[52px] h-[52px] shrink-0 rounded-full bg-primary-deep text-on-primary-deep flex items-center justify-center shadow-[0_6px_18px_rgba(158,86,69,0.35)] border-4 border-surface active:scale-95 transition-transform"
          >
            <Plus className="w-[24px] h-[24px] stroke-[2.5]" />
          </button>
        </div>

        {/* Cleanly separated right slots ("იმპორტი" and "სტატისტიკა") */}
        {rightItems.map((item) => {
          const Icon = item.icon;
          const active = !isSettingsOpen && activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`min-w-0 flex flex-col items-center justify-center gap-1 py-1 px-0.5 rounded-xl transition-colors ${
                active ? 'text-primary-deep' : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <Icon className="w-5 h-5 shrink-0" />
              <span className="text-[9.5px] leading-tight font-semibold tracking-[-0.02em] truncate max-w-full">
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
