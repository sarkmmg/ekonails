import type { ParsedReleaseNotes } from './utils/changelogParser';

export type TransportMode = 'car' | 'taxi' | 'transit';
export type ThemeMode = 'light' | 'dark';
export type TabId =
  | 'schedule'
  | 'clients'
  | 'bookings'
  | 'analytics'
  | 'site_cms'
  | 'super_admin';
export type SettingsSubPage = 'hub' | 'transport' | 'services' | 'changelog' | 'import';
export type ClientStatus = 'scheduled' | 'waitlist' | 'active';
export type AppointmentStatus = 'scheduled' | 'completed' | 'cancelled';
export type TravelSource = 'live' | 'offline';
export type AnalyticsPeriod = 'week' | 'month' | 'year';
export type BackupFrequency = '1w' | '2w' | '1m' | '2m' | '6m' | '1y';
export type ClientRecurringMode = 'global' | 'custom';

export interface CarProfile {
  id: string;
  name: string;
  consumptionPer100Km: number; // ლ/100კმ
  fuelPricePerLiter: number; // ₾/ლ
}

export interface HomeBaseConfig {
  address: string;
  city: string;
  district: string;
  lat: number | null;
  lng: number | null;
  includeReturnTrip: boolean;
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
  recurringMinDays: number; // default 20
  recurringMaxDays: number; // default 25
  workStartTime: string; // HH:MM default '09:00'
  workEndTime: string; // HH:MM default '21:00'
  backupFrequency: BackupFrequency; // default '1m'
  lastBackupAt: string; // ISO string or ''
  gpsTrackingEnabled: boolean; // default false
  homeAddress?: string;
  homeCity?: string;
  homeDistrict?: string;
  homeLat?: number | null;
  homeLng?: number | null;
  includeReturnTripHome?: boolean; // default true
  customGeminiApiKey?: string;
  waAvatarApiUrl?: string;
  waAvatarApiKey?: string;
  emailNotificationsEnabled?: boolean; // default true
  adminNotificationEmails?: string[];
  daysOff?: string[];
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
  imageUrl?: string;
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
  recurringMode?: ClientRecurringMode; // 'global' | 'custom'
  customIntervalDays?: number | null; // e.g. 20, 22, 25
  hasRegularServices?: boolean;
  regularServiceIds?: string[];
  avatar64?: string; // 64x64 optimized thumbnail data URL
  avatar128?: string; // 128x128 optimized detail avatar data URL
  avatarDataUrl?: string; // 200x200 JPEG (~10-15KB) or WhatsApp Avatar API base64 data URL
  avatarUpdatedAt?: number; // epoch ms timestamp for 14-day cache TTL
  email?: string;
  customerUid?: string;
  source?: 'manual' | 'website';
  registeredVia?: 'email' | 'google';
  customAvatar?: string; // Customer-uploaded profile photo (highest priority)
  photoURL?: string; // Google account photo URL (fallback after WhatsApp)
  isOnline?: boolean;
  lastSeenAt?: number | null;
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
  time?: string; // HH:MM or '' when timeUnknown
  timeUnknown?: boolean;
  startMinutes: number; // minutes from midnight (0..1439); 0 when timeUnknown
  serviceIds: string[];
  serviceNames: string[];
  serviceUnknown?: boolean;
  priceUnknown?: boolean;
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
  sourcePublicBookingId?: string;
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

export interface SmartTimeSuggestion {
  id: string;
  date: string; // YYYY-MM-DD
  startMinutes: number;
  endMinutes: number;
  placement: 'before' | 'after';
  proximity: 'same_district' | 'neighbor_district';
  anchorClientName: string;
  anchorDistrict: string;
  anchorCity: string;
  anchorStartMinutes: number;
  travelMinutes: number;
  travelKm: number;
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
  otaChecksum?: string | null;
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
  onCancel?: () => void | Promise<void>;
}

export type AssistantActionType =
  | 'open_new_booking'
  | 'open_edit_booking'
  | 'open_schedule'
  | 'open_bookings'
  | 'open_clients'
  | 'open_stats'
  | 'open_settings'
  | 'shift_appointment'
  | 'open_whatsapp'
  | 'complete_appointment'
  | 'cancel_appointment'
  | 'open_booking'
  | 'open_districts';

export type AssistantSettingsSection = 'services' | 'transport' | 'import' | 'backup';

export interface AssistantActionPayload {
  date?: string;
  time?: string;
  clientName?: string;
  district?: string;
  serviceIds?: string[];
  timeUnknown?: boolean;
  serviceUnknown?: boolean;
  allowOutsideHours?: boolean;
  appointmentId?: string;
  search?: string;
  section?: AssistantSettingsSection;
  clientPhone?: string;
  shiftMinutes?: number;
  whatsappText?: string;
}

export interface AssistantAction {
  type: AssistantActionType;
  label: string;
  payload?: AssistantActionPayload;
  appointmentId?: string;
  clientName?: string;
  clientPhone?: string;
  district?: string;
  serviceIds?: string[];
  timeUnknown?: boolean;
  serviceUnknown?: boolean;
  allowOutsideHours?: boolean;
  search?: string;
  section?: AssistantSettingsSection;
  shiftMinutes?: number;
  date?: string;
  startTime?: string;
  whatsappText?: string;
}

export interface AiBookingPrefill {
  clientName?: string;
  district?: string;
  serviceIds?: string[];
  timeUnknown?: boolean;
  serviceUnknown?: boolean;
  allowOutsideHours?: boolean;
}

export interface ChatAttachment {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  kind: 'image' | 'file';
  dataUrl?: string; // compressed image data URL
  textContent?: string; // extracted text snippet for .txt / .csv files
}

export interface AssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  actions?: AssistantAction[];
  imagePreviewUrl?: string;
  attachments?: ChatAttachment[];
  cmsDraft?: AiCmsDraft | null;
  isWelcome?: boolean;
  isError?: boolean;
  createdAt: string;
}

