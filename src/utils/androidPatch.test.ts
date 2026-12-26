import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildMainActivityJava,
  extractPackageName,
  patchAndroidManifestXml,
  patchAndroidProject,
} from '../../scripts/patch-android-native.mjs';

const SAMPLE_MANIFEST = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">

    <uses-permission android:name="android.permission.INTERNET" />

    <application
        android:allowBackup="true"
        android:label="@string/app_name">
        <activity android:name=".MainActivity" android:exported="true" />
    </application>
</manifest>
`;

const SAMPLE_MAIN_ACTIVITY = `package ge.ekonails.app;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {}
`;

test('patchAndroidManifestXml injects fine/coarse GPS, audio, camera permissions, and optional features idempotently while preserving existing permissions', () => {
  const sampleWithNotifs = SAMPLE_MANIFEST.replace(
    '<uses-permission android:name="android.permission.INTERNET" />',
    '<uses-permission android:name="android.permission.INTERNET" />\n    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />'
  );
  const once = patchAndroidManifestXml(sampleWithNotifs);
  assert.ok(once.includes('android.permission.POST_NOTIFICATIONS'));
  assert.ok(once.includes('android.permission.ACCESS_COARSE_LOCATION'));
  assert.ok(once.includes('android.permission.ACCESS_FINE_LOCATION'));
  assert.ok(once.includes('android.permission.RECORD_AUDIO'));
  assert.ok(once.includes('android.permission.CAMERA'));
  assert.ok(once.includes('android.hardware.location.gps'));
  assert.ok(once.includes('<uses-feature android:name="android.hardware.camera" android:required="false" />'));
  assert.ok(once.indexOf('android.permission.CAMERA') < once.indexOf('<application'));

  const twice = patchAndroidManifestXml(once);
  assert.equal(twice, once);
});

test('extractPackageName reads package declaration with fallback', () => {
  assert.equal(extractPackageName(SAMPLE_MAIN_ACTIVITY), 'ge.ekonails.app');
  assert.equal(extractPackageName('public class MainActivity {}'), 'ge.ekonails.app');
});

test('buildMainActivityJava includes native WindowInsets, WebView Camera PermissionRequest flow, and SocialLogin bridge', () => {
  const java = buildMainActivityJava('ge.ekonails.app');
  assert.ok(java.includes('package ge.ekonails.app;'));
  assert.ok(java.includes('implements ModifiedMainActivityForSocialLoginPlugin'));
  assert.ok(java.includes('ViewCompat.setOnApplyWindowInsetsListener'));
  assert.ok(java.includes('WindowInsetsCompat.Type.systemBars()'));
  assert.ok(java.includes('WindowInsetsCompat.Type.ime()'));
  assert.ok(java.includes('WindowInsetsCompat.CONSUMED'));
  assert.ok(java.includes('extends BridgeActivity'));
  assert.ok(java.includes('new BridgeWebChromeClient(getBridge())'));
  assert.ok(java.includes('PermissionRequest.RESOURCE_VIDEO_CAPTURE'));
  assert.ok(java.includes('PermissionRequest.RESOURCE_AUDIO_CAPTURE'));
  assert.ok(java.includes('Manifest.permission.CAMERA'));
  assert.ok(java.includes('ActivityCompat.requestPermissions'));
  assert.ok(java.includes('super.onPermissionRequest(request);'));
  assert.ok(java.includes('pending.grant(pending.getResources());'));
  assert.ok(java.includes('GoogleProvider.REQUEST_AUTHORIZE_GOOGLE_MIN'));
  assert.ok(java.includes('handleGoogleLoginIntent(requestCode, data)'));
});

test('patchAndroidProject patches temporary android folder end-to-end and is idempotent', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ekonails-android-test-'));
  try {
    const mainDir = path.join(tmpDir, 'android', 'app', 'src', 'main');
    const javaDir = path.join(mainDir, 'java', 'ge', 'ekonails', 'app');
    fs.mkdirSync(javaDir, { recursive: true });
    fs.writeFileSync(path.join(mainDir, 'AndroidManifest.xml'), SAMPLE_MANIFEST, 'utf8');
    fs.writeFileSync(path.join(javaDir, 'MainActivity.java'), SAMPLE_MAIN_ACTIVITY, 'utf8');

    const first = patchAndroidProject(tmpDir);
    assert.deepEqual(first, {
      manifestPatched: true,
      mainActivityPatched: true,
      gradlePatched: false,
    });

    const manifestAfter = fs.readFileSync(path.join(mainDir, 'AndroidManifest.xml'), 'utf8');
    const javaAfter = fs.readFileSync(path.join(javaDir, 'MainActivity.java'), 'utf8');
    assert.ok(manifestAfter.includes('android.permission.ACCESS_FINE_LOCATION'));
    assert.ok(manifestAfter.includes('android.permission.RECORD_AUDIO'));
    assert.ok(manifestAfter.includes('android.permission.CAMERA'));
    assert.ok(manifestAfter.includes('android:name="android.hardware.camera"'));
    assert.ok(javaAfter.includes('WindowInsetsCompat.Type.systemBars()'));
    assert.ok(javaAfter.includes('PermissionRequest.RESOURCE_VIDEO_CAPTURE'));
    assert.ok(javaAfter.includes('ModifiedMainActivityForSocialLoginPlugin'));

    const second = patchAndroidProject(tmpDir);
    assert.deepEqual(second, {
      manifestPatched: false,
      mainActivityPatched: false,
      gradlePatched: false,
    });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
