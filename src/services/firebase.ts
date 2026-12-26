import { Capacitor } from '@capacitor/core';
import { SocialLogin } from '@capgo/capacitor-social-login';
import { initializeApp, getApps, FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  browserLocalPersistence,
  browserSessionPersistence,
  setPersistence,
  signInWithCredential,
  signInWithCustomToken,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  updateProfile,
  signOut,
  onAuthStateChanged,
  User,
  Auth,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDoc,
  getDocs,
  getDocFromServer,
  setDoc,
  deleteDoc,
  collection,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  serverTimestamp,
  Firestore,
  Unsubscribe,
} from 'firebase/firestore';
import firebaseConfigJson from '../../firebase-applet-config.json';
import { Appointment, Client, ServiceItem, UserSettings } from '../types';
import { convertExternalImageUrl } from '../utils/cmsUtils';
import { buildCloudSettingsPayload, normalizeUserSettings } from '../utils/settingsSync';
import {
  FirebaseAppletConfig,
  isNativeGoogleCancelError,
  isRestrictedPopupBrowser,
  resolveFirebaseConfig,
  resolveGoogleWebClientId,
  shouldFallbackToRedirect,
} from '../utils/firebaseConfig';
import {
  MAX_AVATAR_128_LENGTH,
  MAX_AVATAR_64_LENGTH,
  MAX_AVATAR_DATA_URL_LENGTH,
  sanitizeAvatarDataUrl,
  sanitizeExternalPhotoUrl,
} from '../utils/avatarUtils';
import {
  EkoNailsBackupPayload,
  validateBackupPayload,
} from '../utils/backupUtils';
import {
  decodeAppointmentFromFirestore,
  encodeAppointmentForFirestore,
} from '../utils/flexibleBooking';

const envFirebaseVars = {
  VITE_FIREBASE_API_KEY: import.meta.env.VITE_FIREBASE_API_KEY as string | undefined,
  VITE_FIREBASE_AUTH_DOMAIN: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined,
  VITE_FIREBASE_PROJECT_ID: import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined,
  VITE_FIREBASE_STORAGE_BUCKET: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET as string | undefined,
  VITE_FIREBASE_MESSAGING_SENDER_ID: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID as
    | string
    | undefined,
  VITE_FIREBASE_APP_ID: import.meta.env.VITE_FIREBASE_APP_ID as string | undefined,
  VITE_FIREBASE_DATABASE_ID: import.meta.env.VITE_FIREBASE_DATABASE_ID as string | undefined,
};

const { config: firebaseConfig } = resolveFirebaseConfig(
  envFirebaseVars,
  firebaseConfigJson as FirebaseAppletConfig
);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

let app: FirebaseApp | null = null;
let auth: Auth | null = null;
let db: Firestore | null = null;
let initialized = false;
let nativeGoogleInitialized = false;

// In-memory OAuth access token for Google Calendar & Drive (NEVER stored in localStorage/sessionStorage)
let cachedGoogleAccessToken: string | null = null;

export function isFirebaseConfigured(): boolean {
  return Boolean(
    firebaseConfig &&
      firebaseConfig.apiKey &&
      firebaseConfig.projectId &&
      firebaseConfig.projectId !== 'remixed-project-id'
  );
}

function ensureFirebaseInit() {
  if (initialized || !isFirebaseConfigured()) return;
  initialized = true;

  app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
  auth = getAuth(app);

  const databaseId = firebaseConfig.firestoreDatabaseId || '(default)';
  db = getFirestore(app, databaseId);

  void testConnection();
}

