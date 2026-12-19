import type { ParsedReleaseNotes } from './utils/changelogParser';

export type TransportMode = 'car' | 'taxi' | 'transit';
export type ThemeMode = 'light' | 'dark';
export type TabId = 'schedule' | 'districts' | 'import' | 'analytics';
export type SettingsSubPage = 'hub' | 'transport' | 'services' | 'changelog';
export type ClientStatus = 'scheduled' | 'waitlist' | 'active';
export type AppointmentStatus = 'scheduled' | 'completed' | 'cancelled';
export type TravelSource = 'live' | 'offline';
export type AnalyticsPeriod = 'week' | 'month' | 'year';

export interface CarProfile {
  id: string;
  name: string;
  consumptionPer100Km: number; // ლ/100კმ
  fuelPricePerLiter: number; // ₾/ლ
}

export interface UserSettings {
  ownerId: string;
  theme: ThemeMode;
  transportMode: TransportMode;
  activeCarId: string;
  cars: CarProfile[];
  taxiAvgFare: number; // ₾ per trip
  transitFare: number; // ₾ flat fare (default 1 ₾)
  parkingRatePerHour: number; // ₾/სთ (default 1 ₾)
  setupBufferMinutes: number; // წთ (default 10 წთ)
  googleCalendarSync: boolean;
  autoReminders: boolean;
  updatedAt?: string;
}

export interface ServiceItem {
  id: string;
  ownerId: string;
  name: string;
  durationMinutes: number;
  bufferMinutes: number;
  price: number;
  sortOrder: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface Client {
  id: string;
  ownerId: string;
  name: string;
  phone: string;
  city: string;
  district: string;
  street: string;
  apartment: string;
  accessNotes: string;
  nailNotes: string;
  lat: number;
  lng: number;
  status: ClientStatus;
  lastVisitDate: string; // YYYY-MM-DD or ''
  createdAt?: string;
  updatedAt?: string;
}

export interface Appointment {
  id: string;
  ownerId: string;
  clientId: string;
  clientName: string;
  clientPhone: string;
  city: string;
  district: string;
  street: string;
  apartment: string;
  accessNotes: string;
  lat: number;
  lng: number;
  date: string; // YYYY-MM-DD
  startMinutes: number; // minutes from midnight (0..1439)
  serviceIds: string[];
  serviceNames: string[];
  baseDurationMinutes: number;
  bufferMinutes: number;
  useBuffer: boolean;
  totalDurationMinutes: number;
  paidParking: boolean;
  parkingCost: number;
  price: number;
  travelKm: number;
  travelMinutes: number;
  travelCost: number;
  travelSource: TravelSource;
  transportMode: TransportMode;
  calendarEventId: string;
  notes: string;
  status: AppointmentStatus;
  createdAt?: string;
  updatedAt?: string;
}

export interface RouteEstimate {
  distanceKm: number;
  durationMinutes: number;
  source: TravelSource;
}

export type FitVerdict = 'fits' | 'tight' | 'conflict';

export interface CascadeShiftItem {
  appointmentId: string;
  clientName: string;
  oldStartMinutes: number;
  newStartMinutes: number;
  shiftMinutes: number;
}

export interface GapAnalysisResult {
  verdict: FitVerdict;
  proposedStartMinutes: number;
  proposedEndMinutes: number;
  prevAppointment: Appointment | null;
  nextAppointment: Appointment | null;
  travelFromPrev: RouteEstimate | null;
  travelToNext: RouteEstimate | null;
  earliestValidStartMinutes: number | null;
  suggestedStartMinutes: number | null; // rounded up to 5 min when prevConflict
  prevConflict: boolean;
  prevSlackMinutes: number | null;
  arrivalAtNextMinutes: number | null;
  nextSlackMinutes: number | null;
  requiredShiftBMinutes: number; // > 0 ONLY when B must be shifted; 0 otherwise
  mathSteps: string[];
  recommendation: string;
}

export interface ParsedNoteItem {
  id: string;
  clientName: string;
  phone: string;
  city: string;
  district: string;
  street: string;
  apartment: string;
  accessNotes: string;
  nailNotes: string;
  date: string; // YYYY-MM-DD or ''
  time: string; // HH:MM or ''
  services: string[];
  price: number | null;
  destination: 'schedule' | 'districts';
  selected: boolean;
}

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  releaseName: string;
  publishedAt: string;
  releaseNotes: string;
  parsedNotes: ParsedReleaseNotes;
  apkDownloadUrl: string;
  otaBundleUrl: string | null;
  checkedAt: string;
  error?: string;
}

export interface ConfirmDialogConfig {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void | Promise<void>;
}
