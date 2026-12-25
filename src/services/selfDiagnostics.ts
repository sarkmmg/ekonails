import { Capacitor } from '@capacitor/core';
import { doc, getDoc, getDocFromServer } from 'firebase/firestore';
import {
  Appointment,
  Client,
  PublicBooking,
  TelegramConfig,
  UserSettings,
} from '../types';
import { getFirebaseInstances, isFirebaseConfigured } from './firebase';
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
import { resolveGeminiClientApiKey } from '../utils/assistantContext';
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
  deterministicVerdict: DeterministicVerdict;
  aiVerdict: string | null;
  aiVerdictSource: 'gemini' | 'deterministic';
  aiVerdictModel?: string;
  markdownReport: string;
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
const SUB_PROBE_TIMEOUT_MS = 8_000;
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

  return {
    platform: isNative ? 'android_apk' : 'web',
    platformLabelKa: isNative ? 'Android APK (Capacitor)' : 'ვებ-ბრაუზერი (Web)',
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
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    for (const key of ['ready', 'connected', 'configured', 'enabled', 'ok', 'authenticated']) {
      if (typeof obj[key] === 'boolean') return obj[key] as boolean;
    }
  }
  return null;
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
      emailNotificationsEnabled = data.emailNotificationsEnabled !== false;
      adminEmailRecipientCount = Array.isArray(data.adminNotificationEmails)
        ? data.adminNotificationEmails.filter((e) => typeof e === 'string' && e.trim().length > 0)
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

  // 2c. Appointments / clients missing required fields
  let clientsMissingRequired = 0;
  for (const client of clients) {
    const missingName = !String(client.name || '').trim();
    const missingPhone = !String(client.phone || '').trim();
    if (missingName || missingPhone) {
      clientsMissingRequired += 1;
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
      status:
        clientsMissingRequired === 0 && appointmentsMissingRequired === 0 ? 'ok' : 'warn',
      latencyMs,
      summaryKa:
        clientsMissingRequired === 0 && appointmentsMissingRequired === 0
          ? `ყველა მომხმარებელს (${clients.length}) და ჩანაწერს (${appointments.length}) შევსებული აქვს სავალდებულო ველები.`
          : `სავალდებულო ველი აკლია: ${clientsMissingRequired} მომხმარებელს და ${appointmentsMissingRequired} ჩანაწერს.`,
      metrics: {
        totalClients: clients.length,
        totalAppointments: appointments.length,
        clientsMissingRequired,
        appointmentsMissingRequired,
      },
    },
  ];
}

/**
 * 3. Read-only Render Backend checks (/health, Telegram config, Brevo email, WhatsApp Avatar API)
 */
