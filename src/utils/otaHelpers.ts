export interface GitHubReleaseAssetLike {
  name?: string;
  browser_download_url?: string;
  digest?: string | null;
}

export interface GitHubReleaseLike {
  tag_name?: string;
  body?: string;
  assets?: GitHubReleaseAssetLike[];
}

export interface ExtractedDistZipAsset {
  url: string | null;
  checksum: string | null;
  version: string;
}

const SHA256_EXACT_REGEX = /^(?:sha256:)?([a-f0-9]{64})$/i;
const BODY_DIST_ZIP_SHA256_REGEX =
  /(?:dist\.zip[^\n]{0,80}|sha-?256[^\n]{0,40})([a-f0-9]{64})/i;

/**
 * Strips any leading 'v' prefix so Capgo receives a clean semver string (e.g. '1.0.26').
 */
export function cleanOtaSemver(tagOrVersion: string): string {
  return String(tagOrVersion || '')
    .trim()
    .replace(/^v+/i, '');
}

/**
 * Normalizes a SHA-256 hex digest (e.g. GitHub Release asset `digest: "sha256:..."`)
 * into the 64-char lowercase hex string expected by @capgo/capacitor-updater v9.
 */
export function extractSha256Hex(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const match = raw.trim().match(SHA256_EXACT_REGEX);
  return match ? match[1].toLowerCase() : null;
}

export function extractDistZipChecksumFromBody(body: string | null | undefined): string | null {
  if (typeof body !== 'string' || !body.trim()) return null;
  const match = body.match(BODY_DIST_ZIP_SHA256_REGEX);
  return match ? match[1].toLowerCase() : null;
}

/**
 * Locates the exact `dist.zip` asset download URL and SHA-256 digest from GitHub Release JSON.
 */
export function extractDistZipFromRelease(release: GitHubReleaseLike): ExtractedDistZipAsset {
  const assets = Array.isArray(release.assets) ? release.assets : [];
  const exactAsset =
    assets.find((a) => a.name === 'dist.zip') ||
    assets.find((a) => a.name?.toLowerCase() === 'dist.zip');

  const rawUrl = exactAsset?.browser_download_url?.trim() || '';
  const url = /^https:\/\//i.test(rawUrl) ? rawUrl : null;
  const checksum =
    extractSha256Hex(exactAsset?.digest) || extractDistZipChecksumFromBody(release.body);

  return {
    url,
    checksum,
    version: cleanOtaSemver(release.tag_name || ''),
  };
}

export interface CapgoDownloadPayload {
  url: string;
  version: string;
  checksum?: string;
}

export function buildCapgoDownloadOptions(params: {
  url: string;
  version: string;
  checksum?: string | null;
}): CapgoDownloadPayload {
  const cleanUrl = String(params.url || '').trim();
  const cleanVersion = cleanOtaSemver(params.version);
  const cleanChecksum = extractSha256Hex(params.checksum);

  return {
    url: cleanUrl,
    version: cleanVersion,
    ...(cleanChecksum ? { checksum: cleanChecksum } : {}),
  };
}
