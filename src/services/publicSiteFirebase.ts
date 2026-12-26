import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  AdminPermissions,
  CustomerProfile,
  HomeBaseConfig,
  PublicAiConfig,
  PublicBooking,
  PublicBookingSource,
  PublicBookingStatus,
  PublicPortfolioCategory,
  PublicPortfolioItem,
  PublicPost,
  PublicSitePermissions,
  PublicSiteSettings,
  ServiceItem,
  TelegramConfig,
  TelegramDeliveryStatus,
} from '../types';
import { sanitizeHomeBaseConfig } from '../utils/settingsSync';
import {
  DEFAULT_PUBLIC_AI_CONFIG,
  DEFAULT_PUBLIC_SITE_SETTINGS,
  DEFAULT_TELEGRAM_CONFIG,
  SUPER_ADMIN_EMAIL,
  convertExternalImageUrl,
  isAuthorizedAdminEmail,
  loadCachedPublicAiConfig,
  loadCachedPublicSiteSettings,
  normalizeGeorgianPhone,
  sanitizeAdminEmailsList,
  sanitizeAdminPermissions,
  sanitizePublicAiConfig,
  sanitizePublicSitePermissions,
  sanitizePublicSiteSettings,
  sanitizeTelegramConfig,
  saveCachedPublicAiConfig,
  saveCachedPublicSiteSettings,
} from '../utils/cmsUtils';
import {
  getFirebaseInstances,
  handleFirestoreError,
  isFirestoreOfflineError,
  OperationType,
} from './firebase';
import {
  GEMINI_MODEL_AUTO,
  loadStoredGeminiModel,
  sanitizeGeminiModelSelection,
  saveStoredGeminiModel,
} from '../utils/geminiFallback';
import {
  DEFAULT_PUBLIC_AVAILABILITY,
  PublicAvailabilityState,
  loadCachedPublicAvailability,
  sanitizePublicAvailability,
  saveCachedPublicAvailability,
} from '../utils/publicAvailability';

function clampStr(val: string | undefined, max: number): string {
  return String(val ?? '').slice(0, max);
}

function timestampToIso(val: unknown): string {
  if (typeof val === 'string' && val.trim()) return val;
  if (typeof val === 'number' && Number.isFinite(val)) return new Date(val).toISOString();
  if (val && typeof val === 'object' && 'toMillis' in val && typeof (val as Timestamp).toMillis === 'function') {
    return new Date((val as Timestamp).toMillis()).toISOString();
  }
  if (val && typeof val === 'object' && 'seconds' in val && typeof (val as { seconds: number }).seconds === 'number') {
    return new Date((val as { seconds: number }).seconds * 1000).toISOString();
  }
  return new Date().toISOString();
}

export interface AdminAccessCheckResult {
  isAdmin: boolean;
  isSuperAdmin: boolean;
  emails: string[];
}

/**
 * Checks whether the signed-in user is Super Admin or listed in `config/admins`.
 * Enforces `emailVerified === true` to match `firestore.rules` strictly.
 * Regular customers or transient Firestore errors are safely caught so login is NEVER blocked.
 */
export async function checkAndLoadAdminAccess(
  userEmail: string | null | undefined,
  emailVerified = false
): Promise<AdminAccessCheckResult> {
  const cleanEmail = (userEmail || '').trim().toLowerCase();
  if (!cleanEmail || !emailVerified) {
    return { isAdmin: false, isSuperAdmin: false, emails: [] };
  }

  const isSuper = cleanEmail === SUPER_ADMIN_EMAIL;

  const { db } = getFirebaseInstances();
  if (!db) {
    return { isAdmin: isSuper, isSuperAdmin: isSuper, emails: [] };
  }

  try {
    const snap = await getDoc(doc(db, 'config', 'admins'));
    const rawEmails = snap.exists() ? (snap.data()?.emails as unknown) : [];
    const emails = sanitizeAdminEmailsList(Array.isArray(rawEmails) ? (rawEmails as string[]) : []);
    return {
      isAdmin: isSuper || isAuthorizedAdminEmail(cleanEmail, emails),
      isSuperAdmin: isSuper,
      emails,
    };
  } catch (err) {
    // Non-admins or offline states must NEVER break login; Super Admin always stays authorized.
    console.warn('[AdminAccess] config/admins read failed safely:', err);
    return {
      isAdmin: isSuper,
      isSuperAdmin: isSuper,
      emails: [],
    };
  }
}

