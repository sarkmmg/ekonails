import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWhatsAppAvatarRequestUrl,
  fetchWhatsAppAvatar,
  normalizeWaAvatarApiUrl,
  shouldAutoFetchWhatsAppAvatar,
  WHATSAPP_AVATAR_CACHE_TTL_MS,
} from '../services/whatsappAvatar';

const VALID_JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/';

test('normalizeWaAvatarApiUrl strips trailing slashes and rejects non-http URLs', () => {
  assert.equal(
    normalizeWaAvatarApiUrl('  https://ekonails-wa-avatar-api.onrender.com///  '),
    'https://ekonails-wa-avatar-api.onrender.com'
  );
  assert.equal(normalizeWaAvatarApiUrl(''), '');
  assert.equal(normalizeWaAvatarApiUrl('javascript:alert(1)'), '');
});

test('shouldAutoFetchWhatsAppAvatar enforces 14-day cache TTL and skips clients with existing photos', () => {
  const now = 1_750_000_000_000;
  const apiUrl = 'https://ekonails-wa-avatar-api.onrender.com';

  // Eligible: no avatar, never fetched, valid phone, API configured
  assert.equal(
    shouldAutoFetchWhatsAppAvatar({ phone: '+995 599 12 34 56' }, apiUrl, now),
    true
  );

  // Skip: API URL missing
  assert.equal(
    shouldAutoFetchWhatsAppAvatar({ phone: '+995 599 12 34 56' }, '', now),
    false
  );

  // Skip: phone missing/too short
  assert.equal(shouldAutoFetchWhatsAppAvatar({ phone: '123' }, apiUrl, now), false);

  // Skip: already has avatarDataUrl
  assert.equal(
    shouldAutoFetchWhatsAppAvatar(
      { phone: '+995 599 12 34 56', avatarDataUrl: VALID_JPEG },
      apiUrl,
      now
    ),
    false
  );

  // Skip: checked 5 days ago (within 14-day TTL)
  assert.equal(
    shouldAutoFetchWhatsAppAvatar(
      { phone: '+995 599 12 34 56', avatarUpdatedAt: now - 5 * 24 * 60 * 60 * 1000 },
      apiUrl,
      now
    ),
    false
  );

  // Skip: already has customAvatar (customer manually uploaded)
  assert.equal(
    shouldAutoFetchWhatsAppAvatar(
      { phone: '+995 599 12 34 56', customAvatar: VALID_JPEG },
      apiUrl,
      now
    ),
    false
  );

  // Eligible: only has Google photoURL (WhatsApp avatar still has higher priority than Google)
  assert.equal(
    shouldAutoFetchWhatsAppAvatar(
      { phone: '+995 599 12 34 56', photoURL: 'https://lh3.googleusercontent.com/a/example' },
      apiUrl,
      now
    ),
    true
  );

  // Eligible again: checked 15 days ago (older than 14-day TTL)
  assert.equal(
    shouldAutoFetchWhatsAppAvatar(
      { phone: '+995 599 12 34 56', avatarUpdatedAt: now - WHATSAPP_AVATAR_CACHE_TTL_MS - 1000 },
      apiUrl,
      now
    ),
    true
  );
});

test('buildWhatsAppAvatarRequestUrl encodes phone and appends refresh=1 only when requested', () => {
  assert.equal(
    buildWhatsAppAvatarRequestUrl(
      'https://ekonails-wa-avatar-api.onrender.com/',
      '+995 599 12 34 56',
      false
    ),
    'https://ekonails-wa-avatar-api.onrender.com/avatar?phone=%2B995%20599%2012%2034%2056'
  );
  assert.equal(
    buildWhatsAppAvatarRequestUrl(
      'https://ekonails-wa-avatar-api.onrender.com',
      '+995 599 12 34 56',
      true
    ),
    'https://ekonails-wa-avatar-api.onrender.com/avatar?phone=%2B995%20599%2012%2034%2056&refresh=1'
  );
});

test('fetchWhatsAppAvatar sends x-api-key header, returns dataUrl on 200, caches timestamp on 404, and fails silently on 503/network error', async () => {
  let capturedUrl = '';
  let capturedHeaders: Record<string, string> = {};

  const okFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    capturedUrl = String(input);
    capturedHeaders = (init?.headers as Record<string, string>) || {};
    return new Response(JSON.stringify({ success: true, dataUrl: VALID_JPEG }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  const okRes = await fetchWhatsAppAvatar({
    apiUrl: 'https://ekonails-wa-avatar-api.onrender.com',
    apiKey: 'secret-test-key',
    phone: '+995 599 11 22 33',
    forceRefresh: true,
    fetchImpl: okFetch,
    nowMs: 123456789,
  });

  assert.equal(
    capturedUrl,
    'https://ekonails-wa-avatar-api.onrender.com/avatar?phone=%2B995%20599%2011%2022%2033&refresh=1'
  );
  assert.equal(capturedHeaders['x-api-key'], 'secret-test-key');
  assert.deepEqual(okRes, { status: 'found', dataUrl: VALID_JPEG, updatedAt: 123456789 });

  // 404 (privacy hidden) still returns updatedAt so caller suppresses repeat calls for 14 days
  const notFoundRes = await fetchWhatsAppAvatar({
    apiUrl: 'https://ekonails-wa-avatar-api.onrender.com',
    apiKey: 'secret-test-key',
    phone: '+995 599 11 22 33',
    fetchImpl: (async () => new Response('Not Found', { status: 404 })) as typeof fetch,
    nowMs: 987654321,
  });
  assert.deepEqual(notFoundRes, { status: 'not_found', updatedAt: 987654321 });

  // 503 fails silently
  const overloadedRes = await fetchWhatsAppAvatar({
    apiUrl: 'https://ekonails-wa-avatar-api.onrender.com',
    phone: '+995 599 11 22 33',
    fetchImpl: (async () => new Response('Overloaded', { status: 503 })) as typeof fetch,
  });
  assert.deepEqual(overloadedRes, { status: 'unavailable' });

  // Network error fails silently
  const netErrRes = await fetchWhatsAppAvatar({
    apiUrl: 'https://ekonails-wa-avatar-api.onrender.com',
    phone: '+995 599 11 22 33',
    fetchImpl: (async () => {
      throw new Error('Network offline');
    }) as typeof fetch,
  });
  assert.deepEqual(netErrRes, { status: 'unavailable' });
});
