import { Capacitor } from '@capacitor/core';
import { doc, getDoc, getDocFromServer, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  Appointment,
  Client,
  PublicBooking,
  TelegramConfig,
  UserSettings,
} from '../types';
import {
  getCurrentFirebaseIdToken,
  getFirebaseInstances,
  isFirebaseConfigured,
} from './firebase';
import { getCurrentAppVersion } from './updater';
import { loadLocalLastTelegramStatus, resolveTelegramApiBase } from './telegram';
import { loadLocalLastEmailStatus, resolveEmailApiBase, resolveEmailApiKey } from './emailNotifications';
import { normalizeWaAvatarApiUrl } from './whatsappAvatar';
import {
  DiagnosticErrorEntry,
  getDiagnosticErrors,
  sanitizeLogText,
} from './diagnosticsBuffer';
import { normalizeGeorgianPhone } from '../utils/cmsUtils';
import { resolveActiveGeminiApiKeys } from '../utils/assistantContext';
import {
  fetchWithTimeout,
  isTimeoutError,
  resolveGeminiModelChain,
} from '../utils/geminiFallback';

export type DiagnosticStatus = 'ok' | 'warn' | 'fail';

export type DiagnosticCategory =
  | 'firebase'
  | 'integrity'
  | 'backend'
  | 'gemini'
  | 'runtime';

export interface DiagnosticCheckResult {
  id: string;
  category: DiagnosticCategory;
  categoryLabelKa: string;
  titleKa: string;
  status: DiagnosticStatus;
  latencyMs: number | null;
  summaryKa: string;
  metrics: Record<string, string | number | boolean | null>;
}

export interface DiagnosticEnvironmentInfo {
  platform: 'android_apk' | 'web';
  platformLabelKa: string;
  deviceLabel: string;
  appVersion: string;
  viewport: string;
  safeAreaBottomPx: number;
  online: boolean;
}

export interface DeterministicVerdict {
  critical: string[];
  improvements: string[];
  healthy: string[];
}

export interface SelfDiagnosticsReport {
  generatedAtIso: string;
  generatedAtLabelKa: string;
  totalDurationMs: number;
  environment: DiagnosticEnvironmentInfo;
  checks: DiagnosticCheckResult[];
  counts: {
    ok: number;
    warn: number;
    fail: number;
  };
  runtimeErrors: DiagnosticErrorEntry[];
  savedRuntimeErrorCount?: number;
  deterministicVerdict: DeterministicVerdict;
  aiVerdict: string | null;
  aiVerdictSource: 'gemini' | 'deterministic';
  aiVerdictModel?: string;
  markdownReport: string;
  source?: 'live' | 'cloud';
}

export interface RunSelfDiagnosticsInput {
  appointments: Appointment[];
  clients: Client[];
  publicBookings: PublicBooking[];
  settings: UserSettings;
  preferredGeminiModel?: string;
  telegramConfig?: TelegramConfig | null;
  onProgress?: (stageLabelKa: string, percent: number) => void;
}

interface HealthCheckPayload {
  ok?: boolean;
  status?: string;
  whatsapp?: unknown;
  whatsappReady?: unknown;
  whatsappConnected?: unknown;
  ready?: unknown;
  telegram?: unknown;
  telegramConfigured?: unknown;
  brevo?: unknown;
  brevoConfigured?: unknown;
  emailConfigured?: unknown;
  email?: unknown;
  uptime?: unknown;
}

const BACKEND_PING_TIMEOUT_MS = 15_000;
const SUB_PROBE_TIMEOUT_MS = 10_000;
const GEMINI_PING_TIMEOUT_MS = 14_000;
const GEMINI_VERDICT_TIMEOUT_MS = 18_000;

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function measureSafeAreaBottomPx(): number {
  if (typeof window === 'undefined' || typeof document === 'undefined' || !document.body) {
    return 0;
  }
  try {
    const probe = document.createElement('div');
    probe.style.position = 'fixed';
    probe.style.bottom = '0';
    probe.style.left = '0';
    probe.style.width = '0';
    probe.style.height = '0';
    probe.style.visibility = 'hidden';
    probe.style.pointerEvents = 'none';
    probe.style.paddingBottom = 'env(safe-area-inset-bottom, 0px)';
    document.body.appendChild(probe);
    const computed = window.getComputedStyle(probe).paddingBottom;
    document.body.removeChild(probe);
    const parsed = Number.parseFloat(computed || '0');
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.round(parsed);
    }

    const cssVar = window
      .getComputedStyle(document.documentElement)
      .getPropertyValue('--app-safe-bottom')
      .trim();
    const parsedVar = Number.parseFloat(cssVar || '0');
    return Number.isFinite(parsedVar) && parsedVar > 0 ? Math.round(parsedVar) : 0;
  } catch {
    return 0;
  }
}

function detectDeviceLabel(isNative: boolean): string {
  if (isNative) return 'Android APK';
  if (typeof navigator === 'undefined') return 'ვებ-ბრაუზერი';
  const ua = String(navigator.userAgent || '');
  if (/Tesla/i.test(ua)) return 'Tesla ბრაუზერი';
  if (/Android/i.test(ua)) return 'Android ბრაუზერი';
  if (/iPhone/i.test(ua)) return 'iPhone ბრაუზერი';
  if (/iPad/i.test(ua)) return 'iPad ბრაუზერი';
  if (/Macintosh|Mac OS X/i.test(ua)) return 'Mac ბრაუზერი';
  if (/Windows/i.test(ua)) return 'Windows ბრაუზერი';
  if (/Linux/i.test(ua)) return 'Linux ბრაუზერი';
  return 'ვებ-ბრაუზერი';
}

function collectEnvironmentInfo(): DiagnosticEnvironmentInfo {
  let isNative = false;
  try {
    isNative = Capacitor.isNativePlatform();
  } catch {
    isNative = false;
  }

  const width = typeof window !== 'undefined' ? window.innerWidth : 0;
  const height = typeof window !== 'undefined' ? window.innerHeight : 0;
  const dpr =
    typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio)
      ? Math.round(window.devicePixelRatio * 10) / 10
      : 1;
  const online = typeof navigator !== 'undefined' ? navigator.onLine !== false : true;
  const deviceLabel = detectDeviceLabel(isNative);

  return {
    platform: isNative ? 'android_apk' : 'web',
    platformLabelKa: isNative ? 'Android APK (Capacitor)' : 'ვებ-ბრაუზერი (Web)',
    deviceLabel,
    appVersion: getCurrentAppVersion(),
    viewport: `${width}×${height}px (${dpr}x)`,
    safeAreaBottomPx: measureSafeAreaBottomPx(),
    online,
  };
}

function formatTbilisiTimestamp(iso: string): string {
  try {
    return new Intl.DateTimeFormat('ka-GE', {
      timeZone: 'Asia/Tbilisi',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(new Date(iso));
  } catch {
    return iso.replace('T', ' ').slice(0, 19);
  }
}

function statusEmoji(status: DiagnosticStatus): string {
  if (status === 'ok') return '🟢';
  if (status === 'warn') return '🟡';
  return '🔴';
}

function resolveOptionalBool(value: unknown): boolean | null {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (
      normalized === 'true' ||
      normalized === '1' ||
      normalized === 'ok' ||
      normalized === 'ready' ||
      normalized === 'connected' ||
      normalized === 'open' ||
      normalized === 'online' ||
      normalized === 'active' ||
      normalized === 'authenticated'
    ) {
      return true;
    }
    if (
      normalized === 'false' ||
      normalized === '0' ||
      normalized === 'disconnected' ||
      normalized === 'closed' ||
      normalized === 'offline' ||
      normalized === 'error' ||
      normalized === 'fail' ||
      normalized === 'failed' ||
      normalized === 'unavailable' ||
      normalized === 'not_ready' ||
      normalized === 'unauthenticated' ||
      normalized === 'qr' ||
      normalized === 'qr_required' ||
      normalized === 'connecting'
    ) {
      return false;
    }
  }
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    for (const key of [
      'ready',
      'connected',
      'configured',
      'enabled',
      'ok',
      'authenticated',
      'status',
      'state',
    ]) {
      if (key in obj) {
        const parsed = resolveOptionalBool(obj[key]);
        if (parsed !== null) return parsed;
      }
    }
  }
  return null;
}

/**
 * Formats an endpoint label for diagnostic output without any query params, keys, or tokens.
 */
function formatSafeEndpointPath(baseUrl: string, path: string): string {
  try {
    const parsed = new URL(baseUrl);
    const cleanPath = path.startsWith('/') ? path : `/${path}`;
    return `${parsed.host}${cleanPath}`;
  } catch {
    const cleanPath = path.startsWith('/') ? path : `/${path}`;
    return cleanPath;
  }
}

/**
 * 1. Read-only Firebase / Firestore checks (NEVER writes or mutates any document)
 */
