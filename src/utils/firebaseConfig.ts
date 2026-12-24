export interface FirebaseAppletConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  oAuthClientId?: string;
}

export interface FirebaseEnvVars {
  VITE_FIREBASE_API_KEY?: string;
  VITE_FIREBASE_AUTH_DOMAIN?: string;
  VITE_FIREBASE_PROJECT_ID?: string;
  VITE_FIREBASE_STORAGE_BUCKET?: string;
  VITE_FIREBASE_MESSAGING_SENDER_ID?: string;
  VITE_FIREBASE_APP_ID?: string;
  VITE_FIREBASE_DATABASE_ID?: string;
}

export interface ResolvedFirebaseConfig {
  config: FirebaseAppletConfig;
  source: 'env' | 'applet-json';
}

const PLACEHOLDER_API_KEYS = new Set([
  'MY_FIREBASE_API_KEY',
  'YOUR_FIREBASE_API_KEY',
  'MY_GOOGLE_MAPS_API_KEY',
  'YOUR_GOOGLE_MAPS_API_KEY',
]);

function cleanEnvValue(value?: string): string {
  return (value ?? '').trim();
}

export function isNonPlaceholderKey(value?: string): boolean {
  const cleaned = cleanEnvValue(value);
  return cleaned.length > 0 && !PLACEHOLDER_API_KEYS.has(cleaned);
}

/**
 * Resolves Firebase configuration with strict priority:
 * 1. Vite environment variables (VITE_FIREBASE_API_KEY, etc.) — used on Render & Android APK builds.
 * 2. Fallback to firebase-applet-config.json ONLY when VITE_FIREBASE_API_KEY is absent/empty.
 */
export function resolveFirebaseConfig(
  env: FirebaseEnvVars,
  fallbackJson: FirebaseAppletConfig
): ResolvedFirebaseConfig {
  const envApiKey = cleanEnvValue(env.VITE_FIREBASE_API_KEY);
  if (isNonPlaceholderKey(envApiKey)) {
    const projectId = cleanEnvValue(env.VITE_FIREBASE_PROJECT_ID);
    const authDomain =
      cleanEnvValue(env.VITE_FIREBASE_AUTH_DOMAIN) ||
      (projectId ? `${projectId}.firebaseapp.com` : '');
    const storageBucket = cleanEnvValue(env.VITE_FIREBASE_STORAGE_BUCKET) || undefined;
    const messagingSenderId = cleanEnvValue(env.VITE_FIREBASE_MESSAGING_SENDER_ID) || undefined;
    const appId = cleanEnvValue(env.VITE_FIREBASE_APP_ID);
    const sameProjectAsFallback = !projectId || projectId === fallbackJson.projectId;
    const firestoreDatabaseId =
      cleanEnvValue(env.VITE_FIREBASE_DATABASE_ID) ||
      (sameProjectAsFallback ? fallbackJson.firestoreDatabaseId : '') ||
      '(default)';

    return {
      source: 'env',
      config: {
        apiKey: envApiKey,
        authDomain,
        projectId,
        storageBucket,
        messagingSenderId,
        appId,
        firestoreDatabaseId,
      },
    };
  }

  return {
    source: 'applet-json',
    config: fallbackJson,
  };
}

export function resolveGoogleWebClientId(
  envClientId?: string,
  fallbackClientId?: string
): string {
  const fromEnv = cleanEnvValue(envClientId);
  if (isNonPlaceholderKey(fromEnv) && !fromEnv.startsWith('000000000000-')) {
    return fromEnv;
  }
  const fromFallback = cleanEnvValue(fallbackClientId);
  if (isNonPlaceholderKey(fromFallback) && !fromFallback.startsWith('000000000000-')) {
    return fromFallback;
  }
  return '';
}

export function extractFirebaseErrorCode(error: unknown): string | null {
  if (error && typeof error === 'object' && 'code' in error) {
    const rawCode = (error as { code?: unknown }).code;
    if (typeof rawCode === 'string' && rawCode.trim().length > 0) {
      return rawCode.trim();
    }
  }
  return null;
}

export function isNativeGoogleCancelError(error: unknown): boolean {
  const code = extractFirebaseErrorCode(error);
  if (code === 'USER_CANCELLED' || code === 'auth/popup-closed-by-user') {
    return true;
  }
  const msg = error instanceof Error ? error.message : String(error ?? '');
  return /cancel|USER_CANCELLED|dismissed/i.test(msg);
}

export function isRestrictedPopupBrowser(userAgent?: string): boolean {
  const ua =
    typeof userAgent === 'string'
      ? userAgent
      : typeof navigator !== 'undefined' && typeof navigator.userAgent === 'string'
        ? navigator.userAgent
        : '';
  if (!ua) return false;

  // Tesla car browser (QtCarBrowser / Tesla)
  if (/Tesla|QtCarBrowser/i.test(ua)) return true;

  // Social / messaging in-app browsers and Android WebViews where popups stall or are blocked
  if (
    /FBAN|FBAV|FB_IAB|FBIOS|Messenger|Instagram|Line\/|TikTok|BytedanceWebview|Musical_ly|Snapchat|Twitter|wv\)|;\s*wv\b/i.test(
      ua
    )
  ) {
    return true;
  }

  // Embedded iOS WebView (AppleWebKit without Safari or known standalone iOS browsers)
  if (
    /(iPhone|iPad|iPod).*AppleWebKit/i.test(ua) &&
    !/Safari|CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua)
  ) {
    return true;
  }

  return false;
}