export async function saveAdminEmailsCloud(emails: string[]): Promise<string[]> {
  const { db } = getFirebaseInstances();
  const sanitized = sanitizeAdminEmailsList(emails);
  if (!db) return sanitized;
  const path = 'config/admins';
  try {
    await setDoc(
      doc(db, 'config', 'admins'),
      {
        emails: sanitized,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    return sanitized;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadTelegramConfigCloud(): Promise<TelegramConfig> {
  const { db } = getFirebaseInstances();
  if (!db) return { ...DEFAULT_TELEGRAM_CONFIG };
  const path = 'config/telegram';
  try {
    const snap = await getDoc(doc(db, 'config', 'telegram'));
    if (!snap.exists()) return { ...DEFAULT_TELEGRAM_CONFIG };
    return sanitizeTelegramConfig(snap.data() as Partial<TelegramConfig>);
  } catch (error) {
    if (isFirestoreOfflineError(error)) {
      return { ...DEFAULT_TELEGRAM_CONFIG };
    }
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export function subscribeTelegramConfigCloud(
  onConfig: (config: TelegramConfig) => void,
  onError?: (err: Error) => void
): () => void {
  const { db } = getFirebaseInstances();
  if (!db) {
    onConfig({ ...DEFAULT_TELEGRAM_CONFIG });
    return () => {};
  }
  return onSnapshot(
    doc(db, 'config', 'telegram'),
    (snap) => {
      if (!snap.exists()) {
        onConfig({ ...DEFAULT_TELEGRAM_CONFIG });
        return;
      }
      onConfig(sanitizeTelegramConfig(snap.data() as Partial<TelegramConfig>));
    },
    (err) => {
      if (isFirestoreOfflineError(err)) return;
      if (onError) onError(err as Error);
    }
  );
}

export async function saveTelegramConfigCloud(config: TelegramConfig): Promise<TelegramConfig> {
  const { db } = getFirebaseInstances();
  const sanitized = sanitizeTelegramConfig(config);
  if (!db) return sanitized;
  const path = 'config/telegram';
  try {
    await setDoc(
      doc(db, 'config', 'telegram'),
      {
        enabled: sanitized.enabled,
        botToken: sanitized.botToken,
        recipients: sanitized.recipients,
        chatIds: sanitized.chatIds,
        template: sanitized.template,
        events: sanitized.events,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    return sanitized;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeTelegramDeliveryStatusCloud(
  onStatus: (status: TelegramDeliveryStatus | null) => void
): () => void {
  const { db } = getFirebaseInstances();
  if (!db) {
    onStatus(null);
    return () => {};
  }
  return onSnapshot(
    doc(db, 'config', 'telegram_status'),
    (snap) => {
      if (!snap.exists()) {
        onStatus(null);
        return;
      }
      const data = snap.data();
      const validEvents = ['new_booking', 'new_registration', 'booking_cancelled', 'test'];
      const event = validEvents.includes(String(data.event))
        ? (data.event as TelegramDeliveryStatus['event'])
        : 'new_booking';
      onStatus({
        ok: Boolean(data.ok),
        skipped: Boolean(data.skipped),
        event,
        ...(typeof data.httpStatus === 'number' ? { httpStatus: data.httpStatus } : {}),
        reason: clampStr(typeof data.reason === 'string' ? data.reason : '', 240),
        timestamp: clampStr(
          typeof data.timestamp === 'string' ? data.timestamp : timestampToIso(data.updatedAt),
          40
        ),
      });
    },
    (err) => {
      if (isFirestoreOfflineError(err)) return;
      console.warn('[TelegramStatus] subscribe failed safely:', err);
    }
  );
}

export async function saveTelegramDeliveryStatusCloud(
  status: TelegramDeliveryStatus
): Promise<void> {
  const { db, auth } = getFirebaseInstances();
  if (!db || !auth?.currentUser) return;
  try {
    await setDoc(
      doc(db, 'config', 'telegram_status'),
      {
        ok: Boolean(status.ok),
        skipped: Boolean(status.skipped),
        event: status.event,
        ...(typeof status.httpStatus === 'number' &&
        status.httpStatus >= 0 &&
        status.httpStatus <= 999
          ? { httpStatus: Math.round(status.httpStatus) }
          : {}),
        reason: clampStr(status.reason, 240),
        timestamp: clampStr(status.timestamp || new Date().toISOString(), 40),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    // Non-blocking diagnostic write
    console.warn('[TelegramStatus] cloud log write skipped:', err);
  }
}

export interface AdminNotificationSettings {
  emailNotificationsEnabled: boolean;
  adminNotificationEmails: string[];
  updatedAt?: string;
}

export function subscribeAdminNotificationSettingsCloud(
  onSettings: (settings: AdminNotificationSettings) => void,
  onError?: (err: Error) => void
): () => void {
  const { db } = getFirebaseInstances();
  if (!db) {
    onSettings({ emailNotificationsEnabled: true, adminNotificationEmails: [] });
    return () => {};
  }
  return onSnapshot(
    doc(db, 'config', 'admin_settings'),
    (snap) => {
      if (!snap.exists()) {
        onSettings({ emailNotificationsEnabled: true, adminNotificationEmails: [] });
        return;
      }
      const data = snap.data() as Record<string, unknown>;
      const emails = Array.isArray(data.adminNotificationEmails)
        ? Array.from(
            new Set(
              data.adminNotificationEmails
                .map((e) => String(e ?? '').trim().toLowerCase())
                .filter((e) => e.length >= 5 && e.length <= 160 && e.includes('@') && e.includes('.'))
            )
          ).slice(0, 10)
        : [];
      onSettings({
        emailNotificationsEnabled:
          typeof data.emailNotificationsEnabled === 'boolean'
            ? data.emailNotificationsEnabled
            : true,
        adminNotificationEmails: emails,
        updatedAt: timestampToIso(data.updatedAt),
      });
    },
    (err) => {
      if (isFirestoreOfflineError(err)) return;
      if (onError) onError(err as Error);
    }
  );
}

export function subscribePublicSiteSettings(
  onSettings: (settings: PublicSiteSettings) => void,
  onError?: (err: Error) => void
): () => void {
  const { db } = getFirebaseInstances();
  if (!db) {
    onSettings(loadCachedPublicSiteSettings());
    return () => {};
  }
  return onSnapshot(
    doc(db, 'config', 'site_settings'),
    (snap) => {
      if (!snap.exists()) {
        const defaults = { ...DEFAULT_PUBLIC_SITE_SETTINGS };
        saveCachedPublicSiteSettings(defaults);
        onSettings(defaults);
        return;
      }
      const data = snap.data();
      const next = sanitizePublicSiteSettings({
        showPricesOnPublicSite: Boolean(data.showPricesOnPublicSite),
        allowGuestBooking: Boolean(data.allowGuestBooking),
        workStart: typeof data.workStart === 'string' ? data.workStart : undefined,
        workEnd: typeof data.workEnd === 'string' ? data.workEnd : undefined,
        emailNotificationsEnabled:
          typeof data.emailNotificationsEnabled === 'boolean'
            ? data.emailNotificationsEnabled
            : true,
        // Never expose adminNotificationEmails via public site_settings
        adminNotificationEmails: [],
        adminPermissions:
          data.adminPermissions && typeof data.adminPermissions === 'object'
            ? sanitizeAdminPermissions(data.adminPermissions as Partial<AdminPermissions>)
            : undefined,
        publicPermissions:
          data.publicPermissions && typeof data.publicPermissions === 'object'
            ? sanitizePublicSitePermissions(data.publicPermissions as Partial<PublicSitePermissions>)
            : undefined,
        adminChatOnline: data.adminChatOnline === true,
        updatedAt: timestampToIso(data.updatedAt),
      });
      saveCachedPublicSiteSettings(next);
      onSettings(next);
    },
    (err) => {
      onSettings(loadCachedPublicSiteSettings());
      if (onError) onError(err as Error);
    }
  );
}

export async function savePublicSiteSettingsCloud(
  settings: PublicSiteSettings
): Promise<PublicSiteSettings> {
  const { db } = getFirebaseInstances();
  const sanitized = sanitizePublicSiteSettings(settings);
  const publicSafe = { ...sanitized, adminNotificationEmails: [] };
  saveCachedPublicSiteSettings(publicSafe);
  if (!db) return publicSafe;
  const path = 'config/site_settings';
  try {
    await setDoc(
      doc(db, 'config', 'site_settings'),
      {
        showPricesOnPublicSite: sanitized.showPricesOnPublicSite,
        allowGuestBooking: sanitized.allowGuestBooking,
        emailNotificationsEnabled: sanitized.emailNotificationsEnabled !== false,
        ...(sanitized.workStart ? { workStart: sanitized.workStart } : {}),
        ...(sanitized.workEnd ? { workEnd: sanitized.workEnd } : {}),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    return {
      ...sanitized,
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function savePublicEmailNotificationSettingsCloud(
  emailNotificationsEnabled: boolean,
  adminNotificationEmails: string[],
  fallbackSiteSettings?: PublicSiteSettings
): Promise<PublicSiteSettings> {
  const cached = loadCachedPublicSiteSettings();
  const base = fallbackSiteSettings ?? cached;
  const next = sanitizePublicSiteSettings({
    ...base,
    emailNotificationsEnabled,
    adminNotificationEmails,
  });
  saveCachedPublicSiteSettings({ ...next, adminNotificationEmails: [] });

  const { db } = getFirebaseInstances();
  if (!db) return next;

  const adminSettingsRef = doc(db, 'config', 'admin_settings');
  const siteSettingsRef = doc(db, 'config', 'site_settings');
  try {
    await setDoc(
      adminSettingsRef,
      {
        emailNotificationsEnabled: next.emailNotificationsEnabled !== false,
        adminNotificationEmails: next.adminNotificationEmails || [],
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'config/admin_settings');
  }

  const path = 'config/site_settings';
  try {
    await updateDoc(siteSettingsRef, {
      emailNotificationsEnabled: next.emailNotificationsEnabled !== false,
      adminNotificationEmails: deleteField(),
      updatedAt: serverTimestamp(),
    });
    return {
      ...next,
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    const code = (error as { code?: string })?.code || '';
    if (code === 'not-found') {
      try {
        await setDoc(
          siteSettingsRef,
          {
            showPricesOnPublicSite: Boolean(next.showPricesOnPublicSite),
            allowGuestBooking: Boolean(next.allowGuestBooking),
            emailNotificationsEnabled: next.emailNotificationsEnabled !== false,
            ...(next.workStart ? { workStart: next.workStart } : {}),
            ...(next.workEnd ? { workEnd: next.workEnd } : {}),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        return {
          ...next,
          updatedAt: new Date().toISOString(),
        };
      } catch (createErr) {
        handleFirestoreError(createErr, OperationType.WRITE, path);
      }
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveAdminPermissionsCloud(
  adminPermissions: AdminPermissions,
  fallbackSiteSettings?: PublicSiteSettings
): Promise<AdminPermissions> {
  const clean = sanitizeAdminPermissions(adminPermissions);
  const cached = loadCachedPublicSiteSettings();
  const base = fallbackSiteSettings ?? cached;
  const next = sanitizePublicSiteSettings({
    ...base,
    adminPermissions: clean,
    adminNotificationEmails: [],
  });
  saveCachedPublicSiteSettings(next);

  const { db } = getFirebaseInstances();
  if (!db) return clean;

  const path = 'config/site_settings';
  const ref = doc(db, 'config', 'site_settings');
  try {
    await updateDoc(ref, {
      adminPermissions: clean,
      updatedAt: serverTimestamp(),
    });
    return clean;
  } catch (error) {
    const code = (error as { code?: string })?.code || '';
    if (code === 'not-found') {
      try {
        await setDoc(
          ref,
          {
            showPricesOnPublicSite: Boolean(next.showPricesOnPublicSite),
            allowGuestBooking: Boolean(next.allowGuestBooking),
            emailNotificationsEnabled: next.emailNotificationsEnabled !== false,
            adminPermissions: clean,
            ...(next.workStart ? { workStart: next.workStart } : {}),
            ...(next.workEnd ? { workEnd: next.workEnd } : {}),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        return clean;
      } catch (createErr) {
        handleFirestoreError(createErr, OperationType.WRITE, path);
      }
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function savePublicSiteControlsCloud(
  patch: {
    showPricesOnPublicSite?: boolean;
    allowGuestBooking?: boolean;
    publicPermissions?: PublicSitePermissions;
  },
  fallbackSiteSettings?: PublicSiteSettings
): Promise<PublicSiteSettings> {
  const cached = loadCachedPublicSiteSettings();
  const base = fallbackSiteSettings ?? cached;
  const cleanPublicPerms = sanitizePublicSitePermissions(
    patch.publicPermissions ?? base.publicPermissions
  );
  const next = sanitizePublicSiteSettings({
    ...base,
    showPricesOnPublicSite:
      typeof patch.showPricesOnPublicSite === 'boolean'
        ? patch.showPricesOnPublicSite
        : base.showPricesOnPublicSite,
    allowGuestBooking:
      typeof patch.allowGuestBooking === 'boolean'
        ? patch.allowGuestBooking
        : base.allowGuestBooking,
    publicPermissions: cleanPublicPerms,
    adminNotificationEmails: [],
  });
  saveCachedPublicSiteSettings(next);

  const { db } = getFirebaseInstances();
  if (!db) return next;

  const path = 'config/site_settings';
  const ref = doc(db, 'config', 'site_settings');
  try {
    await updateDoc(ref, {
      showPricesOnPublicSite: Boolean(next.showPricesOnPublicSite),
      allowGuestBooking: Boolean(next.allowGuestBooking),
      publicPermissions: cleanPublicPerms,
      updatedAt: serverTimestamp(),
    });
    return {
      ...next,
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    const code = (error as { code?: string })?.code || '';
    if (code === 'not-found') {
      try {
        await setDoc(
          ref,
          {
            showPricesOnPublicSite: Boolean(next.showPricesOnPublicSite),
            allowGuestBooking: Boolean(next.allowGuestBooking),
            emailNotificationsEnabled: next.emailNotificationsEnabled !== false,
            publicPermissions: cleanPublicPerms,
            ...(next.workStart ? { workStart: next.workStart } : {}),
            ...(next.workEnd ? { workEnd: next.workEnd } : {}),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        return {
          ...next,
          updatedAt: new Date().toISOString(),
        };
      } catch (createErr) {
        handleFirestoreError(createErr, OperationType.WRITE, path);
      }
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveAdminChatOnlineCloud(
  adminChatOnline: boolean,
  fallbackSiteSettings?: PublicSiteSettings
): Promise<boolean> {
  const cleanOnline = adminChatOnline === true;
  const cached = loadCachedPublicSiteSettings();
  const base = fallbackSiteSettings ?? cached;
  const next = sanitizePublicSiteSettings({
    ...base,
    adminChatOnline: cleanOnline,
    adminNotificationEmails: [],
  });
  saveCachedPublicSiteSettings(next);

  const { db } = getFirebaseInstances();
  if (!db) return cleanOnline;

  const path = 'config/site_settings';
  const ref = doc(db, 'config', 'site_settings');
  try {
    await updateDoc(ref, {
      adminChatOnline: cleanOnline,
      updatedAt: serverTimestamp(),
    });
    return cleanOnline;
  } catch (error) {
    const code = (error as { code?: string })?.code || '';
    if (code === 'not-found') {
      try {
        await setDoc(
          ref,
          {
            showPricesOnPublicSite: Boolean(next.showPricesOnPublicSite),
            allowGuestBooking: Boolean(next.allowGuestBooking),
            emailNotificationsEnabled: next.emailNotificationsEnabled !== false,
            adminChatOnline: cleanOnline,
            ...(next.workStart ? { workStart: next.workStart } : {}),
            ...(next.workEnd ? { workEnd: next.workEnd } : {}),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        return cleanOnline;
      } catch (createErr) {
        handleFirestoreError(createErr, OperationType.WRITE, path);
      }
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

const SITE_WORK_TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export async function savePublicWorkingHoursCloud(
  workStart: string,
  workEnd: string,
  fallbackSiteSettings?: PublicSiteSettings
): Promise<{ workStart: string; workEnd: string } | null> {
  const cleanStart = String(workStart || '').trim();
  const cleanEnd = String(workEnd || '').trim();
  if (!SITE_WORK_TIME_RE.test(cleanStart) || !SITE_WORK_TIME_RE.test(cleanEnd)) {
    return null;
  }

  const cached = loadCachedPublicSiteSettings();
  saveCachedPublicSiteSettings({
    ...cached,
    workStart: cleanStart,
    workEnd: cleanEnd,
    adminNotificationEmails: [],
  });

  const { db } = getFirebaseInstances();
  if (!db) return { workStart: cleanStart, workEnd: cleanEnd };

  const path = 'config/site_settings';
  const ref = doc(db, 'config', 'site_settings');
  try {
    await updateDoc(ref, {
      workStart: cleanStart,
      workEnd: cleanEnd,
      updatedAt: serverTimestamp(),
    });
    return { workStart: cleanStart, workEnd: cleanEnd };
  } catch (error) {
    const code = (error as { code?: string })?.code || '';
    if (code === 'not-found') {
      try {
        const base = sanitizePublicSiteSettings(fallbackSiteSettings ?? cached);
        await setDoc(
          ref,
          {
            showPricesOnPublicSite: Boolean(base.showPricesOnPublicSite),
            allowGuestBooking: Boolean(base.allowGuestBooking),
            emailNotificationsEnabled: base.emailNotificationsEnabled !== false,
            workStart: cleanStart,
            workEnd: cleanEnd,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        return { workStart: cleanStart, workEnd: cleanEnd };
      } catch (createErr) {
        if (isFirestoreOfflineError(createErr)) {
          return { workStart: cleanStart, workEnd: cleanEnd };
        }
        handleFirestoreError(createErr, OperationType.WRITE, path);
      }
    }
    if (isFirestoreOfflineError(error)) {
      return { workStart: cleanStart, workEnd: cleanEnd };
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribePublicAiConfig(
  onConfig: (config: PublicAiConfig) => void,
  onError?: (err: Error) => void
): () => void {
  const { db } = getFirebaseInstances();
  if (!db) {
    onConfig(loadCachedPublicAiConfig());
    return () => {};
  }
  return onSnapshot(
    doc(db, 'config', 'public_ai'),
    (snap) => {
      if (!snap.exists()) {
        const defaults = { ...DEFAULT_PUBLIC_AI_CONFIG };
        saveCachedPublicAiConfig(defaults);
        onConfig(defaults);
        return;
      }
      const data = snap.data();
      const next = sanitizePublicAiConfig({
        enabled: data.enabled !== false,
        allowChatBooking: data.allowChatBooking !== false,
        welcomeMessage: typeof data.welcomeMessage === 'string' ? data.welcomeMessage : undefined,
        bookingRules: typeof data.bookingRules === 'string' ? data.bookingRules : undefined,
        updatedAt: timestampToIso(data.updatedAt),
      });
      saveCachedPublicAiConfig(next);
      onConfig(next);
    },
    (err) => {
      onConfig(loadCachedPublicAiConfig());
      if (onError) onError(err as Error);
    }
  );
}

export async function savePublicAiConfigCloud(
  config: PublicAiConfig
): Promise<PublicAiConfig> {
  const { db } = getFirebaseInstances();
  const sanitized = sanitizePublicAiConfig(config);
  saveCachedPublicAiConfig(sanitized);
  if (!db) return sanitized;
  const path = 'config/public_ai';
  try {
    await setDoc(
      doc(db, 'config', 'public_ai'),
      {
        enabled: sanitized.enabled,
        allowChatBooking: sanitized.allowChatBooking,
        welcomeMessage: sanitized.welcomeMessage,
        bookingRules: sanitized.bookingRules,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    return {
      ...sanitized,
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

interface SharedDocSubscriber {
  onSnap: (exists: boolean, data: Record<string, unknown> | undefined) => void;
  onError?: (err: Error) => void;
}

interface SharedDocHub {
  unsub: () => void;
  hasInitial: boolean;
  exists: boolean;
  data: Record<string, unknown> | undefined;
  subscribers: Set<SharedDocSubscriber>;
}

const sharedDocHubs = new Map<string, SharedDocHub>();

function subscribeSharedDocCached(
  collectionName: string,
  docId: string,
  onSnap: (exists: boolean, data: Record<string, unknown> | undefined) => void,
  onError?: (err: Error) => void
): () => void {
  const { db } = getFirebaseInstances();
  if (!db) {
    onSnap(false, undefined);
    return () => {};
  }

  const key = `${collectionName}/${docId}`;
  const subscriber: SharedDocSubscriber = { onSnap, onError };
  let hub = sharedDocHubs.get(key);

  if (!hub) {
    const subscribers = new Set<SharedDocSubscriber>([subscriber]);
    const newHub: SharedDocHub = {
      unsub: () => {},
      hasInitial: false,
      exists: false,
      data: undefined,
      subscribers,
    };
    sharedDocHubs.set(key, newHub);
    newHub.unsub = onSnapshot(
      doc(db, collectionName, docId),
      (snap) => {
        newHub.hasInitial = true;
        newHub.exists = snap.exists();
        newHub.data = snap.exists() ? (snap.data() as Record<string, unknown>) : undefined;
        for (const sub of Array.from(newHub.subscribers)) {
          sub.onSnap(newHub.exists, newHub.data);
        }
      },
      (err) => {
        for (const sub of Array.from(newHub.subscribers)) {
          sub.onSnap(false, undefined);
          if (!isFirestoreOfflineError(err) && sub.onError) {
            sub.onError(err as Error);
          }
        }
      }
    );
    hub = newHub;
  } else {
    hub.subscribers.add(subscriber);
    if (hub.hasInitial) {
      onSnap(hub.exists, hub.data);
    }
  }

  return () => {
    const activeHub = sharedDocHubs.get(key);
    if (!activeHub) return;
    activeHub.subscribers.delete(subscriber);
    if (activeHub.subscribers.size === 0) {
      sharedDocHubs.delete(key);
      try {
        activeHub.unsub();
      } catch {
        // Ignore teardown errors
      }
    }
  };
}

export function subscribeSharedGeminiModel(
  onModel: (model: string) => void,
  onError?: (err: Error) => void
): () => void {
  const { db } = getFirebaseInstances();
  if (!db) {
    onModel(loadStoredGeminiModel());
    return () => {};
  }
  return subscribeSharedDocCached(
    'ekonails_shared',
    'state',
    (exists, data) => {
      if (!exists) {
        const cached = loadStoredGeminiModel();
        onModel(cached || GEMINI_MODEL_AUTO);
        return;
      }
      const next = saveStoredGeminiModel(data?.geminiModel);
      onModel(next);
    },
    onError
  );
}

export async function saveSharedGeminiModelCloud(model: string): Promise<string> {
  const { db } = getFirebaseInstances();
  const sanitized = saveStoredGeminiModel(model);
  if (!db) return sanitized;
  const path = 'ekonails_shared/state';
  try {
    await setDoc(
      doc(db, 'ekonails_shared', 'state'),
      {
        geminiModel: sanitized,
        updatedAt: serverTimestamp(),
      }
    );
    return sanitized;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

const HOME_BASE_STORAGE_KEY = 'ekonails_home_base_v1';
const DELETED_CLIENT_IDS_STORAGE_KEY = 'ekonails_deleted_client_ids_v1';

export function clearAdminPrivateLocalCache(): void {
  try {
    localStorage.removeItem(HOME_BASE_STORAGE_KEY);
    localStorage.removeItem(DELETED_CLIENT_IDS_STORAGE_KEY);
    localStorage.removeItem('ekonails_last_telegram_status_v1');
    localStorage.removeItem('ekonails_last_email_status_v1');
  } catch {
    // Ignore storage removal errors
  }
}

/**
 * Zero-data-loss one-time admin migration that moves any legacy private fields:
 * 1) `ekonails_shared/state` (homeAddress/GPS, deletedClientIds, migratedLegacyUids) -> `ekonails_shared/admin_state`
 *    and scrubs `ekonails_shared/state` down to ONLY `{ geminiModel, updatedAt }`.
 * 2) `config/site_settings.adminNotificationEmails` -> `config/admin_settings`
 *    and deletes `adminNotificationEmails` from public `config/site_settings`.
 */
let privacyDocsMigrationAttempted = false;

export async function migrateAndScrubLegacyPublicPrivacyDocsCloud(): Promise<void> {
  if (privacyDocsMigrationAttempted) return;
  const { db } = getFirebaseInstances();
  if (!db) return;
  privacyDocsMigrationAttempted = true;

  try {
    const publicStateRef = doc(db, 'ekonails_shared', 'state');
    const adminStateRef = doc(db, 'ekonails_shared', 'admin_state');
    const [publicStateSnap, adminStateSnap] = await Promise.all([
      getDoc(publicStateRef).catch(() => null),
      getDoc(adminStateRef).catch(() => null),
    ]);

    if (publicStateSnap?.exists()) {
      const pubData = publicStateSnap.data() as Record<string, unknown>;
      const legacyKeys = [
        'homeAddress',
        'homeCity',
        'homeDistrict',
        'homeLat',
        'homeLng',
        'includeReturnTripHome',
        'deletedClientIds',
        'migratedLegacyUids',
      ];
      const hasLegacyPrivateFields = legacyKeys.some((k) => pubData[k] !== undefined);
      if (hasLegacyPrivateFields) {
        const existingAdmin = (adminStateSnap?.exists() ? adminStateSnap.data() : {}) as Record<
          string,
          unknown
        >;
        const adminPayload: Record<string, unknown> = {
          updatedAt: serverTimestamp(),
        };
        if (existingAdmin.homeAddress === undefined && typeof pubData.homeAddress === 'string') {
          adminPayload.homeAddress = pubData.homeAddress.slice(0, 240);
        }
        if (existingAdmin.homeCity === undefined && typeof pubData.homeCity === 'string') {
          adminPayload.homeCity = pubData.homeCity.slice(0, 80);
        }
        if (existingAdmin.homeDistrict === undefined && typeof pubData.homeDistrict === 'string') {
          adminPayload.homeDistrict = pubData.homeDistrict.slice(0, 80);
        }
        if (
          existingAdmin.homeLat === undefined &&
          (pubData.homeLat === null || typeof pubData.homeLat === 'number')
        ) {
          adminPayload.homeLat = pubData.homeLat;
        }
        if (
          existingAdmin.homeLng === undefined &&
          (pubData.homeLng === null || typeof pubData.homeLng === 'number')
        ) {
          adminPayload.homeLng = pubData.homeLng;
        }
        if (
          existingAdmin.includeReturnTripHome === undefined &&
          typeof pubData.includeReturnTripHome === 'boolean'
        ) {
          adminPayload.includeReturnTripHome = pubData.includeReturnTripHome;
        }
        if (Array.isArray(pubData.deletedClientIds)) {
          const mergedDeleted = sanitizeDeletedClientIds([
            ...(Array.isArray(existingAdmin.deletedClientIds)
              ? (existingAdmin.deletedClientIds as string[])
              : []),
            ...(pubData.deletedClientIds as string[]),
          ]);
          adminPayload.deletedClientIds = mergedDeleted;
        }
        if (Array.isArray(pubData.migratedLegacyUids)) {
          const mergedUids = Array.from(
            new Set([
              ...(Array.isArray(existingAdmin.migratedLegacyUids)
                ? (existingAdmin.migratedLegacyUids as string[])
                : []),
              ...(pubData.migratedLegacyUids as string[]),
            ])
          )
            .filter((u) => typeof u === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(u))
            .slice(0, 30);
          adminPayload.migratedLegacyUids = mergedUids;
        }

        await setDoc(adminStateRef, adminPayload, { merge: true });

        const cleanModel = sanitizeGeminiModelSelection(pubData.geminiModel);
        await setDoc(publicStateRef, {
          ...(cleanModel ? { geminiModel: cleanModel } : {}),
          updatedAt: serverTimestamp(),
        });
      }
    }

    const siteSettingsRef = doc(db, 'config', 'site_settings');
    const adminSettingsRef = doc(db, 'config', 'admin_settings');
    const [siteSnap, adminSettingsSnap] = await Promise.all([
      getDoc(siteSettingsRef).catch(() => null),
      getDoc(adminSettingsRef).catch(() => null),
    ]);

    if (siteSnap?.exists()) {
      const siteData = siteSnap.data() as Record<string, unknown>;
      if ('adminNotificationEmails' in siteData) {
        const legacyEmails = Array.isArray(siteData.adminNotificationEmails)
          ? Array.from(
              new Set(
                siteData.adminNotificationEmails
                  .map((e) => String(e ?? '').trim().toLowerCase())
                  .filter((e) => e.length >= 5 && e.length <= 160 && e.includes('@') && e.includes('.'))
              )
            ).slice(0, 10)
          : [];
        const existingAdminSettings = (
          adminSettingsSnap?.exists() ? adminSettingsSnap.data() : {}
        ) as Record<string, unknown>;
        const existingEmails = Array.isArray(existingAdminSettings.adminNotificationEmails)
          ? (existingAdminSettings.adminNotificationEmails as string[])
          : [];
        const mergedEmails = Array.from(new Set([...existingEmails, ...legacyEmails])).slice(0, 10);

        await setDoc(
          adminSettingsRef,
          {
            emailNotificationsEnabled:
              typeof existingAdminSettings.emailNotificationsEnabled === 'boolean'
                ? existingAdminSettings.emailNotificationsEnabled
                : siteData.emailNotificationsEnabled !== false,
            adminNotificationEmails: mergedEmails,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );

        await updateDoc(siteSettingsRef, {
          adminNotificationEmails: deleteField(),
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (err) {
    privacyDocsMigrationAttempted = false;
    if (!isFirestoreOfflineError(err)) {
      console.warn('[PrivacyMigration] Legacy doc scrub skipped safely:', err);
    }
  }
}

export function loadStoredHomeBase(): HomeBaseConfig {
  try {
    const raw = localStorage.getItem(HOME_BASE_STORAGE_KEY);
    if (!raw) return sanitizeHomeBaseConfig(null);
    return sanitizeHomeBaseConfig(JSON.parse(raw) as Partial<HomeBaseConfig>);
  } catch {
    return sanitizeHomeBaseConfig(null);
  }
}

export function saveStoredHomeBase(home: Partial<HomeBaseConfig>): HomeBaseConfig {
  const clean = sanitizeHomeBaseConfig(home);
  try {
    localStorage.setItem(HOME_BASE_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // Ignore storage quota errors
  }
  return clean;
}

export function subscribeSharedHomeBase(
  onHome: (home: HomeBaseConfig) => void,
  onError?: (err: Error) => void
): () => void {
  const { db } = getFirebaseInstances();
  if (!db) {
    onHome(loadStoredHomeBase());
    return () => {};
  }
  return subscribeSharedDocCached(
    'ekonails_shared',
    'admin_state',
    (exists, data) => {
      if (
        !exists ||
        !data ||
        (data.homeAddress === undefined &&
          data.homeCity === undefined &&
          data.homeDistrict === undefined &&
          data.homeLat === undefined &&
          data.homeLng === undefined &&
          data.includeReturnTripHome === undefined)
      ) {
        onHome(loadStoredHomeBase());
        return;
      }
      const clean = saveStoredHomeBase({
        address: typeof data.homeAddress === 'string' ? data.homeAddress : '',
        city: typeof data.homeCity === 'string' ? data.homeCity : '',
        district: typeof data.homeDistrict === 'string' ? data.homeDistrict : '',
        lat: typeof data.homeLat === 'number' ? data.homeLat : null,
        lng: typeof data.homeLng === 'number' ? data.homeLng : null,
        includeReturnTrip:
          typeof data.includeReturnTripHome === 'boolean' ? data.includeReturnTripHome : true,
      });
      onHome(clean);
    },
    onError
  );
}

export async function saveSharedHomeBaseCloud(
  home: Partial<HomeBaseConfig>
): Promise<HomeBaseConfig> {
  const { db } = getFirebaseInstances();
  const clean = saveStoredHomeBase(home);
  if (!db) return clean;
  const path = 'ekonails_shared/admin_state';
  try {
    await setDoc(
      doc(db, 'ekonails_shared', 'admin_state'),
      {
        homeAddress: clean.address,
        homeCity: clean.city,
        homeDistrict: clean.district,
        homeLat: clean.lat,
        homeLng: clean.lng,
        includeReturnTripHome: clean.includeReturnTrip,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    return clean;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function sanitizeDeletedClientIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const clean = item.trim().slice(0, 128);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= 500) break;
  }
  return out;
}

export function loadStoredDeletedClientIds(): string[] {
  try {
    const raw = localStorage.getItem(DELETED_CLIENT_IDS_STORAGE_KEY);
    if (!raw) return [];
    return sanitizeDeletedClientIds(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function saveStoredDeletedClientIds(ids: string[]): string[] {
  const clean = sanitizeDeletedClientIds(ids);
  try {
    localStorage.setItem(DELETED_CLIENT_IDS_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // Ignore storage quota errors
  }
  return clean;
}

export function subscribeSharedDeletedClientIds(
  onIds: (ids: string[]) => void,
  onError?: (err: Error) => void
): () => void {
  const { db } = getFirebaseInstances();
  if (!db) {
    onIds(loadStoredDeletedClientIds());
    return () => {};
  }
  return subscribeSharedDocCached(
    'ekonails_shared',
    'admin_state',
    (exists, data) => {
      if (!exists || !data || !Array.isArray(data.deletedClientIds)) {
        onIds(loadStoredDeletedClientIds());
        return;
      }
      const clean = saveStoredDeletedClientIds(data.deletedClientIds as string[]);
      onIds(clean);
    },
    onError
  );
}

export async function saveSharedDeletedClientIdsCloud(ids: string[]): Promise<string[]> {
  const clean = saveStoredDeletedClientIds(ids);
  const { db } = getFirebaseInstances();
  if (!db) return clean;
  const path = 'ekonails_shared/admin_state';
  try {
    await setDoc(
      doc(db, 'ekonails_shared', 'admin_state'),
      {
        deletedClientIds: clean,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    return clean;
  } catch (error) {
    if (isFirestoreOfflineError(error)) {
      return clean;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCustomerProfileCloud(uid: string): Promise<void> {
  const cleanUid = String(uid || '').trim();
  if (!cleanUid) return;
  const { db } = getFirebaseInstances();
  if (!db) return;
  const path = `customer_profiles/${cleanUid}`;
  try {
    await deleteDoc(doc(db, 'customer_profiles', cleanUid));
  } catch (error) {
    if (isFirestoreOfflineError(error)) return;
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribePublicPortfolio(
  onItems: (items: PublicPortfolioItem[]) => void,
  onError?: (err: Error) => void
): () => void {
  const { db } = getFirebaseInstances();
  if (!db) {
    onItems([]);
    return () => {};
  }
  const path = 'public_portfolio';
  return onSnapshot(
    query(collection(db, path), orderBy('sortOrder', 'asc'), limit(60)),
    (snap) => {
      const items: PublicPortfolioItem[] = snap.docs
        .map((d) => {
          const data = d.data();
          const category = (['gel_polish', 'pedicure', 'extension', 'french_design'].includes(
            String(data.category)
          )
            ? data.category
            : 'gel_polish') as PublicPortfolioCategory;
          return {
            id: String(data.id || d.id),
            title: String(data.title || ''),
            category,
            description: String(data.description || ''),
            imageUrl: String(data.imageUrl || ''),
            isSample: Boolean(data.isSample),
            sortOrder: Number(data.sortOrder) || 0,
            createdAt: timestampToIso(data.createdAt),
            updatedAt: timestampToIso(data.updatedAt),
          };
        })
        .sort(
          (a, b) =>
            a.sortOrder - b.sortOrder || (b.createdAt || '').localeCompare(a.createdAt || '')
        );
      onItems(items);
    },
    (err) => {
      if (onError) onError(err as Error);
    }
  );
}

export async function savePublicPortfolioItemCloud(
  item: PublicPortfolioItem,
  isNew: boolean
): Promise<void> {
  const { db } = getFirebaseInstances();
  if (!db) return;
  const path = `public_portfolio/${item.id}`;
  const ref = doc(db, 'public_portfolio', item.id);
  const convertedImg = convertExternalImageUrl(item.imageUrl);
  const safeImageUrl = convertedImg.ok ? convertedImg.url : '';
  const buildPayload = (includeCreatedAt: boolean) => ({
    id: item.id,
    title: clampStr(item.title.trim() || 'ნამუშევარი', 140),
    category: item.category,
    description: clampStr(item.description.trim(), 500),
    imageUrl: clampStr(safeImageUrl, 500000),
    isSample: Boolean(item.isSample),
    sortOrder: Math.max(-1000000, Math.min(1000000, Math.round(Number(item.sortOrder) || 0))),
    updatedAt: serverTimestamp(),
    ...(includeCreatedAt ? { createdAt: serverTimestamp() } : {}),
  });
  if (isNew) {
    try {
      await setDoc(ref, buildPayload(true));
      return;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }
  try {
    await updateDoc(ref, buildPayload(false));
  } catch (error) {
    if ((error as { code?: string } | null)?.code === 'not-found') {
      try {
        await setDoc(ref, buildPayload(true));
        return;
      } catch (createError) {
        handleFirestoreError(createError, OperationType.CREATE, path);
      }
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deletePublicPortfolioItemCloud(itemId: string): Promise<void> {
  const { db } = getFirebaseInstances();
  if (!db) return;
  const path = `public_portfolio/${itemId}`;
  try {
    await deleteDoc(doc(db, 'public_portfolio', itemId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribePublicPosts(
  onlyPublished: boolean,
  onPosts: (posts: PublicPost[]) => void,
  onError?: (err: Error) => void
): () => void {
  const { db } = getFirebaseInstances();
  if (!db) {
    onPosts([]);
    return () => {};
  }
  const path = 'public_posts';
  let activeUnsub: (() => void) | null = null;
  let disposed = false;

  const handleSnap = (snap: { docs: Array<{ id: string; data: () => Record<string, unknown> }> }) => {
    const posts: PublicPost[] = snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: String(data.id || d.id),
          title: String(data.title || ''),
          body: String(data.body || ''),
          imageUrl: String(data.imageUrl || ''),
          published: Boolean(data.published),
          authorName: String(data.authorName || 'ეკოNail'),
          createdAt: timestampToIso(data.createdAt),
          updatedAt: timestampToIso(data.updatedAt),
        };
      })
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    onPosts(posts);
  };

  const q = onlyPublished
    ? query(collection(db, path), where('published', '==', true), orderBy('createdAt', 'desc'), limit(40))
    : query(collection(db, path), orderBy('createdAt', 'desc'), limit(60));

  activeUnsub = onSnapshot(
    q,
    handleSnap,
    (err) => {
      const code = (err as { code?: string } | null)?.code;
      if (onlyPublished && code === 'failed-precondition' && !disposed) {
        console.warn('[PublicSite] Composite index missing for public_posts; falling back until firestore.indexes.json is deployed.');
        activeUnsub?.();
        activeUnsub = onSnapshot(
          query(collection(db, path), where('published', '==', true), limit(40)),
          handleSnap,
          (fallbackErr) => {
            if (onError) onError(fallbackErr as Error);
          }
        );
        return;
      }
      if (onError) onError(err as Error);
    }
  );

  return () => {
    disposed = true;
    activeUnsub?.();
  };
}

export async function savePublicPostCloud(post: PublicPost, isNew: boolean): Promise<void> {
  const { db } = getFirebaseInstances();
  if (!db) return;
  const path = `public_posts/${post.id}`;
  const ref = doc(db, 'public_posts', post.id);
  const convertedPostImg = post.imageUrl ? convertExternalImageUrl(post.imageUrl) : null;
  const safeImageUrl = convertedPostImg?.ok ? convertedPostImg.url : '';
  const buildPayload = (includeCreatedAt: boolean) => ({
    id: post.id,
    title: clampStr(post.title.trim() || 'სიახლე', 180),
    body: clampStr(post.body.trim() || '...', 4000),
    imageUrl: clampStr(safeImageUrl, 500000),
    published: Boolean(post.published),
    authorName: clampStr((post.authorName || '').trim() || 'ეკოNail', 80),
    updatedAt: serverTimestamp(),
    ...(includeCreatedAt ? { createdAt: serverTimestamp() } : {}),
  });
  if (isNew) {
    try {
      await setDoc(ref, buildPayload(true));
      return;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }
  try {
    await updateDoc(ref, buildPayload(false));
  } catch (error) {
    if ((error as { code?: string } | null)?.code === 'not-found') {
      try {
        await setDoc(ref, buildPayload(true));
        return;
      } catch (createError) {
        handleFirestoreError(createError, OperationType.CREATE, path);
      }
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deletePublicPostCloud(postId: string): Promise<void> {
  const { db } = getFirebaseInstances();
  if (!db) return;
  const path = `public_posts/${postId}`;
  try {
    await deleteDoc(doc(db, 'public_posts', postId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export interface PublicServiceCatalogItem {
  id: string;
  name: string;
  durationMinutes: number;
  price: number;
  sortOrder: number;
  imageUrl?: string;
}

export function subscribePublicServices(
  onServices: (items: PublicServiceCatalogItem[]) => void,
  onError?: (err: Error) => void
): () => void {
  const { db } = getFirebaseInstances();
  if (!db) {
    onServices([]);
    return () => {};
  }
  const path = 'public_services';
  return onSnapshot(
    query(collection(db, path), orderBy('sortOrder', 'asc'), limit(60)),
    (snap) => {
      const items: PublicServiceCatalogItem[] = snap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: String(data.id || d.id),
            name: String(data.name || ''),
            durationMinutes: Number(data.durationMinutes) || 60,
            price: Number(data.price) || 0,
            sortOrder: Number(data.sortOrder) || 0,
            imageUrl: typeof data.imageUrl === 'string' ? data.imageUrl : '',
          };
        })
        .sort((a, b) => a.sortOrder - b.sortOrder);
      onServices(items);
    },
    (err) => {
      if (onError) onError(err as Error);
    }
  );
}

/**
 * Mirrors Eko's active services into the public read-only `public_services` catalog.
 */
export async function syncPublicServicesCloud(services: ServiceItem[]): Promise<void> {
  const { db } = getFirebaseInstances();
  if (!db) return;
  const existingSnap = await getDocs(query(collection(db, 'public_services'), limit(60))).catch(
    () => null
  );
  const nextIds = new Set(services.map((s) => s.id));

  await Promise.all(
    services.map((svc, idx) => {
      const rawImg = typeof svc.imageUrl === 'string' ? svc.imageUrl.trim() : '';
      const convertedImg = rawImg ? convertExternalImageUrl(rawImg) : null;
      const safeImageUrl = convertedImg?.ok ? clampStr(convertedImg.url, 200000) : '';
      return setDoc(
        doc(db, 'public_services', svc.id),
        {
          id: svc.id,
          name: clampStr(svc.name.trim() || 'მომსახურება', 120),
          durationMinutes: Math.max(5, Math.min(600, Math.round(Number(svc.durationMinutes) || 60))),
          price: Math.max(0, Math.min(5000, Number(svc.price) || 0)),
          sortOrder: Number.isFinite(svc.sortOrder) ? svc.sortOrder : idx,
          imageUrl: safeImageUrl,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ).catch(() => {
        // Ignore individual mirror error if user is not an authorized admin
      });
    })
  );

  if (existingSnap) {
    await Promise.all(
      existingSnap.docs
        .filter((d) => !nextIds.has(d.id))
        .map((d) => deleteDoc(doc(db, 'public_services', d.id)).catch(() => {}))
    );
  }
}

function sanitizeOrderIdList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const clean = item.trim().slice(0, 128);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= 200) break;
  }
  return out;
}

function mapCustomerProfileDoc(uid: string, data: Record<string, unknown>): CustomerProfile {
  return {
    uid: String(data.uid || uid),
    email: String(data.email || ''),
    name: String(data.name || ''),
    phone: String(data.phone || ''),
    city: String(data.city || 'თბილისი'),
    district: String(data.district || ''),
    address: String(data.address || ''),
    note: typeof data.note === 'string' ? data.note : '',
    customAvatar: typeof data.customAvatar === 'string' ? data.customAvatar : '',
    whatsappAvatar: typeof data.whatsappAvatar === 'string' ? data.whatsappAvatar : '',
    photoURL: typeof data.photoURL === 'string' ? data.photoURL : '',
    registeredVia:
      data.registeredVia === 'email' || data.registeredVia === 'google'
        ? data.registeredVia
        : undefined,
    hiddenOrderIdsOnMain: sanitizeOrderIdList(data.hiddenOrderIdsOnMain),
    hiddenOrderIdsByCustomer: sanitizeOrderIdList(data.hiddenOrderIdsByCustomer),
    isOnline: typeof data.isOnline === 'boolean' ? data.isOnline : undefined,
    lastSeenAt:
      typeof data.lastSeenAt === 'number' && Number.isFinite(data.lastSeenAt)
        ? data.lastSeenAt
        : null,
    createdAt: timestampToIso(data.createdAt),
    updatedAt: timestampToIso(data.updatedAt),
  };
}

export async function loadCustomerProfileCloud(uid: string): Promise<CustomerProfile | null> {
  const { db } = getFirebaseInstances();
  if (!db || !uid) return null;
  try {
    const snap = await getDoc(doc(db, 'customer_profiles', uid));
    if (!snap.exists()) return null;
    return mapCustomerProfileDoc(uid, snap.data() as Record<string, unknown>);
  } catch (error) {
    // Never break login if Firestore customer_profiles read fails transiently
    console.warn(`[CustomerProfile] read failed for customer_profiles/${uid}:`, error);
    return null;
  }
}

export function subscribeCustomerProfileCloud(
  uid: string,
  onProfile: (profile: CustomerProfile | null) => void,
  onError?: (err: Error) => void
): () => void {
  const { db } = getFirebaseInstances();
  if (!db || !uid) {
    onProfile(null);
    return () => {};
  }
  return onSnapshot(
    doc(db, 'customer_profiles', uid),
    (snap) => {
      if (!snap.exists()) {
        onProfile(null);
        return;
      }
      onProfile(mapCustomerProfileDoc(uid, snap.data() as Record<string, unknown>));
    },
    (err) => {
      console.warn(`[CustomerProfile] live subscribe failed for ${uid}:`, err);
      onProfile(null);
      if (onError) onError(err as Error);
    }
  );
}

export function subscribeAllCustomerProfiles(
  onProfiles: (profiles: CustomerProfile[]) => void,
  onError?: (err: Error) => void
): () => void {
  const { db } = getFirebaseInstances();
  if (!db) {
    onProfiles([]);
    return () => {};
  }
  const path = 'customer_profiles';
  return onSnapshot(
    query(collection(db, path), orderBy('updatedAt', 'desc'), limit(300)),
    (snap) => {
      const profiles: CustomerProfile[] = snap.docs.map((d) =>
        mapCustomerProfileDoc(d.id, d.data() as Record<string, unknown>)
      );
      onProfiles(profiles);
    },
    (err) => {
      if (onError) onError(err as Error);
    }
  );
}

export async function syncCustomerProfileWhatsAppAvatarCloud(
  uid: string,
  whatsappAvatarDataUrl: string
): Promise<void> {
  const { db } = getFirebaseInstances();
  if (!db || !uid) return;
  const trimmed = String(whatsappAvatarDataUrl || '').trim();
  if (!trimmed.startsWith('data:image/') || trimmed.length > 64000) return;

  try {
    const ref = doc(db, 'customer_profiles', uid);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const data = snap.data();
    // Respect manually uploaded customer customAvatar & skip no-op writes
    if (typeof data.customAvatar === 'string' && data.customAvatar.trim().startsWith('data:image/')) {
      return;
    }
    if (typeof data.whatsappAvatar === 'string' && data.whatsappAvatar.trim() === trimmed) {
      return;
    }
    await setDoc(
      ref,
      {
        whatsappAvatar: trimmed,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    console.warn(`[CustomerProfile] whatsappAvatar sync skipped for ${uid}:`, err);
  }
}

export async function syncCustomerProfileEmailCloud(
  uid: string,
  email: string,
  options?: { photoURL?: string; registeredVia?: 'email' | 'google' }
): Promise<void> {
  const { db } = getFirebaseInstances();
  const cleanEmail = clampStr(String(email || '').trim().toLowerCase(), 160);
  if (!db || !uid || !cleanEmail || !cleanEmail.includes('@')) return;

  try {
    const ref = doc(db, 'customer_profiles', uid);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const data = snap.data() as Record<string, unknown>;
    const existingEmail = String(data.email || '').trim().toLowerCase();
    const safePhotoUrl =
      typeof options?.photoURL === 'string' &&
      /^https:\/\/[^\s<>"]+$/i.test(options.photoURL.trim()) &&
      options.photoURL.trim().length <= 500
        ? options.photoURL.trim()
        : '';
    const existingPhoto = String(data.photoURL || '').trim();
    const needsEmailUpdate = existingEmail !== cleanEmail;
    const needsPhotoUpdate = Boolean(safePhotoUrl && !existingPhoto);
    const needsProviderUpdate = Boolean(
      options?.registeredVia && !data.registeredVia
    );

    if (!needsEmailUpdate && !needsPhotoUpdate && !needsProviderUpdate) return;

    const payload: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (needsEmailUpdate) payload.email = cleanEmail;
    if (needsPhotoUpdate) payload.photoURL = safePhotoUrl;
    if (needsProviderUpdate) payload.registeredVia = options?.registeredVia;

    await setDoc(ref, payload, { merge: true });
  } catch (err) {
    console.warn(`[CustomerProfile] email sync skipped for ${uid}:`, err);
  }
}

export async function updateCustomerHiddenOrdersCloud(
  uid: string,
  patch: {
    hiddenOrderIdsOnMain?: string[];
    hiddenOrderIdsByCustomer?: string[];
  }
): Promise<void> {
  const { db } = getFirebaseInstances();
  if (!db || !uid) return;
  const ref = doc(db, 'customer_profiles', uid);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const payload: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (patch.hiddenOrderIdsOnMain !== undefined) {
      payload.hiddenOrderIdsOnMain = sanitizeOrderIdList(patch.hiddenOrderIdsOnMain);
    }
    if (patch.hiddenOrderIdsByCustomer !== undefined) {
      payload.hiddenOrderIdsByCustomer = sanitizeOrderIdList(patch.hiddenOrderIdsByCustomer);
    }
    await setDoc(ref, payload, { merge: true });
  } catch (err) {
    console.warn(`[CustomerProfile] hidden orders update skipped for ${uid}:`, err);
  }
}

export async function updateCustomerPresenceCloud(
  uid: string,
  isOnline: boolean
): Promise<void> {
  const { db } = getFirebaseInstances();
  if (!db || !uid) return;
  const ref = doc(db, 'customer_profiles', uid);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    await setDoc(
      ref,
      {
        isOnline,
        lastSeenAt: Date.now(),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch {
    // Ignore transient offline/unmount presence write failures
  }
}

export async function saveCustomerProfileCloud(
  profile: Omit<CustomerProfile, 'createdAt' | 'updatedAt'>
): Promise<CustomerProfile> {
  const { db } = getFirebaseInstances();
  const normalizedPhone = normalizeGeorgianPhone(profile.phone);
  if (!normalizedPhone.valid) {
    throw new Error('შეიყვანეთ სწორი ქართული ნომერი (მაგ: 599 12 34 56)');
  }
  const nowIso = new Date().toISOString();
  const safeAvatar =
    typeof profile.customAvatar === 'string' &&
    profile.customAvatar.trim().startsWith('data:image/') &&
    profile.customAvatar.trim().length <= 120000
      ? profile.customAvatar.trim()
      : '';
  const safeWhatsappAvatar =
    typeof profile.whatsappAvatar === 'string' &&
    profile.whatsappAvatar.trim().startsWith('data:image/') &&
    profile.whatsappAvatar.trim().length <= 64000
      ? profile.whatsappAvatar.trim()
      : undefined;
  const safePhotoUrl =
    typeof profile.photoURL === 'string' &&
    /^https:\/\/[^\s<>"]+$/i.test(profile.photoURL.trim()) &&
    profile.photoURL.trim().length <= 500
      ? profile.photoURL.trim()
      : '';
  const safeRegisteredVia: 'email' | 'google' | undefined =
    profile.registeredVia === 'email' || profile.registeredVia === 'google'
      ? profile.registeredVia
      : undefined;
  const safeHiddenMain =
    profile.hiddenOrderIdsOnMain !== undefined
      ? sanitizeOrderIdList(profile.hiddenOrderIdsOnMain)
      : undefined;
  const safeHiddenCustomer =
    profile.hiddenOrderIdsByCustomer !== undefined
      ? sanitizeOrderIdList(profile.hiddenOrderIdsByCustomer)
      : undefined;

  const cleanProfile: CustomerProfile = {
    uid: profile.uid,
    email: clampStr(profile.email.trim().toLowerCase(), 160),
    name: clampStr(profile.name.trim() || 'მომხმარებელი', 120),
    phone: clampStr(normalizedPhone.formatted, 30),
    city: clampStr((profile.city || '').trim() || 'თბილისი', 80),
    district: clampStr((profile.district || '').trim(), 80),
    address: clampStr((profile.address || '').trim(), 200),
    note: clampStr((profile.note || '').trim(), 500),
    customAvatar: safeAvatar,
    ...(safeWhatsappAvatar !== undefined ? { whatsappAvatar: safeWhatsappAvatar } : {}),
    photoURL: safePhotoUrl,
    ...(safeRegisteredVia ? { registeredVia: safeRegisteredVia } : {}),
    ...(safeHiddenMain !== undefined ? { hiddenOrderIdsOnMain: safeHiddenMain } : {}),
    ...(safeHiddenCustomer !== undefined ? { hiddenOrderIdsByCustomer: safeHiddenCustomer } : {}),
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  if (!db) return cleanProfile;

  const path = `customer_profiles/${profile.uid}`;
  const ref = doc(db, 'customer_profiles', profile.uid);
  let shouldCreate = true;
  try {
    const existingSnap = await getDoc(ref);
    shouldCreate = !existingSnap.exists();
  } catch {
    shouldCreate = true;
  }

  try {
    await setDoc(
      ref,
      {
        uid: cleanProfile.uid,
        email: cleanProfile.email,
        name: cleanProfile.name,
        phone: cleanProfile.phone,
        city: cleanProfile.city,
        district: cleanProfile.district,
        address: cleanProfile.address,
        note: cleanProfile.note,
        customAvatar: cleanProfile.customAvatar,
        ...(safeWhatsappAvatar !== undefined ? { whatsappAvatar: safeWhatsappAvatar } : {}),
        photoURL: cleanProfile.photoURL || '',
        ...(safeRegisteredVia ? { registeredVia: safeRegisteredVia } : {}),
        ...(safeHiddenMain !== undefined ? { hiddenOrderIdsOnMain: safeHiddenMain } : {}),
        ...(safeHiddenCustomer !== undefined
          ? { hiddenOrderIdsByCustomer: safeHiddenCustomer }
          : {}),
        updatedAt: serverTimestamp(),
        ...(shouldCreate ? { createdAt: serverTimestamp() } : {}),
      },
      { merge: !shouldCreate }
    );
    return cleanProfile;
  } catch (error) {
    handleFirestoreError(error, shouldCreate ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function adminUpdateCustomerProfileCloud(
  uid: string,
  patch: {
    name?: string;
    phone?: string;
    city?: string;
    district?: string;
    address?: string;
    note?: string;
    email?: string;
  }
): Promise<boolean> {
  const cleanUid = (uid || '').trim();
  if (!cleanUid) return false;
  const { db } = getFirebaseInstances();
  if (!db) return false;
  const path = `customer_profiles/${cleanUid}`;
  const ref = doc(db, 'customer_profiles', cleanUid);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return false;

    const payload: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (patch.name !== undefined) {
      const cleanName = clampStr(patch.name.trim(), 120);
      if (cleanName.length >= 1) payload.name = cleanName;
    }
    if (patch.phone !== undefined) {
      const cleanPhone = clampStr(patch.phone.trim(), 30);
      if (cleanPhone.length >= 9) payload.phone = cleanPhone;
    }
    if (patch.city !== undefined) {
      payload.city = clampStr(patch.city.trim() || 'თბილისი', 80);
    }
    if (patch.district !== undefined) {
      payload.district = clampStr(patch.district.trim(), 80);
    }
    if (patch.address !== undefined) {
      payload.address = clampStr(patch.address.trim(), 200);
    }
    if (patch.note !== undefined) {
      payload.note = clampStr(patch.note.trim(), 500);
    }
    if (patch.email !== undefined) {
      const cleanEmail = clampStr(patch.email.trim().toLowerCase(), 160);
      if (cleanEmail) payload.email = cleanEmail;
    }

    await setDoc(ref, payload, { merge: true });
    return true;
  } catch (error) {
    console.error(`[CustomerProfile] Admin update failed for ${path}:`, error);
    throw error;
  }
}

function mapPublicBookingDoc(id: string, data: Record<string, unknown>): PublicBooking {
  const status = ([
    'pending',
    'confirmed',
    'modified',
    'completed',
    'rejected',
    'cancelled',
  ].includes(String(data.status))
    ? data.status
    : 'pending') as PublicBookingStatus;
  const source: PublicBookingSource =
    data.source === 'ai_chat' ? 'ai_chat' : 'web_form';
  const isGuest =
    typeof data.isGuest === 'boolean' ? data.isGuest : String(data.userId || '') === 'guest';
  const rawDuration = Number(data.durationMinutes);
  const resolvedEmail = String(data.email || data.userEmail || '').trim().toLowerCase();
  return {
    id: String(data.id || id),
    userId: String(data.userId || ''),
    userEmail: resolvedEmail,
    email: resolvedEmail,
    customerName: String(data.customerName || ''),
    customerPhone: String(data.customerPhone || ''),
    serviceId: String(data.serviceId || ''),
    serviceName: String(data.serviceName || 'ჯერ არ ვიცი'),
    servicePrice: Number(data.servicePrice) || 0,
    ...(Number.isFinite(rawDuration) && rawDuration >= 5 && rawDuration <= 600
      ? { durationMinutes: Math.round(rawDuration) }
      : {}),
    date: String(data.date || ''),
    time: String(data.time || ''),
    timeUnknown: Boolean(data.timeUnknown),
    city: String(data.city || 'თბილისი'),
    district: String(data.district || ''),
    address: String(data.address || ''),
    note: String(data.note || ''),
    status,
    ...(typeof data.adminComment === 'string' && data.adminComment.trim()
      ? { adminComment: data.adminComment.trim() }
      : {}),
    ...(typeof data.editedByAdmin === 'boolean' ? { editedByAdmin: data.editedByAdmin } : {}),
    source,
    isGuest,
    createdAt: timestampToIso(data.createdAt),
    updatedAt: timestampToIso(data.updatedAt),
  };
}

export function subscribeMyPublicBookings(
  uid: string,
  onBookings: (items: PublicBooking[]) => void,
  onError?: (err: Error) => void
): () => void {
  const { db } = getFirebaseInstances();
  if (!db || !uid) {
    onBookings([]);
    return () => {};
  }
  const path = 'public_bookings';
  let activeUnsub: (() => void) | null = null;
  let disposed = false;

  const handleSnap = (snap: { docs: Array<{ id: string; data: () => unknown }> }) => {
    const items = snap.docs
      .map((d) => mapPublicBookingDoc(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    onBookings(items);
  };

  activeUnsub = onSnapshot(
    query(collection(db, path), where('userId', '==', uid), orderBy('createdAt', 'desc'), limit(50)),
    handleSnap,
    (err) => {
      const code = (err as { code?: string } | null)?.code;
      if (code === 'failed-precondition' && !disposed) {
        console.warn('[PublicSite] Composite index missing for public_bookings; falling back until firestore.indexes.json is deployed.');
        activeUnsub?.();
        activeUnsub = onSnapshot(
          query(collection(db, path), where('userId', '==', uid), limit(50)),
          handleSnap,
          (fallbackErr) => {
            if (onError) onError(fallbackErr as Error);
          }
        );
        return;
      }
      if (onError) onError(err as Error);
    }
  );

  return () => {
    disposed = true;
    activeUnsub?.();
  };
}

export function subscribeAllPublicBookings(
  onBookings: (items: PublicBooking[]) => void,
  onError?: (err: Error) => void
): () => void {
  const { db } = getFirebaseInstances();
  if (!db) {
    onBookings([]);
    return () => {};
  }
  const path = 'public_bookings';
  return onSnapshot(
    query(collection(db, path), orderBy('createdAt', 'desc'), limit(200)),
    (snap) => {
      const items = snap.docs
        .map((d) => mapPublicBookingDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      onBookings(items);
    },
    (err) => {
      if (onError) onError(err as Error);
    }
  );
}

export async function createPublicBookingCloud(
  booking: Omit<PublicBooking, 'status' | 'createdAt' | 'updatedAt'>
): Promise<PublicBooking> {
  const { db } = getFirebaseInstances();
  const normalizedPhone = normalizeGeorgianPhone(booking.customerPhone);
  if (!normalizedPhone.valid) {
    throw new Error('ტელეფონის ნომერი აუცილებელია (მაგ: 599 12 34 56)');
  }
  const nowIso = new Date().toISOString();
  const source: PublicBookingSource = booking.source === 'ai_chat' ? 'ai_chat' : 'web_form';
  const isGuest =
    typeof booking.isGuest === 'boolean' ? booking.isGuest : booking.userId === 'guest';
  const safeDuration =
    typeof booking.durationMinutes === 'number' &&
    Number.isFinite(booking.durationMinutes) &&
    booking.durationMinutes >= 5
      ? Math.max(5, Math.min(600, Math.round(booking.durationMinutes)))
      : undefined;

  const cleanEmail = clampStr(
    String(booking.email || booking.userEmail || '').trim().toLowerCase(),
    160
  );

  const cleanBooking: PublicBooking = {
    ...booking,
    customerName: clampStr(booking.customerName.trim() || 'მომხმარებელი', 120),
    customerPhone: clampStr(normalizedPhone.formatted, 30),
    userEmail: cleanEmail,
    email: cleanEmail,
    serviceId: clampStr(booking.serviceId, 128),
    serviceName: clampStr(booking.serviceName.trim() || 'ჯერ არ ვიცი', 140),
    servicePrice: Math.max(0, Math.min(10000, Number(booking.servicePrice) || 0)),
    ...(safeDuration !== undefined ? { durationMinutes: safeDuration } : {}),
    date: booking.date,
    time: booking.timeUnknown ? '' : clampStr(booking.time, 5),
    timeUnknown: Boolean(booking.timeUnknown || !booking.time),
    city: clampStr(booking.city.trim() || 'თბილისი', 80),
    district: clampStr(booking.district.trim(), 80),
    address: clampStr(booking.address.trim(), 220),
    note: clampStr(booking.note.trim(), 500),
    status: 'pending',
    source,
    isGuest,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  if (!db) return cleanBooking;

  const path = `public_bookings/${cleanBooking.id}`;
  try {
    await setDoc(doc(db, 'public_bookings', cleanBooking.id), {
      id: cleanBooking.id,
      userId: cleanBooking.userId,
      userEmail: cleanBooking.userEmail,
      customerName: cleanBooking.customerName,
      customerPhone: cleanBooking.customerPhone,
      serviceId: cleanBooking.serviceId,
      serviceName: cleanBooking.serviceName,
      servicePrice: cleanBooking.servicePrice,
      ...(safeDuration !== undefined ? { durationMinutes: safeDuration } : {}),
      date: cleanBooking.date,
      time: cleanBooking.time,
      timeUnknown: cleanBooking.timeUnknown,
      city: cleanBooking.city,
      district: cleanBooking.district,
      address: cleanBooking.address,
      note: cleanBooking.note,
      status: 'pending',
      source: cleanBooking.source,
      isGuest: cleanBooking.isGuest,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return cleanBooking;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updatePublicBookingStatusCloud(
  bookingId: string,
  status: PublicBookingStatus,
  options?: { adminComment?: string; editedByAdmin?: boolean }
): Promise<void> {
  const { db } = getFirebaseInstances();
  if (!db) return;
  const path = `public_bookings/${bookingId}`;
  try {
    const payload: Record<string, unknown> = {
      status,
      updatedAt: serverTimestamp(),
    };
    if (options?.adminComment !== undefined) {
      payload.adminComment = clampStr(options.adminComment.trim(), 500);
    }
    if (options?.editedByAdmin !== undefined) {
      payload.editedByAdmin = Boolean(options.editedByAdmin);
    }
    await setDoc(doc(db, 'public_bookings', bookingId), payload, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export interface AdminEditPublicBookingInput {
  date: string;
  time: string;
  timeUnknown: boolean;
  serviceId: string;
  serviceName: string;
  servicePrice: number;
  durationMinutes: number;
  status: PublicBookingStatus;
  adminComment: string;
}

export async function updatePublicBookingByAdminCloud(
  bookingId: string,
  patch: AdminEditPublicBookingInput
): Promise<void> {
  const { db } = getFirebaseInstances();
  if (!db) return;
  const path = `public_bookings/${bookingId}`;
  const cleanTime = patch.timeUnknown ? '' : clampStr(patch.time.trim(), 5);
  const safeDuration = Math.max(5, Math.min(600, Math.round(Number(patch.durationMinutes) || 60)));
  try {
    await setDoc(
      doc(db, 'public_bookings', bookingId),
      {
        date: clampStr(patch.date.trim(), 10),
        time: cleanTime,
        timeUnknown: Boolean(patch.timeUnknown || !cleanTime),
        serviceId: clampStr(patch.serviceId.trim(), 128),
        serviceName: clampStr(patch.serviceName.trim() || 'ჯერ არ ვიცი', 140),
        servicePrice: Math.max(0, Math.min(10000, Number(patch.servicePrice) || 0)),
        durationMinutes: safeDuration,
        status: patch.status,
        adminComment: clampStr(patch.adminComment.trim(), 500),
        editedByAdmin: true,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribePublicAvailability(
  onAvailability: (state: PublicAvailabilityState) => void,
  onError?: (err: Error) => void
): () => void {
  const { db } = getFirebaseInstances();
  if (!db) {
    onAvailability(loadCachedPublicAvailability());
    return () => {};
  }
  return onSnapshot(
    doc(db, 'public_availability', 'slots'),
    (snap) => {
      if (!snap.exists()) {
        const fallback = { ...DEFAULT_PUBLIC_AVAILABILITY };
        saveCachedPublicAvailability(fallback);
        onAvailability(fallback);
        return;
      }
      const data = snap.data() as Partial<PublicAvailabilityState> & { updatedAt?: unknown };
      const clean = sanitizePublicAvailability({
        restDays: data.restDays,
        busyByDate: data.busyByDate,
        workStart: data.workStart,
        workEnd: data.workEnd,
        updatedAt: timestampToIso(data.updatedAt),
      });
      saveCachedPublicAvailability(clean);
      onAvailability(clean);
    },
    (err) => {
      onAvailability(loadCachedPublicAvailability());
      if (isFirestoreOfflineError(err)) return;
      if (onError) onError(err as Error);
    }
  );
}

export async function syncPublicAvailabilityCloud(
  payload: PublicAvailabilityState
): Promise<PublicAvailabilityState> {
  const clean = sanitizePublicAvailability(payload);
  saveCachedPublicAvailability(clean);
  const { db } = getFirebaseInstances();
  if (!db) return clean;
  const path = 'public_availability/slots';
  try {
    await setDoc(doc(db, 'public_availability', 'slots'), {
      restDays: clean.restDays,
      busyByDate: clean.busyByDate,
      workStart: clean.workStart,
      workEnd: clean.workEnd,
      updatedAt: serverTimestamp(),
    });
    return {
      ...clean,
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    if (isFirestoreOfflineError(error)) {
      return clean;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
