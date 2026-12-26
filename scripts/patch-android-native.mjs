import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const REQUIRED_MANIFEST_ENTRIES = [
  {
    key: 'android.permission.ACCESS_COARSE_LOCATION',
    xml: '    <uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />',
  },
  {
    key: 'android.permission.ACCESS_FINE_LOCATION',
    xml: '    <uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />',
  },
  {
    key: 'android.permission.POST_NOTIFICATIONS',
    xml: '    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />',
  },
  {
    key: 'android.permission.RECORD_AUDIO',
    xml: '    <uses-permission android:name="android.permission.RECORD_AUDIO" />',
  },
  {
    key: 'android.permission.MODIFY_AUDIO_SETTINGS',
    xml: '    <uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />',
  },
  {
    key: 'android.permission.CAMERA',
    xml: '    <uses-permission android:name="android.permission.CAMERA" />',
  },
  {
    key: 'android.hardware.location.gps',
    xml: '    <uses-feature android:name="android.hardware.location.gps" android:required="false" />',
  },
  {
    key: 'android:name="android.hardware.camera"',
    xml: '    <uses-feature android:name="android.hardware.camera" android:required="false" />',
  },
];

/**
 * Idempotently injects required Android permissions (fine/coarse GPS location,
 * notifications, microphone/audio for voice assistant, camera for QR scanner)
 * into AndroidManifest.xml right before <application>.
 */
export function patchAndroidManifestXml(xml) {
  const missingEntries = REQUIRED_MANIFEST_ENTRIES.filter((entry) => !xml.includes(entry.key));
  if (missingEntries.length === 0) {
    return xml;
  }

  const block = `${missingEntries.map((e) => e.xml).join('\n')}\n\n    <application`;
  if (xml.includes('<application')) {
    return xml.replace(/[ \t]*<application/, block);
  }
  if (xml.includes('</manifest>')) {
    return xml.replace(
      '</manifest>',
      `${missingEntries.map((e) => e.xml).join('\n')}\n</manifest>`
    );
  }
  return xml;
}

/**
 * Updates versionCode and versionName in android/app/build.gradle cleanly.
 */
