import React, { useRef } from 'react';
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
  Repeat,
  Clock,
  HardDrive,
  CloudUpload,
  CloudDownload,
  FileDown,
  FileUp,
  Navigation,
  Bell,
  ExternalLink,
  Sparkles,
} from 'lucide-react';
import {
  BackupFrequency,
  GpsPermissionsState,
  GpsPermissionStatus,
  ServiceItem,
  SettingsSubPage,
  UserSettings,
} from '../types';
import { ka } from '../locales/ka';
import { getActiveCar } from '../utils/scheduling';
import { formatBackupDateKa } from '../utils/backupUtils';
import { getPlatformUpdatePolicy, isNativePlatformSafe } from '../utils/platform';
import { CURRENT_APP_VERSION, LATEST_RELEASE_URL } from '../services/updater';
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
  onUpdateRecurringInterval: (minDays: number, maxDays: number) => void;
  onUpdateWorkingHours: (workStartTime: string, workEndTime: string) => void;
  onChangeBackupFrequency: (frequency: BackupFrequency) => void;
  onBackupNowDrive: () => void;
  onRestoreDrive: () => void;
  onDownloadLocalBackup: () => void;
  onUploadLocalBackupFile: (file: File) => void;
  onCheckUpdate: () => void;
  onResetSampleData: () => void;
}