async function runFirebaseChecks(
  settings: UserSettings
): Promise<{
  checks: DiagnosticCheckResult[];
  emailNotificationsEnabled: boolean;
  adminEmailRecipientCount: number;
}> {
  const checks: DiagnosticCheckResult[] = [];
  let emailNotificationsEnabled = settings.emailNotificationsEnabled !== false;
  let adminEmailRecipientCount = Array.isArray(settings.adminNotificationEmails)
    ? settings.adminNotificationEmails.length
    : 0;

  if (!isFirebaseConfigured()) {
    checks.push({
      id: 'firebase_site_settings',
      category: 'firebase',
      categoryLabelKa: 'Firebase / Firestore',
      titleKa: 'Firestore კავშირი და config/site_settings',
      status: 'fail',
      latencyMs: null,
      summaryKa: 'Firebase კონფიგურაცია არ არის დაყენებული.',
      metrics: { configured: false },
    });
    return { checks, emailNotificationsEnabled, adminEmailRecipientCount };
  }

  const { db } = getFirebaseInstances();
  if (!db) {
    checks.push({
      id: 'firebase_site_settings',
      category: 'firebase',
      categoryLabelKa: 'Firebase / Firestore',
      titleKa: 'Firestore კავშირი და config/site_settings',
      status: 'fail',
      latencyMs: null,
      summaryKa: 'Firestore კლიენტი ვერ ინიციალიზდა.',
      metrics: { dbInitialized: false },
    });
    return { checks, emailNotificationsEnabled, adminEmailRecipientCount };
  }

  // 1a. config/site_settings + public_availability/slots (read-only)
  const t0 = nowMs();
  try {
    let siteSnap;
    let sourceMode: 'server' | 'cache_fallback' = 'server';
    try {
      siteSnap = await getDocFromServer(doc(db, 'config', 'site_settings'));
    } catch {
      sourceMode = 'cache_fallback';
      siteSnap = await getDoc(doc(db, 'config', 'site_settings'));
    }
    const latencyMs = Math.round(nowMs() - t0);

    let restDaysCount = 0;
    let availabilityReadable = false;
    try {
      const availSnap = await getDoc(doc(db, 'public_availability', 'slots'));
      if (availSnap.exists()) {
        availabilityReadable = true;
        const availData = availSnap.data() as { restDays?: unknown };
        if (Array.isArray(availData.restDays)) {
          restDaysCount = availData.restDays.length;
        }
      }
    } catch {
      availabilityReadable = false;
    }

    if (!siteSnap.exists()) {
      checks.push({
        id: 'firebase_site_settings',
        category: 'firebase',
        categoryLabelKa: 'Firebase / Firestore',
        titleKa: 'Firestore კავშირი და config/site_settings',
        status: 'warn',
        latencyMs,
        summaryKa: 'Firestore ხელმისაწვდომია, მაგრამ config/site_settings დოკუმენტი ჯერ არ შექმნილა.',
        metrics: {
          readable: true,
          exists: false,
          sourceMode,
          restDaysCount,
          availabilityReadable,
        },
      });
    } else {
      const data = siteSnap.data() as Record<string, unknown>;
      const hasAdminPermissions = Boolean(
        data.adminPermissions && typeof data.adminPermissions === 'object'
      );
      let adminSettingsData: Record<string, unknown> | null = null;
      try {
        const adminSettingsSnap = await getDoc(doc(db, 'config', 'admin_settings'));
        if (adminSettingsSnap.exists()) {
          adminSettingsData = adminSettingsSnap.data() as Record<string, unknown>;
        }
      } catch {
        adminSettingsData = null;
      }
      emailNotificationsEnabled =
        typeof adminSettingsData?.emailNotificationsEnabled === 'boolean'
          ? adminSettingsData.emailNotificationsEnabled
          : data.emailNotificationsEnabled !== false;
      const rawAdminEmails = Array.isArray(adminSettingsData?.adminNotificationEmails)
        ? adminSettingsData.adminNotificationEmails
        : Array.isArray(data.adminNotificationEmails)
          ? data.adminNotificationEmails
          : settings.adminNotificationEmails;
      adminEmailRecipientCount = Array.isArray(rawAdminEmails)
        ? rawAdminEmails.filter((e) => typeof e === 'string' && e.trim().length > 0)
            .length
        : 0;
      const adminChatOnline = data.adminChatOnline === true;
      const localDaysOffCount = Array.isArray(settings.daysOff) ? settings.daysOff.length : 0;

      const warnReasons: string[] = [];
      if (sourceMode === 'cache_fallback') warnReasons.push('სერვერიდან წაკითხვა ვერ მოხერხდა (ქეში)');
      if (latencyMs > 2500) warnReasons.push(`მაღალი დაყოვნება (${latencyMs} ms)`);
      if (!hasAdminPermissions) warnReasons.push('adminPermissions ველი არ არის შენახული');
      if (emailNotificationsEnabled && adminEmailRecipientCount === 0) {
        warnReasons.push('იმეილ შეტყობინებები ჩართულია, მაგრამ ადმინის მიმღები 0-ია');
      }
      if (!availabilityReadable) {
        warnReasons.push('public_availability/slots არ იკითხება');
      }

      const status: DiagnosticStatus = warnReasons.length > 0 ? 'warn' : 'ok';
      const summaryKa =
        warnReasons.length > 0
          ? `Firestore მუშაობს (${latencyMs} ms), შენიშვნები: ${warnReasons.join('; ')}.`
          : `კავშირი სტაბილურია (${latencyMs} ms) · უფლებები შენახულია · დასვენების დღეები: ${restDaysCount} · იმეილი: ${
              emailNotificationsEnabled ? `ჩართული (${adminEmailRecipientCount} მიმღები)` : 'გამორთული'
            } · ჩატი: ${adminChatOnline ? 'ონლაინ' : 'ოფლაინ'}.`;

      checks.push({
        id: 'firebase_site_settings',
        category: 'firebase',
        categoryLabelKa: 'Firebase / Firestore',
        titleKa: 'Firestore კავშირი და config/site_settings',
        status,
        latencyMs,
        summaryKa,
        metrics: {
          sourceMode,
          adminPermissionsPresent: hasAdminPermissions,
          restDaysCount,
          localDaysOffCount,
          emailNotificationsEnabled,
          adminEmailRecipientCount,
          adminChatOnline,
        },
      });
    }
  } catch (err) {
    const latencyMs = Math.round(nowMs() - t0);
    const errText = sanitizeLogText(err instanceof Error ? err.message : String(err));
    checks.push({
      id: 'firebase_site_settings',
      category: 'firebase',
      categoryLabelKa: 'Firebase / Firestore',
      titleKa: 'Firestore კავშირი და config/site_settings',
      status: 'fail',
      latencyMs,
      summaryKa: `config/site_settings ვერ წაიკითხა: ${errText.slice(0, 140)}`,
      metrics: { readable: false },
    });
  }

  // 1b. config/admins (read-only, counts only — ZERO email addresses!)
  const t1 = nowMs();
  try {
    const adminsSnap = await getDoc(doc(db, 'config', 'admins'));
    const latencyMs = Math.round(nowMs() - t1);
    if (!adminsSnap.exists()) {
      checks.push({
        id: 'firebase_admins',
        category: 'firebase',
        categoryLabelKa: 'Firebase / Firestore',
        titleKa: 'ადმინისტრატორების დოკუმენტი (config/admins)',
        status: 'warn',
        latencyMs,
        summaryKa: 'config/admins დოკუმენტი არ არსებობს (აქტიურია მხოლოდ სუპერ ადმინი).',
        metrics: { exists: false, adminCount: 0 },
      });
    } else {
      const data = adminsSnap.data() as { emails?: unknown };
      const count = Array.isArray(data.emails)
        ? data.emails.filter((item) => typeof item === 'string' && item.trim().length > 0).length
        : 0;
      checks.push({
        id: 'firebase_admins',
        category: 'firebase',
        categoryLabelKa: 'Firebase / Firestore',
        titleKa: 'ადმინისტრატორების დოკუმენტი (config/admins)',
        status: 'ok',
        latencyMs,
        summaryKa: `წაკითხულია წარმატებით (${latencyMs} ms) · რეგისტრირებული ადმინების რაოდენობა: ${count}.`,
        metrics: { exists: true, adminCount: count },
      });
    }
  } catch (err) {
    const latencyMs = Math.round(nowMs() - t1);
    const errText = sanitizeLogText(err instanceof Error ? err.message : String(err));
    checks.push({
      id: 'firebase_admins',
      category: 'firebase',
      categoryLabelKa: 'Firebase / Firestore',
      titleKa: 'ადმინისტრატორების დოკუმენტი (config/admins)',
      status: 'fail',
      latencyMs,
      summaryKa: `config/admins წაკითხვის შეცდომა: ${errText.slice(0, 140)}`,
      metrics: { readable: false },
    });
  }

  return { checks, emailNotificationsEnabled, adminEmailRecipientCount };
}

/**
 * 2. Read-only Data Integrity checks (COUNTS ONLY — ZERO names, phones, emails, or PII!)
 */