export function shouldFallbackToRedirect(error: unknown): boolean {
  const code = extractFirebaseErrorCode(error);
  if (
    code === 'USER_CANCELLED' ||
    code === 'auth/unauthorized-domain' ||
    code === 'auth/network-request-failed' ||
    code === 'auth/account-exists-with-different-credential'
  ) {
    return false;
  }
  if (
    code === 'auth/popup-blocked' ||
    code === 'auth/popup-closed-by-user' ||
    code === 'auth/cancelled-popup-request' ||
    code === 'auth/operation-not-supported-in-this-environment' ||
    code === 'auth/web-storage-unsupported' ||
    code === 'auth/internal-error'
  ) {
    return true;
  }
  const msg = error instanceof Error ? error.message : String(error ?? '');
  return /popup|Cross-Origin-Opener-Policy|blocked|not supported|initial state/i.test(msg);
}

const PERMISSION_DENIED_KA =
  'შენახვის უფლება შეზღუდულია — სცადეთ თავიდან ან განაახლეთ გვერდი';

export function formatFriendlyFirestoreOrAuthErrorKa(
  error: unknown,
  fallbackKa = 'მოთხოვნის შესრულება ვერ მოხერხდა. სცადეთ კიდევ ერთხელ.'
): string {
  const code = extractFirebaseErrorCode(error);
  if (code === 'permission-denied' || code === 'firestore/permission-denied') {
    return PERMISSION_DENIED_KA;
  }
  if (code === 'unavailable' || code === 'auth/network-request-failed') {
    return 'ინტერნეტთან კავშირი დროებით შეწყდა. შეამოწმეთ კავშირი და სცადეთ თავიდან.';
  }

  const raw =
    error instanceof Error
      ? error.message.trim()
      : typeof error === 'string'
        ? error.trim()
        : error && typeof error === 'object' && 'message' in error
          ? String((error as { message?: unknown }).message ?? '').trim()
          : '';
  if (!raw) return fallbackKa;

  // Never show raw JSON blobs (e.g. FirestoreErrorInfo or "Firestore Error: {...}") directly to users
  const jsonStart = raw.indexOf('{');
  const jsonEnd = raw.lastIndexOf('}');
  if (jsonStart !== -1 && jsonEnd > jsonStart) {
    const candidate = raw.slice(jsonStart, jsonEnd + 1);
    try {
      const parsed = JSON.parse(candidate) as { error?: string; code?: string };
      const inner = `${String(parsed?.code || '')} ${String(parsed?.error || '')}`.toLowerCase();
      if (
        inner.includes('permission-denied') ||
        inner.includes('permission') ||
        inner.includes('insufficient')
      ) {
        return PERMISSION_DENIED_KA;
      }
      if (inner.includes('offline') || inner.includes('network') || inner.includes('unavailable')) {
        return 'ინტერნეტთან კავშირი დროებით შეწყდა. სცადეთ რამდენიმე წამში.';
      }
    } catch {
      // Fall through to friendly fallback
    }
    return fallbackKa;
  }

  if (/permission[-_\s]?denied|missing or insufficient permissions/i.test(raw)) {
    return PERMISSION_DENIED_KA;
  }

  return raw;
}

export function formatFirebaseAuthError(error: unknown): string {
  const code = extractFirebaseErrorCode(error);
  const rawMsg = error instanceof Error ? error.message : '';

  if (code === 'auth/missing-google-client-id') {
    return 'Android-ზე Google-ით შესვლისთვის საჭიროა VITE_GOOGLE_OAUTH_CLIENT_ID კონფიგურაცია.';
  }
  if (code === 'USER_CANCELLED' || code === 'auth/popup-closed-by-user') {
    return 'Google-ით შესვლა გაუქმდა.';
  }
  if (code === 'auth/unauthorized-domain') {
    return `ეს დომენი არ არის დამატებული Firebase Authorized Domains-ში (${code})`;
  }
  if (code === 'auth/network-request-failed') {
    return `ინტერნეტთან კავშირის შეცდომა (${code})`;
  }
  if (/DEVELOPER_ERROR|10:|SHA-?1|No credentials available/i.test(rawMsg)) {
    return 'Android Google ავტორიზაციის კონფიგურაციის შეცდომა (შეამოწმეთ SHA-1 და Web Client ID Firebase-ში).';
  }
  if (!code) {
    return rawMsg && !rawMsg.trim().startsWith('{')
      ? `Google-ით შესვლა ვერ შესრულდა: ${rawMsg.slice(0, 120)}`
      : 'Google-ით შესვლა გაუქმდა ან ვერ შესრულდა.';
  }
  return `Google-ით შესვლა ვერ შესრულდა (${code})`;
}

export function isClientMapsKeyConfigured(key?: string): boolean {
  return isNonPlaceholderKey(key);
}