const BACKUP_FREQ_OPTIONS: BackupFrequency[] = ['1w', '2w', '1m', '2m', '6m', '1y'];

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
  onUpdateRecurringInterval,
  onUpdateWorkingHours,
  onChangeBackupFrequency,
  onBackupNowDrive,
  onRestoreDrive,
  onDownloadLocalBackup,
  onUploadLocalBackupFile,
  onCheckUpdate,
  onResetSampleData,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const updatePolicy = getPlatformUpdatePolicy(isNativeApp);

  const activeCar = getActiveCar(settings);
  const transportSummary =
    settings.transportMode === 'car'
      ? `${activeCar.name} · ${activeCar.consumptionPer100Km} ${ka.units.per100Km}`
      : settings.transportMode === 'taxi'
        ? `${ka.transport.modeTaxi} · ${settings.taxiAvgFare} ${ka.units.gel}`
        : `${ka.transport.modeTransit} · ${settings.transitFare} ${ka.units.gel}`;

  const lastBackupFormatted = formatBackupDateKa(settings.lastBackupAt);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onUploadLocalBackupFile(file);
    }
    e.target.value = '';
  };

  return (
    <div className="space-y-4 max-w-2xl mx-auto lg:max-w-none lg:mx-0 lg:space-y-0 lg:grid lg:grid-cols-2 lg:gap-5 lg:items-start">
      {/* LEFT COLUMN (and Full Stack on Mobile): Transport, Recurring, Hours, GPS, Backup, Integrations & AI Importer */}
      <div className="space-y-4">
        {/* Compact Sub-page Navigation Card 1: Transport & Costs */}
        <button
          type="button"
          onClick={() => onNavigateSubPage('transport')}
          className="w-full rounded-3xl lg:rounded-2xl bg-surface-card border border-outline p-4 flex items-center justify-between gap-3 text-left shadow-[0_1px_2px_rgba(44,34,30,0.04)] hover:bg-surface-variant/40 transition-colors cursor-pointer"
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

        {/* Compact Sub-page Navigation Card 2: Services & Pricing (Mobile ONLY — Desktop renders inline on Right) */}
        <button
          type="button"
          onClick={() => onNavigateSubPage('services')}
          className="lg:hidden w-full rounded-3xl bg-surface-card border border-outline p-4 flex items-center justify-between gap-3 text-left shadow-[0_1px_2px_rgba(44,34,30,0.04)] hover:bg-surface-variant/40 transition-colors"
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

      {/* Compact Sub-page Navigation Card 3: AI Notes Importer */}
      <button
        type="button"
        onClick={() => onNavigateSubPage('import')}
        className="w-full rounded-3xl bg-surface-card border border-outline p-4 flex items-center justify-between gap-3 text-left shadow-[0_1px_2px_rgba(44,34,30,0.04)] hover:bg-surface-variant/40 transition-colors"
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

      {/* Recurring Client Visit Interval Card */}
      <section className="rounded-3xl bg-surface-card border border-outline p-5 space-y-3.5 shadow-[0_1px_2px_rgba(44,34,30,0.04)]">
        <div className="flex items-center gap-2 text-primary-deep font-bold text-sm">
          <Repeat className="w-4 h-4 shrink-0" />
          <span>{ka.settings.recurringCardTitle}</span>
        </div>
        <p className="text-xs text-on-surface-variant leading-relaxed">
          {ka.settings.recurringCardHint}
        </p>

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
              value={settings.recurringMinDays}
              onChange={(val) => {
                const nextMin = Math.max(1, Math.min(365, Math.round(val)));
                if (nextMin <= settings.recurringMaxDays) {
                  onUpdateRecurringInterval(nextMin, settings.recurringMaxDays);
                }
              }}
              onCommit={(val) => {
                const nextMin = Math.max(1, Math.min(365, Math.round(val)));
                const nextMax = Math.max(nextMin, settings.recurringMaxDays);
                onUpdateRecurringInterval(nextMin, nextMax);
              }}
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
              value={settings.recurringMaxDays}
              onChange={(val) => {
                const nextMax = Math.max(1, Math.min(365, Math.round(val)));
                if (nextMax >= settings.recurringMinDays) {
                  onUpdateRecurringInterval(settings.recurringMinDays, nextMax);
                }
              }}
              onCommit={(val) => {
                const nextMax = Math.max(1, Math.min(365, Math.round(val)));
                const nextMin = Math.min(settings.recurringMinDays, nextMax);
                onUpdateRecurringInterval(nextMin, nextMax);
              }}
              className="w-full h-11 px-3 rounded-xl bg-surface-variant text-sm font-bold text-on-surface tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/40"
            />
          </div>
        </div>
      </section>

      {/* Working Hours Card */}
      <section className="rounded-3xl bg-surface-card border border-outline p-5 space-y-3.5 shadow-[0_1px_2px_rgba(44,34,30,0.04)]">
        <div className="flex items-center gap-2 text-primary-deep font-bold text-sm">
          <Clock className="w-4 h-4 shrink-0" />
          <span>{ka.settings.workingHoursCardTitle}</span>
        </div>
        <p className="text-xs text-on-surface-variant leading-relaxed">
          {ka.settings.workingHoursHint}
        </p>

        <div className="grid grid-cols-2 gap-3 items-end">
          <div className="min-w-0">
            <label
              htmlFor="settings-work-start"
              className="block text-[11px] leading-snug font-semibold text-on-surface-variant mb-1.5"
            >
              {ka.settings.workStartLabel}
            </label>
            <input
              id="settings-work-start"
              type="time"
              value={settings.workStartTime}
              onChange={(e) => {
                if (e.target.value) {
                  onUpdateWorkingHours(e.target.value, settings.workEndTime);
                }
              }}
              className="w-full h-11 px-3 rounded-xl bg-surface-variant text-sm font-bold text-on-surface tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/40"
            />
          </div>
          <div className="min-w-0">
            <label
              htmlFor="settings-work-end"
              className="block text-[11px] leading-snug font-semibold text-on-surface-variant mb-1.5"
            >
              {ka.settings.workEndLabel}
            </label>
            <input
              id="settings-work-end"
              type="time"
              value={settings.workEndTime}
              onChange={(e) => {
                if (e.target.value) {
                  onUpdateWorkingHours(settings.workStartTime, e.target.value);
                }
              }}
              className="w-full h-11 px-3 rounded-xl bg-surface-variant text-sm font-bold text-on-surface tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/40"
            />
          </div>
        </div>
      </section>

      {/* Smart GPS Location Control Card */}
      <section className="rounded-3xl bg-surface-card border border-outline p-5 space-y-4 shadow-[0_1px_2px_rgba(44,34,30,0.04)]">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 text-primary-deep font-bold text-sm">
              <Navigation className="w-4 h-4 shrink-0" />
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

        <div className="space-y-2 pt-1 border-t border-outline/70">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="flex items-center gap-1.5 font-medium text-on-surface">
              <MapPin className="w-3.5 h-3.5 text-primary-deep shrink-0" />
              <span>{ka.gps.locationPermLabel}</span>
            </span>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${getPermBadgeClass(
                gpsPermissions.location
              )}`}
            >
              {formatPermLabel(gpsPermissions.location)}
            </span>
          </div>

          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="flex items-center gap-1.5 font-medium text-on-surface">
              <Bell className="w-3.5 h-3.5 text-primary-deep shrink-0" />
              <span>{ka.gps.notificationsPermLabel}</span>
            </span>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${getPermBadgeClass(
                gpsPermissions.notifications
              )}`}
            >
              {formatPermLabel(gpsPermissions.notifications)}
            </span>
          </div>

          {(gpsPermissions.location !== 'granted' ||
            gpsPermissions.notifications !== 'granted') && (
            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={onRequestGpsPermissions}
                className="w-full h-10 rounded-xl bg-surface-variant hover:bg-outline/60 text-on-surface text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors border border-outline/60 cursor-pointer"
              >
                <Navigation className="w-3.5 h-3.5 text-primary-deep" />
                <span>{ka.gps.requestPermsBtn}</span>
              </button>
              {gpsPermissions.location === 'denied' && (
                <p className="text-[11px] text-on-surface-variant leading-relaxed">
                  თუ სისტემა აღარ გიჩვენებთ მოთხოვნას, გახსენით ტელეფონის პარამეტრები → EkoNails → უფლებები → ლოკაცია და დაუშვით წვდომა.
                </p>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Google Drive & Offline JSON Backup Card */}
      <section className="rounded-3xl bg-surface-card border border-outline p-5 space-y-4 shadow-[0_1px_2px_rgba(44,34,30,0.04)]">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-primary-deep font-bold text-sm">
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
                  className={`h-9 rounded-xl text-xs font-semibold border transition-colors ${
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

        {/* Google Drive Primary Backup & Restore Actions */}
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={backupBusy !== 'idle'}
            onClick={onBackupNowDrive}
            className="h-11 px-3 rounded-2xl bg-primary-deep text-on-primary-deep text-xs font-bold flex items-center justify-center gap-1.5 hover:opacity-95 transition-opacity disabled:opacity-60"
          >
            <CloudUpload className="w-4 h-4 shrink-0" />
            <span className="truncate">
              {backupBusy === 'saving' ? ka.settings.backupSaving : ka.settings.backupSaveNowBtn}
            </span>
          </button>
          <button
            type="button"
            disabled={backupBusy !== 'idle'}
            onClick={onRestoreDrive}
            className="h-11 px-3 rounded-2xl bg-surface-variant hover:bg-outline/60 text-on-surface text-xs font-bold flex items-center justify-center gap-1.5 transition-colors border border-outline/60 disabled:opacity-60"
          >
            <CloudDownload className="w-4 h-4 text-primary-deep shrink-0" />
            <span className="truncate">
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
              className="h-10 px-3 rounded-xl bg-surface-card hover:bg-surface-variant text-on-surface text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors border border-outline"
            >
              <FileDown className="w-3.5 h-3.5 text-primary-deep shrink-0" />
              <span className="truncate">{ka.settings.backupDownloadJsonBtn}</span>
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="h-10 px-3 rounded-xl bg-surface-card hover:bg-surface-variant text-on-surface text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors border border-outline"
            >
              <FileUp className="w-3.5 h-3.5 text-primary-deep shrink-0" />
              <span className="truncate">{ka.settings.backupUploadJsonBtn}</span>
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
      </section>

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

        {/* Update Status / Check for Updates & Version History */}
        <div className="space-y-2.5 pt-1">
          {updatePolicy.showManualCheckButton ? (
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
          className="w-full h-10 rounded-xl text-xs font-semibold text-on-surface-variant hover:text-on-surface hover:bg-surface-variant/60 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>{ka.settings.resetSampleData}</span>
        </button>
      </section>
      </div>

      {/* RIGHT COLUMN (Desktop lg+ ONLY): Inline Services & Pricing Catalog */}
      <div className="hidden lg:block rounded-2xl bg-surface-card border border-outline p-5">
        <ServicesSettingsView
          embeddedDesktop
          services={services}
          ownerId={ownerId}
          onAddServiceAtTop={onAddServiceAtTop}
          onUpdateService={onUpdateService}
          onDeleteService={onDeleteService}
        />
      </div>
    </div>
  );
};