function runDataIntegrityChecks(
  appointments: Appointment[],
  clients: Client[],
  publicBookings: PublicBooking[]
): DiagnosticCheckResult[] {
  const t0 = nowMs();

  // 2a. Public bookings without linked sourcePublicBookingId in appointments
  const linkedPublicBookingIds = new Set<string>();
  for (const apt of appointments) {
    const srcId = String(apt.sourcePublicBookingId || '').trim();
    if (srcId) linkedPublicBookingIds.add(srcId);
  }

  let confirmedUnlinkedCount = 0;
  let pendingUnlinkedCount = 0;
  let totalActivePublicBookings = 0;

  for (const booking of publicBookings) {
    if (booking.status === 'rejected' || booking.status === 'cancelled') continue;
    totalActivePublicBookings += 1;
    if (!linkedPublicBookingIds.has(booking.id)) {
      if (booking.status === 'confirmed' || booking.status === 'completed') {
        confirmedUnlinkedCount += 1;
      } else {
        pendingUnlinkedCount += 1;
      }
    }
  }

  // 2b. Duplicate normalized customer phone numbers
  const phoneCounts = new Map<string, number>();
  for (const client of clients) {
    const normalized = normalizeGeorgianPhone(client.phone || '');
    const digitsOnly = normalized.digits.replace(/\D/g, '');
    if (digitsOnly.length < 9) continue;
    phoneCounts.set(digitsOnly, (phoneCounts.get(digitsOnly) || 0) + 1);
  }

  let duplicatePhoneGroups = 0;
  let duplicateClientRecords = 0;
  for (const count of phoneCounts.values()) {
    if (count > 1) {
      duplicatePhoneGroups += 1;
      duplicateClientRecords += count;
    }
  }

  // 2c. Refined missing fields check:
  // Separate CRITICAL customer fields (name / phone) from OPTIONAL address details (street / district)
  let clientsMissingCritical = 0;
  let clientsMissingOptionalAddress = 0;
  for (const client of clients) {
    const missingName = !String(client.name || '').trim();
    const missingPhone = !String(client.phone || '').trim();
    if (missingName || missingPhone) {
      clientsMissingCritical += 1;
    } else {
      const missingStreet = !String(client.street || '').trim();
      const missingDistrict = !String(client.district || '').trim();
      if (missingStreet || missingDistrict) {
        clientsMissingOptionalAddress += 1;
      }
    }
  }

  let appointmentsMissingRequired = 0;
  for (const apt of appointments) {
    if (apt.status === 'cancelled') continue;
    const missingDate = !/^\d{4}-\d{2}-\d{2}$/.test(String(apt.date || '').trim());
    const missingClientName = !String(apt.clientName || '').trim();
    const invalidTime =
      !apt.timeUnknown &&
      (!Number.isFinite(apt.startMinutes) || apt.startMinutes < 0 || apt.startMinutes >= 1440);
    if (missingDate || missingClientName || invalidTime) {
      appointmentsMissingRequired += 1;
    }
  }

  const latencyMs = Math.max(1, Math.round(nowMs() - t0));

  const missingFieldsOk = clientsMissingCritical === 0 && appointmentsMissingRequired === 0;
  const optionalAddrNote =
    clientsMissingOptionalAddress > 0
      ? ` ინფორმაციულად: არასავალდებულო მისამართი/უბანი არ აქვს ${clientsMissingOptionalAddress} მომხმარებელს.`
      : '';

  const missingFieldsSummary = missingFieldsOk
    ? `ყველა მომხმარებელს (${clients.length}) და ჩანაწერს (${appointments.length}) შევსებული აქვს კრიტიკული ველები (სახელი/ტელეფონი/თარიღი).${optionalAddrNote}`
    : `კრიტიკული ველი აკლია: ${clientsMissingCritical} მომხმარებელს (სახელი ან ტელეფონი) და ${appointmentsMissingRequired} ჩანაწერს.${optionalAddrNote}`;

  return [
    {
      id: 'integrity_unlinked_bookings',
      category: 'integrity',
      categoryLabelKa: 'მონაცემთა მთლიანობა',
      titleKa: 'საიტის შეკვეთების კავშირი განრიგთან',
      status: confirmedUnlinkedCount > 0 ? 'warn' : 'ok',
      latencyMs,
      summaryKa:
        confirmedUnlinkedCount > 0
          ? `დაფიქსირდა ${confirmedUnlinkedCount} დადასტურებული/დასრულებული ონლაინ შეკვეთა განრიგის ბმულის (sourcePublicBookingId) გარეშე (დაუდასტურებელი: ${pendingUnlinkedCount}).`
          : `ყველა დადასტურებული ონლაინ შეკვეთა სინქრონიზებულია განრიგთან (მოლოდინში/მიმდინარე: ${pendingUnlinkedCount}).`,
      metrics: {
        totalActivePublicBookings,
        confirmedUnlinkedCount,
        pendingUnlinkedCount,
        linkedAppointmentsCount: linkedPublicBookingIds.size,
      },
    },
    {
      id: 'integrity_duplicate_phones',
      category: 'integrity',
      categoryLabelKa: 'მონაცემთა მთლიანობა',
      titleKa: 'დუბლიკატი ტელეფონის ნომრები',
      status: duplicatePhoneGroups > 0 ? 'warn' : 'ok',
      latencyMs,
      summaryKa:
        duplicatePhoneGroups > 0
          ? `ნაპოვნია ${duplicatePhoneGroups} დუბლიკატი ტელეფონის ნომერი (${duplicateClientRecords} მომხმარებლის ჩანაწერში).`
          : `მომხმარებლების ბაზაში (${clients.length} ჩანაწერი) დუბლიკატი ტელეფონის ნომრები არ არის.`,
      metrics: {
        totalClients: clients.length,
        duplicatePhoneGroups,
        duplicateClientRecords,
      },
    },
    {
      id: 'integrity_missing_fields',
      category: 'integrity',
      categoryLabelKa: 'მონაცემთა მთლიანობა',
      titleKa: 'არასრული ჩანაწერები და მომხმარებლები',
      status: missingFieldsOk ? 'ok' : 'warn',
      latencyMs,
      summaryKa: missingFieldsSummary,
      metrics: {
        totalClients: clients.length,
        totalAppointments: appointments.length,
        clientsMissingCritical,
        clientsMissingOptionalAddress,
        appointmentsMissingRequired,
      },
    },
  ];
}

/**
 * 3. Read-only Render Backend checks — each service is checked INDEPENDENTLY!
 * Never cascades a /health 404 into false failures on Telegram, Brevo, or WhatsApp Avatar.
 * Always reports exact checked endpoint path (strictly WITHOUT API keys, tokens, or phone numbers).
 */
