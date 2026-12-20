import { UpdateCheckResult } from '../types';
import { LOCAL_CHANGELOG } from '../data/changelog';
import {
  normalizeVersion,
  parseReleaseNotes,
  ReleaseEntry,
} from '../utils/changelogParser';
import { evaluatePostUpdatePrompt } from '../utils/uiHelpers';
import {
  buildLatestReleaseUrl,
  DEFAULT_GITHUB_REPO,
  isNativePlatformSafe,
} from '../utils/platform';

export const CURRENT_APP_VERSION = normalizeVersion(
  (import.meta.env.VITE_APP_VERSION as string | undefined) || '1.0.0'
);
const GITHUB_REPO =
  (import.meta.env.VITE_GITHUB_REPO as string | undefined) || DEFAULT_GITHUB_REPO;

export const LATEST_RELEASE_URL = buildLatestReleaseUrl(GITHUB_REPO);

export const LAST_SEEN_VERSION_KEY = 'ekonails_last_seen_version';
const CACHED_RELEASES_KEY = 'ekonails_cached_releases_v1';

interface GitHubReleaseApiItem {
  tag_name?: string;
  name?: string;
  published_at?: string;
  body?: string;
  html_url?: string;
  draft?: boolean;
  prerelease?: boolean;
  assets?: Array<{ name?: string; browser_download_url?: string }>;
}

