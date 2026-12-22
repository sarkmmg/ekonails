import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canStartNativeFirestoreSync,
  resolveNativeAdminGateState,
} from './nativeAdminGate';

test('Web browser never triggers native APK lock screen and allows public subscriptions', () => {
  const input = {
    isNativeApp: false,
    authLoading: true,
    hasFirebaseUser: false,
    adminAccessResolved: false,
    isAuthorizedAdmin: false,
  };
  assert.equal(resolveNativeAdminGateState(input), 'web');
  assert.equal(canStartNativeFirestoreSync(input), true);
});

test('Native Android APK shows loading splash while auth or admin verification is in flight and blocks Firestore sync', () => {
  const loadingAuth = {
    isNativeApp: true,
    authLoading: true,
    hasFirebaseUser: false,
    adminAccessResolved: false,
    isAuthorizedAdmin: false,
  };
  assert.equal(resolveNativeAdminGateState(loadingAuth), 'loading');
  assert.equal(canStartNativeFirestoreSync(loadingAuth), false);

  const checkingAdmin = {
    isNativeApp: true,
    authLoading: false,
    hasFirebaseUser: true,
    adminAccessResolved: false,
    isAuthorizedAdmin: false,
  };
  assert.equal(resolveNativeAdminGateState(checkingAdmin), 'loading');
  assert.equal(canStartNativeFirestoreSync(checkingAdmin), false);
});

test('Native Android APK locks out signed-out and unauthorized users with zero Firestore sync', () => {
  const signedOut = {
    isNativeApp: true,
    authLoading: false,
    hasFirebaseUser: false,
    adminAccessResolved: true,
    isAuthorizedAdmin: false,
  };
  assert.equal(resolveNativeAdminGateState(signedOut), 'locked');
  assert.equal(canStartNativeFirestoreSync(signedOut), false);

  const unauthorizedUser = {
    isNativeApp: true,
    authLoading: false,
    hasFirebaseUser: true,
    adminAccessResolved: true,
    isAuthorizedAdmin: false,
  };
  assert.equal(resolveNativeAdminGateState(unauthorizedUser), 'locked');
  assert.equal(canStartNativeFirestoreSync(unauthorizedUser), false);
});

test('Native Android APK unlocks ONLY when signed in AND verified as authorized admin', () => {
  const authorizedAdmin = {
    isNativeApp: true,
    authLoading: false,
    hasFirebaseUser: true,
    adminAccessResolved: true,
    isAuthorizedAdmin: true,
  };
  assert.equal(resolveNativeAdminGateState(authorizedAdmin), 'unlocked');
  assert.equal(canStartNativeFirestoreSync(authorizedAdmin), true);
});
