import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLatestReleaseUrl,
  DEFAULT_GITHUB_REPO,
  getPlatformUpdatePolicy,
  isNativePlatformSafe,
  resolveEffectiveAppVersion,
} from './platform';

test('isNativePlatformSafe returns false by default outside a native runtime', () => {
  assert.equal(isNativePlatformSafe(), false);
});

test('isNativePlatformSafe returns true only when native check returns true', () => {
  assert.equal(isNativePlatformSafe(() => true), true);
  assert.equal(isNativePlatformSafe(() => false), false);
});

test('isNativePlatformSafe catches thrown errors and safely returns false', () => {
  assert.equal(
    isNativePlatformSafe(() => {
      throw new Error('Capacitor unavailable');
    }),
    false
  );
});

test('getPlatformUpdatePolicy disables auto-update checks, banner, modal, and check button on Web', () => {
  const webPolicy = getPlatformUpdatePolicy(false);
  assert.deepEqual(webPolicy, {
    enableAutoUpdateCheck: false,
    showUpdateBanner: false,
    showUpdateModal: false,
    showManualCheckButton: false,
    showWebUpToDateStatus: true,
    showAndroidApkDownloadLink: true,
  });
});

test('getPlatformUpdatePolicy enables full update flow on Native Android', () => {
  const nativePolicy = getPlatformUpdatePolicy(true);
  assert.deepEqual(nativePolicy, {
    enableAutoUpdateCheck: true,
    showUpdateBanner: true,
    showUpdateModal: true,
    showManualCheckButton: true,
    showWebUpToDateStatus: false,
    showAndroidApkDownloadLink: false,
  });
});

test('resolveEffectiveAppVersion returns the higher semver between VITE_APP_VERSION and stored OTA version', () => {
  assert.equal(DEFAULT_GITHUB_REPO, 'sarkmmg/ekonails');
  assert.equal(resolveEffectiveAppVersion('1.2.0', null), '1.2.0');
  assert.equal(resolveEffectiveAppVersion('1.2.0', '1.3.1'), '1.3.1');
  assert.equal(resolveEffectiveAppVersion('1.4.0', 'v1.3.9'), '1.4.0');
  assert.equal(resolveEffectiveAppVersion('v1.2.0', 'v1.2.5'), '1.2.5');
});

test('buildLatestReleaseUrl formats custom and default GitHub repos cleanly', () => {
  assert.equal(
    buildLatestReleaseUrl('myorg/ekonails'),
    'https://github.com/myorg/ekonails/releases/latest'
  );
  assert.equal(
    buildLatestReleaseUrl(' /myorg/ekonails/ '),
    'https://github.com/myorg/ekonails/releases/latest'
  );
  assert.equal(
    buildLatestReleaseUrl(''),
    `https://github.com/${DEFAULT_GITHUB_REPO}/releases/latest`
  );
  assert.equal(
    buildLatestReleaseUrl(undefined),
    `https://github.com/${DEFAULT_GITHUB_REPO}/releases/latest`
  );
});
