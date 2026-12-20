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
    const firestoreDatabaseId = cleanEnvValue(env.VITE_FIREBASE_DATABASE_ID) || '(default)';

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

export function shouldFallbackToRedirect(error: unknown): boolean {
  const code = extractFirebaseErrorCode(error);
  return code === 'auth/popup-blocked' || code === 'auth/cancelled-popup-request';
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
    return rawMsg
      ? `Google-ით შესვლა ვერ შესრულდა: ${rawMsg.slice(0, 120)}`
      : 'Google-ით შესვლა გაუქმდა ან ვერ შესრულდა.';
  }
  return `Google-ით შესვლა ვერ შესრულდა (${code})`;
}

export function isClientMapsKeyConfigured(key?: string): boolean {
  return isNonPlaceholderKey(key);
}
