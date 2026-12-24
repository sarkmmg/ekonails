import { Capacitor } from '@capacitor/core';
import { Browser } from '@capacitor/browser';

export const DEFAULT_GITHUB_REPO = 'sarkmmg/ekonails';
export const OTA_VERSION_STORAGE_KEY = 'ekonails_ota_version';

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

/**
 * Opens an external URL reliably on native Android (via Capacitor Browser plugin with `_system` fallback)
 * and in a new browser tab on web.
 */
export async function openExternalUrl(url: string): Promise<void> {
  const cleanUrl = String(url || '').trim();
  if (!cleanUrl) return;
  if (isNativePlatformSafe()) {
    try {
      await Browser.open({ url: cleanUrl });
      return;
    } catch {
      // Fallback to _system / _blank if Browser plugin is unavailable
    }
    const opened = window.open(cleanUrl, '_system', 'noopener,noreferrer');
    if (!opened) {
      window.open(cleanUrl, '_blank', 'noopener,noreferrer');
    }
    return;
  }
  window.open(cleanUrl, '_blank', 'noopener,noreferrer');
}

function normalizeSemver(version?: string | null): string {
  return String(version || '').trim().replace(/^v/i, '');
}

export function compareSemverStrings(a: string, b: string): number {
  const pa = normalizeSemver(a)
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const pb = normalizeSemver(b)
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const na = pa[i] ?? 0;
    const nb = pb[i] ?? 0;
    if (na > nb) return 1;
    if (na < nb) return -1;
  }
  return 0;
}

/**
 * Returns the higher semver between the binary build version (`VITE_APP_VERSION`)
 * and the latest OTA-applied version saved in `localStorage` (`ekonails_ota_version`).
 */
export function resolveEffectiveAppVersion(
  envVersion?: string | null,
  storedOtaVersion?: string | null
): string {
  const base = normalizeSemver(envVersion) || '1.0.0';
  const ota = normalizeSemver(storedOtaVersion);
  if (!ota) return base;
  return compareSemverStrings(ota, base) > 0 ? ota : base;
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