export type DirectChatSenderRole = 'admin' | 'customer';

export interface DirectChatThread {
  id: string; // customerUid
  customerUid: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  lastMessageText: string;
  lastMessageSenderRole: DirectChatSenderRole;
  lastMessageAt: string;
  unreadByAdmin: number;
  unreadByCustomer: number;
  createdAt: string;
  updatedAt: string;
}

export interface DirectChatMessage {
  id: string;
  chatId: string;
  senderUid: string;
  senderName: string;
  senderRole: DirectChatSenderRole;
  text: string;
  attachments: ChatAttachment[];
  createdAt: string;
}

export type AssistantVisitTimeState = 'completed' | 'in_progress' | 'upcoming';

export interface AssistantFreeSlot {
  startTime: string;
  endTime: string;
  durationMinutes: number;
}

export interface AssistantAppointmentSummary {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  clientName: string;
  clientPhone: string;
  city: string;
  district: string;
  street: string;
  services: string[];
  price: number;
  travelMinutes: number;
  travelCost: number;
  parkingCost: number;
  status: AppointmentStatus;
  timeUnknown?: boolean;
  serviceUnknown?: boolean;
  priceUnknown?: boolean;
  timeState?: AssistantVisitTimeState;
  timeStateLabelKa?: string;
}

export interface AssistantPeriodTotals {
  visitsCount: number;
  grossGel: number;
  expensesGel: number;
  netProfitGel: number;
}