async function runBackendChecks(params: {
  settings: UserSettings;
  telegramConfig?: TelegramConfig | null;
  emailNotificationsEnabled: boolean;
  adminEmailRecipientCount: number;
}): Promise<DiagnosticCheckResult[]> {
  const { settings, telegramConfig, emailNotificationsEnabled, adminEmailRecipientCount } = params;
  const baseUrl = resolveTelegramApiBase(settings.waAvatarApiUrl);
  const emailBaseUrl = resolveEmailApiBase(settings.waAvatarApiUrl);
  const apiKey = resolveEmailApiKey(settings.waAvatarApiKey);
  const waCustomUrl = normalizeWaAvatarApiUrl(settings.waAvatarApiUrl);
  const waBaseUrl = waCustomUrl || baseUrl;

  // 3a. Render Backend reachability: try GET /health, fallback to GET / on HTTP 404
  const healthProbePromise = (async (): Promise<{
    check: DiagnosticCheckResult;
    healthData: HealthCheckPayload | null;
    serverRespondedHttp: boolean;
  }> => {
    const tHealth = nowMs();
    const healthPathLabel = `GET ${formatSafeEndpointPath(baseUrl, '/health')}`;
    const rootPathLabel = `GET ${formatSafeEndpointPath(baseUrl, '/')}`;

    try {
      const res = await fetchWithTimeout(
        `${baseUrl}/health`,
        {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            ...(apiKey ? { 'x-api-key': apiKey } : {}),
          },
        },
        BACKEND_PING_TIMEOUT_MS
      );
      const latencyMs = Math.round(nowMs() - tHealth);

      if (res.ok) {
        const healthData = (await res.json().catch(() => null)) as HealthCheckPayload | null;
        const slowWakeup = latencyMs > 4500;
        return {
          check: {
            id: 'backend_health',
            category: 'backend',
            categoryLabelKa: 'Render სერვერი',
            titleKa: 'Render Backend ხელმისაწვდომობა',
            status: slowWakeup ? 'warn' : 'ok',
            latencyMs,
            summaryKa: slowWakeup
              ? `${healthPathLabel} → HTTP ${res.status} (${latencyMs} ms — ცივი სტარტის დაყოვნება).`
              : `${healthPathLabel} → HTTP ${res.status} (${latencyMs} ms). სერვერი აქტიურია.`,
            metrics: {
              checkedEndpoint: healthPathLabel,
              httpStatus: res.status,
              reachable: true,
              coldStartSlow: slowWakeup,
            },
          },
          healthData,
          serverRespondedHttp: true,
        };
      }

      if (res.status === 404) {
        // /health route is not defined on this companion server — probe root / independently
        let rootStatus: number | null = null;
        let rootOk = false;
        try {
          const rootRes = await fetchWithTimeout(
            `${baseUrl}/`,
            {
              method: 'GET',
              headers: {
                Accept: 'application/json, text/plain, */*',
                ...(apiKey ? { 'x-api-key': apiKey } : {}),
              },
            },
            SUB_PROBE_TIMEOUT_MS
          );
          rootStatus = rootRes.status;
          rootOk = rootRes.ok;
        } catch {
          rootStatus = null;
        }

        const totalLatencyMs = Math.round(nowMs() - tHealth);
        const checkedEndpoints = `${healthPathLabel} (404), ${rootPathLabel} (${rootStatus ?? 'err'})`;

        // If root / returns 2xx, server is alive with root route -> warn (not fail!) because /health isn't present
        // Even if root / also returns 404/405, Render Express replied over HTTP -> warn (not fail!), services tested independently
        const isServerError = rootStatus !== null && rootStatus >= 500;
        return {
          check: {
            id: 'backend_health',
            category: 'backend',
            categoryLabelKa: 'Render სერვერი',
            titleKa: 'Render Backend ხელმისაწვდომობა',
            status: isServerError ? 'fail' : 'warn',
            latencyMs: totalLatencyMs,
            summaryKa: isServerError
              ? `${healthPathLabel} → HTTP 404; ${rootPathLabel} → HTTP ${rootStatus} (${totalLatencyMs} ms) — სერვერული შეცდომა.`
              : rootOk
                ? `${healthPathLabel} → HTTP 404, მაგრამ ${rootPathLabel} აქტიურია (HTTP ${rootStatus}, ${totalLatencyMs} ms). სერვისები შემოწმებულია დამოუკიდებლად.`
                : `Render სერვერი ჩართულია (${totalLatencyMs} ms), მაგრამ /health ენდპოინტი არ არის განსაზღვრული (${checkedEndpoints}). სერვისები შემოწმებულია დამოუკიდებლად.`,
            metrics: {
              checkedEndpoint: checkedEndpoints,
              httpStatus: rootStatus ?? res.status,
              healthHttpStatus: res.status,
              rootHttpStatus: rootStatus,
              reachable: !isServerError,
            },
          },
          healthData: null,
          serverRespondedHttp: !isServerError,
        };
      }

      const isServerFailure = res.status >= 500;
      return {
        check: {
          id: 'backend_health',
          category: 'backend',
          categoryLabelKa: 'Render სერვერი',
          titleKa: 'Render Backend ხელმისაწვდომობა',
          status: isServerFailure ? 'fail' : 'warn',
          latencyMs,
          summaryKa: `${healthPathLabel} → HTTP ${res.status} (${latencyMs} ms).`,
          metrics: {
            checkedEndpoint: healthPathLabel,
            httpStatus: res.status,
            reachable: !isServerFailure,
          },
        },
        healthData: null,
        serverRespondedHttp: !isServerFailure,
      };
    } catch (err) {
      const latencyMs = Math.round(nowMs() - tHealth);
      const timedOut = isTimeoutError(err);
      const errText = sanitizeLogText(err instanceof Error ? err.message : String(err));
      return {
        check: {
          id: 'backend_health',
          category: 'backend',
          categoryLabelKa: 'Render სერვერი',
          titleKa: 'Render Backend ხელმისაწვდომობა',
          status: 'fail',
          latencyMs,
          summaryKa: timedOut
            ? `${healthPathLabel} — პინგის დრო ამოიწურა (${Math.round(BACKEND_PING_TIMEOUT_MS / 1000)} წმ).`
            : `${healthPathLabel} — კავშირი ვერ დამყარდა: ${errText.slice(0, 120)}`,
          metrics: {
            checkedEndpoint: healthPathLabel,
            reachable: false,
            timedOut,
          },
        },
        healthData: null,
        serverRespondedHttp: false,
      };
    }
  })();

  // Wait for health probe first so Render wakes up once before independent service probes run in parallel
  const healthResult = await healthProbePromise;
  const { healthData, serverRespondedHttp } = healthResult;

  // Run Telegram, Brevo Email, and WhatsApp Avatar checks completely INDEPENDENTLY in parallel!
  const [telegramCheck, brevoCheck, whatsappCheck] = await Promise.all([
    // 3b. Telegram bot config + independent OPTIONS /telegram/notify probe (NEVER sends a real message!)
    (async (): Promise<DiagnosticCheckResult> => {
      const tTg = nowMs();
      const tgEndpointLabel = `OPTIONS ${formatSafeEndpointPath(baseUrl, '/telegram/notify')}`;

      let tgEnabled = Boolean(telegramConfig?.enabled);
      let tgHasToken = Boolean(telegramConfig?.botToken?.trim());
      let tgActiveRecipients = Array.isArray(telegramConfig?.recipients)
        ? telegramConfig.recipients.filter((r) => r.enabled && String(r.chatId || '').trim()).length
        : Array.isArray(telegramConfig?.chatIds)
          ? telegramConfig.chatIds.filter((id) => String(id || '').trim()).length
          : 0;
      let tgDocReadable = Boolean(telegramConfig);

      const readConfigPromise = (async () => {
        try {
          const { db } = getFirebaseInstances();
          if (db) {
            const snap = await getDoc(doc(db, 'config', 'telegram'));
            if (snap.exists()) {
              tgDocReadable = true;
              const raw = snap.data() as Partial<TelegramConfig>;
              tgEnabled = raw.enabled === true;
              tgHasToken = Boolean(typeof raw.botToken === 'string' && raw.botToken.trim().length > 10);
              if (Array.isArray(raw.recipients) && raw.recipients.length > 0) {
                tgActiveRecipients = raw.recipients.filter(
                  (r) => r && r.enabled && String(r.chatId || '').trim().length > 0
                ).length;
              } else if (Array.isArray(raw.chatIds)) {
                tgActiveRecipients = raw.chatIds.filter((id) => String(id || '').trim().length > 0).length;
              }
            }
          }
        } catch {
          // Keep in-memory state if direct read fails
        }
      })();

      let tgProbeStatus: number | null = null;
      let tgProbeReachable = false;
      let tgProbeError = '';
      const probeEndpointPromise = (async () => {
        try {
          const res = await fetchWithTimeout(
            `${baseUrl}/telegram/notify`,
            {
              method: 'OPTIONS',
              headers: {
                Accept: 'application/json',
              },
            },
            SUB_PROBE_TIMEOUT_MS
          );
          tgProbeStatus = res.status;
          tgProbeReachable = res.status < 500 && res.status !== 404;
        } catch (err) {
          tgProbeError = sanitizeLogText(err instanceof Error ? err.message : String(err));
          tgProbeReachable = false;
        }
      })();

      await Promise.all([readConfigPromise, probeEndpointPromise]);

      const tgHealthFlag = resolveOptionalBool(healthData?.telegramConfigured ?? healthData?.telegram);
      const lastTgStatus = loadLocalLastTelegramStatus();
      const tgLatencyMs = Math.round(nowMs() - tTg);
      const endpointOk = tgProbeReachable || (tgProbeStatus === null && serverRespondedHttp);

      let tgStatus: DiagnosticStatus = 'ok';
      let tgSummary = '';

      if (tgProbeStatus !== null && tgProbeStatus >= 500) {
        tgStatus = 'fail';
        tgSummary = `${tgEndpointLabel} → HTTP ${tgProbeStatus} — სერვერის შეცდომა.`;
      } else if (tgProbeStatus === 404) {
        tgStatus = 'fail';
        tgSummary = `${tgEndpointLabel} → HTTP 404 — Telegram მარშრუტი ვერ მოიძებნა.`;
      } else if (!endpointOk) {
        tgStatus = 'fail';
        tgSummary = `${tgEndpointLabel} — კავშირი ვერ დამყარდა${tgProbeError ? ` (${tgProbeError.slice(0, 90)})` : ''}.`;
      } else if (!tgEnabled) {
        tgStatus = 'warn';
        tgSummary = `Telegram გამორთულია პარამეტრებში (მიმღებები: ${tgActiveRecipients}) · ${tgEndpointLabel} → ${tgProbeStatus ? `HTTP ${tgProbeStatus}` : 'სერვერი აქტიურია'}.`;
      } else if (!tgHasToken && tgHealthFlag !== true) {
        tgStatus = 'fail';
        tgSummary = `Telegram ჩართულია, მაგრამ Bot Token არ არის შევსებული (${tgEndpointLabel}).`;
      } else if (tgActiveRecipients === 0) {
        tgStatus = 'warn';
        tgSummary = `Telegram ბოტი კონფიგურირებულია (${tgEndpointLabel}), მაგრამ აქტიური მიმღები (Chat ID) 0-ია.`;
      } else if (lastTgStatus && !lastTgStatus.ok) {
        tgStatus = 'warn';
        tgSummary = `${tgEndpointLabel} → ${tgProbeStatus ? `HTTP ${tgProbeStatus}` : 'OK'} (${tgActiveRecipients} მიმღები), მაგრამ ბოლო გაგზავნა დასრულდა შეცდომით (${sanitizeLogText(lastTgStatus.reason).slice(0, 80)}).`;
      } else {
        tgStatus = 'ok';
        tgSummary = `Telegram ბოტი გამართულია · ${tgEndpointLabel} → ${tgProbeStatus ? `HTTP ${tgProbeStatus}` : 'OK'} · აქტიური მიმღებები: ${tgActiveRecipients}.`;
      }

      return {
        id: 'backend_telegram',
        category: 'backend',
        categoryLabelKa: 'Render სერვერი',
        titleKa: 'Telegram ბოტი და /telegram/notify',
        status: tgStatus,
        latencyMs: tgLatencyMs,
        summaryKa: tgSummary,
        metrics: {
          checkedEndpoint: tgEndpointLabel,
          probeHttpStatus: tgProbeStatus,
          endpointReachable: endpointOk,
          enabled: tgEnabled,
          configReadable: tgDocReadable,
          botTokenConfigured: tgHasToken || tgHealthFlag === true,
          activeRecipients: tgActiveRecipients,
          lastDeliveryOk: lastTgStatus ? lastTgStatus.ok : null,
        },
      };
    })(),

    // 3c. Brevo email service — independent OPTIONS /email/notify probe (NEVER sends an email!)
    (async (): Promise<DiagnosticCheckResult> => {
      const tEmail = nowMs();
      const emailEndpointLabel = `OPTIONS ${formatSafeEndpointPath(emailBaseUrl, '/email/notify')}`;
      const brevoHealthFlag = resolveOptionalBool(
        healthData?.brevoConfigured ?? healthData?.emailConfigured ?? healthData?.brevo ?? healthData?.email
      );
      const lastEmailStatus = loadLocalLastEmailStatus();

      let emailProbeStatus: number | null = null;
      let emailProbeReachable = false;
      let emailProbeError = '';

      try {
        const probeRes = await fetchWithTimeout(
          `${emailBaseUrl}/email/notify`,
          {
            method: 'OPTIONS',
            headers: {
              Accept: 'application/json',
            },
          },
          SUB_PROBE_TIMEOUT_MS
        );
        emailProbeStatus = probeRes.status;
        emailProbeReachable =
          probeRes.status < 500 &&
          probeRes.status !== 404 &&
          probeRes.status !== 401 &&
          probeRes.status !== 403;
      } catch (err) {
        emailProbeError = sanitizeLogText(err instanceof Error ? err.message : String(err));
        emailProbeReachable = false;
      }

      const emailLatencyMs = Math.round(nowMs() - tEmail);
      const endpointOk = emailProbeReachable || (emailProbeStatus === null && serverRespondedHttp);

      let brevoStatus: DiagnosticStatus = 'ok';
      let brevoSummary = '';

      if (emailProbeStatus === 401 || emailProbeStatus === 403) {
        brevoStatus = 'fail';
        brevoSummary = `${emailEndpointLabel} → HTTP ${emailProbeStatus} — ავტორიზაცია უარყოფილია.`;
      } else if (emailProbeStatus === 404) {
        brevoStatus = 'fail';
        brevoSummary = `${emailEndpointLabel} → HTTP 404 — იმეილ მარშრუტი ვერ მოიძებნა.`;
      } else if (emailProbeStatus !== null && emailProbeStatus >= 500) {
        brevoStatus = 'fail';
        brevoSummary = `${emailEndpointLabel} → HTTP ${emailProbeStatus} — სერვერული შეცდომა.`;
      } else if (!endpointOk) {
        brevoStatus = 'fail';
        brevoSummary = `${emailEndpointLabel} — კავშირი ვერ დამყარდა${emailProbeError ? ` (${emailProbeError.slice(0, 90)})` : ''}.`;
      } else if (brevoHealthFlag === false) {
        brevoStatus = 'fail';
        brevoSummary = `სერვერზე Brevo API გასაღები არ არის კონფიგურირებული (${emailEndpointLabel}).`;
      } else if (!emailNotificationsEnabled) {
        brevoStatus = 'warn';
        brevoSummary = `იმეილ შეტყობინებები გამორთულია პარამეტრებში · ${emailEndpointLabel} → ${emailProbeStatus ? `HTTP ${emailProbeStatus}` : 'OK'}.`;
      } else if (adminEmailRecipientCount === 0) {
        brevoStatus = 'warn';
        brevoSummary = `${emailEndpointLabel} → ${emailProbeStatus ? `HTTP ${emailProbeStatus}` : 'OK'}, მაგრამ ადმინის მიმღები მისამართები ცარიელია (0).`;
      } else if (lastEmailStatus && lastEmailStatus.status === 'error') {
        brevoStatus = 'warn';
        brevoSummary = `${emailEndpointLabel} → ${emailProbeStatus ? `HTTP ${emailProbeStatus}` : 'OK'} (${adminEmailRecipientCount} ადმინ მიმღები), მაგრამ ბოლო გაგზავნაზე დაფიქსირდა შეცდომა (${sanitizeLogText(lastEmailStatus.reason).slice(0, 80)}).`;
      } else {
        brevoStatus = 'ok';
        brevoSummary = `Brevo იმეილ სერვისი მზად არის · ${emailEndpointLabel} → ${emailProbeStatus ? `HTTP ${emailProbeStatus}` : 'OK'} · ადმინ მიმღებები: ${adminEmailRecipientCount}.`;
      }

      return {
        id: 'backend_brevo',
        category: 'backend',
        categoryLabelKa: 'Render სერვერი',
        titleKa: 'Brevo იმეილ სერვისი (/email/notify)',
        status: brevoStatus,
        latencyMs: emailLatencyMs,
        summaryKa: brevoSummary,
        metrics: {
          checkedEndpoint: emailEndpointLabel,
          endpointReachable: endpointOk,
          probeHttpStatus: emailProbeStatus,
          enabled: emailNotificationsEnabled,
          adminRecipientsCount: adminEmailRecipientCount,
          brevoConfiguredFlag: brevoHealthFlag,
          lastEmailStatus: lastEmailStatus ? lastEmailStatus.status : null,
        },
      };
    })(),

    // 3d. WhatsApp Avatar API — independent GET /avatar probe (NO phone param -> ZERO PII!)
    (async (): Promise<DiagnosticCheckResult> => {
      const tWa = nowMs();
      const waEndpointLabel = `GET ${formatSafeEndpointPath(waBaseUrl, '/avatar')}`;
      let waHttpStatus: number | null = null;
      let waErrorText = '';
      let waBodyHint = '';

      try {
        const { getCurrentFirebaseIdToken } = await import('./firebase');
        const idToken = await getCurrentFirebaseIdToken();
        const waProbeRes = await fetchWithTimeout(
          `${waBaseUrl}/avatar`,
          {
            method: 'GET',
            headers: {
              Accept: 'application/json',
              ...(apiKey ? { 'x-api-key': apiKey } : {}),
              ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
            },
          },
          SUB_PROBE_TIMEOUT_MS
        );
        waHttpStatus = waProbeRes.status;
        const contentType = waProbeRes.headers.get('content-type') || '';
        if (contentType.includes('application/json')) {
          const json = (await waProbeRes.json().catch(() => null)) as Record<string, unknown> | null;
          const rawMsg = String(json?.error || json?.message || json?.status || '').trim();
          waBodyHint = sanitizeLogText(rawMsg).slice(0, 100);
        }
      } catch (err) {
        waErrorText = sanitizeLogText(err instanceof Error ? err.message : String(err));
      }

      const waLatencyMs = Math.round(nowMs() - tWa);
      let waStatus: DiagnosticStatus = 'ok';
      let waSummary = '';
      let waReachable = false;
      let waSessionReady: boolean | null = resolveOptionalBool(
        healthData?.whatsappReady ?? healthData?.whatsappConnected ?? healthData?.whatsapp ?? healthData?.ready
      );

      if (waHttpStatus === 200 || waHttpStatus === 400) {
        // HTTP 400 on GET /avatar without ?phone proves route exists and x-api-key is valid!
        waReachable = true;
        waStatus = waSessionReady === false ? 'warn' : 'ok';
        waSummary =
          waSessionReady === false
            ? `${waEndpointLabel} → HTTP ${waHttpStatus} (${waLatencyMs} ms) — სერვერი ჩართულია, მაგრამ WhatsApp სესია არ არის დაკავშირებული (საჭიროა QR სკანირება).`
            : `${waEndpointLabel} → HTTP ${waHttpStatus} (${waLatencyMs} ms) — WhatsApp Avatar ენდპოინტი აქტიურია (ტესტი პირადი ნომრის გარეშე).`;
      } else if (waHttpStatus === 503) {
        waReachable = true;
        waSessionReady = false;
        waStatus = 'warn';
        waSummary = `${waEndpointLabel} → HTTP 503 (${waLatencyMs} ms) — სერვერი ჩართულია, მაგრამ WhatsApp სესია არ არის დაკავშირებული (საჭიროა QR სკანირება).`;
      } else if (waHttpStatus === 401 || waHttpStatus === 403) {
        waReachable = false;
        waStatus = 'fail';
        waSummary = `${waEndpointLabel} → HTTP ${waHttpStatus} (${waLatencyMs} ms) — API გასაღები (x-api-key) უარყოფილია.`;
      } else if (waHttpStatus === 404) {
        // If server returned structured avatar/phone not-found JSON, route exists; otherwise route missing
        const isAvatarNotFound = /phone|avatar|not[_\s-]?found|whatsapp/i.test(waBodyHint);
        waReachable = isAvatarNotFound;
        waStatus = isAvatarNotFound && waSessionReady !== false ? 'ok' : 'warn';
        waSummary = isAvatarNotFound
          ? waSessionReady === false
            ? `${waEndpointLabel} → HTTP 404 (${waLatencyMs} ms) — სერვერი ჩართულია, მაგრამ WhatsApp სესია არ არის დაკავშირებული (საჭიროა QR სკანირება).`
            : `${waEndpointLabel} → HTTP 404 (${waLatencyMs} ms, ${waBodyHint}) — WhatsApp Avatar ენდპოინტი აქტიურია.`
          : `${waEndpointLabel} → HTTP 404 (${waLatencyMs} ms) — სერვერზე /avatar მარშრუტი არ მოიძებნა.`;
      } else if (waHttpStatus !== null && waHttpStatus >= 500) {
        waReachable = false;
        waStatus = 'fail';
        waSummary = `${waEndpointLabel} → HTTP ${waHttpStatus} (${waLatencyMs} ms) — სერვერული შეცდომა.`;
      } else {
        waReachable = false;
        waStatus = 'fail';
        waSummary = `${waEndpointLabel} — კავშირი ვერ დამყარდა${waErrorText ? ` (${waErrorText.slice(0, 100)})` : ''}.`;
      }

      return {
        id: 'backend_whatsapp',
        category: 'backend',
        categoryLabelKa: 'Render სერვერი',
        titleKa: 'WhatsApp Avatar API (/avatar)',
        status: waStatus,
        latencyMs: waLatencyMs,
        summaryKa: waSummary,
        metrics: {
          checkedEndpoint: waEndpointLabel,
          reachable: waReachable,
          sessionReady: waSessionReady,
          httpStatus: waHttpStatus,
          customUrlConfigured: Boolean(waCustomUrl),
        },
      };
    })(),
  ]);

  return [healthResult.check, telegramCheck, brevoCheck, whatsappCheck];
}

