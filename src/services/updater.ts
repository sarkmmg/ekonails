import { CapacitorUpdater } from '@capgo/capacitor-updater';
import { UpdateCheckResult } from '../types';
import { LOCAL_CHANGELOG } from '../data/changelog';
import {
  normalizeReleaseTitle,
  normalizeVersion,
  ParsedReleaseNotes,
  parseReleaseNotes,
  ReleaseEntry,
} from '../utils/changelogParser';
import { evaluatePostUpdatePrompt } from '../utils/uiHelpers';
import {
  buildLatestReleaseUrl,
  compareSemverStrings,
  DEFAULT_GITHUB_REPO,
  isNativePlatformSafe,
  OTA_VERSION_STORAGE_KEY,
  resolveEffectiveAppVersion,
} from '../utils/platform';
import {
  buildCapgoDownloadOptions,
  cleanOtaSemver,
  extractDistZipFromRelease,
} from '../utils/otaHelpers';

const ENV_APP_VERSION = normalizeVersion(
  (import.meta.env.VITE_APP_VERSION as string | undefined) || '1.0.0'
);

export function getCurrentAppVersion(): string {
  let storedOta: string | null = null;
  try {
    storedOta = localStorage.getItem(OTA_VERSION_STORAGE_KEY);
  } catch {
    storedOta = null;
  }
  return resolveEffectiveAppVersion(ENV_APP_VERSION, storedOta);
}

export const CURRENT_APP_VERSION = getCurrentAppVersion();

const GITHUB_REPO =
  (import.meta.env.VITE_GITHUB_REPO as string | undefined) || DEFAULT_GITHUB_REPO;

export const LATEST_RELEASE_URL = buildLatestReleaseUrl(GITHUB_REPO);

export const LAST_SEEN_VERSION_KEY = 'ekonails_last_seen_version';
const CACHED_RELEASES_KEY = 'ekonails_cached_releases_v1';

export type OtaProgressStage = 'idle' | 'downloading' | 'installing' | 'reloading' | 'error';

export interface OtaProgressState {
  stage: OtaProgressStage;
  percent: number;
  errorMessage?: string;
}

interface GitHubReleaseApiItem {
  tag_name?: string;
  name?: string;
  published_at?: string;
  body?: string;
  html_url?: string;
  draft?: boolean;
  prerelease?: boolean;
  assets?: Array<{ name?: string; browser_download_url?: string; digest?: string | null }>;
}

export function compareSemver(a: string, b: string): number {
  return compareSemverStrings(a, b);
}

function mapGitHubReleaseToEntry(release: GitHubReleaseApiItem): ReleaseEntry {
  const currentVersion = getCurrentAppVersion();
  const rawTag = release.tag_name || `v${currentVersion}`;
  const version = cleanOtaSemver(rawTag);
  const apkAsset = release.assets?.find((a) => a.name?.toLowerCase().endsWith('.apk'));
  const distZip = extractDistZipFromRelease(release);
  const body = release.body || '';

  return {
    version,
    tagName: rawTag.startsWith('v') ? rawTag : `v${version}`,
    name: normalizeReleaseTitle(release.name, version),
    publishedAt: release.published_at || '',
    body,
    parsed: parseReleaseNotes(body),
    htmlUrl: release.html_url || `https://github.com/${GITHUB_REPO}/releases`,
    apkDownloadUrl:
      apkAsset?.browser_download_url ||
      release.html_url ||
      `https://github.com/${GITHUB_REPO}/releases/latest`,
    otaBundleUrl: distZip.url,
    otaChecksum: distZip.checksum,
    source: 'github',
  };
}

function normalizeReleaseEntry(entry: ReleaseEntry): ReleaseEntry {
  const version = normalizeVersion(entry.version || '1.0.0');
  const body = typeof entry.body === 'string' ? entry.body : '';
  return {
    ...entry,
    version,
    tagName: entry.tagName?.startsWith('v') ? entry.tagName : `v${version}`,
    name: normalizeReleaseTitle(entry.name, version),
    body,
    parsed: parseReleaseNotes(body),
  };
}

