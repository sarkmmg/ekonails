import { Capacitor } from '@capacitor/core';

export const DEFAULT_GITHUB_REPO = 'ekonails/ekonails-android';

/**
 * Safely detects whether the app is running inside a Native Capacitor container (Android/iOS)
 * vs. a standard web browser. Wrapped in try/catch so web runtimes always return `false`.
 */
export function isNativePlatformSafe(
  nativeCheck: () => boolean = () => Capacitor.isNativePlatform()
): boolean {
  try {
    return nativeCheck() === true;
  } catch {
    return false;
  }
}

export interface PlatformUpdatePolicy {
  enableAutoUpdateCheck: boolean;
  showUpdateBanner: boolean;
  showUpdateModal: boolean;
  showManualCheckButton: boolean;
  showWebUpToDateStatus: boolean;
  showAndroidApkDownloadLink: boolean;
}

/**
 * Pure update-UX policy separating Native Android (GitHub Release / OTA flow)
 * from Web deployments (automatically up-to-date on Render).
 */
export function getPlatformUpdatePolicy(isNative: boolean): PlatformUpdatePolicy {
  if (isNative) {
    return {
      enableAutoUpdateCheck: true,
      showUpdateBanner: true,
      showUpdateModal: true,
      showManualCheckButton: true,
      showWebUpToDateStatus: false,
      showAndroidApkDownloadLink: false,
    };
  }

  return {
    enableAutoUpdateCheck: false,
    showUpdateBanner: false,
    showUpdateModal: false,
    showManualCheckButton: false,
    showWebUpToDateStatus: true,
    showAndroidApkDownloadLink: true,
  };
}

/**
 * Builds the canonical GitHub Releases latest page URL for manual Android APK downloads.
 */
export function buildLatestReleaseUrl(repo?: string): string {
  const cleaned = (repo || '').trim().replace(/^\/+|\/+$/g, '');
  const resolved = cleaned || DEFAULT_GITHUB_REPO;
  return `https://github.com/${resolved}/releases/latest`;
}