const DEFAULT_AI_PROXY_ORIGIN = 'https://ekonails.onrender.com';

function getAssistantStatusUrls(preferredModel?: string): string[] {
  const query = preferredModel
    ? `?model=${encodeURIComponent(preferredModel.trim().slice(0, 80))}`
    : '';
  const path = `/api/assistant/status${query}`;
  const envBase = ((import.meta.env.VITE_API_BASE_URL as string | undefined) || '')
    .trim()
    .replace(/\/+$/, '');
  const remoteBase = envBase || DEFAULT_AI_PROXY_ORIGIN;

  let isNative = false;
  try {
    isNative = Capacitor.isNativePlatform();
  } catch {
    isNative = false;
  }

  if (isNative) {
    return [`${remoteBase}${path}`];
  }

  const urls: string[] = [path];
  if (typeof window !== 'undefined') {
    const origin = window.location.origin.replace(/\/+$/, '');
    if (remoteBase && remoteBase !== origin) {
      urls.push(`${remoteBase}${path}`);
    }
  } else if (remoteBase) {
    urls.push(`${remoteBase}${path}`);
  }
  return urls;
}

/**
 * 4. Gemini AI Live Ping / Server AI Proxy Status Check
 *    (x-goog-api-key HTTP header or Firebase ID Token ONLY — NEVER ?key= query param, NEVER logs keys!)
 */