async function testConnection() {
  if (!db) return;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

export function isFirestoreOfflineError(error: unknown): boolean {
  const code =
    error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code || '').toLowerCase()
      : '';
  if (code === 'unavailable' || code === 'firestore/unavailable') {
    return true;
  }
  const msg = error instanceof Error ? error.message : String(error ?? '');
  return /client is offline|could not reach cloud firestore backend/i.test(msg);
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const currentUser = auth?.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid,
      email: currentUser?.email,
      emailVerified: currentUser?.emailVerified,
      isAnonymous: currentUser?.isAnonymous,
      tenantId: currentUser?.tenantId,
      providerInfo:
        currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function getGoogleAccessToken(): string | null {
  return cachedGoogleAccessToken;
}

export function getCalendarAccessToken(): string | null {
  return cachedGoogleAccessToken;
}

export function getCurrentFirebaseUser(): User | null {
  ensureFirebaseInit();
  return auth?.currentUser || null;
}

export async function getCurrentFirebaseIdToken(forceRefresh = false): Promise<string | null> {
  ensureFirebaseInit();
  const user = auth?.currentUser;
  if (!user) return null;
  try {
    return await user.getIdToken(forceRefresh);
  } catch {
    return null;
  }
}

export function subscribeAuth(callback: (user: User | null) => void): Unsubscribe {
  ensureFirebaseInit();
  if (!auth) {
    callback(null);
    return () => {};
  }
  return onAuthStateChanged(auth, (user) => {
    if (!user) {
      cachedGoogleAccessToken = null;
    }
    callback(user);
  });
}

export async function consumeGoogleRedirectResult(): Promise<{
  user: User | null;
  accessToken: string | null;
}> {
  if (Capacitor.isNativePlatform()) {
    return { user: null, accessToken: cachedGoogleAccessToken };
  }
  ensureFirebaseInit();
  if (!auth) {
    return { user: null, accessToken: null };
  }
  try {
    const result = await getRedirectResult(auth);
    if (!result) {
      return { user: null, accessToken: cachedGoogleAccessToken };
    }
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (credential?.accessToken) {
      cachedGoogleAccessToken = credential.accessToken;
    }
    return {
      user: result.user,
      accessToken: cachedGoogleAccessToken,
    };
  } catch (err) {
    console.warn('[FirebaseAuth] getRedirectResult failed safely:', err);
    return { user: null, accessToken: cachedGoogleAccessToken };
  }
}

async function signInWithGoogleNative(
  firebaseAuth: Auth,
  requestCalendarScope: boolean,
  requestDriveScope: boolean
): Promise<{ user: User; accessToken: string | null }> {
  const webClientId = resolveGoogleWebClientId(
    import.meta.env.VITE_GOOGLE_OAUTH_CLIENT_ID as string | undefined,
    firebaseConfig.oAuthClientId
  );

  if (!webClientId) {
    const err = new Error('Missing VITE_GOOGLE_OAUTH_CLIENT_ID') as Error & { code?: string };
    err.code = 'auth/missing-google-client-id';
    throw err;
  }

  if (!nativeGoogleInitialized) {
    await SocialLogin.initialize({
      google: {
        webClientId,
        mode: 'online',
      },
    });
    nativeGoogleInitialized = true;
  }

  const baseScopes = ['email', 'profile'];
  const requestedScopes = [...baseScopes];
  if (requestCalendarScope) {
    requestedScopes.push('https://www.googleapis.com/auth/calendar.events');
  }
  if (requestDriveScope) {
    requestedScopes.push('https://www.googleapis.com/auth/drive.appdata');
  }

  let loginResponse;
  try {
    loginResponse = await SocialLogin.login({
      provider: 'google',
      options: {
        scopes: requestedScopes,
        style: 'standard',
        filterByAuthorizedAccounts: false,
        autoSelectEnabled: false,
      },
    });
  } catch (err) {
    // If extended Calendar/Drive scopes fail on Android (not user cancel), retry with basic login scopes
    if (requestedScopes.length > baseScopes.length && !isNativeGoogleCancelError(err)) {
      loginResponse = await SocialLogin.login({
        provider: 'google',
        options: {
          scopes: baseScopes,
          style: 'standard',
          filterByAuthorizedAccounts: false,
          autoSelectEnabled: false,
        },
      });
    } else {
      throw err;
    }
  }

  if (loginResponse.result.responseType !== 'online' || !loginResponse.result.idToken) {
    throw new Error('Google ID Token ვერ მოიძებნა.');
  }

  const idToken = loginResponse.result.idToken;
  const accessToken = loginResponse.result.accessToken?.token || null;
  const credential = GoogleAuthProvider.credential(idToken, accessToken || undefined);
  const firebaseRes = await signInWithCredential(firebaseAuth, credential);

  if (accessToken) {
    cachedGoogleAccessToken = accessToken;
  }

  return {
    user: firebaseRes.user,
    accessToken: cachedGoogleAccessToken,
  };
}

export async function signInWithGoogle(
  requestCalendarScope = false,
  requestDriveScope = false,
  options?: { loginHint?: string }
): Promise<{
  user: User | null;
  accessToken: string | null;
  redirected?: boolean;
}> {
  ensureFirebaseInit();
  if (!auth) {
    throw new Error('Firebase ავტორიზაცია არ არის კონფიგურირებული.');
  }

  // On Capacitor Android/iOS, always use native Google Sign-In -> Firebase credential exchange.
  // Firebase Web popup/redirect opens external Chrome on firebaseapp.com/__/auth/handler and fails.
  if (Capacitor.isNativePlatform()) {
    return signInWithGoogleNative(auth, requestCalendarScope, requestDriveScope);
  }

  // Ensure standard Google sign-in uses normal local persistence (in case a prior temporary QR session used session persistence)
  await setPersistence(auth, browserLocalPersistence).catch(() => {
    // Non-fatal in restricted storage modes
  });

  const provider = new GoogleAuthProvider();
  const cleanLoginHint =
    typeof options?.loginHint === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(options.loginHint.trim())
      ? options.loginHint.trim().toLowerCase().slice(0, 160)
      : '';
  provider.setCustomParameters(
    cleanLoginHint
      ? { prompt: 'select_account', login_hint: cleanLoginHint }
      : { prompt: 'select_account' }
  );
  if (requestCalendarScope) {
    provider.addScope('https://www.googleapis.com/auth/calendar.events');
  }
  if (requestDriveScope) {
    provider.addScope('https://www.googleapis.com/auth/drive.appdata');
  }

  if (isRestrictedPopupBrowser()) {
    await signInWithRedirect(auth, provider);
    return {
      user: null,
      accessToken: null,
      redirected: true,
    };
  }

  try {
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (credential?.accessToken) {
      cachedGoogleAccessToken = credential.accessToken;
    }
    return {
      user: result.user,
      accessToken: cachedGoogleAccessToken,
    };
  } catch (error) {
    if (shouldFallbackToRedirect(error)) {
      await signInWithRedirect(auth, provider);
      return {
        user: null,
        accessToken: null,
        redirected: true,
      };
    }
    throw error;
  }
}

export async function signOutGoogle(): Promise<void> {
  ensureFirebaseInit();
  cachedGoogleAccessToken = null;
  if (Capacitor.isNativePlatform()) {
    await SocialLogin.logout({ provider: 'google' }).catch(() => {
      // Ignore native logout errors when session was already cleared
    });
  }
  if (auth) {
    await signOut(auth);
  }
}

export function getFirebaseInstances(): { auth: Auth | null; db: Firestore | null } {
  ensureFirebaseInit();
  return { auth, db };
}

export async function signInCustomerWithGoogle(options?: { loginHint?: string }): Promise<{
  user: User | null;
  accessToken: string | null;
  redirected?: boolean;
}> {
  // Public customers only need basic email/profile scopes (never Drive/Calendar)
  return signInWithGoogle(false, false, options);
}

/**
 * Signs in with a one-time Firebase Custom Token issued by the companion backend QR Login flow.
 * Sets Firebase Auth persistence FIRST:
 * - rememberDevice === false (default): browserSessionPersistence (signs out automatically when tab closes)
 * - rememberDevice === true: browserLocalPersistence
 */
export async function signInWithQrCustomToken(
  customToken: string,
  rememberDevice: boolean
): Promise<User> {
  ensureFirebaseInit();
  if (!auth) {
    throw new Error('Firebase ავტორიზაცია არ არის კონფიგურირებული.');
  }
  const cleanToken = String(customToken || '').trim();
  if (!cleanToken) {
    throw new Error('ავტორიზაციის ტოკენი არასწორია.');
  }
  await setPersistence(
    auth,
    rememberDevice ? browserLocalPersistence : browserSessionPersistence
  );
  const cred = await signInWithCustomToken(auth, cleanToken);
  return cred.user;
}

export async function signUpWithEmailPassword(
  email: string,
  password: string,
  displayName: string
): Promise<User> {
  ensureFirebaseInit();
  if (!auth) {
    throw new Error('Firebase ავტორიზაცია არ არის კონფიგურირებული.');
  }
  const cleanEmail = email.trim().toLowerCase();
  const cleanName = displayName.trim();
  const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
  if (cleanName) {
    await updateProfile(cred.user, { displayName: cleanName }).catch(() => {
      // Non-critical displayName update failure
    });
  }
  return cred.user;
}

export async function signInWithEmailPassword(email: string, password: string): Promise<User> {
  ensureFirebaseInit();
  if (!auth) {
    throw new Error('Firebase ავტორიზაცია არ არის კონფიგურირებული.');
  }
  await setPersistence(auth, browserLocalPersistence).catch(() => {
    // Non-fatal in restricted storage modes
  });
  const cleanEmail = email.trim().toLowerCase();
  const cred = await signInWithEmailAndPassword(auth, cleanEmail, password);
  return cred.user;
}

// Sanitization helpers to guarantee strict adherence to firebase-blueprint.json & firestore.rules
function clampStr(val: string | undefined, max: number): string {
  return String(val ?? '').slice(0, max);
}

function clampCoord(val: number, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || Number.isNaN(val)) return fallback;
  return Math.max(min, Math.min(max, val));
}

