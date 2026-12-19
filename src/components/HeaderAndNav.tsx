import React from 'react';
import {
  CalendarDays,
  Building2,
  Plus,
  Sparkles,
  BarChart3,
  Settings,
  Moon,
  Sun,
  Cloud,
  CloudOff,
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
  return (
    <header className="sticky top-0 z-30 bg-surface/95 backdrop-blur-md border-b border-outline">
      <div className="max-w-6xl mx-auto px-3 sm:px-4 h-16 flex items-center justify-between gap-1.5 sm:gap-2">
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
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
            <EkoLogo className="w-9 h-9 sm:w-10 sm:h-10" />
            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
              <span className="text-[17px] sm:text-[19px] font-bold tracking-tight text-on-surface leading-none shrink-0">
                {ka.app.brand}
              </span>
              <span className="px-1.5 sm:px-2 py-0.5 rounded-full text-[11px] sm:text-[12px] font-semibold bg-primary-container text-on-primary-container shrink-0">
                {ka.app.subtitle}
              </span>
            </div>
          </div>
        )}

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {!isSettingsOpen && (
            <button
              type="button"
              onClick={onSyncClick}
              aria-label={isCloudSignedIn ? ka.settings.googleConnected : ka.settings.googleDisconnected}
              className={`h-8 sm:h-9 px-2 sm:px-2.5 rounded-full text-[11px] sm:text-[12px] font-semibold flex items-center gap-1 sm:gap-1.5 border transition-colors whitespace-nowrap ${
                !isOnline
                  ? 'bg-tight-container text-on-tight-container border-tight/20'
                  : isCloudSignedIn
                    ? 'bg-fits-container text-on-fits-container border-fits/20'
                    : 'bg-surface-variant text-on-surface-variant border-outline hover:bg-outline/40'
              }`}
            >
              {isOnline ? <Cloud className="w-3.5 h-3.5 shrink-0" /> : <CloudOff className="w-3.5 h-3.5 shrink-0" />}
              <span>
                {!isOnline
                  ? ka.app.syncOffline
                  : isCloudSignedIn
                    ? ka.app.syncCloud
                    : ka.app.syncLocal}
              </span>
            </button>
          )}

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
              onClick={onOpenSettings}
              aria-label={ka.nav.settings}
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-surface-card border border-outline flex items-center justify-center text-on-surface hover:bg-surface-variant transition-colors"
            >
              <Settings className="w-[18px] h-[18px]" />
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
  { id: 'districts', label: ka.nav.districts, icon: Building2 },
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
      className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-surface-card/95 backdrop-blur-md border-t border-outline pb-[env(safe-area-inset-bottom)]"
    >
      <div className="max-w-md mx-auto h-[68px] px-1 grid grid-cols-[1fr_1fr_56px_1.05fr_1.24fr] items-center">
        {leftItems.map((item) => {
          const Icon = item.icon;
          const active = !isSettingsOpen && activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`min-w-0 flex flex-col items-center justify-center gap-1 py-1.5 px-0.5 rounded-xl transition-colors ${
                active ? 'text-primary-deep' : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <Icon className="w-5 h-5 shrink-0" />
              <span className="text-[10.5px] leading-tight font-semibold tracking-[-0.015em] whitespace-nowrap">
                {item.label}
              </span>
            </button>
          );
        })}

        {/* Elevated Center + FAB */}
        <div className="flex items-center justify-center">
          <button
            type="button"
            onClick={onOpenNewBooking}
            aria-label={ka.nav.addBooking}
            className="-mt-6 w-14 h-14 rounded-full bg-primary-deep text-on-primary-deep flex items-center justify-center shadow-[0_6px_18px_rgba(158,86,69,0.35)] border-4 border-surface active:scale-95 transition-transform"
          >
            <Plus className="w-7 h-7 stroke-[2.4]" />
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
              className={`min-w-0 flex flex-col items-center justify-center gap-1 py-1.5 px-0.5 rounded-xl transition-colors ${
                active ? 'text-primary-deep' : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <Icon className="w-5 h-5 shrink-0" />
              <span className="text-[10.5px] leading-tight font-semibold tracking-[-0.015em] whitespace-nowrap">
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
