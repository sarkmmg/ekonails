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
  getDocFromServer,
  setDoc,
  deleteDoc,
  collection,
  query,
  where,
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

export async function loadUserSettingsCloud(
  uid: string,
  fallbackTheme: 'light' | 'dark' = 'light'
): Promise<{ settings: UserSettings; migratedFromLegacy: boolean } | null> {
  ensureFirebaseInit();
  if (!db) return null;
  const prefsPath = `users/${uid}/settings/preferences`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'settings', 'preferences'));
    if (snap.exists()) {
      return {
        settings: normalizeUserSettings(snap.data() as Partial<UserSettings>, uid, fallbackTheme),
        migratedFromLegacy: false,
      };
    }

    // Fallback: check legacy path users/{uid}/profile/settings for seamless migration
    const legacySnap = await getDoc(doc(db, 'users', uid, 'profile', 'settings'));
    if (legacySnap.exists()) {
      return {
        settings: normalizeUserSettings(
          legacySnap.data() as Partial<UserSettings>,
          uid,
          fallbackTheme
        ),
        migratedFromLegacy: true,
      };
    }

    return null;
  } catch (error) {
    if (isFirestoreOfflineError(error)) {
      return null;
    }
    handleFirestoreError(error, OperationType.GET, prefsPath);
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
  const prefsPath = `users/${uid}/settings/preferences`;
  return onSnapshot(
    doc(db, 'users', uid, 'settings', 'preferences'),
    (snap) => {
      if (!snap.exists()) return;
      onSettings(normalizeUserSettings(snap.data() as Partial<UserSettings>, uid, fallbackTheme));
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.GET, prefsPath);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export async function saveUserSettingsCloud(uid: string, settings: UserSettings): Promise<void> {
  ensureFirebaseInit();
  if (!db) return;
  const path = `users/${uid}/settings/preferences`;
  const payload = {
    ...buildCloudSettingsPayload(uid, settings),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'users', uid, 'settings', 'preferences'), payload, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveServiceCloud(uid: string, item: ServiceItem, isNew: boolean): Promise<void> {
  ensureFirebaseInit();
  if (!db) return;
  const path = `users/${uid}/services/${item.id}`;
  const ref = doc(db, 'users', uid, 'services', item.id);
  let shouldCreate = isNew;
  if (!shouldCreate) {
    try {
      const existingSnap = await getDoc(ref);
      shouldCreate = !existingSnap.exists();
    } catch {
      shouldCreate = false;
    }
  }
  const rawImg = typeof item.imageUrl === 'string' ? item.imageUrl.trim() : '';
  const convertedImg = rawImg ? convertExternalImageUrl(rawImg) : null;
  const safeImageUrl = convertedImg?.ok ? clampStr(convertedImg.url, 200000) : '';
  const payload = {
    id: item.id,
    ownerId: uid,
    name: clampStr(item.name.trim() || 'ახალი სერვისი', 120),
    durationMinutes: Math.max(5, Math.min(600, Number(item.durationMinutes) || 30)),
    bufferMinutes: Math.max(0, Math.min(120, Number(item.bufferMinutes) || 0)),
    price: Math.max(0, Math.min(5000, Number(item.price) || 0)),
    sortOrder: Math.max(-1000000, Math.min(1000000, Number(item.sortOrder) || 0)),
    imageUrl: safeImageUrl,
    updatedAt: serverTimestamp(),
    ...(shouldCreate ? { createdAt: serverTimestamp() } : {}),
  };
  try {
    await setDoc(ref, payload, { merge: !shouldCreate });
  } catch (error) {
    handleFirestoreError(error, shouldCreate ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteServiceCloud(uid: string, serviceId: string): Promise<void> {
  ensureFirebaseInit();
  if (!db) return;
  const path = `users/${uid}/services/${serviceId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'services', serviceId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveClientCloud(uid: string, client: Client, isNew: boolean): Promise<void> {
  ensureFirebaseInit();
  if (!db) return;
  const path = `users/${uid}/clients/${client.id}`;
  const ref = doc(db, 'users', uid, 'clients', client.id);
  let shouldCreate = isNew;
  try {
    const existingSnap = await getDoc(ref);
    shouldCreate = !existingSnap.exists();
  } catch {
    shouldCreate = isNew;
  }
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

  const payload = {
    id: client.id,
    ownerId: uid,
    name: clampStr(client.name.trim() || 'მომხმარებელი', 120),
    phone: clampStr(client.phone, 40),
    city: clampStr(client.city.trim() || 'თბილისი', 80),
    district: clampStr(client.district, 80),
    street: clampStr(client.street, 160),
    apartment: clampStr(client.apartment, 80),
    accessNotes: clampStr(client.accessNotes, 300),
    nailNotes: clampStr(client.nailNotes, 500),
    lat: clampCoord(client.lat, 40, 44, 41.7151),
    lng: clampCoord(client.lng, 39, 47, 44.8271),
    status: client.status,
    lastVisitDate: /^\d{4}-\d{2}-\d{2}$/.test(client.lastVisitDate) ? client.lastVisitDate : '',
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
    ...(shouldCreate ? { createdAt: serverTimestamp() } : {}),
  };
  try {
    await setDoc(ref, payload, { merge: !shouldCreate });
  } catch (error) {
    handleFirestoreError(error, shouldCreate ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteClientCloud(uid: string, clientId: string): Promise<void> {
  ensureFirebaseInit();
  if (!db) return;
  const path = `users/${uid}/clients/${clientId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'clients', clientId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveAppointmentCloud(uid: string, apt: Appointment, isNew: boolean): Promise<void> {
  ensureFirebaseInit();
  if (!db) return;
  const path = `users/${uid}/appointments/${apt.id}`;
  const ref = doc(db, 'users', uid, 'appointments', apt.id);
  let shouldCreate = isNew;
  if (!shouldCreate) {
    try {
      const existingSnap = await getDoc(ref);
      shouldCreate = !existingSnap.exists();
    } catch {
      shouldCreate = false;
    }
  }
  const encoded = encodeAppointmentForFirestore(apt);

  const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(String(apt.date || '').trim())
    ? String(apt.date).trim()
    : new Date().toISOString().slice(0, 10);
  const safeTravelSource = apt.travelSource === 'live' ? 'live' : 'offline';
  const safeTransportMode =
    apt.transportMode === 'taxi' || apt.transportMode === 'transit' ? apt.transportMode : 'car';
  const safeStatus =
    apt.status === 'completed' || apt.status === 'cancelled' ? apt.status : 'scheduled';

  const payload = {
    id: apt.id,
    ownerId: uid,
    clientId: clampStr(apt.clientId, 128),
    clientName: clampStr(apt.clientName.trim() || 'მომხმარებელი', 120),
    clientPhone: clampStr(apt.clientPhone, 40),
    city: clampStr(apt.city.trim() || 'თბილისი', 80),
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
    ...(shouldCreate ? { createdAt: serverTimestamp() } : {}),
  };
  try {
    await setDoc(ref, payload, { merge: !shouldCreate });
  } catch (error) {
    handleFirestoreError(error, shouldCreate ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteAppointmentCloud(uid: string, aptId: string): Promise<void> {
  ensureFirebaseInit();
  if (!db) return;
  const path = `users/${uid}/appointments/${aptId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'appointments', aptId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeUserCollections(
  uid: string,
  handlers: {
    onServices: (items: ServiceItem[]) => void;
    onClients: (items: Client[]) => void;
    onAppointments: (items: Appointment[]) => void;
    onError: (err: Error) => void;
  }
): () => void {
  ensureFirebaseInit();
  if (!db) return () => {};

  const servicesPath = `users/${uid}/services`;
  const clientsPath = `users/${uid}/clients`;
  const aptsPath = `users/${uid}/appointments`;

  const unsubServices = onSnapshot(
    query(collection(db, servicesPath), where('ownerId', '==', uid), limit(100)),
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as ServiceItem)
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
    query(collection(db, clientsPath), where('ownerId', '==', uid), limit(300)),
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
    query(collection(db, aptsPath), where('ownerId', '==', uid), limit(500)),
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
 * Saves a full JSON backup snapshot to Cloud Firestore at `users/{uid}/backups/latest`.
 * Works reliably on both Android APK and Web whenever the user is signed into Firebase Auth.
 */
export async function saveBackupCloud(
  uid: string,
  payload: EkoNailsBackupPayload
): Promise<{ updatedAtIso: string }> {
  ensureFirebaseInit();
  if (!db) {
    throw new Error('Firebase Firestore არ არის კონფიგურირებული.');
  }
  const path = `users/${uid}/backups/latest`;
  const ref = doc(db, 'users', uid, 'backups', 'latest');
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
 * Loads and validates the latest full JSON backup from Cloud Firestore (`users/{uid}/backups/latest`).
 */
export async function loadBackupCloud(uid: string): Promise<EkoNailsBackupPayload | null> {
  ensureFirebaseInit();
  if (!db) return null;
  const path = `users/${uid}/backups/latest`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'backups', 'latest'));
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