function readCachedReleases(): ReleaseEntry[] {
  try {
    const raw = localStorage.getItem(CACHED_RELEASES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ReleaseEntry[];
    return Array.isArray(parsed) ? parsed.map(normalizeReleaseEntry) : [];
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

const GENERIC_AUTO_RELEASE_LINES = new Set<string>([
  'აპლიკაციის ოპტიმიზაცია და ვიზუალური განახლება',
  'აპლიკაციის აწყობისა და განახლების სისტემის გაუმჯობესება',
  'უახლესი ფუნქციები და გაუმჯობესებები ხელმისაწვდომია',
]);

function isGenericOnlyParsedNotes(parsed: ParsedReleaseNotes | null | undefined): boolean {
  if (!parsed) return true;
  const all = [
    ...(parsed.added || []),
    ...(parsed.changed || []),
    ...(parsed.fixed || []),
    ...(parsed.uncategorized || []),
  ]
    .map((line) => line.trim())
    .filter(Boolean);
  if (all.length === 0) return true;
  return all.every((line) => GENERIC_AUTO_RELEASE_LINES.has(line));
}

function enrichReleaseWithLocalFallback(entry: ReleaseEntry, allowLatestFallback: boolean): ReleaseEntry {
  const normalized = normalizeReleaseEntry(entry);
  if (!isGenericOnlyParsedNotes(normalized.parsed)) {
    return normalized;
  }
  const exactLocal = LOCAL_CHANGELOG.find(
    (item) => normalizeVersion(item.version) === normalizeVersion(normalized.version)
  );
  const chosenLocal = exactLocal || (allowLatestFallback ? LOCAL_CHANGELOG[0] : null);
  if (!chosenLocal) return normalized;
  return {
    ...normalized,
    body: chosenLocal.body,
    parsed: chosenLocal.parsed,
  };
}

function mergeReleasesWithLocal(remote: ReleaseEntry[]): ReleaseEntry[] {
  const map = new Map<string, ReleaseEntry>();
  for (const item of remote) {
    const normalized = normalizeReleaseEntry(item);
    map.set(normalizeVersion(normalized.version), normalized);
  }
  for (const localItem of LOCAL_CHANGELOG) {
    const normalizedLocal = normalizeReleaseEntry(localItem);
    const key = normalizeVersion(normalizedLocal.version);
    const existing = map.get(key);
    if (!existing || isGenericOnlyParsedNotes(existing.parsed)) {
      map.set(
        key,
        existing
          ? {
              ...existing,
              body: normalizedLocal.body,
              parsed: normalizedLocal.parsed,
            }
          : normalizedLocal
      );
    }
  }
  const sorted = Array.from(map.values()).sort((a, b) => compareSemver(b.version, a.version));
  if (sorted.length > 0 && isGenericOnlyParsedNotes(sorted[0].parsed)) {
    sorted[0] = enrichReleaseWithLocalFallback(sorted[0], true);
  }
  return sorted;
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
  if (exact) return enrichReleaseWithLocalFallback(exact, true);

  const localExact = LOCAL_CHANGELOG.find((r) => normalizeVersion(r.version) === target);
  if (localExact) return localExact;

  const fallback = LOCAL_CHANGELOG[0];
  return {
    ...fallback,
    version: target,
    tagName: `v${target}`,
    name: `ეკოNail v${target}`,
  };
}

export function shouldShowPostUpdateModal(currentVersion = getCurrentAppVersion()): boolean {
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

export function markVersionAsSeen(version = getCurrentAppVersion()): void {
  try {
    localStorage.setItem(LAST_SEEN_VERSION_KEY, normalizeVersion(version));
  } catch {
    // Ignore storage errors
  }
}

/**
 * Notify @capgo/capacitor-updater that the current bundle booted cleanly so rollback is cancelled.
 */
export async function notifyOtaReady(): Promise<void> {
  if (!isNativePlatformSafe()) return;
  try {
    await CapacitorUpdater.notifyAppReady();
  } catch {
    // Non-native web runtime or plugin unavailable
  }
}

/**
 * Check latest GitHub Release for newer Android OTA web bundle (`dist.zip`) / APK.
 * Strictly restricted to Native Capacitor builds — returns no update without fetching on Web.
 */
export async function checkForAppUpdate(): Promise<UpdateCheckResult> {
  const checkedAt = new Date().toISOString();
  const emptyParsed = parseReleaseNotes('');
  const effectiveCurrent = getCurrentAppVersion();

  if (!isNativePlatformSafe()) {
    return {
      currentVersion: effectiveCurrent,
      latestVersion: effectiveCurrent,
      hasUpdate: false,
      releaseName: `ეკოNail v${effectiveCurrent}`,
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
        currentVersion: effectiveCurrent,
        latestVersion: effectiveCurrent,
        hasUpdate: false,
        releaseName: `ეკოNail v${effectiveCurrent}`,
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
    const mapped = enrichReleaseWithLocalFallback(mapGitHubReleaseToEntry(release), true);
    const hasUpdate = compareSemver(mapped.version, effectiveCurrent) > 0;

    return {
      currentVersion: effectiveCurrent,
      latestVersion: mapped.version,
      hasUpdate,
      releaseName: mapped.name,
      publishedAt: mapped.publishedAt,
      releaseNotes: mapped.body,
      parsedNotes: mapped.parsed,
      apkDownloadUrl:
        mapped.apkDownloadUrl || `https://github.com/${GITHUB_REPO}/releases/latest`,
      otaBundleUrl: mapped.otaBundleUrl ?? null,
      otaChecksum: mapped.otaChecksum ?? null,
      checkedAt,
    };
  } catch {
    return {
      currentVersion: effectiveCurrent,
      latestVersion: effectiveCurrent,
      hasUpdate: false,
      releaseName: `ეკოNail v${effectiveCurrent}`,
      publishedAt: '',
      releaseNotes: '',
      parsedNotes: emptyParsed,
      apkDownloadUrl: `https://github.com/${GITHUB_REPO}/releases/latest`,
      otaBundleUrl: null,
      checkedAt,
    };
  }
}

/**
 * Downloads and applies the `dist.zip` OTA bundle inside the native Android app
 * with live percentage progress updates and seamless reload.
 */
export async function applyOtaBundleWithProgress(
  url: string,
  version: string,
  onProgress: (state: OtaProgressState) => void,
  checksum?: string | null
): Promise<boolean> {
  if (!isNativePlatformSafe()) return false;

  let downloadListener: { remove: () => Promise<void> } | null = null;
  try {
    onProgress({ stage: 'downloading', percent: 0 });
    downloadListener = await CapacitorUpdater.addListener('updaterEvent', (event) => {
      if (event.type === 'download') {
        const percent = Math.max(0, Math.min(100, Math.round(event.data.percent || 0)));
        onProgress({ stage: 'downloading', percent });
      }
    });

    let resolvedUrl = url;
    let resolvedVersion = cleanOtaSemver(version);
    let resolvedChecksum = checksum ?? null;

    // If URL or SHA-256 checksum wasn't already extracted, fetch fresh GitHub release JSON
    if (!resolvedUrl || !resolvedChecksum) {
      try {
        const res = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases/latest`, {
          headers: { Accept: 'application/vnd.github+json' },
        });
        if (res.ok) {
          const release = (await res.json()) as GitHubReleaseApiItem;
          const fresh = extractDistZipFromRelease(release);
          if (!resolvedUrl && fresh.url) resolvedUrl = fresh.url;
          if (!resolvedVersion && fresh.version) resolvedVersion = fresh.version;
          if (!resolvedChecksum && fresh.checksum) resolvedChecksum = fresh.checksum;
        }
      } catch {
        // Proceed with existing URL/version if metadata refresh fails
      }
    }

    const downloadOptions = buildCapgoDownloadOptions({
      url: resolvedUrl,
      version: resolvedVersion,
      checksum: resolvedChecksum,
    });

    const bundle = await CapacitorUpdater.download(downloadOptions);

    onProgress({ stage: 'installing', percent: 100 });
    try {
      localStorage.setItem(OTA_VERSION_STORAGE_KEY, downloadOptions.version);
    } catch {
      // Ignore storage quota errors
    }

    onProgress({ stage: 'reloading', percent: 100 });
    await CapacitorUpdater.set(bundle);
    return true;
  } finally {
    if (downloadListener) {
      await downloadListener.remove().catch(() => {
        // Ignore listener cleanup errors
      });
    }
  }
}