export function patchAndroidBuildGradle(gradleSource, { versionCode, versionName } = {}) {
  let updated = gradleSource;
  const parsedCode = Number.parseInt(String(versionCode ?? ''), 10);
  if (Number.isInteger(parsedCode) && parsedCode >= 1 && parsedCode <= 2100000000) {
    updated = updated.replace(/(\bversionCode\s+)\d+/, `$1${parsedCode}`);
  }
  const cleanName = String(versionName ?? '').trim().replace(/^v/i, '');
  if (cleanName && /^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?$/.test(cleanName)) {
    updated = updated.replace(/(\bversionName\s+)(["'])[^"']*\2/, `$1"${cleanName}"`);
  }
  return updated;
}

/**
 * Generates MainActivity.java with:
 * 1. Native WindowInsetsCompat padding on android.R.id.content so WebView never goes
 *    underneath Android 15+ status bar, camera cutout, bottom system navigation bar, or IME keyboard.
 * 2. BridgeWebChromeClient.onPermissionRequest with strict request.getOrigin() validation
 *    and runtime CAMERA permission flow for WebView getUserMedia (QR scanner), while
 *    delegating microphone-only (RESOURCE_AUDIO_CAPTURE) and other requests cleanly to super.
 * 3. ModifiedMainActivityForSocialLoginPlugin implementation so native Google Sign-In
 *    with Calendar/Drive scopes completes reliably without external browser redirects.
 */
export function buildMainActivityJava(packageName) {
  return `package ${packageName};

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.webkit.PermissionRequest;
import android.webkit.WebView;
import androidx.annotation.NonNull;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginHandle;
import ee.forgr.capacitor.social.login.GoogleProvider;
import ee.forgr.capacitor.social.login.ModifiedMainActivityForSocialLoginPlugin;
import ee.forgr.capacitor.social.login.SocialLoginPlugin;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

public class MainActivity extends BridgeActivity implements ModifiedMainActivityForSocialLoginPlugin {

    private static final int REQUEST_WEBVIEW_CAMERA_PERMISSION = 41021;
    private PermissionRequest pendingWebPermissionRequest = null;

    private boolean isAllowedWebOrigin(Uri origin) {
        if (origin == null) {
            return false;
        }
        String scheme = origin.getScheme();
        String host = origin.getHost();
        if (scheme == null || host == null) {
            return false;
        }
        String cleanScheme = scheme.toLowerCase(Locale.ROOT);
        String cleanHost = host.toLowerCase(Locale.ROOT);
        if ("localhost".equals(cleanHost) || "127.0.0.1".equals(cleanHost)) {
            return "https".equals(cleanScheme) || "http".equals(cleanScheme) || "capacitor".equals(cleanScheme);
        }
        return "https".equals(cleanScheme) && "ekonails.onrender.com".equals(cleanHost);
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        View contentView = findViewById(android.R.id.content);
        if (contentView != null) {
            ViewCompat.setOnApplyWindowInsetsListener(contentView, (v, windowInsets) -> {
                Insets systemBars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
                int bottomPadding = Math.max(systemBars.bottom, ime.bottom);
                v.setPadding(systemBars.left, systemBars.top, systemBars.right, bottomPadding);
                return WindowInsetsCompat.CONSUMED;
            });
            ViewCompat.requestApplyInsets(contentView);
        }

        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            webView.setWebChromeClient(new BridgeWebChromeClient(getBridge()) {
                @Override
                public void onPermissionRequest(final PermissionRequest request) {
                    if (request == null) {
                        return;
                    }
                    if (!isAllowedWebOrigin(request.getOrigin())) {
                        runOnUiThread(() -> {
                            try {
                                request.deny();
                            } catch (IllegalStateException ignored) {
                                // Request was already cancelled by WebView
                            }
                        });
                        return;
                    }
                    String[] resources = request.getResources();
                    boolean wantsCamera = false;
                    boolean wantsAudio = false;
                    if (resources != null) {
                        for (String resource : resources) {
                            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)) {
                                wantsCamera = true;
                            } else if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) {
                                wantsAudio = true;
                            }
                        }
                    }

                    // Preserve existing Capacitor microphone (RESOURCE_AUDIO_CAPTURE) and other permission flows
                    if (!wantsCamera) {
                        super.onPermissionRequest(request);
                        return;
                    }

                    List<String> missingPermissions = new ArrayList<>();
                    if (
                        ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.CAMERA) !=
                        PackageManager.PERMISSION_GRANTED
                    ) {
                        missingPermissions.add(Manifest.permission.CAMERA);
                    }
                    if (
                        wantsAudio &&
                        ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO) !=
                        PackageManager.PERMISSION_GRANTED
                    ) {
                        missingPermissions.add(Manifest.permission.RECORD_AUDIO);
                    }

                    runOnUiThread(() -> {
                        if (missingPermissions.isEmpty()) {
                            try {
                                request.grant(resources);
                            } catch (IllegalStateException ignored) {
                                // Request was already cancelled by WebView
                            }
                            return;
                        }

                        if (pendingWebPermissionRequest != null) {
                            try {
                                pendingWebPermissionRequest.deny();
                            } catch (IllegalStateException ignored) {
                                // Ignore stale permission request
                            }
                        }
                        pendingWebPermissionRequest = request;
                        ActivityCompat.requestPermissions(
                            MainActivity.this,
                            missingPermissions.toArray(new String[0]),
                            REQUEST_WEBVIEW_CAMERA_PERMISSION
                        );
                    });
                }
            });
        }
    }

    @Override
    public void onRequestPermissionsResult(
        int requestCode,
        @NonNull String[] permissions,
        @NonNull int[] grantResults
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);

        if (requestCode == REQUEST_WEBVIEW_CAMERA_PERMISSION) {
            final PermissionRequest pending = pendingWebPermissionRequest;
            pendingWebPermissionRequest = null;
            if (pending != null) {
                boolean allGranted = grantResults.length > 0;
                for (int result : grantResults) {
                    if (result != PackageManager.PERMISSION_GRANTED) {
                        allGranted = false;
                        break;
                    }
                }
                final boolean canGrant =
                    allGranted &&
                    ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) ==
                    PackageManager.PERMISSION_GRANTED;

                runOnUiThread(() -> {
                    try {
                        if (canGrant) {
                            pending.grant(pending.getResources());
                        } else {
                            pending.deny();
                        }
                    } catch (IllegalStateException ignored) {
                        // Ignore if WebView closed the request while system dialog was visible
                    }
                });
            }
        }
    }

    @Override
    public void onDestroy() {
        if (pendingWebPermissionRequest != null) {
            try {
                pendingWebPermissionRequest.deny();
            } catch (IllegalStateException ignored) {
                // Ignore
            }
            pendingWebPermissionRequest = null;
        }
        super.onDestroy();
    }

    @Override
    public void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);

        if (
            requestCode >= GoogleProvider.REQUEST_AUTHORIZE_GOOGLE_MIN &&
            requestCode < GoogleProvider.REQUEST_AUTHORIZE_GOOGLE_MAX
        ) {
            PluginHandle pluginHandle = getBridge().getPlugin("SocialLogin");
            if (pluginHandle == null) {
                return;
            }
            Plugin plugin = pluginHandle.getInstance();
            if (plugin instanceof SocialLoginPlugin) {
                ((SocialLoginPlugin) plugin).handleGoogleLoginIntent(requestCode, data);
            }
        }
    }

    @Override
    public void IHaveModifiedTheMainActivityForTheUseWithSocialLoginPlugin() {
        // Marker interface required by @capgo/capacitor-social-login for custom Google scopes
    }
}
`;
}

export function extractPackageName(javaSource, fallback = 'ge.ekonails.app') {
  const match = javaSource.match(/^\s*package\s+([a-zA-Z0-9_.]+)\s*;/m);
  return match ? match[1] : fallback;
}

function findMainActivityFile(javaRootDir) {
  if (!fs.existsSync(javaRootDir)) return null;
  const entries = fs.readdirSync(javaRootDir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(javaRootDir, entry.name);
    if (entry.isDirectory()) {
      const nested = findMainActivityFile(full);
      if (nested) return nested;
    } else if (entry.isFile() && entry.name === 'MainActivity.java') {
      return full;
    }
  }
  return null;
}

export function patchAndroidProject(projectRoot = process.cwd(), options = {}) {
  const androidAppDir = path.join(projectRoot, 'android', 'app');
  const androidAppMain = path.join(androidAppDir, 'src', 'main');
  if (!fs.existsSync(androidAppMain)) {
    console.log('[patch-android-native] android/ directory not present; skipping.');
    return { manifestPatched: false, mainActivityPatched: false, gradlePatched: false };
  }

  let manifestPatched = false;
  const manifestPath = path.join(androidAppMain, 'AndroidManifest.xml');
  if (fs.existsSync(manifestPath)) {
    const original = fs.readFileSync(manifestPath, 'utf8');
    const updated = patchAndroidManifestXml(original);
    if (updated !== original) {
      fs.writeFileSync(manifestPath, updated, 'utf8');
      manifestPatched = true;
      console.log(
        '[patch-android-native] Injected GPS location, notifications, audio & camera permissions into AndroidManifest.xml.'
      );
    } else {
      console.log('[patch-android-native] AndroidManifest.xml already contains required permissions.');
    }
  }

  let mainActivityPatched = false;
  const mainActivityPath = findMainActivityFile(path.join(androidAppMain, 'java'));
  if (mainActivityPath) {
    const originalJava = fs.readFileSync(mainActivityPath, 'utf8');
    const pkg = extractPackageName(originalJava);
    const updatedJava = buildMainActivityJava(pkg);
    if (updatedJava !== originalJava) {
      fs.writeFileSync(mainActivityPath, updatedJava, 'utf8');
      mainActivityPatched = true;
      console.log(
        `[patch-android-native] Patched ${path.relative(projectRoot, mainActivityPath)} with edge-to-edge WindowInsets, origin-checked WebView Camera PermissionRequest & SocialLogin support.`
      );
    } else {
      console.log('[patch-android-native] MainActivity.java is already up to date.');
    }
  }

  let gradlePatched = false;
  const buildGradlePath = path.join(androidAppDir, 'build.gradle');
  const versionCode = options.versionCode ?? process.env.ANDROID_VERSION_CODE;
  const versionName = options.versionName ?? process.env.ANDROID_VERSION_NAME ?? process.env.VITE_APP_VERSION;
  if (fs.existsSync(buildGradlePath) && (versionCode || versionName)) {
    const originalGradle = fs.readFileSync(buildGradlePath, 'utf8');
    const updatedGradle = patchAndroidBuildGradle(originalGradle, { versionCode, versionName });
    if (updatedGradle !== originalGradle) {
      fs.writeFileSync(buildGradlePath, updatedGradle, 'utf8');
      gradlePatched = true;
      console.log(
        `[patch-android-native] Updated android/app/build.gradle versionCode=${versionCode || '(unchanged)'} versionName=${versionName || '(unchanged)'}.`
      );
    }
  }

  return { manifestPatched, mainActivityPatched, gradlePatched };
}

const isDirectExecution =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectExecution) {
  const rootDir = process.env.CAPACITOR_ROOT_DIR || process.cwd();
  patchAndroidProject(rootDir);
}
