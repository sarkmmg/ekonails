export type NativeAdminGateState = 'web' | 'loading' | 'locked' | 'unlocked';

export const NATIVE_UNAUTHORIZED_ADMIN_ERROR =
  'ამ Google ანგარიშს არ აქვს ადმინისტრატორის წვდომა.';

export interface NativeAdminGateInput {
  isNativeApp: boolean;
  authLoading: boolean;
  hasFirebaseUser: boolean;
  adminAccessResolved: boolean;
  isAuthorizedAdmin: boolean;
}

/**
 * Pure state machine governing the Android APK Admin Lock Screen.
 * - On regular web browsers (`!isNativeApp`), returns `'web'` (public site & protected web admin flow).
 * - On native Android APK (`isNativeApp`), NEVER unlocks until Firebase auth has resolved AND
 *   the signed-in Google account is confirmed as an authorized admin (`sarkmmg@gmail.com` or `config/admins`).
 */
export function resolveNativeAdminGateState(input: NativeAdminGateInput): NativeAdminGateState {
  if (!input.isNativeApp) {
    return 'web';
  }
  if (input.authLoading) {
    return 'loading';
  }
  if (!input.hasFirebaseUser) {
    return 'locked';
  }
  if (!input.adminAccessResolved) {
    return 'loading';
  }
  return input.isAuthorizedAdmin ? 'unlocked' : 'locked';
}

/**
 * Determines whether background Firestore subscriptions (public or admin) are allowed to attach.
 * On native Android APK, ZERO Firestore data may be fetched or subscribed until an authorized Admin is confirmed.
 */
export function canStartNativeFirestoreSync(input: NativeAdminGateInput): boolean {
  if (!input.isNativeApp) {
    return true;
  }
  return resolveNativeAdminGateState(input) === 'unlocked';
}