export interface AssistantContextSnapshot {
  currentDate: string;
  todayIso: string;
  currentTime: string;
  tbilisiDateTime: string;
  currentMonthYear: string;
  totalClientsCount: number;
  daysOff: string[];
  workingHours: { start: string; end: string };
  remainingWorkMinutes: number;
  remainingWorkFormattedKa: string;
  remainingFreeSlotsToday: AssistantFreeSlot[];
  todayStatusCounts: {
    completed: number;
    inProgress: number;
    upcoming: number;
  };
  transport: {
    mode: TransportMode;
    activeCarName: string;
    consumptionPer100Km: number;
    fuelPricePerLiter: number;
    taxiAvgFare: number;
    transitFare: number;
    parkingRatePerHour: number;
    setupBufferMinutes: number;
  };
  recurringIntervalDays: { min: number; max: number };
  todayAppointments: AssistantAppointmentSummary[];
  thisMonthAppointments: AssistantAppointmentSummary[];
  upcomingAppointments: AssistantAppointmentSummary[];
  services: Array<{
    id: string;
    name: string;
    durationMinutes: number;
    bufferMinutes: number;
    price: number;
  }>;
  clients: Array<{
    id: string;
    name: string;
    phone: string;
    city: string;
    district: string;
    status: ClientStatus;
    lastVisitDate: string;
    nailNotes: string;
  }>;
  analytics: {
    today: AssistantPeriodTotals;
    last7Days: AssistantPeriodTotals;
    last30Days: AssistantPeriodTotals;
  };
}

export interface GpsCoordinates {
  lat: number;
  lng: number;
  accuracyMeters?: number;
  timestampMs: number;
}

export type GpsPermissionStatus = 'granted' | 'denied' | 'prompt' | 'unsupported';

export interface GpsPermissionsState {
  location: GpsPermissionStatus;
  notifications: GpsPermissionStatus;
  microphone: GpsPermissionStatus;
  camera: GpsPermissionStatus;
}

export interface GpsCheckInState {
  appointmentId: string;
  clientName: string;
  district: string;
  arrivedAtMs: number;
  distanceMeters: number;
}

export interface GpsDelayAlert {
  appointmentId: string;
  clientName: string;
  clientPhone: string;
  district: string;
  startMinutes: number;
  minutesUntilStart: number;
  estimatedTravelMinutes: number;
}

export interface GpsAutoCompletedNotice {
  appointmentId: string;
  clientId: string;
  clientName: string;
  district: string;
  previousClientStatus: ClientStatus;
  previousClientLastVisitDate: string;
  completedAtMs: number;
}

export type PublicPortfolioCategory =
  | 'gel_polish'
  | 'pedicure'
  | 'extension'
  | 'french_design';