async function runGeminiLivePing(params: {
  customGeminiApiKey?: string;
  preferredGeminiModel?: string;
}): Promise<{
  check: DiagnosticCheckResult;
  workingModel: string | null;
  apiKeyAvailable: boolean;
  resolvedApiKey: string;
}> {
  const candidateKeys = resolveActiveGeminiApiKeys(
    import.meta.env.VITE_GEMINI_API_KEY as string | undefined,
    params.customGeminiApiKey
  );
  const apiKey = candidateKeys[0] || '';
  const modelChain = resolveGeminiModelChain(params.preferredGeminiModel);

  if (!apiKey) {
    const statusUrls = getAssistantStatusUrls(params.preferredGeminiModel);
    let idToken: string | null = null;
    try {
      idToken = await getCurrentFirebaseIdToken();
    } catch {
      idToken = null;
    }

    let lastHttpStatus: number | null = null;
    let lastLatencyMs: number | null = null;
    let lastErrorText = '';

    for (const url of statusUrls) {
      const t0 = nowMs();
      try {
        const res = await fetchWithTimeout(
          url,
          {
            method: 'GET',
            headers: {
              Accept: 'application/json',
              ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
            },
          },
          GEMINI_PING_TIMEOUT_MS
        );
        const latencyMs = Math.round(nowMs() - t0);
        lastLatencyMs = latencyMs;
        lastHttpStatus = res.status;

        const contentType = res.headers.get('content-type') || '';
        const json = contentType.includes('application/json')
          ? ((await res.json().catch(() => null)) as {
              ok?: boolean;
              configured?: boolean;
              model?: string;
              error?: string;
            } | null)
          : null;

        if (res.ok && json?.ok === true) {
          const serverModel = sanitizeLogText(json.model || modelChain[0] || 'auto').slice(0, 80);
          if (json.configured === true) {
            return {
              check: {
                id: 'gemini_live_ping',
                category: 'gemini',
                categoryLabelKa: 'Gemini AI',
                titleKa: 'Gemini AI ცოცხალი პინგი',
                status: 'ok',
                latencyMs,
                summaryKa: `სერვერული AI პროქსი აქტიურია · HTTP ${res.status} · მოდელი: ${serverModel} · ${latencyMs} ms.`,
                metrics: {
                  proxyMode: true,
                  apiKeyConfigured: true,
                  serverConfigured: true,
                  model: serverModel,
                  httpStatus: res.status,
                },
              },
              workingModel: serverModel,
              apiKeyAvailable: false,
              resolvedApiKey: '',
            };
          }

          return {
            check: {
              id: 'gemini_live_ping',
              category: 'gemini',
              categoryLabelKa: 'Gemini AI',
              titleKa: 'Gemini AI ცოცხალი პინგი',
              status: 'warn',
              latencyMs,
              summaryKa: `სერვერული AI პროქსი პასუხობს (HTTP ${res.status}), მაგრამ სერვერზე GEMINI_API_KEY არ არის მითითებული.`,
              metrics: {
                proxyMode: true,
                apiKeyConfigured: false,
                serverConfigured: false,
                model: serverModel,
                httpStatus: res.status,
              },
            },
            workingModel: null,
            apiKeyAvailable: false,
            resolvedApiKey: '',
          };
        }

        if (res.status === 401 || res.status === 403) {
          lastErrorText = 'საჭიროა ადმინის ავტორიზაცია';
          break;
        }
        lastErrorText = sanitizeLogText(json?.error || res.statusText || `HTTP ${res.status}`);
      } catch (err) {
        lastLatencyMs = Math.round(nowMs() - t0);
        lastHttpStatus = isTimeoutError(err) ? 408 : null;
        lastErrorText = sanitizeLogText(err instanceof Error ? err.message : String(err));
      }
    }

    return {
      check: {
        id: 'gemini_live_ping',
        category: 'gemini',
        categoryLabelKa: 'Gemini AI',
        titleKa: 'Gemini AI ცოცხალი პინგი',
        status: lastHttpStatus !== null && lastHttpStatus >= 500 ? 'fail' : 'warn',
        latencyMs: lastLatencyMs,
        summaryKa: `სერვერული AI პროქსის შემოწმება ვერ დადასტურდა (${lastHttpStatus ? `HTTP ${lastHttpStatus}` : 'კავშირის შეცდომა'})${lastErrorText ? `: ${lastErrorText.slice(0, 120)}` : ''}.`,
        metrics: {
          proxyMode: true,
          apiKeyConfigured: false,
          serverConfigured: false,
          preferredModel: modelChain[0] || 'auto',
          httpStatus: lastHttpStatus,
        },
      },
      workingModel: null,
      apiKeyAvailable: false,
      resolvedApiKey: '',
    };
  }

  let lastHttpStatus: number | null = null;
  let lastModel = modelChain[0] || 'gemini-3.5-flash-lite';
  let lastErrorText = '';
  let lastLatencyMs: number | null = null;

  for (const model of modelChain) {
    lastModel = model;
    const t0 = nowMs();
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent`;

    try {
      const response = await fetchWithTimeout(
        endpoint,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: 'უპასუხე მხოლოდ სიტყვით: OK' }] }],
            generationConfig: {
              maxOutputTokens: 16,
            },
          }),
        },
        GEMINI_PING_TIMEOUT_MS
      );

      const latencyMs = Math.round(nowMs() - t0);
      lastLatencyMs = latencyMs;
      lastHttpStatus = response.status;

      if (response.ok) {
        const isSlow = latencyMs > 5000;
        return {
          check: {
            id: 'gemini_live_ping',
            category: 'gemini',
            categoryLabelKa: 'Gemini AI',
            titleKa: 'Gemini AI ცოცხალი პინგი',
            status: isSlow ? 'warn' : 'ok',
            latencyMs,
            summaryKa: isSlow
              ? `Gemini უპასუხა HTTP ${response.status} (${model}), მაგრამ მაღალი დაყოვნებით (${latencyMs} ms).`
              : `Gemini აქტიურია · HTTP ${response.status} · მოდელი: ${model} · ${latencyMs} ms.`,
            metrics: {
              httpStatus: response.status,
              model,
              headerAuthOnly: true,
              apiKeyConfigured: true,
            },
          },
          workingModel: model,
          apiKeyAvailable: true,
          resolvedApiKey: apiKey,
        };
      }

      const rawErr = (await response.json().catch(() => null)) as {
        error?: { message?: string; status?: string };
      } | null;
      lastErrorText = sanitizeLogText(
        rawErr?.error?.message || rawErr?.error?.status || response.statusText || `HTTP ${response.status}`
      );

      if (response.status === 401 || response.status === 402 || response.status === 403) {
        break;
      }
    } catch (err) {
      lastLatencyMs = Math.round(nowMs() - t0);
      lastHttpStatus = isTimeoutError(err) ? 408 : null;
      lastErrorText = sanitizeLogText(err instanceof Error ? err.message : String(err));
    }
  }

  return {
    check: {
      id: 'gemini_live_ping',
      category: 'gemini',
      categoryLabelKa: 'Gemini AI',
      titleKa: 'Gemini AI ცოცხალი პინგი',
      status: 'fail',
      latencyMs: lastLatencyMs,
      summaryKa: `Gemini პინგი ჩავარდა (${lastHttpStatus ? `HTTP ${lastHttpStatus}` : 'ქსელის შეცდომა'}, მოდელი: ${lastModel}): ${lastErrorText.slice(0, 120)}`,
      metrics: {
        httpStatus: lastHttpStatus,
        model: lastModel,
        headerAuthOnly: true,
        apiKeyConfigured: true,
      },
    },
    workingModel: null,
    apiKeyAvailable: true,
    resolvedApiKey: apiKey,
  };
}

/**
 * 5. Runtime / UI / APK check
 */
function runRuntimeCheck(
  env: DiagnosticEnvironmentInfo,
  runtimeErrors: DiagnosticErrorEntry[]
): DiagnosticCheckResult {
  let status: DiagnosticStatus = 'ok';
  let summaryKa = '';

  if (!env.online) {
    status = 'fail';
    summaryKa = `მოწყობილობა ოფლაინ რეჟიმშია · ${env.deviceLabel} · v${env.appVersion} · ეკრანი ${env.viewport}.`;
  } else if (runtimeErrors.length > 0) {
    status = 'warn';
    summaryKa = `${env.deviceLabel} (${env.platformLabelKa}) · v${env.appVersion} · ეკრანი ${env.viewport} · safe-area-bottom: ${env.safeAreaBottomPx}px · დაფიქსირებულია ${runtimeErrors.length} სისტემური შეცდომა ბუფერში.`;
  } else {
    status = 'ok';
    summaryKa = `${env.deviceLabel} (${env.platformLabelKa}) · v${env.appVersion} · ეკრანი ${env.viewport} · safe-area-bottom: ${env.safeAreaBottomPx}px · ინტერნეტი აქტიურია · შეცდომები: 0.`;
  }

  return {
    id: 'runtime_environment',
    category: 'runtime',
    categoryLabelKa: 'გარემო / UI / APK',
    titleKa: 'Runtime, UI და უსაფრთხო ზონა',
    status,
    latencyMs: 1,
    summaryKa,
    metrics: {
      platform: env.platform,
      deviceLabel: env.deviceLabel,
      appVersion: env.appVersion,
      viewport: env.viewport,
      safeAreaBottomPx: env.safeAreaBottomPx,
      online: env.online,
      runtimeErrorCount: runtimeErrors.length,
    },
  };
}

/**
 * Deterministic rule-based Georgian verdict (always works even when Gemini is unavailable)
 */
function buildDeterministicVerdict(
  checks: DiagnosticCheckResult[],
  runtimeErrors: DiagnosticErrorEntry[]
): DeterministicVerdict {
  const critical: string[] = [];
  const improvements: string[] = [];
  const healthy: string[] = [];

  for (const check of checks) {
    if (check.status === 'fail') {
      critical.push(`${check.titleKa}: ${check.summaryKa}`);
    } else if (check.status === 'warn') {
      improvements.push(`${check.titleKa}: ${check.summaryKa}`);
    } else {
      const latencyTag = check.latencyMs !== null ? ` (${check.latencyMs} ms)` : '';
      healthy.push(`${check.titleKa}${latencyTag}`);
    }
  }

  if (runtimeErrors.length > 0 && !improvements.some((s) => s.includes('ბუფერში'))) {
    improvements.push(`ბუფერში დაგროვდა ${runtimeErrors.length} შეცდომა — გადაამოწმეთ ქვედა ლოგი.`);
  }

  if (critical.length === 0) {
    critical.push('კრიტიკული ხარვეზები არ დაფიქსირდა.');
  }
  if (improvements.length === 0) {
    improvements.push('გასაუმჯობესებელი შენიშვნები ამ ეტაპზე არ არის.');
  }
  if (healthy.length === 0) {
    healthy.push('გამართული შემოწმებები ვერ დაფიქსირდა.');
  }

  return { critical, improvements, healthy };
}

/**
 * Optional Gemini Georgian audit verdict — receives ONLY sanitized summary JSON (zero keys, zero PII).
 */
async function requestGeminiDiagnosticOpinion(params: {
  apiKey: string;
  model: string;
  environment: DiagnosticEnvironmentInfo;
  checks: DiagnosticCheckResult[];
  runtimeErrors: DiagnosticErrorEntry[];
}): Promise<string | null> {
  const sanitizedPayload = {
    app: 'ეკოNail',
    environment: {
      platform: params.environment.platform,
      deviceLabel: params.environment.deviceLabel,
      appVersion: params.environment.appVersion,
      viewport: params.environment.viewport,
      safeAreaBottomPx: params.environment.safeAreaBottomPx,
      online: params.environment.online,
    },
    checks: params.checks.map((c) => ({
      id: c.id,
      category: c.category,
      status: c.status,
      latencyMs: c.latencyMs,
      summary: sanitizeLogText(c.summaryKa),
      metrics: c.metrics,
    })),
    runtimeErrorCount: params.runtimeErrors.length,
    recentRuntimeErrors: params.runtimeErrors.slice(-5).map((e) => ({
      source: e.source,
      message: sanitizeLogText(e.message).slice(0, 140),
    })),
  };

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    params.model
  )}:generateContent`;

  const prompt = [
    'შენ ხარ „ეკოNail“-ის უფროსი ტექნიკური აუდიტორი.',
    'ქვემოთ მოცემულია მხოლოდ გასუფთავებული სისტემური დიაგნოსტიკის JSON (პირადი მონაცემებისა და გასაღებების გარეშე).',
    'დაწერე ძალიან მოკლე, კონკრეტული და პრაქტიკული ქართული დასკვნა (სულ 3–6 ხაზი, დეველოპერის აუდიტის სტილში).',
    'აუცილებლად გამოიყენე მხოლოდ ეს 3 ბლოკი ზუსტად ამ ემოჯებით:',
    '🔴 კრიტიკული: ...',
    '🟡 გასაუმჯობესებელი: ...',
    '🟢 გამართული: ...',
    'წესები: გამოიყენე სუფთა ქართული („მომხმარებელი“ / „მომხმარებლები“ და არასოდეს „კლიენტი“), ბრენდი „ეკოNail“. არ დაამატო ზედმეტი შესავალი ან markdown კოდის ბლოკი.',
    '',
    `JSON:\n${JSON.stringify(sanitizedPayload)}`,
  ].join('\n');

  try {
    const response = await fetchWithTimeout(
      endpoint,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': params.apiKey,
        },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.25,
            maxOutputTokens: 420,
          },
        }),
      },
      GEMINI_VERDICT_TIMEOUT_MS
    );

    if (!response.ok) return null;

    const json = (await response.json().catch(() => null)) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    } | null;

    const rawText = (json?.candidates?.[0]?.content?.parts || [])
      .map((p) => (typeof p?.text === 'string' ? p.text : ''))
      .join('')
      .trim();

    if (!rawText) return null;

    return rawText
      .split('\n')
      .map((line) => sanitizeLogText(line))
      .filter(Boolean)
      .join('\n');
  } catch {
    return null;
  }
}

