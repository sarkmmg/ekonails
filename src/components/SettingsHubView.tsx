import React from 'react';
import {
  Car,
  ChevronRight,
  Flower2,
  RefreshCw,
  Check,
  Download,
  LogOut,
  MapPin,
  RotateCcw,
  History,
} from 'lucide-react';
import { SettingsSubPage, UserSettings } from '../types';
import { ka } from '../locales/ka';
import { getActiveCar } from '../utils/scheduling';
import { CURRENT_APP_VERSION } from '../services/updater';

interface SettingsHubViewProps {
  settings: UserSettings;
  servicesCount: number;
  userEmail: string | null;
  isSigningIn: boolean;
  mapsConfigured: boolean;
  checkingUpdate: boolean;
  onNavigateSubPage: (page: SettingsSubPage) => void;
  onSignInGoogle: () => void;
  onSignOutGoogle: () => void;
  onToggleCalendarSync: (nextVal: boolean) => void;
  onToggleAutoReminders: (nextVal: boolean) => void;
  onCheckUpdate: () => void;
  onResetSampleData: () => void;
}

export const SettingsHubView: React.FC<SettingsHubViewProps> = ({
  settings,
  servicesCount,
  userEmail,
  isSigningIn,
  mapsConfigured,
  checkingUpdate,
  onNavigateSubPage,
  onSignInGoogle,
  onSignOutGoogle,
  onToggleCalendarSync,
  onToggleAutoReminders,
  onCheckUpdate,
  onResetSampleData,
}) => {
  const activeCar = getActiveCar(settings);
  const transportSummary =
    settings.transportMode === 'car'
      ? `${activeCar.name} · ${activeCar.consumptionPer100Km} ${ka.units.per100Km}`
      : settings.transportMode === 'taxi'
        ? `${ka.transport.modeTaxi} · ${settings.taxiAvgFare} ${ka.units.gel}`
        : `${ka.transport.modeTransit} · ${settings.transitFare} ${ka.units.gel}`;

  return (
    <div className="space-y-4 max-w-2xl mx-auto">
      {/* Compact Sub-page Navigation Card 1: Transport & Costs */}
      <button
        type="button"
        onClick={() => onNavigateSubPage('transport')}
        className="w-full rounded-3xl bg-surface-card border border-outline p-4 flex items-center justify-between gap-3 text-left shadow-[0_1px_2px_rgba(44,34,30,0.04)] hover:bg-surface-variant/40 transition-colors"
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

      {/* Compact Sub-page Navigation Card 2: Services & Pricing */}
      <button
        type="button"
        onClick={() => onNavigateSubPage('services')}
        className="w-full rounded-3xl bg-surface-card border border-outline p-4 flex items-center justify-between gap-3 text-left shadow-[0_1px_2px_rgba(44,34,30,0.04)] hover:bg-surface-variant/40 transition-colors"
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
        <ChevronRight className="w-5 h-5 text-on-surface-variant shrink-0" />
      </button>

      {/* Integrations & Auto-Update Card */}
      <section className="rounded-3xl bg-surface-card border border-outline p-5 space-y-4 shadow-[0_1px_2px_rgba(44,34,30,0.04)]">
        <div className="flex items-center gap-2 text-primary-deep font-bold text-sm">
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
                className="h-8 px-2.5 rounded-xl bg-surface-variant text-on-surface-variant hover:text-conflict text-xs font-semibold inline-flex items-center gap-1"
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
              className="h-10 px-3.5 rounded-xl bg-surface-card border border-outline shadow-xs hover:bg-surface-variant transition-colors inline-flex items-center gap-2 text-xs font-semibold text-on-surface disabled:opacity-60"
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
        <div className="space-y-3">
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
              className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors shrink-0 ${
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
              className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors shrink-0 ${
                settings.autoReminders
                  ? 'bg-primary-deep text-on-primary-deep'
                  : 'bg-surface-variant text-transparent border border-outline'
              }`}
            >
              <Check className="w-4 h-4 stroke-[2.6]" />
            </button>
          </div>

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
        </div>

        {/* Check for Updates & Version History Buttons */}
        <div className="space-y-2.5">
          <button
            type="button"
            disabled={checkingUpdate}
            onClick={onCheckUpdate}
            className="w-full h-11 rounded-2xl bg-surface-variant hover:bg-outline/60 text-on-surface text-sm font-semibold flex items-center justify-center gap-2 transition-colors border border-outline/60"
          >
            <Download className="w-4 h-4 text-primary-deep" />
            <span>
              {checkingUpdate
                ? ka.settings.checkingUpdates
                : ka.settings.checkUpdatesBtn(CURRENT_APP_VERSION)}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onNavigateSubPage('changelog')}
            className="w-full h-11 rounded-2xl bg-surface-card hover:bg-surface-variant/70 text-on-surface text-sm font-semibold flex items-center justify-between px-4 transition-colors border border-outline"
          >
            <span className="flex items-center gap-2 min-w-0">
              <History className="w-4 h-4 text-primary-deep shrink-0" />
              <span className="truncate">{ka.settings.changelogHistoryBtn}</span>
            </span>
            <ChevronRight className="w-4 h-4 text-on-surface-variant shrink-0" />
          </button>
        </div>

        {/* Secondary Reset Sample Data Action */}
        <button
          type="button"
          onClick={onResetSampleData}
          className="w-full h-10 rounded-xl text-xs font-semibold text-on-surface-variant hover:text-on-surface hover:bg-surface-variant/60 flex items-center justify-center gap-1.5 transition-colors"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>{ka.settings.resetSampleData}</span>
        </button>
      </section>
    </div>
  );
};