// Shared top-level Firestore collections (single source of truth for Super Admin + all Admins)
export const SHARED_COLLECTIONS = {
  services: 'services',
  clients: 'clients',
  appointments: 'appointments',
  expenses: 'expenses',
} as const;

const SHARED_WORKSPACE_SETTINGS_DOC = ['ekonails_shared', 'workspace_settings'] as const;
const SHARED_WORKSPACE_BACKUP_DOC = ['ekonails_shared', 'workspace_backup'] as const;
const SHARED_ADMIN_STATE_DOC = ['ekonails_shared', 'admin_state'] as const;
const SHARED_STATE_DOC = ['ekonails_shared', 'state'] as const;
const VALID_DOC_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

export interface SharedExpenseRecord {
  id: string;
  ownerId: string;
  date: string;
  category: 'fuel' | 'parking' | 'taxi' | 'transit' | 'supplies' | 'other';
  amount: number;
  note: string;
  appointmentId?: string;
}

const legacyMigrationRunInMemory = new Set<string>();

function resolveSafeOwnerId(candidate: string | undefined, fallbackUid: string): string {
  const clean = String(candidate || '').trim();
  if (clean && clean !== 'local-user' && VALID_DOC_ID_RE.test(clean)) {
    return clean;
  }
  return VALID_DOC_ID_RE.test(fallbackUid) ? fallbackUid : 'shared-admin';
}

function buildServiceCloudPayload(uid: string, item: ServiceItem, includeCreatedAt: boolean) {
  const rawImg = typeof item.imageUrl === 'string' ? item.imageUrl.trim() : '';
  const convertedImg = rawImg ? convertExternalImageUrl(rawImg) : null;
  const safeImageUrl = convertedImg?.ok ? clampStr(convertedImg.url, 200000) : '';
  return {
    id: item.id,
    ownerId: resolveSafeOwnerId(item.ownerId, uid),
    name: clampStr(String(item.name || '').trim() || 'ახალი სერვისი', 120),
    durationMinutes: Math.max(5, Math.min(600, Number(item.durationMinutes) || 30)),
    bufferMinutes: Math.max(0, Math.min(120, Number(item.bufferMinutes) || 0)),
    price: Math.max(0, Math.min(5000, Number(item.price) || 0)),
    sortOrder: Math.max(-1000000, Math.min(1000000, Number(item.sortOrder) || 0)),
    imageUrl: safeImageUrl,
    updatedAt: serverTimestamp(),
    ...(includeCreatedAt ? { createdAt: serverTimestamp() } : {}),
  };
}

