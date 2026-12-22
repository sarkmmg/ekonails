import test from 'node:test';
import assert from 'node:assert/strict';
import { CUSTOMER_ONLINE_THRESHOLD_MS, isCustomerOnline } from './presence';

test('isCustomerOnline returns true within 2.5 min when isOnline is not false', () => {
  const now = 1_700_000_000_000;
  assert.equal(isCustomerOnline({ isOnline: true, lastSeenAt: now - 30_000 }, now), true);
  assert.equal(isCustomerOnline({ lastSeenAt: now - 149_999 }, now), true);
});

test('isCustomerOnline returns false when stale (>= 150s) or explicitly offline', () => {
  const now = 1_700_000_000_000;
  assert.equal(
    isCustomerOnline({ isOnline: true, lastSeenAt: now - CUSTOMER_ONLINE_THRESHOLD_MS }, now),
    false
  );
  assert.equal(isCustomerOnline({ isOnline: false, lastSeenAt: now - 1_000 }, now), false);
  assert.equal(isCustomerOnline({ isOnline: true, lastSeenAt: null }, now), false);
  assert.equal(isCustomerOnline(null, now), false);
});