export function compareSemver(a: string, b: string): number {
  const pa = normalizeVersion(a)
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const pb = normalizeVersion(b)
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

function mapGitHubReleaseToEntry(release: GitHubReleaseApiItem): ReleaseEntry {
  const rawTag = release.tag_name || `v${CURRENT_APP_VERSION}`;
  const version = normalizeVersion(rawTag);
  const apkAsset = release.assets?.find((a) => a.name?.toLowerCase().endsWith('.apk'));
  const otaAsset = release.assets?.find((a) => a.name?.toLowerCase() === 'dist.zip');
  const body = release.body || '';

  return {
    version,
    tagName: rawTag.startsWith('v') ? rawTag : `v${version}`,
    name: release.name?.trim() || `EkoNails v${version}`,
    publishedAt: release.published_at || '',
    body,
    parsed: parseReleaseNotes(body),
    htmlUrl: release.html_url || `https://github.com/${GITHUB_REPO}/releases`,
    apkDownloadUrl:
      apkAsset?.browser_download_url ||
      release.html_url ||
      `https://github.com/${GITHUB_REPO}/releases/latest`,
    otaBundleUrl: otaAsset?.browser_download_url || null,
    source: 'github',
  };
}

function readCachedReleases(): ReleaseEntry[] {
  try {
    const raw = localStorage.getItem(CACHED_RELEASES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ReleaseEntry[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeCachedReleases(releases: ReleaseEntry[]): void {
  try {
    localStorage.setItem(CACHED_RELEASES_KEY, JSON.stringify(releases));
  } catch {
    // Ignore quota errors
  }
}

function mergeReleasesWithLocal(remote: ReleaseEntry[]): ReleaseEntry[] {
  const map = new Map<string, ReleaseEntry>();
  for (const item of remote) {
    map.set(normalizeVersion(item.version), item);
  }
  for (const localItem of LOCAL_CHANGELOG) {
    const key = normalizeVersion(localItem.version);
    if (!map.has(key)) {
      map.set(key, localItem);
    }
  }
  return Array.from(map.values()).sort((a, b) => compareSemver(b.version, a.version));
}

export function getLocalOrCachedReleases(): ReleaseEntry[] {
  const cached = readCachedReleases();
  return mergeReleasesWithLocal(cached);
}

/**
 * Fetch up to 10 recent releases from GitHub Releases API, falling back cleanly
 * to cached / local Georgian changelog entries when offline or unavailable.
 */
export async function fetchReleaseHistory(
  perPage = 10
): Promise<{ releases: ReleaseEntry[]; source: 'github' | 'local' }> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { releases: getLocalOrCachedReleases(), source: 'local' };
  }

  try {
    const res = await fetch(
      `https://api.github.com/repos/${GITHUB_REPO}/releases?per_page=${perPage}`,
      {
        headers: { Accept: 'application/vnd.github+json' },
      }
    );

    if (!res.ok) {
      return { releases: getLocalOrCachedReleases(), source: 'local' };
    }

    const rawList = (await res.json()) as GitHubReleaseApiItem[];
    if (!Array.isArray(rawList) || rawList.length === 0) {
      return { releases: getLocalOrCachedReleases(), source: 'local' };
    }

    const remoteEntries = rawList
      .filter((r) => !r.draft && Boolean(r.tag_name))
      .map(mapGitHubReleaseToEntry);

    if (remoteEntries.length === 0) {
      return { releases: getLocalOrCachedReleases(), source: 'local' };
    }

    writeCachedReleases(remoteEntries);
    return {
      releases: mergeReleasesWithLocal(remoteEntries),
      source: 'github',
    };
  } catch {
    return { releases: getLocalOrCachedReleases(), source: 'local' };
  }
}

export function getReleaseForVersion(
  version: string,
  releases: ReleaseEntry[] = getLocalOrCachedReleases()
): ReleaseEntry {
  const target = normalizeVersion(version);
  const exact = releases.find((r) => normalizeVersion(r.version) === target);
  if (exact) return exact;

  const localExact = LOCAL_CHANGELOG.find((r) => normalizeVersion(r.version) === target);
  if (localExact) return localExact;

  // Fallback to newest local changelog entry with current version tag
  const fallback = LOCAL_CHANGELOG[0];
  return {
    ...fallback,
    version: target,
    tagName: `v${target}`,
    name: `EkoNails v${target}`,
  };
}

export function shouldShowPostUpdateModal(currentVersion = CURRENT_APP_VERSION): boolean {
  try {
    const lastSeen = localStorage.getItem(LAST_SEEN_VERSION_KEY);
    const decision = evaluatePostUpdatePrompt(lastSeen, currentVersion);
    if (decision.shouldPersistSilently) {
      localStorage.setItem(LAST_SEEN_VERSION_KEY, decision.normalizedCurrent);
    }
    return decision.shouldShow;
  } catch {
    return false;
  }
}

export function markVersionAsSeen(version = CURRENT_APP_VERSION): void {
  try {
    localStorage.setItem(LAST_SEEN_VERSION_KEY, normalizeVersion(version));
  } catch {
    // Ignore storage errors
  }
}

interface CapacitorUpdaterPlugin {
  notifyAppReady: () => Promise<void>;
  download: (opts: { url: string; version: string }) => Promise<{ id: string }>;
  set: (opts: { id: string }) => Promise<void>;
}

function getCapacitorUpdater(): CapacitorUpdaterPlugin | null {
  if (!isNativePlatformSafe()) return null;
  const win = window as unknown as {
    Capacitor?: {
      Plugins?: { CapacitorUpdater?: CapacitorUpdaterPlugin };
    };
  };
  return win.Capacitor?.Plugins?.CapacitorUpdater || null;
}

/**
 * Notify @capgo/capacitor-updater that the current bundle booted cleanly so rollback is cancelled.
 */
export async function notifyOtaReady(): Promise<void> {
  if (!isNativePlatformSafe()) return;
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
 * Check latest GitHub Release for newer Android APK / OTA web bundle and parse its Release Notes.
 * Strictly restricted to Native Capacitor builds — returns no update without fetching on Web.
 */
export async function checkForAppUpdate(): Promise<UpdateCheckResult> {
  const checkedAt = new Date().toISOString();
  const emptyParsed = parseReleaseNotes('');

  if (!isNativePlatformSafe()) {
    return {
      currentVersion: CURRENT_APP_VERSION,
      latestVersion: CURRENT_APP_VERSION,
      hasUpdate: false,
      releaseName: `EkoNails v${CURRENT_APP_VERSION}`,
      publishedAt: '',
      releaseNotes: '',
      parsedNotes: emptyParsed,
      apkDownloadUrl: LATEST_RELEASE_URL,
      otaBundleUrl: null,
      checkedAt,
    };
  }

  try {
    const res = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json' },
    });

    if (!res.ok) {
      return {
        currentVersion: CURRENT_APP_VERSION,
        latestVersion: CURRENT_APP_VERSION,
        hasUpdate: false,
        releaseName: `EkoNails v${CURRENT_APP_VERSION}`,
        publishedAt: '',
        releaseNotes: '',
        parsedNotes: emptyParsed,
        apkDownloadUrl: `https://github.com/${GITHUB_REPO}/releases/latest`,
        otaBundleUrl: null,
        checkedAt,
        error: res.status === 404 ? undefined : `GitHub API (${res.status})`,
      };
    }

    const release = (await res.json()) as GitHubReleaseApiItem;
    const mapped = mapGitHubReleaseToEntry(release);
    const hasUpdate = compareSemver(mapped.version, CURRENT_APP_VERSION) > 0;

    return {
      currentVersion: CURRENT_APP_VERSION,
      latestVersion: mapped.version,
      hasUpdate,
      releaseName: mapped.name,
      publishedAt: mapped.publishedAt,
      releaseNotes: mapped.body,
      parsedNotes: mapped.parsed,
      apkDownloadUrl:
        mapped.apkDownloadUrl || `https://github.com/${GITHUB_REPO}/releases/latest`,
      otaBundleUrl: mapped.otaBundleUrl ?? null,
      checkedAt,
    };
  } catch {
    return {
      currentVersion: CURRENT_APP_VERSION,
      latestVersion: CURRENT_APP_VERSION,
      hasUpdate: false,
      releaseName: `EkoNails v${CURRENT_APP_VERSION}`,
      publishedAt: '',
      releaseNotes: '',
      parsedNotes: emptyParsed,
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