async function runBackendChecks(params: {
  settings: UserSettings;
  telegramConfig?: TelegramConfig | null;
  emailNotificationsEnabled: boolean;
  adminEmailRecipientCount: number;
}): Promise<DiagnosticCheckResult[]> {
  const { settings, telegramConfig, emailNotificationsEnabled, adminEmailRecipientCount } = params;
  const checks: DiagnosticCheckResult[] = [];
  const baseUrl = resolveTelegramApiBase(settings.waAvatarApiUrl);
  const apiKey = resolveEmailApiKey(settings.waAvatarApiKey);
  const waCustomUrl = normalizeWaAvatarApiUrl(settings.waAvatarApiUrl);
  const waBaseUrl = waCustomUrl || baseUrl;

  // 3a. /health wakeup ping & latency
  let healthReachable = false;
  let healthHttpStatus: number | null = null;
  let healthData: HealthCheckPayload | null = null;

  const tHealth = nowMs();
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
    healthHttpStatus = res.status;
    healthReachable = res.ok;
    healthData = (await res.json().catch(() => null)) as HealthCheckPayload | null;

    if (!res.ok) {
      checks.push({
        id: 'backend_health',
        category: 'backend',
        categoryLabelKa: 'Render სერვერი',
        titleKa: 'Render Backend (/health)',
        status: 'fail',
        latencyMs,
        summaryKa: `სერვერმა დააბრუნა HTTP ${res.status} (${latencyMs} ms).`,
        metrics: { httpStatus: res.status, reachable: false },
      });
    } else {
      const slowWakeup = latencyMs > 4500;
      checks.push({
        id: 'backend_health',
        category: 'backend',
        categoryLabelKa: 'Render სერვერი',
        titleKa: 'Render Backend (/health)',
        status: slowWakeup ? 'warn' : 'ok',
        latencyMs,
        summaryKa: slowWakeup
          ? `სერვერი გაიღვიძა და უპასუხა HTTP ${res.status} (${latencyMs} ms — ცივი სტარტის დაყოვნება).`
          : `სერვერი აქტიურია (HTTP ${res.status}, ${latencyMs} ms).`,
        metrics: {
          httpStatus: res.status,
          reachable: true,
          coldStartSlow: slowWakeup,
        },
      });
    }
  } catch (err) {
    const latencyMs = Math.round(nowMs() - tHealth);
    const timedOut = isTimeoutError(err);
    const errText = sanitizeLogText(err instanceof Error ? err.message : String(err));
    checks.push({
      id: 'backend_health',
      category: 'backend',
      categoryLabelKa: 'Render სერვერი',
      titleKa: 'Render Backend (/health)',
      status: 'fail',
      latencyMs,
      summaryKa: timedOut
        ? `სერვერის პინგის დრო ამოიწურა (${Math.round(BACKEND_PING_TIMEOUT_MS / 1000)} წმ — შესაძლოა სერვერი გათიშულია ან ძალიან ნელა იღვიძებს).`
        : `სერვერთან კავშირი ვერ დამყარდა: ${errText.slice(0, 140)}`,
      metrics: { reachable: false, timedOut },
    });
  }

  // 3b. Telegram bot configuration status (read-only, NEVER exposes botToken or chatIds)
  const tTg = nowMs();
  let tgEnabled = Boolean(telegramConfig?.enabled);
  let tgHasToken = Boolean(telegramConfig?.botToken?.trim());
  let tgActiveRecipients = Array.isArray(telegramConfig?.recipients)
    ? telegramConfig.recipients.filter((r) => r.enabled && String(r.chatId || '').trim()).length
    : Array.isArray(telegramConfig?.chatIds)
      ? telegramConfig.chatIds.filter((id) => String(id || '').trim()).length
      : 0;
  let tgDocReadable = Boolean(telegramConfig);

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

  const tgHealthFlag = resolveOptionalBool(healthData?.telegramConfigured ?? healthData?.telegram);
  const lastTgStatus = loadLocalLastTelegramStatus();
  const tgLatencyMs = Math.round(nowMs() - tTg);

  let tgStatus: DiagnosticStatus = 'ok';
  let tgSummary = '';
  if (!healthReachable) {
    tgStatus = 'fail';
    tgSummary = 'Render სერვერი მიუწვდომელია — Telegram შეტყობინებები ვერ გაიგზავნება.';
  } else if (!tgEnabled) {
    tgStatus = 'warn';
    tgSummary = `Telegram შეტყობინებები გამორთულია პარამეტრებში (მიმღებები: ${tgActiveRecipients}).`;
  } else if (!tgHasToken && tgHealthFlag !== true) {
    tgStatus = 'fail';
    tgSummary = 'Telegram ჩართულია, მაგრამ Bot Token არ არის შევსებული.';
  } else if (tgActiveRecipients === 0) {
    tgStatus = 'warn';
    tgSummary = 'Telegram ბოტი კონფიგურირებულია, მაგრამ აქტიური მიმღები (Chat ID) 0-ია.';
  } else if (lastTgStatus && !lastTgStatus.ok) {
    tgStatus = 'warn';
    tgSummary = `კონფიგურაცია სრულია (${tgActiveRecipients} მიმღები), მაგრამ ბოლო გაგზავნა დასრულდა შეცდომით (${sanitizeLogText(lastTgStatus.reason).slice(0, 80)}).`;
  } else {
    tgStatus = 'ok';
    tgSummary = `Telegram ბოტი გამართულია · ჩართულია · აქტიური მიმღებები: ${tgActiveRecipients}.`;
  }

  checks.push({
    id: 'backend_telegram',
    category: 'backend',
    categoryLabelKa: 'Render სერვერი',
    titleKa: 'Telegram ბოტის კონფიგურაცია',
    status: tgStatus,
    latencyMs: tgLatencyMs,
    summaryKa: tgSummary,
    metrics: {
      enabled: tgEnabled,
      configReadable: tgDocReadable,
      botTokenConfigured: tgHasToken || tgHealthFlag === true,
      activeRecipients: tgActiveRecipients,
      lastDeliveryOk: lastTgStatus ? lastTgStatus.ok : null,
    },
  });

  // 3c. Brevo email endpoint status (strictly read-only — NEVER sends an email!)
  const emailBaseUrl = resolveEmailApiBase(settings.waAvatarApiUrl);
  const brevoHealthFlag = resolveOptionalBool(
    healthData?.brevoConfigured ?? healthData?.emailConfigured ?? healthData?.brevo ?? healthData?.email
  );
  const lastEmailStatus = loadLocalLastEmailStatus();
  const tEmail = nowMs();
  let emailEndpointStatus: number | null = null;
  let emailEndpointReachable = healthReachable;

  if (healthReachable) {
    try {
      const probeRes = await fetchWithTimeout(
        `${emailBaseUrl}/email/status`,
        {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            ...(apiKey ? { 'x-api-key': apiKey } : {}),
          },
        },
        SUB_PROBE_TIMEOUT_MS
      );
      emailEndpointStatus = probeRes.status;
      if (probeRes.ok) {
        emailEndpointReachable = true;
      } else if (probeRes.status === 404 || probeRes.status === 405) {
        // Companion server may expose POST /email/notify without GET /email/status; server itself is reachable via /health
        emailEndpointReachable = healthReachable;
      } else if (probeRes.status === 401 || probeRes.status === 403) {
        emailEndpointReachable = false;
      }
    } catch {
      // Fall back to /health reachability
      emailEndpointReachable = healthReachable;
    }
  }
  const emailLatencyMs = Math.round(nowMs() - tEmail);

  let brevoStatus: DiagnosticStatus = 'ok';
  let brevoSummary = '';
  if (!healthReachable) {
    brevoStatus = 'fail';
    brevoSummary = 'Render სერვერი მიუწვდომელია — Brevo იმეილები ვერ გაიგზავნება.';
  } else if (emailEndpointStatus === 401 || emailEndpointStatus === 403) {
    brevoStatus = 'fail';
    brevoSummary = `იმეილ ენდპოინტმა უარყო ავტორიზაცია (HTTP ${emailEndpointStatus}) — შეამოწმეთ სერვერის API გასაღები.`;
  } else if (brevoHealthFlag === false) {
    brevoStatus = 'fail';
    brevoSummary = 'სერვერზე Brevo API გასაღები არ არის კონფიგურირებული.';
  } else if (!emailNotificationsEnabled) {
    brevoStatus = 'warn';
    brevoSummary = 'იმეილ შეტყობინებები გამორთულია პარამეტრებში.';
  } else if (adminEmailRecipientCount === 0) {
    brevoStatus = 'warn';
    brevoSummary = 'იმეილ სერვისი ხელმისაწვდომია, მაგრამ ადმინის მიმღები მისამართები ცარიელია (0).';
  } else if (lastEmailStatus && lastEmailStatus.status === 'error') {
    brevoStatus = 'warn';
    brevoSummary = `ენდპოინტი ხელმისაწვდომია (${adminEmailRecipientCount} ადმინ მიმღები), მაგრამ ბოლო გაგზავნაზე დაფიქსირდა შეცდომა (${sanitizeLogText(lastEmailStatus.reason).slice(0, 80)}).`;
  } else {
    brevoStatus = 'ok';
    brevoSummary = `Brevo იმეილ ენდპოინტი მზად არის · ჩართულია · ადმინ მიმღებები: ${adminEmailRecipientCount}.`;
  }

  checks.push({
    id: 'backend_brevo',
    category: 'backend',
    categoryLabelKa: 'Render სერვერი',
    titleKa: 'Brevo იმეილ სერვისი',
    status: brevoStatus,
    latencyMs: emailLatencyMs,
    summaryKa: brevoSummary,
    metrics: {
      endpointReachable: emailEndpointReachable,
      probeHttpStatus: emailEndpointStatus ?? healthHttpStatus,
      enabled: emailNotificationsEnabled,
      adminRecipientsCount: adminEmailRecipientCount,
      brevoConfiguredFlag: brevoHealthFlag,
      lastEmailStatus: lastEmailStatus ? lastEmailStatus.status : null,
    },
  });

  // 3d. WhatsApp Avatar API reachability (read-only — never queries any real customer phone)
  const tWa = nowMs();
  let waReachable = false;
  let waReadyFlag = resolveOptionalBool(
    healthData?.whatsappReady ?? healthData?.whatsappConnected ?? healthData?.whatsapp ?? healthData?.ready
  );
  let waHttpStatus: number | null = null;

  try {
    const waProbeRes = await fetchWithTimeout(
      `${waBaseUrl}/status`,
      {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          ...(apiKey ? { 'x-api-key': apiKey } : {}),
        },
      },
      SUB_PROBE_TIMEOUT_MS
    );
    waHttpStatus = waProbeRes.status;
    if (waProbeRes.ok) {
      waReachable = true;
      const waJson = (await waProbeRes.json().catch(() => null)) as Record<string, unknown> | null;
      const parsedFlag = resolveOptionalBool(
        waJson?.ready ?? waJson?.connected ?? waJson?.authenticated ?? waJson?.whatsapp
      );
      if (parsedFlag !== null) {
        waReadyFlag = parsedFlag;
      }
    } else if (waProbeRes.status === 404) {
      // Same Render host without /status — fall back to /health result
      waReachable = waBaseUrl === baseUrl ? healthReachable : false;
    }
  } catch {
    waReachable = waBaseUrl === baseUrl ? healthReachable : false;
  }

  const waLatencyMs = Math.round(nowMs() - tWa);
  let waStatus: DiagnosticStatus = 'ok';
  let waSummary = '';

  if (!waReachable) {
    waStatus = 'fail';
    waSummary = `WhatsApp Avatar API მიუწვდომელია (${waHttpStatus ? `HTTP ${waHttpStatus}` : 'კავშირის შეცდომა'}).`;
  } else if (waReadyFlag === false) {
    waStatus = 'warn';
    waSummary = `WhatsApp Avatar API სერვერი ჩართულია (${waLatencyMs} ms), მაგრამ WhatsApp სესია არ არის დაკავშირებული (საჭიროა QR სკანირება).`;
  } else if (waReadyFlag === true) {
    waStatus = 'ok';
    waSummary = `WhatsApp Avatar API აქტიურია და სესია დაკავშირებულია (${waLatencyMs} ms).`;
  } else {
    waStatus = 'ok';
    waSummary = `WhatsApp Avatar API სერვერი ხელმისაწვდომია (${waLatencyMs} ms).`;
  }

  checks.push({
    id: 'backend_whatsapp',
    category: 'backend',
    categoryLabelKa: 'Render სერვერი',
    titleKa: 'WhatsApp Avatar API ხელმისაწვდომობა',
    status: waStatus,
    latencyMs: waLatencyMs,
    summaryKa: waSummary,
    metrics: {
      reachable: waReachable,
      sessionReady: waReadyFlag,
      httpStatus: waHttpStatus ?? healthHttpStatus,
      customUrlConfigured: Boolean(waCustomUrl),
    },
  });

  return checks;
}