function buildClientCloudPayload(uid: string, client: Client, includeCreatedAt: boolean) {
  const recurringMode = client.recurringMode === 'custom' ? 'custom' : 'global';
  const customIntervalDays =
    typeof client.customIntervalDays === 'number' && Number.isFinite(client.customIntervalDays)
      ? Math.max(0, Math.min(365, Math.round(client.customIntervalDays)))
      : 0;
  const hasRegularServices = Boolean(client.hasRegularServices);
  const regularServiceIds = Array.isArray(client.regularServiceIds)
    ? client.regularServiceIds.filter((s) => typeof s === 'string' && s.length > 0).slice(0, 15)
    : [];
  const avatar64 = sanitizeAvatarDataUrl(client.avatar64, MAX_AVATAR_64_LENGTH);
  const avatarDataUrl = sanitizeAvatarDataUrl(client.avatarDataUrl, MAX_AVATAR_DATA_URL_LENGTH);
  const avatar128 =
    sanitizeAvatarDataUrl(client.avatarDataUrl, MAX_AVATAR_128_LENGTH) ||
    sanitizeAvatarDataUrl(client.avatar128, MAX_AVATAR_128_LENGTH);
  const avatarUpdatedAt =
    typeof client.avatarUpdatedAt === 'number' &&
    Number.isFinite(client.avatarUpdatedAt) &&
    client.avatarUpdatedAt >= 0
      ? Math.round(client.avatarUpdatedAt)
      : 0;
  const customAvatar = sanitizeAvatarDataUrl(client.customAvatar, 120000);
  const photoURL = sanitizeExternalPhotoUrl(client.photoURL);
  const email = clampStr((client.email || '').trim().toLowerCase(), 160);
  const customerUid = clampStr((client.customerUid || '').trim(), 128);
  const source: 'manual' | 'website' = client.source === 'website' ? 'website' : 'manual';
  const registeredVia: 'email' | 'google' | '' =
    client.registeredVia === 'email' || client.registeredVia === 'google'
      ? client.registeredVia
      : '';
  const safeStatus =
    client.status === 'scheduled' || client.status === 'waitlist' ? client.status : 'active';

  return {
    id: client.id,
    ownerId: resolveSafeOwnerId(client.ownerId, uid),
    name: clampStr(String(client.name || '').trim() || 'მომხმარებელი', 120),
    phone: clampStr(client.phone, 40),
    city: clampStr(String(client.city || '').trim() || 'თბილისი', 80),
    district: clampStr(client.district, 80),
    street: clampStr(client.street, 160),
    apartment: clampStr(client.apartment, 80),
    accessNotes: clampStr(client.accessNotes, 300),
    nailNotes: clampStr(client.nailNotes, 500),
    lat: clampCoord(client.lat, 40, 44, 41.7151),
    lng: clampCoord(client.lng, 39, 47, 44.8271),
    status: safeStatus,
    lastVisitDate: /^\d{4}-\d{2}-\d{2}$/.test(String(client.lastVisitDate || ''))
      ? String(client.lastVisitDate)
      : '',
    recurringMode,
    customIntervalDays,
    hasRegularServices,
    regularServiceIds,
    avatar64,
    avatar128,
    avatarDataUrl,
    avatarUpdatedAt,
    email,
    customerUid,
    source,
    registeredVia,
    customAvatar,
    photoURL,
    updatedAt: serverTimestamp(),
    ...(includeCreatedAt ? { createdAt: serverTimestamp() } : {}),
  };
}

function buildAppointmentCloudPayload(uid: string, apt: Appointment, includeCreatedAt: boolean) {
  const encoded = encodeAppointmentForFirestore(apt);

  const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(String(apt.date || '').trim())
    ? String(apt.date).trim()
    : new Date().toISOString().slice(0, 10);
  const safeTravelSource = apt.travelSource === 'live' ? 'live' : 'offline';
  const safeTransportMode =
    apt.transportMode === 'taxi' || apt.transportMode === 'transit' ? apt.transportMode : 'car';
  const safeStatus =
    apt.status === 'completed' || apt.status === 'cancelled' ? apt.status : 'scheduled';

  return {
    id: apt.id,
    ownerId: resolveSafeOwnerId(apt.ownerId, uid),
    clientId: clampStr(apt.clientId, 128),
    clientName: clampStr(String(apt.clientName || '').trim() || 'მომხმარებელი', 120),
    clientPhone: clampStr(apt.clientPhone, 40),
    city: clampStr(String(apt.city || '').trim() || 'თბილისი', 80),
    district: clampStr(apt.district, 80),
    street: clampStr(apt.street, 160),
    apartment: clampStr(apt.apartment, 80),
    accessNotes: clampStr(apt.accessNotes, 300),
    lat: clampCoord(apt.lat, 40, 44, 41.7151),
    lng: clampCoord(apt.lng, 39, 47, 44.8271),
    date: safeDate,
    startMinutes: encoded.startMinutes,
    serviceIds: encoded.serviceIds,
    serviceNames: encoded.serviceNames,
    baseDurationMinutes: encoded.baseDurationMinutes,
    bufferMinutes: Math.max(0, Math.min(180, Math.round(Number(apt.bufferMinutes) || 0))),
    useBuffer: Boolean(apt.useBuffer),
    totalDurationMinutes: encoded.totalDurationMinutes,
    paidParking: Boolean(apt.paidParking),
    parkingCost: Math.max(0, Math.min(500, Number(apt.parkingCost) || 0)),
    price: encoded.price,
    travelKm: Math.max(0, Math.min(1000, Number(apt.travelKm) || 0)),
    travelMinutes: Math.max(0, Math.min(1000, Number(apt.travelMinutes) || 0)),
    travelCost: Math.max(0, Math.min(1000, Number(apt.travelCost) || 0)),
    travelSource: safeTravelSource,
    transportMode: safeTransportMode,
    calendarEventId: encoded.calendarEventId,
    ...(apt.sourcePublicBookingId
      ? { sourcePublicBookingId: clampStr(apt.sourcePublicBookingId.trim(), 128) }
      : {}),
    notes: clampStr(apt.notes, 500),
    status: safeStatus,
    updatedAt: serverTimestamp(),
    ...(includeCreatedAt ? { createdAt: serverTimestamp() } : {}),
  };
}

/**
 * Idempotent one-time zero-data-loss migration:
 * Copies any legacy per-UID records from `users/{uid}/{services,clients,appointments,settings,backups}`
 * into the shared top-level collections (`services`, `clients`, `appointments`,
 * `ekonails_shared/workspace_settings`, `ekonails_shared/workspace_backup`) if not already present.
 * Tracked globally in `ekonails_shared/state.migratedLegacyUids` so deleted records never resurrect.
 */
