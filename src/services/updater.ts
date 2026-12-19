import { UpdateCheckResult } from '../types';

export const CURRENT_APP_VERSION =
  (import.meta.env.VITE_APP_VERSION as string | undefined) || '2.4.1';
const GITHUB_REPO =
  (import.meta.env.VITE_GITHUB_REPO as string | undefined) || 'ekonails/ekonails-android';

export function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const na = pa[i] ?? 0;
    const nb = pb[i] ?? 0;
    if (na > nb) return 1;
    if (na < nb) return -1;
  }
  return 0;
}

interface CapacitorUpdaterPlugin {
  notifyAppReady: () => Promise<void>;
  download: (opts: { url: string; version: string }) => Promise<{ id: string }>;
  set: (opts: { id: string }) => Promise<void>;
}

function getCapacitorUpdater(): CapacitorUpdaterPlugin | null {
  const win = window as unknown as {
    Capacitor?: {
      isNativePlatform?: () => boolean;
      Plugins?: { CapacitorUpdater?: CapacitorUpdaterPlugin };
    };
  };
  if (!win.Capacitor?.isNativePlatform?.()) return null;
  return win.Capacitor.Plugins?.CapacitorUpdater || null;
}

/**
 * Notify @capgo/capacitor-updater that the current bundle booted cleanly so rollback is cancelled.
 */
export async function notifyOtaReady(): Promise<void> {
  try {
    const updater = getCapacitorUpdater();
    if (updater) {
      await updater.notifyAppReady();
    }
  } catch {
    // Non-native web runtime
  }
}

/**
 * Check latest GitHub Release for newer Android APK / OTA web bundle.
 */
export async function checkForAppUpdate(): Promise<UpdateCheckResult> {
  const checkedAt = new Date().toISOString();
  try {
    const res = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json' },
    });

    if (!res.ok) {
      return {
        currentVersion: CURRENT_APP_VERSION,
        latestVersion: CURRENT_APP_VERSION,
        hasUpdate: false,
        releaseNotes: '',
        apkDownloadUrl: `https://github.com/${GITHUB_REPO}/releases/latest`,
        otaBundleUrl: null,
        checkedAt,
        error: res.status === 404 ? undefined : `GitHub API (${res.status})`,
      };
    }

    const release = (await res.json()) as {
      tag_name?: string;
      body?: string;
      html_url?: string;
      assets?: Array<{ name?: string; browser_download_url?: string }>;
    };

    const latestVersion = (release.tag_name || CURRENT_APP_VERSION).replace(/^v/i, '');
    const hasUpdate = compareSemver(latestVersion, CURRENT_APP_VERSION) > 0;
    const apkAsset = release.assets?.find((a) => a.name?.toLowerCase().endsWith('.apk'));
    const otaAsset = release.assets?.find((a) => a.name?.toLowerCase() === 'dist.zip');

    return {
      currentVersion: CURRENT_APP_VERSION,
      latestVersion,
      hasUpdate,
      releaseNotes: release.body || '',
      apkDownloadUrl: apkAsset?.browser_download_url || release.html_url || `https://github.com/${GITHUB_REPO}/releases/latest`,
      otaBundleUrl: otaAsset?.browser_download_url || null,
      checkedAt,
    };
  } catch {
    return {
      currentVersion: CURRENT_APP_VERSION,
      latestVersion: CURRENT_APP_VERSION,
      hasUpdate: false,
      releaseNotes: '',
      apkDownloadUrl: `https://github.com/${GITHUB_REPO}/releases/latest`,
      otaBundleUrl: null,
      checkedAt,
    };
  }
}

export async function applyOtaBundle(url: string, version: string): Promise<boolean> {
  const updater = getCapacitorUpdater();
  if (!updater) return false;
  const bundle = await updater.download({ url, version });
  await updater.set({ id: bundle.id });
  return true;
}
