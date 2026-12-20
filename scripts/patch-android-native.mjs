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
    key: 'android.permission.RECORD_AUDIO',
    xml: '    <uses-permission android:name="android.permission.RECORD_AUDIO" />',
  },
  {
    key: 'android.hardware.location.gps',
    xml: '    <uses-feature android:name="android.hardware.location.gps" android:required="false" />',
  },
];

/**
 * Idempotently injects required Android permissions (fine/coarse GPS location,
 * microphone for voice assistant) into AndroidManifest.xml right before <application>.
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
 * Generates MainActivity.java with:
 * 1. Native WindowInsetsCompat padding on android.R.id.content so WebView never goes
 *    underneath Android 15+ status bar, camera cutout, bottom system navigation bar, or IME keyboard.
 * 2. ModifiedMainActivityForSocialLoginPlugin implementation so native Google Sign-In
 *    with Calendar/Drive scopes completes reliably without external browser redirects.
 */
export function buildMainActivityJava(packageName) {
  return `package ${packageName};

import android.content.Intent;
import android.os.Bundle;
import android.view.View;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginHandle;
import ee.forgr.capacitor.social.login.GoogleProvider;
import ee.forgr.capacitor.social.login.ModifiedMainActivityForSocialLoginPlugin;
import ee.forgr.capacitor.social.login.SocialLoginPlugin;

public class MainActivity extends BridgeActivity implements ModifiedMainActivityForSocialLoginPlugin {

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

export function patchAndroidProject(projectRoot = process.cwd()) {
  const androidAppMain = path.join(projectRoot, 'android', 'app', 'src', 'main');
  if (!fs.existsSync(androidAppMain)) {
    console.log('[patch-android-native] android/ directory not present; skipping.');
    return { manifestPatched: false, mainActivityPatched: false };
  }

  let manifestPatched = false;
  const manifestPath = path.join(androidAppMain, 'AndroidManifest.xml');
  if (fs.existsSync(manifestPath)) {
    const original = fs.readFileSync(manifestPath, 'utf8');
    const updated = patchAndroidManifestXml(original);
    if (updated !== original) {
      fs.writeFileSync(manifestPath, updated, 'utf8');
      manifestPatched = true;
      console.log('[patch-android-native] Injected GPS location & audio permissions into AndroidManifest.xml.');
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
      console.log(`[patch-android-native] Patched ${path.relative(projectRoot, mainActivityPath)} with edge-to-edge WindowInsets & SocialLogin support.`);
    } else {
      console.log('[patch-android-native] MainActivity.java is already up to date.');
    }
  }

  return { manifestPatched, mainActivityPatched };
}

const isDirectExecution =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectExecution) {
  const rootDir = process.env.CAPACITOR_ROOT_DIR || process.cwd();
  patchAndroidProject(rootDir);
}