export async function migrateLegacyUserDataToSharedCloud(uid: string): Promise<{
  migratedServices: number;
  migratedClients: number;
  migratedAppointments: number;
  migratedSettings: boolean;
}> {
  const emptyResult = {
    migratedServices: 0,
    migratedClients: 0,
    migratedAppointments: 0,
    migratedSettings: false,
  };
  ensureFirebaseInit();
  if (!db || !uid || !VALID_DOC_ID_RE.test(uid)) return emptyResult;
  if (legacyMigrationRunInMemory.has(uid)) return emptyResult;

  const localFlagKey = `ekonail_shared_workspace_migrated_v1_${uid}`;
  try {
    if (localStorage.getItem(localFlagKey) === '1') {
      legacyMigrationRunInMemory.add(uid);
      return emptyResult;
    }
  } catch {
    // ignore storage errors
  }

  legacyMigrationRunInMemory.add(uid);

  try {
    const adminStateRef = doc(db, SHARED_ADMIN_STATE_DOC[0], SHARED_ADMIN_STATE_DOC[1]);
    const legacyStateRef = doc(db, SHARED_STATE_DOC[0], SHARED_STATE_DOC[1]);
    const [adminStateSnap, legacyStateSnap] = await Promise.all([
      getDoc(adminStateRef).catch(() => null),
      getDoc(legacyStateRef).catch(() => null),
    ]);
    const parseUids = (raw: unknown): string[] =>
      Array.isArray(raw)
        ? raw.filter((item): item is string => typeof item === 'string' && VALID_DOC_ID_RE.test(item))
        : [];
    const existingMigratedUids = Array.from(
      new Set([
        ...parseUids(adminStateSnap?.data()?.migratedLegacyUids),
        ...parseUids(legacyStateSnap?.data()?.migratedLegacyUids),
      ])
    );

    if (existingMigratedUids.includes(uid)) {
      try {
        localStorage.setItem(localFlagKey, '1');
      } catch {
        // ignore
      }
      return emptyResult;
    }

    // Fetch existing shared IDs & user's legacy docs in parallel
    const [
      sharedServicesSnap,
      sharedClientsSnap,
      sharedAptsSnap,
      sharedSettingsSnap,
      sharedBackupSnap,
      legacyServicesSnap,
      legacyClientsSnap,
      legacyAptsSnap,
      legacySettingsSnap,
      legacyProfileSettingsSnap,
      legacyBackupSnap,
    ] = await Promise.all([
      getDocs(query(collection(db, SHARED_COLLECTIONS.services), limit(200))).catch(() => null),
      getDocs(query(collection(db, SHARED_COLLECTIONS.clients), limit(500))).catch(() => null),
      getDocs(query(collection(db, SHARED_COLLECTIONS.appointments), limit(1000))).catch(() => null),
      getDoc(doc(db, SHARED_WORKSPACE_SETTINGS_DOC[0], SHARED_WORKSPACE_SETTINGS_DOC[1])).catch(() => null),
      getDoc(doc(db, SHARED_WORKSPACE_BACKUP_DOC[0], SHARED_WORKSPACE_BACKUP_DOC[1])).catch(() => null),
      getDocs(
        query(collection(db, 'users', uid, 'services'), where('ownerId', '==', uid), limit(200))
      ).catch(() => null),
      getDocs(
        query(collection(db, 'users', uid, 'clients'), where('ownerId', '==', uid), limit(500))
      ).catch(() => null),
      getDocs(
        query(collection(db, 'users', uid, 'appointments'), where('ownerId', '==', uid), limit(1000))
      ).catch(() => null),
      getDoc(doc(db, 'users', uid, 'settings', 'preferences')).catch(() => null),
      getDoc(doc(db, 'users', uid, 'profile', 'settings')).catch(() => null),
      getDoc(doc(db, 'users', uid, 'backups', 'latest')).catch(() => null),
    ]);

    const sharedServiceIds = new Set(sharedServicesSnap?.docs.map((d) => d.id) || []);
    const sharedClientIds = new Set(sharedClientsSnap?.docs.map((d) => d.id) || []);
    const sharedAptIds = new Set(sharedAptsSnap?.docs.map((d) => d.id) || []);

    const writeTasks: Promise<unknown>[] = [];
    let migratedServices = 0;
    let migratedClients = 0;
    let migratedAppointments = 0;
    let migratedSettings = false;

    if (legacyServicesSnap) {
      for (const d of legacyServicesSnap.docs) {
        if (!VALID_DOC_ID_RE.test(d.id) || sharedServiceIds.has(d.id)) continue;
        const raw = d.data() as ServiceItem;
        const payload = buildServiceCloudPayload(uid, { ...raw, id: d.id }, true);
        migratedServices += 1;
        writeTasks.push(
          setDoc(doc(db, SHARED_COLLECTIONS.services, d.id), payload).catch((err) => {
            console.warn('[Migration] Failed to migrate service:', d.id, err);
          })
        );
      }
    }

    if (legacyClientsSnap) {
      for (const d of legacyClientsSnap.docs) {
        if (!VALID_DOC_ID_RE.test(d.id) || sharedClientIds.has(d.id)) continue;
        const raw = d.data() as Client;
        const payload = buildClientCloudPayload(uid, { ...raw, id: d.id }, true);
        migratedClients += 1;
        writeTasks.push(
          setDoc(doc(db, SHARED_COLLECTIONS.clients, d.id), payload).catch((err) => {
            console.warn('[Migration] Failed to migrate client:', d.id, err);
          })
        );
      }
    }

    if (legacyAptsSnap) {
      for (const d of legacyAptsSnap.docs) {
        if (!VALID_DOC_ID_RE.test(d.id) || sharedAptIds.has(d.id)) continue;
        const raw = decodeAppointmentFromFirestore({
          ...(d.data() as Appointment),
          id: d.id,
        });
        const payload = buildAppointmentCloudPayload(uid, { ...raw, id: d.id }, true);
        migratedAppointments += 1;
        writeTasks.push(
          setDoc(doc(db, SHARED_COLLECTIONS.appointments, d.id), payload).catch((err) => {
            console.warn('[Migration] Failed to migrate appointment:', d.id, err);
          })
        );
      }
    }

    if (!sharedSettingsSnap?.exists()) {
      const legacySettingsData = legacySettingsSnap?.exists()
        ? (legacySettingsSnap.data() as Partial<UserSettings>)
        : legacyProfileSettingsSnap?.exists()
          ? (legacyProfileSettingsSnap.data() as Partial<UserSettings>)
          : null;
      if (legacySettingsData) {
        const normalized = normalizeUserSettings(legacySettingsData, uid, 'light');
        const payload = {
          ...buildCloudSettingsPayload(uid, normalized),
          updatedAt: serverTimestamp(),
        };
        migratedSettings = true;
        writeTasks.push(
          setDoc(
            doc(db, SHARED_WORKSPACE_SETTINGS_DOC[0], SHARED_WORKSPACE_SETTINGS_DOC[1]),
            payload
          ).catch((err) => {
            console.warn('[Migration] Failed to migrate workspace settings:', err);
          })
        );
      }
    }

    if (!sharedBackupSnap?.exists() && legacyBackupSnap?.exists()) {
      const rawBackup = legacyBackupSnap.data() as {
        app?: string;
        schemaVersion?: number;
        exportedAt?: string;
        payloadJson?: string;
      };
      if (
        rawBackup.app === 'EkoNails' &&
        typeof rawBackup.payloadJson === 'string' &&
        rawBackup.payloadJson.length >= 2 &&
        rawBackup.payloadJson.length <= 900000
      ) {
        writeTasks.push(
          setDoc(
            doc(db, SHARED_WORKSPACE_BACKUP_DOC[0], SHARED_WORKSPACE_BACKUP_DOC[1]),
            {
              ownerId: uid,
              app: 'EkoNails',
              schemaVersion: Number(rawBackup.schemaVersion) || 1,
              exportedAt: clampStr(rawBackup.exportedAt || new Date().toISOString(), 40),
              payloadJson: rawBackup.payloadJson,
              updatedAt: serverTimestamp(),
            }
          ).catch((err) => {
            console.warn('[Migration] Failed to migrate workspace backup:', err);
          })
        );
      }
    }

    if (writeTasks.length > 0) {
      await Promise.all(writeTasks);
    }

    const nextMigratedUids = Array.from(new Set([...existingMigratedUids, uid])).slice(0, 30);
    await setDoc(
      adminStateRef,
      {
        migratedLegacyUids: nextMigratedUids,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    ).catch((err) => {
      console.warn('[Migration] Failed to persist migratedLegacyUids marker:', err);
    });

    try {
      localStorage.setItem(localFlagKey, '1');
    } catch {
      // ignore
    }

    return {
      migratedServices,
      migratedClients,
      migratedAppointments,
      migratedSettings,
    };
  } catch (err) {
    legacyMigrationRunInMemory.delete(uid);
    if (!isFirestoreOfflineError(err)) {
      console.warn('[Migration] Legacy workspace migration error:', err);
    }
    return emptyResult;
  }
}

export async function loadUserSettingsCloud(
  uid: string,
  fallbackTheme: 'light' | 'dark' = 'light'
): Promise<{ settings: UserSettings; migratedFromLegacy: boolean } | null> {
  ensureFirebaseInit();
  if (!db) return null;
  const sharedPath = `${SHARED_WORKSPACE_SETTINGS_DOC[0]}/${SHARED_WORKSPACE_SETTINGS_DOC[1]}`;
  try {
    const sharedSnap = await getDoc(
      doc(db, SHARED_WORKSPACE_SETTINGS_DOC[0], SHARED_WORKSPACE_SETTINGS_DOC[1])
    );
    if (sharedSnap.exists()) {
      const normalized = normalizeUserSettings(
        sharedSnap.data() as Partial<UserSettings>,
        uid,
        fallbackTheme
      );
      return {
        // Keep each admin's local light/dark theme preference per device
        settings: { ...normalized, theme: fallbackTheme },
        migratedFromLegacy: false,
      };
    }

    // Fallback: read legacy per-user settings for seamless migration into shared workspace_settings
    const legacyPrefsSnap = await getDoc(doc(db, 'users', uid, 'settings', 'preferences')).catch(
      () => null
    );
    if (legacyPrefsSnap?.exists()) {
      const normalized = normalizeUserSettings(
        legacyPrefsSnap.data() as Partial<UserSettings>,
        uid,
        fallbackTheme
      );
      return {
        settings: { ...normalized, theme: fallbackTheme },
        migratedFromLegacy: true,
      };
    }

    const legacySnap = await getDoc(doc(db, 'users', uid, 'profile', 'settings')).catch(() => null);
    if (legacySnap?.exists()) {
      const normalized = normalizeUserSettings(
        legacySnap.data() as Partial<UserSettings>,
        uid,
        fallbackTheme
      );
      return {
        settings: { ...normalized, theme: fallbackTheme },
        migratedFromLegacy: true,
      };
    }

    return null;
  } catch (error) {
    if (isFirestoreOfflineError(error)) {
      return null;
    }
    handleFirestoreError(error, OperationType.GET, sharedPath);
  }
}

export function subscribeUserSettingsCloud(
  uid: string,
  onSettings: (settings: UserSettings) => void,
  onError: (err: Error) => void,
  fallbackTheme: 'light' | 'dark' = 'light'
): () => void {
  ensureFirebaseInit();
  if (!db) return () => {};
  const sharedPath = `${SHARED_WORKSPACE_SETTINGS_DOC[0]}/${SHARED_WORKSPACE_SETTINGS_DOC[1]}`;
  return onSnapshot(
    doc(db, SHARED_WORKSPACE_SETTINGS_DOC[0], SHARED_WORKSPACE_SETTINGS_DOC[1]),
    (snap) => {
      if (!snap.exists()) return;
      const normalized = normalizeUserSettings(
        snap.data() as Partial<UserSettings>,
        uid,
        fallbackTheme
      );
      // Preserve device-local theme while syncing all shared business settings live
      onSettings({ ...normalized, theme: fallbackTheme });
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.GET, sharedPath);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export async function saveUserSettingsCloud(uid: string, settings: UserSettings): Promise<void> {
  ensureFirebaseInit();
  if (!db) return;
  const path = `${SHARED_WORKSPACE_SETTINGS_DOC[0]}/${SHARED_WORKSPACE_SETTINGS_DOC[1]}`;
  const payload = {
    ...buildCloudSettingsPayload(uid, settings),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(
      doc(db, SHARED_WORKSPACE_SETTINGS_DOC[0], SHARED_WORKSPACE_SETTINGS_DOC[1]),
      payload,
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveServiceCloud(uid: string, item: ServiceItem, isNew: boolean): Promise<void> {
  ensureFirebaseInit();
  if (!db) return;
  const path = `${SHARED_COLLECTIONS.services}/${item.id}`;
  const ref = doc(db, SHARED_COLLECTIONS.services, item.id);
  let shouldCreate = isNew;
  if (!shouldCreate) {
    try {
      const existingSnap = await getDoc(ref);
      shouldCreate = !existingSnap.exists();
    } catch {
      shouldCreate = false;
    }
  }
  const payload = buildServiceCloudPayload(uid, item, shouldCreate);
  try {
    await setDoc(ref, payload, { merge: !shouldCreate });
  } catch (error) {
    handleFirestoreError(error, shouldCreate ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteServiceCloud(_uid: string, serviceId: string): Promise<void> {
  ensureFirebaseInit();
  if (!db) return;
  const path = `${SHARED_COLLECTIONS.services}/${serviceId}`;
  try {
    await deleteDoc(doc(db, SHARED_COLLECTIONS.services, serviceId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveClientCloud(uid: string, client: Client, isNew: boolean): Promise<void> {
  ensureFirebaseInit();
  if (!db) return;
  const path = `${SHARED_COLLECTIONS.clients}/${client.id}`;
  const ref = doc(db, SHARED_COLLECTIONS.clients, client.id);
  let shouldCreate = isNew;
  try {
    const existingSnap = await getDoc(ref);
    shouldCreate = !existingSnap.exists();
  } catch {
    shouldCreate = isNew;
  }
  const payload = buildClientCloudPayload(uid, client, shouldCreate);
  try {
    await setDoc(ref, payload, { merge: !shouldCreate });
  } catch (error) {
    handleFirestoreError(error, shouldCreate ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteClientCloud(_uid: string, clientId: string): Promise<void> {
  ensureFirebaseInit();
  if (!db) return;
  const path = `${SHARED_COLLECTIONS.clients}/${clientId}`;
  try {
    await deleteDoc(doc(db, SHARED_COLLECTIONS.clients, clientId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveAppointmentCloud(uid: string, apt: Appointment, isNew: boolean): Promise<void> {
  ensureFirebaseInit();
  if (!db) return;
  const path = `${SHARED_COLLECTIONS.appointments}/${apt.id}`;
  const ref = doc(db, SHARED_COLLECTIONS.appointments, apt.id);
  let shouldCreate = isNew;
  if (!shouldCreate) {
    try {
      const existingSnap = await getDoc(ref);
      shouldCreate = !existingSnap.exists();
    } catch {
      shouldCreate = false;
    }
  }
  const payload = buildAppointmentCloudPayload(uid, apt, shouldCreate);
  try {
    await setDoc(ref, payload, { merge: !shouldCreate });
  } catch (error) {
    handleFirestoreError(error, shouldCreate ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteAppointmentCloud(_uid: string, aptId: string): Promise<void> {
  ensureFirebaseInit();
  if (!db) return;
  const path = `${SHARED_COLLECTIONS.appointments}/${aptId}`;
  try {
    await deleteDoc(doc(db, SHARED_COLLECTIONS.appointments, aptId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveExpenseCloud(
  uid: string,
  expense: SharedExpenseRecord,
  isNew: boolean
): Promise<void> {
  ensureFirebaseInit();
  if (!db) return;
  const path = `${SHARED_COLLECTIONS.expenses}/${expense.id}`;
  const ref = doc(db, SHARED_COLLECTIONS.expenses, expense.id);
  let shouldCreate = isNew;
  if (!shouldCreate) {
    try {
      const existingSnap = await getDoc(ref);
      shouldCreate = !existingSnap.exists();
    } catch {
      shouldCreate = false;
    }
  }
  const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(String(expense.date || '').trim())
    ? String(expense.date).trim()
    : new Date().toISOString().slice(0, 10);
  const validCategories = ['fuel', 'parking', 'taxi', 'transit', 'supplies', 'other'] as const;
  const safeCategory = validCategories.includes(expense.category) ? expense.category : 'other';
  const payload = {
    id: expense.id,
    ownerId: resolveSafeOwnerId(expense.ownerId, uid),
    date: safeDate,
    category: safeCategory,
    amount: Math.max(0, Math.min(100000, Number(expense.amount) || 0)),
    note: clampStr(expense.note, 300),
    ...(expense.appointmentId ? { appointmentId: clampStr(expense.appointmentId, 128) } : {}),
    updatedAt: serverTimestamp(),
    ...(shouldCreate ? { createdAt: serverTimestamp() } : {}),
  };
  try {
    await setDoc(ref, payload, { merge: !shouldCreate });
  } catch (error) {
    handleFirestoreError(error, shouldCreate ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteExpenseCloud(expenseId: string): Promise<void> {
  ensureFirebaseInit();
  if (!db) return;
  const path = `${SHARED_COLLECTIONS.expenses}/${expenseId}`;
  try {
    await deleteDoc(doc(db, SHARED_COLLECTIONS.expenses, expenseId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeSharedExpenses(
  onExpenses: (items: SharedExpenseRecord[]) => void,
  onError?: (err: Error) => void
): () => void {
  ensureFirebaseInit();
  if (!db) return () => {};
  const expensesPath = SHARED_COLLECTIONS.expenses;
  return onSnapshot(
    query(collection(db, expensesPath), orderBy('date', 'desc'), limit(1000)),
    (snap) => {
      onExpenses(
        snap.docs.map((d) => {
          const raw = d.data() as SharedExpenseRecord;
          return { ...raw, id: raw.id || d.id };
        })
      );
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, expensesPath);
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );
}

/**
 * Live real-time subscriptions to the SHARED top-level studio collections
 * (`services`, `clients`, `appointments`) — zero per-UID / ownerId filtering,
 * so Super Admin and all Admins always view and edit the exact same live data.
 */
export function subscribeUserCollections(
  _uid: string,
  handlers: {
    onServices: (items: ServiceItem[]) => void;
    onClients: (items: Client[]) => void;
    onAppointments: (items: Appointment[]) => void;
    onError: (err: Error) => void;
  }
): () => void {
  ensureFirebaseInit();
  if (!db) return () => {};

  const servicesPath = SHARED_COLLECTIONS.services;
  const clientsPath = SHARED_COLLECTIONS.clients;
  const aptsPath = SHARED_COLLECTIONS.appointments;

  const unsubServices = onSnapshot(
    query(collection(db, servicesPath), orderBy('sortOrder', 'asc'), limit(200)),
    (snap) => {
      const items = snap.docs
        .map((d) => {
          const raw = d.data() as ServiceItem;
          return { ...raw, id: raw.id || d.id };
        })
        .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
      handlers.onServices(items);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, servicesPath);
      } catch (wrapped) {
        handlers.onError(wrapped as Error);
      }
    }
  );

  const toIsoTimestamp = (value: unknown, fallbackIso: string): string => {
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
      return new Date(value).toISOString();
    }
    if (value && typeof value === 'object') {
      const maybeTs = value as { toDate?: () => Date; seconds?: number };
      if (typeof maybeTs.toDate === 'function') {
        try {
          return maybeTs.toDate().toISOString();
        } catch {
          // ignore
        }
      }
      if (typeof maybeTs.seconds === 'number' && Number.isFinite(maybeTs.seconds)) {
        return new Date(maybeTs.seconds * 1000).toISOString();
      }
    }
    return fallbackIso;
  };

  const unsubClients = onSnapshot(
    query(collection(db, clientsPath), orderBy('updatedAt', 'desc'), limit(1000)),
    (snap) => {
      const nowIso = new Date().toISOString();
      handlers.onClients(
        snap.docs.map((d) => {
          const raw = d.data() as Client & { createdAt?: unknown; updatedAt?: unknown };
          const pendingFallback = d.metadata.hasPendingWrites ? nowIso : '';
          return {
            ...raw,
            id: raw.id || d.id,
            createdAt: toIsoTimestamp(raw.createdAt, pendingFallback),
            updatedAt: toIsoTimestamp(raw.updatedAt, pendingFallback || nowIso),
          };
        })
      );
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, clientsPath);
      } catch (wrapped) {
        handlers.onError(wrapped as Error);
      }
    }
  );

  const unsubApts = onSnapshot(
    query(collection(db, aptsPath), orderBy('date', 'desc'), limit(1000)),
    (snap) => {
      handlers.onAppointments(
        snap.docs.map((d) => {
          const raw = d.data() as Appointment;
          return decodeAppointmentFromFirestore({
            ...raw,
            id: d.id || raw.id,
          });
        })
      );
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, aptsPath);
      } catch (wrapped) {
        handlers.onError(wrapped as Error);
      }
    }
  );

  return () => {
    unsubServices();
    unsubClients();
    unsubApts();
  };
}

/**
 * Saves a full JSON backup snapshot to Cloud Firestore at `ekonails_shared/workspace_backup`.
 * Shared across Super Admin and all authorized Admins on both Android APK and Web.
 */
export async function saveBackupCloud(
  uid: string,
  payload: EkoNailsBackupPayload
): Promise<{ updatedAtIso: string }> {
  ensureFirebaseInit();
  if (!db) {
    throw new Error('Firebase Firestore არ არის კონფიგურირებული.');
  }
  const path = `${SHARED_WORKSPACE_BACKUP_DOC[0]}/${SHARED_WORKSPACE_BACKUP_DOC[1]}`;
  const ref = doc(db, SHARED_WORKSPACE_BACKUP_DOC[0], SHARED_WORKSPACE_BACKUP_DOC[1]);
  const payloadJson = JSON.stringify(payload);
  if (payloadJson.length > 890000) {
    throw new Error('სარეზერვო ფაილი ზომაში ძალიან დიდია — გამოიყენეთ JSON ექსპორტი.');
  }

  let shouldCreate = false;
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
        ownerId: uid,
        app: 'EkoNails',
        schemaVersion: payload.schemaVersion,
        exportedAt: payload.exportedAt,
        payloadJson,
        updatedAt: serverTimestamp(),
      },
      { merge: !shouldCreate }
    );
    return { updatedAtIso: payload.exportedAt };
  } catch (error) {
    handleFirestoreError(error, shouldCreate ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

/**
 * Loads and validates the latest full JSON backup from Cloud Firestore
 * (`ekonails_shared/workspace_backup`, with seamless fallback to legacy `users/{uid}/backups/latest`).
 */
export async function loadBackupCloud(uid: string): Promise<EkoNailsBackupPayload | null> {
  ensureFirebaseInit();
  if (!db) return null;
  const path = `${SHARED_WORKSPACE_BACKUP_DOC[0]}/${SHARED_WORKSPACE_BACKUP_DOC[1]}`;
  try {
    let snap = await getDoc(
      doc(db, SHARED_WORKSPACE_BACKUP_DOC[0], SHARED_WORKSPACE_BACKUP_DOC[1])
    );
    if (!snap.exists()) {
      snap = await getDoc(doc(db, 'users', uid, 'backups', 'latest'));
    }
    if (!snap.exists()) return null;
    const data = snap.data() as { payloadJson?: unknown };
    if (typeof data.payloadJson !== 'string' || !data.payloadJson.trim()) {
      return null;
    }
    const parsed: unknown = JSON.parse(data.payloadJson);
    const validated = validateBackupPayload(parsed, uid);
    if (!validated.ok) {
      throw new Error(validated.error);
    }
    return validated.data;
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw new Error('ღრუბლის სარეზერვო ფაილი დაზიანებულია.');
    }
    handleFirestoreError(error, OperationType.GET, path);
  }
}