/**
 * Generates a compact, strictly sanitized Markdown diagnostic report ready to paste
 * directly into Gemini or AI Studio.
 */
function buildCompactMarkdownReport(params: {
  generatedAtIso: string;
  generatedAtLabelKa: string;
  totalDurationMs: number;
  environment: DiagnosticEnvironmentInfo;
  checks: DiagnosticCheckResult[];
  counts: { ok: number; warn: number; fail: number };
  runtimeErrors: DiagnosticErrorEntry[];
  deterministicVerdict: DeterministicVerdict;
  aiVerdict: string | null;
  aiVerdictModel?: string;
}): string {
  const {
    generatedAtIso,
    generatedAtLabelKa,
    totalDurationMs,
    environment,
    checks,
    counts,
    runtimeErrors,
    deterministicVerdict,
    aiVerdict,
    aiVerdictModel,
  } = params;

  const lines: string[] = [
    `# ეკოNail — თვითდიაგნოსტიკის ანგარიში`,
    `- **დრო:** ${generatedAtLabelKa} (${generatedAtIso})`,
    `- **მოწყობილობა:** ${environment.deviceLabel} (${environment.platformLabelKa}) · **ვერსია:** v${environment.appVersion}`,
    `- **ეკრანი:** ${environment.viewport} · **safe-area-bottom:** ${environment.safeAreaBottomPx}px · **ონლაინ:** ${environment.online ? 'დიახ' : 'არა'}`,
    `- **შედეგი:** 🔴 ${counts.fail} · 🟡 ${counts.warn} · 🟢 ${counts.ok} (${totalDurationMs} ms)`,
    '',
    `## შემოწმების შედეგები`,
  ];

  for (const c of checks) {
    const lat = c.latencyMs !== null ? ` [${c.latencyMs} ms]` : '';
    lines.push(
      `- ${statusEmoji(c.status)} **${sanitizeLogText(c.titleKa)}**${lat}: ${sanitizeLogText(c.summaryKa)}`
    );
  }

  lines.push('');
  lines.push(`## სისტემური დასკვნა`);
  lines.push(
    `- 🔴 **კრიტიკული:** ${deterministicVerdict.critical.map((s) => sanitizeLogText(s)).join(' | ')}`
  );
  lines.push(
    `- 🟡 **გასაუმჯობესებელი:** ${deterministicVerdict.improvements.map((s) => sanitizeLogText(s)).join(' | ')}`
  );
  lines.push(
    `- 🟢 **გამართული:** ${deterministicVerdict.healthy.map((s) => sanitizeLogText(s)).join(', ')}`
  );

  if (aiVerdict) {
    lines.push('');
    lines.push(`## Gemini AI შეფასება${aiVerdictModel ? ` (${aiVerdictModel})` : ''}`);
    lines.push(aiVerdict);
  }

  lines.push('');
  lines.push(`## Runtime შეცდომების ბუფერი (${runtimeErrors.length}/25)`);
  if (runtimeErrors.length === 0) {
    lines.push(`- შეცდომები არ დაფიქსირებულა.`);
  } else {
    for (const err of runtimeErrors) {
      const ts = err.timestamp.slice(11, 19);
      const detail = err.detail ? ` (${sanitizeLogText(err.detail)})` : '';
      lines.push(`- \`[${ts}] [${err.source}]\` ${sanitizeLogText(err.message)}${detail}`);
    }
  }

  lines.push('');
  lines.push(
    `_კონფიდენციალურობა: ლოგში არ ხვდება API გასაღებები, ტოკენები და მომხმარებლების პირადი მონაცემები._`
  );

  return lines.join('\n');
}

/**
 * Persists the latest strictly sanitized diagnostic snapshot to Firestore (`config/last_diagnostics`)
 * so Super Admin can run diagnostics on one device (e.g. Tesla) and view/copy the report from another (e.g. phone).
 * Strictly ZERO API keys, tokens, emails, phone numbers, or customer names.
 */
export async function saveLastDiagnosticsReportCloud(
  report: SelfDiagnosticsReport
): Promise<boolean> {
  if (!isFirebaseConfigured()) return false;
  const { db } = getFirebaseInstances();
  if (!db) return false;

  try {
    const cleanDeviceLabel = sanitizeLogText(
      report.environment.deviceLabel || report.environment.platformLabelKa
    ).slice(0, 80);

    const payload = {
      generatedAtIso: sanitizeLogText(report.generatedAtIso).slice(0, 40),
      generatedAtLabelKa: sanitizeLogText(report.generatedAtLabelKa).slice(0, 60),
      totalDurationMs: Math.max(0, Math.min(600000, Math.round(report.totalDurationMs || 0))),
      deviceLabel: cleanDeviceLabel,
      environment: {
        platform: report.environment.platform === 'android_apk' ? 'android_apk' : 'web',
        platformLabelKa: sanitizeLogText(report.environment.platformLabelKa).slice(0, 80),
        deviceLabel: cleanDeviceLabel,
        appVersion: sanitizeLogText(report.environment.appVersion).slice(0, 40),
        viewport: sanitizeLogText(report.environment.viewport).slice(0, 60),
        safeAreaBottomPx: Math.max(0, Math.min(500, Math.round(report.environment.safeAreaBottomPx || 0))),
        online: Boolean(report.environment.online),
      },
      counts: {
        ok: Math.max(0, Math.min(100, Math.round(report.counts.ok || 0))),
        warn: Math.max(0, Math.min(100, Math.round(report.counts.warn || 0))),
        fail: Math.max(0, Math.min(100, Math.round(report.counts.fail || 0))),
      },
      checks: report.checks.slice(0, 25).map((c) => ({
        id: sanitizeLogText(c.id).slice(0, 64),
        category: c.category,
        categoryLabelKa: sanitizeLogText(c.categoryLabelKa).slice(0, 64),
        titleKa: sanitizeLogText(c.titleKa).slice(0, 120),
        status: c.status,
        latencyMs: c.latencyMs === null ? null : Math.max(0, Math.min(600000, Math.round(c.latencyMs))),
        summaryKa: sanitizeLogText(c.summaryKa).slice(0, 420),
      })),
      deterministicVerdict: {
        critical: report.deterministicVerdict.critical
          .slice(0, 25)
          .map((s) => sanitizeLogText(s).slice(0, 320)),
        improvements: report.deterministicVerdict.improvements
          .slice(0, 25)
          .map((s) => sanitizeLogText(s).slice(0, 320)),
        healthy: report.deterministicVerdict.healthy
          .slice(0, 25)
          .map((s) => sanitizeLogText(s).slice(0, 320)),
      },
      aiVerdict: report.aiVerdict
        ? sanitizeLogText(report.aiVerdict, { preserveNewlines: true }).slice(0, 4000)
        : null,
      aiVerdictSource: report.aiVerdictSource === 'gemini' ? 'gemini' : 'deterministic',
      aiVerdictModel: sanitizeLogText(report.aiVerdictModel || '').slice(0, 80),
      runtimeErrorCount: Math.max(0, Math.min(100, report.runtimeErrors.length)),
      markdownReport: sanitizeLogText(report.markdownReport, { preserveNewlines: true }).slice(
        0,
        24000
      ),
      updatedAt: serverTimestamp(),
    };

    await setDoc(doc(db, 'config', 'last_diagnostics'), payload);
    return true;
  } catch (err) {
    console.warn(
      'Last diagnostics cloud save skipped:',
      sanitizeLogText(err instanceof Error ? err.message : String(err))
    );
    return false;
  }
}

