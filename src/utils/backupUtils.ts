import {
  Appointment,
  BackupFrequency,
  Client,
  ServiceItem,
  UserSettings,
} from '../types';
import { normalizeUserSettings } from './settingsSync';
import { calculateHourlyParking, calculateTravelCost } from './scheduling';
import { isDurationUnknown, isPriceUnknown } from './flexibleBooking';

export const BACKUP_SCHEMA_VERSION = 1;
export const DRIVE_BACKUP_FILENAME = 'ekonails-backup.json';

export const BACKUP_FREQUENCY_DAYS: Record<BackupFrequency, number> = {
  '1w': 7,
  '2w': 14,
  '1m': 30,
  '2m': 60,
  '6m': 180,
  '1y': 365,
};

export interface EkoNailsBackupPayload {
  app: 'EkoNails';
  schemaVersion: number;
  exportedAt: string;
  settings: UserSettings;
  services: ServiceItem[];
  clients: Client[];
  appointments: Appointment[];
  analyticsSummary: {
    totalAppointments: number;
    completedAppointments: number;
    grossRevenue: number;
    travelExpenses: number;
    parkingExpenses: number;
    netProfit: number;
  };
}

export function buildFullBackupPayload(input: {
  settings: UserSettings;
  services: ServiceItem[];
  clients: Client[];
  appointments: Appointment[];
  exportedAt?: string;
}): EkoNailsBackupPayload {
  const { settings, services, clients, appointments } = input;
  const exportedAt = input.exportedAt || new Date().toISOString();

  let grossRevenue = 0;
  let travelExpenses = 0;
  let parkingExpenses = 0;
  let completedAppointments = 0;

  for (const apt of appointments) {
    if (apt.status === 'cancelled') continue;
    if (apt.status === 'completed') completedAppointments += 1;
    if (!isPriceUnknown(apt)) {
      grossRevenue += Number(apt.price) || 0;
    }
    if (Number.isFinite(apt.travelKm) && apt.travelKm > 0) {
      travelExpenses += calculateTravelCost(apt.travelKm, settings.transportMode, settings);
    }
    if (!isDurationUnknown(apt)) {
      parkingExpenses += calculateHourlyParking(
        apt.totalDurationMinutes || 0,
        settings.parkingRatePerHour,
        settings.transportMode,
        Boolean(apt.paidParking)
      );
    }
  }

  return {
    app: 'EkoNails',
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt,
    settings,
    services,
    clients,
    appointments,
    analyticsSummary: {
      totalAppointments: appointments.filter((a) => a.status !== 'cancelled').length,
      completedAppointments,
      grossRevenue: Math.round(grossRevenue),
      travelExpenses: Math.round(travelExpenses),
      parkingExpenses: Math.round(parkingExpenses),
      netProfit: Math.round(grossRevenue - travelExpenses - parkingExpenses),
    },
  };
}

export function validateBackupPayload(
  raw: unknown,
  ownerId = 'local-user'
): { ok: true; data: EkoNailsBackupPayload } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'ფაილის ფორმატი არასწორია' };
  }

  const obj = raw as Partial<EkoNailsBackupPayload>;
  if (obj.app !== 'EkoNails') {
    return { ok: false, error: 'ეს ფაილი არ არის EkoNails-ის სარეზერვო ასლი' };
  }
  if (!Array.isArray(obj.services) || !Array.isArray(obj.clients) || !Array.isArray(obj.appointments)) {
    return { ok: false, error: 'სარეზერვო ფაილი დაზიანებულია ან არასრულია' };
  }

  const normalizedSettings = normalizeUserSettings(
    obj.settings,
    ownerId,
    obj.settings?.theme || 'light'
  );

  return {
    ok: true,
    data: {
      app: 'EkoNails',
      schemaVersion: typeof obj.schemaVersion === 'number' ? obj.schemaVersion : 1,
      exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
      settings: normalizedSettings,
      services: obj.services.map((s) => ({ ...s, ownerId })),
      clients: obj.clients.map((c) => ({ ...c, ownerId })),
      appointments: obj.appointments.map((a) => ({ ...a, ownerId })),
      analyticsSummary: obj.analyticsSummary || {
        totalAppointments: obj.appointments.length,
        completedAppointments: 0,
        grossRevenue: 0,
        travelExpenses: 0,
        parkingExpenses: 0,
        netProfit: 0,
      },
    },
  };
}

export function isAutoBackupDue(
  lastBackupAt: string,
  frequency: BackupFrequency,
  nowMs = Date.now()
): boolean {
  const intervalDays = BACKUP_FREQUENCY_DAYS[frequency] ?? 30;
  if (!lastBackupAt) return true;
  const parsed = Date.parse(lastBackupAt);
  if (!Number.isFinite(parsed)) return true;
  const elapsedDays = (nowMs - parsed) / (1000 * 60 * 60 * 24);
  return elapsedDays >= intervalDays;
}

export function formatBackupDateKa(iso: string): string {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  const months = ['იან', 'თებ', 'მარ', 'აპრ', 'მაი', 'ივნ', 'ივლ', 'აგვ', 'სექ', 'ოქტ', 'ნოე', 'დეკ'];
  const hh = String(dt.getHours()).padStart(2, '0');
  const mm = String(dt.getMinutes()).padStart(2, '0');
  return `${dt.getDate()} ${months[dt.getMonth()]} ${dt.getFullYear()}, ${hh}:${mm}`;
}
