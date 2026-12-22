import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
} from 'firebase/firestore';
import {
  CustomerProfile,
  PublicAiConfig,
  PublicBooking,
  PublicBookingSource,
  PublicBookingStatus,
  PublicPortfolioCategory,
  PublicPortfolioItem,
  PublicPost,
  PublicSiteSettings,
  ServiceItem,
  TelegramConfig,
} from '../types';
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
  sanitizePublicAiConfig,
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
 * Recognizes SUPER_ADMIN_EMAIL (`sarkmmg@gmail.com`) immediately BEFORE any Firestore read.
 * Regular customers or transient Firestore errors are safely caught so login is NEVER blocked.
 */
export async function checkAndLoadAdminAccess(
  userEmail: string | null | undefined,
  _emailVerified = false
): Promise<AdminAccessCheckResult> {
  const cleanEmail = (userEmail || '').trim().toLowerCase();
  const isSuper = Boolean(cleanEmail && cleanEmail === SUPER_ADMIN_EMAIL);

  if (!cleanEmail) {
    return { isAdmin: false, isSuperAdmin: false, emails: [] };
  }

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
  saveCachedPublicSiteSettings(sanitized);
  if (!db) return sanitized;
  const path = 'config/site_settings';
  try {
    await setDoc(
      doc(db, 'config', 'site_settings'),
      {
        showPricesOnPublicSite: sanitized.showPricesOnPublicSite,
        allowGuestBooking: sanitized.allowGuestBooking,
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

export function subscribeSharedGeminiModel(
  onModel: (model: string) => void,
  onError?: (err: Error) => void
): () => void {
  const { db } = getFirebaseInstances();
  if (!db) {
    onModel(loadStoredGeminiModel());
    return () => {};
  }
  return onSnapshot(
    doc(db, 'ekonails_shared', 'state'),
    (snap) => {
      if (!snap.exists()) {
        const cached = loadStoredGeminiModel();
        onModel(cached || GEMINI_MODEL_AUTO);
        return;
      }
      const data = snap.data();
      const next = saveStoredGeminiModel(data?.geminiModel);
      onModel(next);
    },
    (err) => {
      onModel(loadStoredGeminiModel());
      if (isFirestoreOfflineError(err)) return;
      if (onError) onError(err as Error);
    }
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
      },
      { merge: true }
    );
    return sanitized;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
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
    query(collection(db, path), limit(60)),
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
  let shouldCreate = isNew;
  if (!shouldCreate) {
    try {
      const existingSnap = await getDoc(ref);
      shouldCreate = !existingSnap.exists();
    } catch {
      shouldCreate = false;
    }
  }
  const convertedImg = convertExternalImageUrl(item.imageUrl);
  const safeImageUrl = convertedImg.ok ? convertedImg.url : '';
  const payload = {
    id: item.id,
    title: clampStr(item.title.trim() || 'ნამუშევარი', 140),
    category: item.category,
    description: clampStr(item.description.trim(), 500),
    imageUrl: clampStr(safeImageUrl, 500000),
    isSample: Boolean(item.isSample),
    sortOrder: Math.max(-1000000, Math.min(1000000, Math.round(Number(item.sortOrder) || 0))),
    updatedAt: serverTimestamp(),
    ...(shouldCreate ? { createdAt: serverTimestamp() } : {}),
  };
  try {
    await setDoc(ref, payload, { merge: !shouldCreate });
  } catch (error) {
    handleFirestoreError(error, shouldCreate ? OperationType.CREATE : OperationType.UPDATE, path);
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
  const q = onlyPublished
    ? query(collection(db, path), where('published', '==', true), limit(40))
    : query(collection(db, path), limit(60));

  return onSnapshot(
    q,
    (snap) => {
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
    },
    (err) => {
      if (onError) onError(err as Error);
    }
  );
}

export async function savePublicPostCloud(post: PublicPost, isNew: boolean): Promise<void> {
  const { db } = getFirebaseInstances();
  if (!db) return;
  const path = `public_posts/${post.id}`;
  const ref = doc(db, 'public_posts', post.id);
  let shouldCreate = isNew;
  if (!shouldCreate) {
    try {
      const existingSnap = await getDoc(ref);
      shouldCreate = !existingSnap.exists();
    } catch {
      shouldCreate = false;
    }
  }
  const convertedPostImg = post.imageUrl ? convertExternalImageUrl(post.imageUrl) : null;
  const safeImageUrl = convertedPostImg?.ok ? convertedPostImg.url : '';
  const payload = {
    id: post.id,
    title: clampStr(post.title.trim() || 'სიახლე', 180),
    body: clampStr(post.body.trim() || '...', 4000),
    imageUrl: clampStr(safeImageUrl, 500000),
    published: Boolean(post.published),
    authorName: clampStr((post.authorName || '').trim() || 'ეკოNail', 80),
    updatedAt: serverTimestamp(),
    ...(shouldCreate ? { createdAt: serverTimestamp() } : {}),
  };
  try {
    await setDoc(ref, payload, { merge: !shouldCreate });
  } catch (error) {
    handleFirestoreError(error, shouldCreate ? OperationType.CREATE : OperationType.UPDATE, path);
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
    query(collection(db, path), limit(60)),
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

export async function loadCustomerProfileCloud(uid: string): Promise<CustomerProfile | null> {
  const { db } = getFirebaseInstances();
  if (!db || !uid) return null;
  try {
    const snap = await getDoc(doc(db, 'customer_profiles', uid));
    if (!snap.exists()) return null;
    const data = snap.data();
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
      photoURL: typeof data.photoURL === 'string' ? data.photoURL : '',
      registeredVia:
        data.registeredVia === 'email' || data.registeredVia === 'google'
          ? data.registeredVia
          : undefined,
      createdAt: timestampToIso(data.createdAt),
      updatedAt: timestampToIso(data.updatedAt),
    };
  } catch (error) {
    // Never break login if Firestore customer_profiles read fails transiently
    console.warn(`[CustomerProfile] read failed for customer_profiles/${uid}:`, error);
    return null;
  }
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
    query(collection(db, path), limit(200)),
    (snap) => {
      const profiles: CustomerProfile[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          uid: String(data.uid || d.id),
          email: String(data.email || ''),
          name: String(data.name || ''),
          phone: String(data.phone || ''),
          city: String(data.city || 'თბილისი'),
          district: String(data.district || ''),
          address: String(data.address || ''),
          note: typeof data.note === 'string' ? data.note : '',
          customAvatar: typeof data.customAvatar === 'string' ? data.customAvatar : '',
          photoURL: typeof data.photoURL === 'string' ? data.photoURL : '',
          registeredVia:
            data.registeredVia === 'email' || data.registeredVia === 'google'
              ? data.registeredVia
              : undefined,
          createdAt: timestampToIso(data.createdAt),
          updatedAt: timestampToIso(data.updatedAt),
        };
      });
      onProfiles(profiles);
    },
    (err) => {
      if (onError) onError(err as Error);
    }
  );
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
    photoURL: safePhotoUrl,
    ...(safeRegisteredVia ? { registeredVia: safeRegisteredVia } : {}),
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
        photoURL: cleanProfile.photoURL || '',
        ...(safeRegisteredVia ? { registeredVia: safeRegisteredVia } : {}),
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

function mapPublicBookingDoc(id: string, data: Record<string, unknown>): PublicBooking {
  const status = (['pending', 'confirmed', 'completed', 'rejected', 'cancelled'].includes(
    String(data.status)
  )
    ? data.status
    : 'pending') as PublicBookingStatus;
  const source: PublicBookingSource =
    data.source === 'ai_chat' ? 'ai_chat' : 'web_form';
  const isGuest =
    typeof data.isGuest === 'boolean' ? data.isGuest : String(data.userId || '') === 'guest';
  return {
    id: String(data.id || id),
    userId: String(data.userId || ''),
    userEmail: String(data.userEmail || ''),
    customerName: String(data.customerName || ''),
    customerPhone: String(data.customerPhone || ''),
    serviceId: String(data.serviceId || ''),
    serviceName: String(data.serviceName || 'ჯერ არ ვიცი'),
    servicePrice: Number(data.servicePrice) || 0,
    date: String(data.date || ''),
    time: String(data.time || ''),
    timeUnknown: Boolean(data.timeUnknown),
    city: String(data.city || 'თბილისი'),
    district: String(data.district || ''),
    address: String(data.address || ''),
    note: String(data.note || ''),
    status,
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
  return onSnapshot(
    query(collection(db, path), where('userId', '==', uid), limit(50)),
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
    query(collection(db, path), limit(100)),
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
  const cleanBooking: PublicBooking = {
    ...booking,
    customerName: clampStr(booking.customerName.trim() || 'მომხმარებელი', 120),
    customerPhone: clampStr(normalizedPhone.formatted, 30),
    userEmail: clampStr(booking.userEmail.trim().toLowerCase(), 160),
    serviceId: clampStr(booking.serviceId, 128),
    serviceName: clampStr(booking.serviceName.trim() || 'ჯერ არ ვიცი', 140),
    servicePrice: Math.max(0, Math.min(10000, Number(booking.servicePrice) || 0)),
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
  status: PublicBookingStatus
): Promise<void> {
  const { db } = getFirebaseInstances();
  if (!db) return;
  const path = `public_bookings/${bookingId}`;
  try {
    await setDoc(
      doc(db, 'public_bookings', bookingId),
      {
        status,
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
