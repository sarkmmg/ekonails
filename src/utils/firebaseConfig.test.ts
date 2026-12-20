import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FirebaseAppletConfig,
  extractFirebaseErrorCode,
  formatFirebaseAuthError,
  isClientMapsKeyConfigured,
  isNativeGoogleCancelError,
  resolveFirebaseConfig,
  resolveGoogleWebClientId,
  shouldFallbackToRedirect,
} from './firebaseConfig';

const SAMPLE_APPLET_JSON: FirebaseAppletConfig = {
  apiKey: 'applet-api-key',
  authDomain: 'ai-studio-applet.firebaseapp.com',
  projectId: 'ai-studio-applet-project',
  storageBucket: 'ai-studio-applet.appspot.com',
  messagingSenderId: '111111111',
  appId: '1:111111111:web:aaaa',
  firestoreDatabaseId: 'ai-studio-named-db',
};

test('resolveFirebaseConfig prioritizes VITE_FIREBASE_* env vars over applet JSON', () => {
  const resolved = resolveFirebaseConfig(
    {
      VITE_FIREBASE_API_KEY: 'AIzaSyRealUserKey123',
      VITE_FIREBASE_AUTH_DOMAIN: 'ekonails-98937.firebaseapp.com',
      VITE_FIREBASE_PROJECT_ID: 'ekonails-98937',
      VITE_FIREBASE_STORAGE_BUCKET: 'ekonails-98937.firebasestorage.app',
      VITE_FIREBASE_MESSAGING_SENDER_ID: '9988776655',
      VITE_FIREBASE_APP_ID: '1:9988776655:web:bbbb',
    },
    SAMPLE_APPLET_JSON
  );

  assert.equal(resolved.source, 'env');
  assert.equal(resolved.config.apiKey, 'AIzaSyRealUserKey123');
  assert.equal(resolved.config.projectId, 'ekonails-98937');
  assert.equal(resolved.config.authDomain, 'ekonails-98937.firebaseapp.com');
  assert.equal(resolved.config.storageBucket, 'ekonails-98937.firebasestorage.app');
  assert.equal(resolved.config.messagingSenderId, '9988776655');
  assert.equal(resolved.config.appId, '1:9988776655:web:bbbb');
  // Must use (default) Firestore database instead of inheriting AI Studio's named database ID
  assert.equal(resolved.config.firestoreDatabaseId, '(default)');
});

test('resolveFirebaseConfig falls back to firebase-applet-config.json only when VITE_FIREBASE_API_KEY is empty', () => {
  const emptyResolved = resolveFirebaseConfig(
    {
      VITE_FIREBASE_API_KEY: '   ',
      VITE_FIREBASE_PROJECT_ID: 'ignored-without-key',
    },
    SAMPLE_APPLET_JSON
  );

  assert.equal(emptyResolved.source, 'applet-json');
  assert.equal(emptyResolved.config.projectId, 'ai-studio-applet-project');
  assert.equal(emptyResolved.config.firestoreDatabaseId, 'ai-studio-named-db');

  const placeholderResolved = resolveFirebaseConfig(
    { VITE_FIREBASE_API_KEY: 'MY_FIREBASE_API_KEY' },
    SAMPLE_APPLET_JSON
  );
  assert.equal(placeholderResolved.source, 'applet-json');
});

test('resolveGoogleWebClientId prioritizes env var and rejects placeholders', () => {
  assert.equal(
    resolveGoogleWebClientId('123456-abc.apps.googleusercontent.com', '999-fallback.apps.googleusercontent.com'),
    '123456-abc.apps.googleusercontent.com'
  );
  assert.equal(
    resolveGoogleWebClientId('000000000000-xxxxxxxx.apps.googleusercontent.com', '999-fallback.apps.googleusercontent.com'),
    '999-fallback.apps.googleusercontent.com'
  );
  assert.equal(resolveGoogleWebClientId('  ', undefined), '');
});

test('shouldFallbackToRedirect matches popup-blocked and cancelled-popup-request only', () => {
  assert.equal(shouldFallbackToRedirect({ code: 'auth/popup-blocked' }), true);
  assert.equal(shouldFallbackToRedirect({ code: 'auth/cancelled-popup-request' }), true);
  assert.equal(shouldFallbackToRedirect({ code: 'auth/unauthorized-domain' }), false);
  assert.equal(shouldFallbackToRedirect({ code: 'auth/popup-closed-by-user' }), false);
  assert.equal(shouldFallbackToRedirect(new Error('generic')), false);
});

test('isNativeGoogleCancelError detects native cancellation cleanly', () => {
  assert.equal(isNativeGoogleCancelError({ code: 'USER_CANCELLED' }), true);
  assert.equal(isNativeGoogleCancelError(new Error('User cancelled sign-in')), true);
  assert.equal(isNativeGoogleCancelError(new Error('DEVELOPER_ERROR 10')), false);
});

test('formatFirebaseAuthError formats web and native Google auth errors clearly', () => {
  const unauthMsg = formatFirebaseAuthError({ code: 'auth/unauthorized-domain' });
  assert.ok(unauthMsg.includes('(auth/unauthorized-domain)'));

  const genericCodeMsg = formatFirebaseAuthError({ code: 'auth/internal-error' });
  assert.ok(genericCodeMsg.includes('(auth/internal-error)'));

  const missingClientIdMsg = formatFirebaseAuthError({ code: 'auth/missing-google-client-id' });
  assert.ok(missingClientIdMsg.includes('VITE_GOOGLE_OAUTH_CLIENT_ID'));

  const shaMsg = formatFirebaseAuthError(new Error('10: DEVELOPER_ERROR'));
  assert.ok(shaMsg.includes('SHA-1'));

  assert.equal(extractFirebaseErrorCode({ code: 'auth/popup-blocked' }), 'auth/popup-blocked');
  assert.equal(extractFirebaseErrorCode(null), null);
});

test('isClientMapsKeyConfigured detects real VITE_GOOGLE_MAPS_API_KEY and rejects empty/placeholders', () => {
  assert.equal(isClientMapsKeyConfigured('AIzaSyRealMapsKey'), true);
  assert.equal(isClientMapsKeyConfigured(''), false);
  assert.equal(isClientMapsKeyConfigured('   '), false);
  assert.equal(isClientMapsKeyConfigured('MY_GOOGLE_MAPS_API_KEY'), false);
  assert.equal(isClientMapsKeyConfigured(undefined), false);
});