/**
 * 4. Gemini AI Live Ping (x-goog-api-key HTTP header ONLY — NEVER ?key= query param, NEVER logs key!)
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
  const apiKey = resolveGeminiClientApiKey(
    params.customGeminiApiKey,
    import.meta.env.VITE_GEMINI_API_KEY as string | undefined
  );
  const modelChain = resolveGeminiModelChain(params.preferredGeminiModel);

  if (!apiKey) {
    return {
      check: {
        id: 'gemini_live_ping',
        category: 'gemini',
        categoryLabelKa: 'Gemini AI',
        titleKa: 'Gemini AI ცოცხალი პინგი',
        status: 'warn',
        latencyMs: null,
        summaryKa: 'Gemini API გასაღები კლიენტში არ არის მითითებული — ცოცხალი პინგი გამოტოვებულია.',
        metrics: {
          apiKeyConfigured: false,
          preferredModel: modelChain[0] || 'auto',
          httpStatus: null,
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

      // Auth / billing failures won't be fixed by trying another model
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
    summaryKa = `მოწყობილობა ოფლაინ რეჟიმშია · ${env.platformLabelKa} · v${env.appVersion} · ეკრანი ${env.viewport}.`;
  } else if (runtimeErrors.length > 0) {
    status = 'warn';
    summaryKa = `${env.platformLabelKa} · v${env.appVersion} · ეკრანი ${env.viewport} · safe-area-bottom: ${env.safeAreaBottomPx}px · დაფიქსირებულია ${runtimeErrors.length} სისტემური შეცდომა ბუფერში.`;
  } else {
    status = 'ok';
    summaryKa = `${env.platformLabelKa} · v${env.appVersion} · ეკრანი ${env.viewport} · safe-area-bottom: ${env.safeAreaBottomPx}px · ინტერნეტი აქტიურია · შეცდომები: 0.`;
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

    // Final safety redaction on model output before displaying/exporting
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
    `- **პლატფორმა:** ${environment.platformLabelKa} · **ვერსია:** v${environment.appVersion}`,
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
  lines.push(`- 🔴 **კრიტიკული:** ${deterministicVerdict.critical.map(sanitizeLogText).join(' | ')}`);
  lines.push(
    `- 🟡 **გასაუმჯობესებელი:** ${deterministicVerdict.improvements.map(sanitizeLogText).join(' | ')}`
  );
  lines.push(`- 🟢 **გამართული:** ${deterministicVerdict.healthy.map(sanitizeLogText).join(', ')}`);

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
    deterministicVerdict,
    aiVerdict,
    aiVerdictSource: aiVerdict ? 'gemini' : 'deterministic',
    aiVerdictModel,
    markdownReport,
  };
}