export interface PublicPortfolioItem {
  id: string;
  title: string;
  category: PublicPortfolioCategory;
  description: string;
  imageUrl: string;
  isSample?: boolean;
  sortOrder: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface PublicPost {
  id: string;
  title: string;
  body: string;
  imageUrl?: string;
  published: boolean;
  authorName?: string;
  createdAt: string;
  updatedAt?: string;
}

export type PublicBookingStatus =
  | 'pending'
  | 'confirmed'
  | 'modified'
  | 'completed'
  | 'rejected'
  | 'cancelled';
export type PublicBookingSource = 'web_form' | 'ai_chat';

export interface PublicBooking {
  id: string;
  userId: string;
  userEmail: string;
  email?: string;
  customerName: string;
  customerPhone: string;
  serviceId: string; // '' when 'ჯერ არ ვიცი'
  serviceName: string; // 'ჯერ არ ვიცი' or service name
  servicePrice: number; // 0 when unknown
  durationMinutes?: number; // estimated total procedure duration in minutes
  date: string; // YYYY-MM-DD
  time: string; // HH:MM or '' when timeUnknown
  timeUnknown: boolean;
  city: string;
  district: string;
  address: string;
  note: string;
  status: PublicBookingStatus;
  adminComment?: string;
  editedByAdmin?: boolean;
  source?: PublicBookingSource;
  isGuest?: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface CustomerProfile {
  uid: string;
  email: string;
  name: string;
  phone: string;
  city?: string;
  district?: string;
  address?: string;
  note?: string;
  customAvatar?: string;
  whatsappAvatar?: string;
  photoURL?: string;
  registeredVia?: 'email' | 'google';
  hiddenOrderIdsOnMain?: string[];
  hiddenOrderIdsByCustomer?: string[];
  isOnline?: boolean;
  lastSeenAt?: number | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface AdminsConfig {
  emails: string[];
  updatedAt?: string;
}

export type TelegramEventKey = 'new_booking' | 'new_registration' | 'booking_cancelled';

export interface TelegramRecipient {
  chatId: string;
  name: string;
  enabled: boolean;
}

export interface TelegramConfig {
  enabled: boolean;
  botToken: string;
  recipients: TelegramRecipient[];
  chatIds: string[];
  template: string;
  events: Record<TelegramEventKey, boolean>;
  updatedAt?: string;
}

export interface TelegramDeliveryStatus {
  ok: boolean;
  skipped?: boolean;
  event: TelegramEventKey | 'test';
  httpStatus?: number;
  reason: string;
  timestamp: string;
}

export type EmailDeliveryEventType =
  | 'booking_created'
  | 'confirmed'
  | 'rescheduled'
  | 'cancelled'
  | 'admin_copy'
  | 'test';

export interface EmailDeliveryStatus {
  status: 'sent' | 'skipped' | 'error';
  to: string;
  event: EmailDeliveryEventType;
  httpStatus?: number;
  reason: string;
  timestamp: string;
}

export interface AdminPermissions {
  // Work / Nails (Default ON for regular Admin)
  canManageBookings: boolean;
  canManageClients: boolean;
  canManageServices: boolean;
  canManageRestDays: boolean;
  canViewStats: boolean;
  canUseAdminChat: boolean;
  // Technical / Site (Default OFF for regular Admin — Super Admin only by default)
  canManageSiteContent: boolean;
  canManageGemini: boolean;
  canManageWhatsApp: boolean;
  canManageTelegram: boolean;
  canManageEmail: boolean;
  canManageBackup: boolean;
  canManageTransport: boolean;
  canManageAdmins: boolean;
}

export interface PublicSitePermissions {
  enableOnlineBooking: boolean;
  enableDirectChat: boolean;
  enableCustomerAuth: boolean;
  showAvailabilityOnPublicSite: boolean;
  showDirectContacts: boolean;
}

export interface PublicSiteSettings {
  showPricesOnPublicSite: boolean;
  allowGuestBooking: boolean;
  workStart?: string;
  workEnd?: string;
  emailNotificationsEnabled?: boolean;
  adminNotificationEmails?: string[];
  adminPermissions?: AdminPermissions;
  publicPermissions?: PublicSitePermissions;
  adminChatOnline?: boolean;
  updatedAt?: string;
}

export interface PublicAiConfig {
  enabled: boolean;
  allowChatBooking: boolean;
  welcomeMessage: string;
  bookingRules: string;
  updatedAt?: string;
}

export interface PublicAiBookingDraft {
  customerName: string;
  customerPhone: string;
  serviceId: string;
  serviceName: string;
  servicePrice: number;
  city: string;
  district: string;
  address: string;
  date: string; // YYYY-MM-DD or ''
  time: string; // HH:MM or ''
  timeUnknown: boolean;
  note: string;
  status: 'pending' | 'submitted';
}

export interface PublicAiMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  bookingDraft?: PublicAiBookingDraft | null;
  isWelcome?: boolean;
  isError?: boolean;
  createdAt: string;
}

export type AiPostMode = 'fix_syntax' | 'generate_post';

export type AiCmsDraft =
  | {
      kind: 'post';
      mode: AiPostMode;
      targetPostId?: string;
      title: string;
      body: string;
      imageUrl?: string;
      status: 'pending' | 'published' | 'cancelled';
    }
  | {
      kind: 'portfolio';
      title: string;
      category: PublicPortfolioCategory;
      description: string;
      imageUrl: string;
      status: 'pending' | 'published' | 'cancelled';
    };