/**
 * Loads the latest saved sanitized diagnostic report from Firestore (`config/last_diagnostics`).
 * Strictly readable ONLY by Super Admin per Firestore security rules.
 */
export async function loadLastDiagnosticsReportCloud(): Promise<SelfDiagnosticsReport | null> {
  if (!isFirebaseConfigured()) return null;
  const { db } = getFirebaseInstances();
  if (!db) return null;

  try {
    const snap = await getDoc(doc(db, 'config', 'last_diagnostics'));
    if (!snap.exists()) return null;

    const raw = snap.data() as Record<string, unknown>;
    const rawEnv = (raw.environment && typeof raw.environment === 'object'
      ? raw.environment
      : {}) as Record<string, unknown>;
    const rawCounts = (raw.counts && typeof raw.counts === 'object'
      ? raw.counts
      : {}) as Record<string, unknown>;
    const rawVerdict = (raw.deterministicVerdict && typeof raw.deterministicVerdict === 'object'
      ? raw.deterministicVerdict
      : {}) as Record<string, unknown>;

    const validCategories = new Set<DiagnosticCategory>([
      'firebase',
      'integrity',
      'backend',
      'gemini',
      'runtime',
    ]);
    const validStatuses = new Set<DiagnosticStatus>(['ok', 'warn', 'fail']);

    const checks: DiagnosticCheckResult[] = Array.isArray(raw.checks)
      ? raw.checks
          .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
          .slice(0, 25)
          .map((item, idx) => {
            const cat = validCategories.has(item.category as DiagnosticCategory)
              ? (item.category as DiagnosticCategory)
              : 'runtime';
            const st = validStatuses.has(item.status as DiagnosticStatus)
              ? (item.status as DiagnosticStatus)
              : 'warn';
            return {
              id: typeof item.id === 'string' && item.id ? item.id : `cloud_check_${idx}`,
              category: cat,
              categoryLabelKa: typeof item.categoryLabelKa === 'string' ? item.categoryLabelKa : 'სისტემა',
              titleKa: typeof item.titleKa === 'string' ? item.titleKa : 'შემოწმება',
              status: st,
              latencyMs: typeof item.latencyMs === 'number' && Number.isFinite(item.latencyMs)
                ? item.latencyMs
                : null,
              summaryKa: typeof item.summaryKa === 'string' ? item.summaryKa : '',
              metrics: {},
            };
          })
      : [];

    const toStringArray = (val: unknown, fallback: string): string[] => {
      if (!Array.isArray(val)) return [fallback];
      const cleaned = val.filter((s): s is string => typeof s === 'string' && s.trim().length > 0);
      return cleaned.length > 0 ? cleaned : [fallback];
    };

    const generatedAtIso =
      typeof raw.generatedAtIso === 'string' && raw.generatedAtIso
        ? raw.generatedAtIso
        : new Date().toISOString();
    const generatedAtLabelKa =
      typeof raw.generatedAtLabelKa === 'string' && raw.generatedAtLabelKa
        ? raw.generatedAtLabelKa
        : formatTbilisiTimestamp(generatedAtIso);
    const platform: 'android_apk' | 'web' =
      rawEnv.platform === 'android_apk' ? 'android_apk' : 'web';
    const platformLabelKa =
      typeof rawEnv.platformLabelKa === 'string' && rawEnv.platformLabelKa
        ? rawEnv.platformLabelKa
        : platform === 'android_apk'
          ? 'Android APK (Capacitor)'
          : 'ვებ-ბრაუზერი (Web)';
    const deviceLabel =
      typeof raw.deviceLabel === 'string' && raw.deviceLabel
        ? raw.deviceLabel
        : typeof rawEnv.deviceLabel === 'string' && rawEnv.deviceLabel
          ? rawEnv.deviceLabel
          : platformLabelKa;

    return {
      generatedAtIso,
      generatedAtLabelKa,
      totalDurationMs:
        typeof raw.totalDurationMs === 'number' && Number.isFinite(raw.totalDurationMs)
          ? raw.totalDurationMs
          : 0,
      environment: {
        platform,
        platformLabelKa,
        deviceLabel,
        appVersion: typeof rawEnv.appVersion === 'string' ? rawEnv.appVersion : getCurrentAppVersion(),
        viewport: typeof rawEnv.viewport === 'string' ? rawEnv.viewport : '—',
        safeAreaBottomPx:
          typeof rawEnv.safeAreaBottomPx === 'number' && Number.isFinite(rawEnv.safeAreaBottomPx)
            ? rawEnv.safeAreaBottomPx
            : 0,
        online: rawEnv.online !== false,
      },
      checks,
      counts: {
        ok: typeof rawCounts.ok === 'number' ? rawCounts.ok : checks.filter((c) => c.status === 'ok').length,
        warn: typeof rawCounts.warn === 'number' ? rawCounts.warn : checks.filter((c) => c.status === 'warn').length,
        fail: typeof rawCounts.fail === 'number' ? rawCounts.fail : checks.filter((c) => c.status === 'fail').length,
      },
      runtimeErrors: getDiagnosticErrors(),
      savedRuntimeErrorCount:
        typeof raw.runtimeErrorCount === 'number' && Number.isFinite(raw.runtimeErrorCount)
          ? raw.runtimeErrorCount
          : 0,
      deterministicVerdict: {
        critical: toStringArray(rawVerdict.critical, 'კრიტიკული ხარვეზები არ დაფიქსირდა.'),
        improvements: toStringArray(rawVerdict.improvements, 'გასაუმჯობესებელი შენიშვნები ამ ეტაპზე არ არის.'),
        healthy: toStringArray(rawVerdict.healthy, 'გამართული შემოწმებები ვერ დაფიქსირდა.'),
      },
      aiVerdict: typeof raw.aiVerdict === 'string' && raw.aiVerdict.trim() ? raw.aiVerdict : null,
      aiVerdictSource: raw.aiVerdictSource === 'gemini' ? 'gemini' : 'deterministic',
      aiVerdictModel:
        typeof raw.aiVerdictModel === 'string' && raw.aiVerdictModel ? raw.aiVerdictModel : undefined,
      markdownReport: typeof raw.markdownReport === 'string' ? raw.markdownReport : '',
      source: 'cloud',
    };
  } catch {
    return null;
  }
}

/**
 * Main entry point: runs all strictly read-only self-diagnostic checks in sequence/parallel,
 * computes deterministic + optional Gemini Georgian verdicts, and builds the sanitized Markdown report.
 */
export async function runSelfDiagnostics(
  input: RunSelfDiagnosticsInput
): Promise<SelfDiagnosticsReport> {
  const startedAt = nowMs();
  const generatedAtIso = new Date().toISOString();
  const generatedAtLabelKa = formatTbilisiTimestamp(generatedAtIso);
  const environment = collectEnvironmentInfo();

  input.onProgress?.('მიმდინარეობს: Firebase და მონაცემთა მთლიანობის შემოწმება...', 15);
  const [firebaseResult, integrityChecks] = await Promise.all([
    runFirebaseChecks(input.settings),
    Promise.resolve(
      runDataIntegrityChecks(input.appointments, input.clients, input.publicBookings)
    ),
  ]);

  input.onProgress?.('მიმდინარეობს: Render სერვერის და Gemini AI პინგი...', 50);
  const [backendChecks, geminiPing] = await Promise.all([
    runBackendChecks({
      settings: input.settings,
      telegramConfig: input.telegramConfig,
      emailNotificationsEnabled: firebaseResult.emailNotificationsEnabled,
      adminEmailRecipientCount: firebaseResult.adminEmailRecipientCount,
    }),
    runGeminiLivePing({
      customGeminiApiKey: input.settings.customGeminiApiKey,
      preferredGeminiModel: input.preferredGeminiModel,
    }),
  ]);

  const runtimeErrors = getDiagnosticErrors();
  const runtimeCheck = runRuntimeCheck(environment, runtimeErrors);

  const checks: DiagnosticCheckResult[] = [
    ...firebaseResult.checks,
    ...integrityChecks,
    ...backendChecks,
    geminiPing.check,
    runtimeCheck,
  ];

  const counts = {
    ok: checks.filter((c) => c.status === 'ok').length,
    warn: checks.filter((c) => c.status === 'warn').length,
    fail: checks.filter((c) => c.status === 'fail').length,
  };

  input.onProgress?.('მიმდინარეობს: ქართული დასკვნის მომზადება...', 82);
  const deterministicVerdict = buildDeterministicVerdict(checks, runtimeErrors);

  let aiVerdict: string | null = null;
  let aiVerdictModel: string | undefined;
  if (geminiPing.workingModel && geminiPing.resolvedApiKey) {
    aiVerdictModel = geminiPing.workingModel;
    aiVerdict = await requestGeminiDiagnosticOpinion({
      apiKey: geminiPing.resolvedApiKey,
      model: geminiPing.workingModel,
      environment,
      checks,
      runtimeErrors,
    });
  }

  const totalDurationMs = Math.max(1, Math.round(nowMs() - startedAt));
  const markdownReport = buildCompactMarkdownReport({
    generatedAtIso,
    generatedAtLabelKa,
    totalDurationMs,
    environment,
    checks,
    counts,
    runtimeErrors,
    deterministicVerdict,
    aiVerdict,
    aiVerdictModel,
  });

  input.onProgress?.('დასრულებულია', 100);

  return {
    generatedAtIso,
    generatedAtLabelKa,
    totalDurationMs,
    environment,
    checks,
    counts,
    runtimeErrors,
    savedRuntimeErrorCount: runtimeErrors.length,
    deterministicVerdict,
    aiVerdict,
    aiVerdictSource: aiVerdict ? 'gemini' : 'deterministic',
    aiVerdictModel,
    markdownReport,
    source: 'live',
  };
}
