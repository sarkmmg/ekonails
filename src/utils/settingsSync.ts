import {
  BackupFrequency,
  CarProfile,
  HomeBaseConfig,
  ThemeMode,
  TransportMode,
  UserSettings,
} from '../types';
import { createDefaultSettings } from '../data/sampleData';
import { DEFAULT_DAYS_OFF, normalizeDaysOffList } from './flexibleBooking';
import { resolveLocationCoords } from './scheduling';

export const THEME_STORAGE_KEY = 'ekonails_theme';
export const SETTINGS_STORAGE_KEY = 'ekonails_settings_v1';

const VALID_MODES: readonly TransportMode[] = ['car', 'taxi', 'transit'];
const VALID_BACKUP_FREQUENCIES: readonly BackupFrequency[] = ['1w', '2w', '1m', '2m', '6m', '1y'];
const TIME_HHMM_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

function clampNumber(val: unknown, min: number, max: number, fallback: number): number {
  const num = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function sanitizeCarId(val: unknown, fallback: string): string {
  const raw = String(val ?? '').trim();
  if (/^[a-zA-Z0-9_-]{1,128}$/.test(raw)) return raw;
  return fallback;
}

function sanitizeTimeHHMM(val: unknown, fallback: string): string {
  const raw = String(val ?? '').trim();
  return TIME_HHMM_REGEX.test(raw) ? raw : fallback;
}

function sanitizeIsoTimestamp(val: unknown): string {
  const raw = String(val ?? '').trim();
  if (!raw || raw.length > 40) return '';
  const ts = Date.parse(raw);
  return Number.isFinite(ts) ? raw : '';
}

export function sanitizeCarsList(rawCars: unknown, fallbackCars: CarProfile[]): CarProfile[] {
  if (!Array.isArray(rawCars) || rawCars.length === 0) {
    return fallbackCars.map((c) => ({ ...c }));
  }

  const cleaned: CarProfile[] = [];
  const seenIds = new Set<string>();

  for (let i = 0; i < Math.min(rawCars.length, 10); i++) {
    const item = rawCars[i] as Partial<CarProfile> | null | undefined;
    if (!item || typeof item !== 'object') continue;
    const baseId = sanitizeCarId(item.id, `car-${i + 1}`);
    const id = seenIds.has(baseId) ? `${baseId}-${i}` : baseId;
    seenIds.add(id);

    const name = String(item.name ?? '').trim().slice(0, 80) || `ავტომობილი ${i + 1}`;
    cleaned.push({
      id,
      name,
      consumptionPer100Km: clampNumber(item.consumptionPer100Km, 0, 40, 5.5),
      fuelPricePerLiter: clampNumber(item.fuelPricePerLiter, 0, 20, 3.2),
    });
  }

  return cleaned.length > 0 ? cleaned : fallbackCars.map((c) => ({ ...c }));
}

export function normalizeTheme(val: unknown, fallback: ThemeMode = 'light'): ThemeMode {
  if (val === 'dark' || val === 'light') return val;
  return fallback;
}

export function normalizeUserSettings(
  raw: Partial<UserSettings> | null | undefined,
  ownerId = 'local-user',
  fallbackTheme: ThemeMode = 'light'
): UserSettings {
  const defaults = createDefaultSettings(ownerId);
  if (!raw || typeof raw !== 'object') {
    return { ...defaults, theme: fallbackTheme };
  }

  const cars = sanitizeCarsList(raw.cars, defaults.cars);
  const rawActiveId = sanitizeCarId(raw.activeCarId, cars[0].id);
  const activeCarId = cars.some((c) => c.id === rawActiveId) ? rawActiveId : cars[0].id;
  const transportMode = VALID_MODES.includes(raw.transportMode as TransportMode)
    ? (raw.transportMode as TransportMode)
    : defaults.transportMode;

  const recurringMinDays = Math.round(
    clampNumber(raw.recurringMinDays, 1, 180, defaults.recurringMinDays)
  );
  const rawMax = Math.round(
    clampNumber(raw.recurringMaxDays, 1, 180, defaults.recurringMaxDays)
  );
  const recurringMaxDays = Math.max(recurringMinDays, rawMax);

  const workStartTime = sanitizeTimeHHMM(raw.workStartTime, defaults.workStartTime);
  const workEndTime = sanitizeTimeHHMM(raw.workEndTime, defaults.workEndTime);

  const backupFrequency = VALID_BACKUP_FREQUENCIES.includes(
    raw.backupFrequency as BackupFrequency
  )
    ? (raw.backupFrequency as BackupFrequency)
    : defaults.backupFrequency;

  const lastBackupAt = sanitizeIsoTimestamp(raw.lastBackupAt);
  const customGeminiApiKey =
    typeof raw.customGeminiApiKey === 'string' && raw.customGeminiApiKey.trim()
      ? raw.customGeminiApiKey.trim().slice(0, 200)
      : undefined;
  const rawWaUrl =
    typeof raw.waAvatarApiUrl === 'string'
      ? raw.waAvatarApiUrl.trim().replace(/\/+$/, '').slice(0, 300)
      : undefined;
  const rawWaKey =
    typeof raw.waAvatarApiKey === 'string' ? raw.waAvatarApiKey.trim().slice(0, 300) : undefined;
  const bothBlank = rawWaUrl === '' && rawWaKey === '';
  const waAvatarApiUrl =
    rawWaUrl === undefined || bothBlank ? defaults.waAvatarApiUrl || '' : rawWaUrl;
  const waAvatarApiKey =
    rawWaKey === undefined || bothBlank ? defaults.waAvatarApiKey || '' : rawWaKey;
  const emailNotificationsEnabled =
    typeof raw.emailNotificationsEnabled === 'boolean' ? raw.emailNotificationsEnabled : true;
  const adminNotificationEmails = Array.isArray(raw.adminNotificationEmails)
    ? Array.from(
        new Set(
          raw.adminNotificationEmails
            .map((e) => String(e ?? '').trim().toLowerCase())
            .filter((e) => e.length >= 5 && e.length <= 160 && e.includes('@') && e.includes('.'))
        )
      ).slice(0, 10)
    : [];

  const daysOff = normalizeDaysOffList(raw.daysOff, defaults.daysOff || DEFAULT_DAYS_OFF);

  const homeAddress =
    typeof raw.homeAddress === 'string' ? raw.homeAddress.trim().slice(0, 240) : '';
  const homeCity = typeof raw.homeCity === 'string' ? raw.homeCity.trim().slice(0, 80) : '';
  const homeDistrict =
    typeof raw.homeDistrict === 'string' ? raw.homeDistrict.trim().slice(0, 80) : '';
  const rawLat = typeof raw.homeLat === 'number' ? raw.homeLat : Number(raw.homeLat);
  const rawLng = typeof raw.homeLng === 'number' ? raw.homeLng : Number(raw.homeLng);
  const validHomeCoords =
    raw.homeLat !== null &&
    raw.homeLat !== undefined &&
    raw.homeLat !== ('' as unknown) &&
    raw.homeLng !== null &&
    raw.homeLng !== undefined &&
    raw.homeLng !== ('' as unknown) &&
    Number.isFinite(rawLat) &&
    Number.isFinite(rawLng) &&
    rawLat >= -90 &&
    rawLat <= 90 &&
    rawLng >= -180 &&
    rawLng <= 180;
  const homeLat = validHomeCoords ? rawLat : null;
  const homeLng = validHomeCoords ? rawLng : null;
  const includeReturnTripHome =
    typeof raw.includeReturnTripHome === 'boolean' ? raw.includeReturnTripHome : true;

  return {
    ownerId: sanitizeCarId(ownerId || raw.ownerId, 'local-user'),
    theme: normalizeTheme(raw.theme, fallbackTheme),
    transportMode,
    activeCarId,
    cars,
    taxiAvgFare: clampNumber(raw.taxiAvgFare, 0, 1000, defaults.taxiAvgFare),
    transitFare: clampNumber(raw.transitFare, 0, 100, defaults.transitFare),
    parkingRatePerHour: clampNumber(raw.parkingRatePerHour, 0, 100, defaults.parkingRatePerHour),
    setupBufferMinutes: Math.round(
      clampNumber(raw.setupBufferMinutes, 0, 120, defaults.setupBufferMinutes)
    ),
    googleCalendarSync: Boolean(raw.googleCalendarSync),
    autoReminders:
      typeof raw.autoReminders === 'boolean' ? raw.autoReminders : defaults.autoReminders,
    recurringMinDays,
    recurringMaxDays,
    workStartTime,
    workEndTime,
    backupFrequency,
    lastBackupAt,
    gpsTrackingEnabled: Boolean(raw.gpsTrackingEnabled),
    homeAddress,
    homeCity,
    homeDistrict,
    homeLat,
    homeLng,
    includeReturnTripHome,
    daysOff,
    emailNotificationsEnabled,
    adminNotificationEmails,
    ...(customGeminiApiKey ? { customGeminiApiKey } : {}),
    ...(waAvatarApiUrl ? { waAvatarApiUrl } : { waAvatarApiUrl: '' }),
    ...(waAvatarApiKey ? { waAvatarApiKey } : { waAvatarApiKey: '' }),
  };
}

export function sanitizeHomeBaseConfig(raw: Partial<HomeBaseConfig> | null | undefined): HomeBaseConfig {
  const address = typeof raw?.address === 'string' ? raw.address.trim().slice(0, 240) : '';
  const city = typeof raw?.city === 'string' ? raw.city.trim().slice(0, 80) : '';
  const district = typeof raw?.district === 'string' ? raw.district.trim().slice(0, 80) : '';
  const latNum = typeof raw?.lat === 'number' ? raw.lat : Number(raw?.lat);
  const lngNum = typeof raw?.lng === 'number' ? raw.lng : Number(raw?.lng);
  const hasCoords =
    raw?.lat !== null &&
    raw?.lat !== undefined &&
    raw?.lng !== null &&
    raw?.lng !== undefined &&
    Number.isFinite(latNum) &&
    Number.isFinite(lngNum) &&
    latNum >= -90 &&
    latNum <= 90 &&
    lngNum >= -180 &&
    lngNum <= 180;
  return {
    address,
    city,
    district,
    lat: hasCoords ? Math.round(latNum * 1_000_000) / 1_000_000 : null,
    lng: hasCoords ? Math.round(lngNum * 1_000_000) / 1_000_000 : null,
    includeReturnTrip: typeof raw?.includeReturnTrip === 'boolean' ? raw.includeReturnTrip : true,
  };
}

export function extractHomeBaseFromSettings(settings: UserSettings): HomeBaseConfig {
  return sanitizeHomeBaseConfig({
    address: settings.homeAddress || '',
    city: settings.homeCity || '',
    district: settings.homeDistrict || '',
    lat: settings.homeLat ?? null,
    lng: settings.homeLng ?? null,
    includeReturnTrip: settings.includeReturnTripHome ?? true,
  });
}

export function hasConfiguredHomeBase(settings: UserSettings): boolean {
  const home = extractHomeBaseFromSettings(settings);
  return Boolean(
    (home.lat !== null && home.lng !== null) ||
      home.address ||
      home.district ||
      home.city
  );
}

export function resolveHomeBaseCoords(
  settings: UserSettings
): { lat: number; lng: number } | null {
  const home = extractHomeBaseFromSettings(settings);
  if (home.lat !== null && home.lng !== null) {
    return { lat: home.lat, lng: home.lng };
  }
  if (!home.address && !home.district && !home.city) {
    return null;
  }
  return resolveLocationCoords(home.city || 'თბილისი', home.district, home.address);
}

export function formatHomeBaseLabel(settings: UserSettings): string {
  const home = extractHomeBaseFromSettings(settings);
  const parts = [home.city, home.district, home.address].filter(Boolean);
  if (parts.length > 0) return parts.join(', ');
  if (home.lat !== null && home.lng !== null) {
    return `${home.lat.toFixed(5)}, ${home.lng.toFixed(5)}`;
  }
  return '';
}

export interface CloudSettingsDocPayload {
  ownerId: string;
  theme: ThemeMode;
  transportMode: TransportMode;
  activeCarId: string;
  cars: CarProfile[];
  taxiAvgFare: number;
  transitFare: number;
  parkingRatePerHour: number;
  setupBufferMinutes: number;
  googleCalendarSync: boolean;
  autoReminders: boolean;
  recurringMinDays: number;
  recurringMaxDays: number;
  workStartTime: string;
  workEndTime: string;
  backupFrequency: BackupFrequency;
  lastBackupAt: string;
  gpsTrackingEnabled: boolean;
}

export function buildCloudSettingsPayload(
  uid: string,
  settings: UserSettings
): CloudSettingsDocPayload {
  const normalized = normalizeUserSettings(settings, uid, settings.theme);
  return {
    ownerId: uid,
    theme: normalized.theme,
    transportMode: normalized.transportMode,
    activeCarId: normalized.activeCarId,
    cars: normalized.cars,
    taxiAvgFare: normalized.taxiAvgFare,
    transitFare: normalized.transitFare,
    parkingRatePerHour: normalized.parkingRatePerHour,
    setupBufferMinutes: normalized.setupBufferMinutes,
    googleCalendarSync: normalized.googleCalendarSync,
    autoReminders: normalized.autoReminders,
    recurringMinDays: normalized.recurringMinDays,
    recurringMaxDays: normalized.recurringMaxDays,
    workStartTime: normalized.workStartTime,
    workEndTime: normalized.workEndTime,
    backupFrequency: normalized.backupFrequency,
    lastBackupAt: normalized.lastBackupAt,
    gpsTrackingEnabled: normalized.gpsTrackingEnabled,
  };
}

export function readStoredTheme(): ThemeMode {
  try {
    const direct = localStorage.getItem(THEME_STORAGE_KEY);
    if (direct === 'dark' || direct === 'light') return direct;
    const rawSettings = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (rawSettings) {
      const parsed = JSON.parse(rawSettings) as Partial<UserSettings>;
      if (parsed?.theme === 'dark' || parsed?.theme === 'light') return parsed.theme;
    }
  } catch {
    // Ignore storage read errors
  }
  return 'light';
}
