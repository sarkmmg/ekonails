import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCapgoDownloadOptions,
  cleanOtaSemver,
  extractDistZipFromRelease,
  extractSha256Hex,
} from './otaHelpers';
import { createDefaultSettings, DEFAULT_WA_AVATAR_API_KEY, DEFAULT_WA_AVATAR_API_URL } from '../data/sampleData';
import { normalizeUserSettings } from './settingsSync';

const SAMPLE_SHA256 = 'a1b2c3d4e5f60718293a4b5c6d7e8f90123456789abcdef0123456789abcdef0';

test('cleanOtaSemver strips leading v prefix for Capgo download version', () => {
  assert.equal(cleanOtaSemver('v1.0.26'), '1.0.26');
  assert.equal(cleanOtaSemver('V2.3.4'), '2.3.4');
  assert.equal(cleanOtaSemver('1.0.26'), '1.0.26');
  assert.equal(cleanOtaSemver('  v1.2.3  '), '1.2.3');
});

test('extractSha256Hex parses GitHub asset digest and raw 64-char hex', () => {
  assert.equal(extractSha256Hex(`sha256:${SAMPLE_SHA256.toUpperCase()}`), SAMPLE_SHA256);
  assert.equal(extractSha256Hex(SAMPLE_SHA256), SAMPLE_SHA256);
  assert.equal(extractSha256Hex('sha256:short'), null);
  assert.equal(extractSha256Hex(null), null);
});

test('extractDistZipFromRelease finds exact dist.zip asset URL, digest checksum, and clean version', () => {
  const extracted = extractDistZipFromRelease({
    tag_name: 'v1.0.26',
    assets: [
      {
        name: 'EkoNails-v1.0.26.apk',
        browser_download_url: 'https://github.com/org/repo/releases/download/v1.0.26/EkoNails-v1.0.26.apk',
        digest: 'sha256:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff',
      },
      {
        name: 'dist.zip',
        browser_download_url: 'https://github.com/org/repo/releases/download/v1.0.26/dist.zip',
        digest: `sha256:${SAMPLE_SHA256}`,
      },
    ],
  });

  assert.equal(
    extracted.url,
    'https://github.com/org/repo/releases/download/v1.0.26/dist.zip'
  );
  assert.equal(extracted.checksum, SAMPLE_SHA256);
  assert.equal(extracted.version, '1.0.26');
});

test('buildCapgoDownloadOptions emits clean semver and includes checksum when available', () => {
  const withChecksum = buildCapgoDownloadOptions({
    url: 'https://github.com/org/repo/releases/download/v1.0.26/dist.zip',
    version: 'v1.0.26',
    checksum: `sha256:${SAMPLE_SHA256}`,
  });

  assert.deepEqual(withChecksum, {
    url: 'https://github.com/org/repo/releases/download/v1.0.26/dist.zip',
    version: '1.0.26',
    checksum: SAMPLE_SHA256,
  });

  const withoutChecksum = buildCapgoDownloadOptions({
    url: 'https://github.com/org/repo/releases/download/v1.0.26/dist.zip',
    version: 'v1.0.26',
    checksum: null,
  });
  assert.deepEqual(withoutChecksum, {
    url: 'https://github.com/org/repo/releases/download/v1.0.26/dist.zip',
    version: '1.0.26',
  });
});

test('WhatsApp Avatar API defaults populate https://ekonails-app.onrender.com with no hardcoded secret key', () => {
  const defaults = createDefaultSettings();
  assert.equal(defaults.waAvatarApiUrl, DEFAULT_WA_AVATAR_API_URL);
  assert.equal(defaults.waAvatarApiKey, DEFAULT_WA_AVATAR_API_KEY);
  assert.equal(defaults.waAvatarApiUrl, 'https://ekonails-app.onrender.com');
  assert.equal(defaults.waAvatarApiKey, '');

  // Legacy empty stored settings migrate cleanly without hardcoded secret
  const migrated = normalizeUserSettings({ waAvatarApiUrl: '', waAvatarApiKey: '' });
  assert.equal(migrated.waAvatarApiUrl, 'https://ekonails-app.onrender.com');
  assert.equal(migrated.waAvatarApiKey, '');

  // Custom saved settings are preserved
  const custom = normalizeUserSettings({
    waAvatarApiUrl: 'https://custom-wa.example.com/',
    waAvatarApiKey: 'custom-secret',
  });
  assert.equal(custom.waAvatarApiUrl, 'https://custom-wa.example.com');
  assert.equal(custom.waAvatarApiKey, 'custom-secret');
});
