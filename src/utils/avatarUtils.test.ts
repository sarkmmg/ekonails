import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AVATAR_SIZE_LARGE,
  AVATAR_SIZE_SMALL,
  MAX_AVATAR_64_LENGTH,
  computeCenterSquareCrop,
  getClientAvatarSrc,
  getClientInitials,
  hasCustomOrWhatsAppAvatar,
  sanitizeAvatarDataUrl,
  sanitizeExternalPhotoUrl,
} from './avatarUtils';

test('avatar target sizes are strictly 64 and 128', () => {
  assert.equal(AVATAR_SIZE_SMALL, 64);
  assert.equal(AVATAR_SIZE_LARGE, 128);
});

test('computeCenterSquareCrop centers landscape, portrait, and square images accurately', () => {
  assert.deepEqual(computeCenterSquareCrop(400, 200), { sx: 100, sy: 0, size: 200 });
  assert.deepEqual(computeCenterSquareCrop(300, 500), { sx: 0, sy: 100, size: 300 });
  assert.deepEqual(computeCenterSquareCrop(128, 128), { sx: 0, sy: 0, size: 128 });
});

test('sanitizeAvatarDataUrl allows valid image base64 data URLs and blocks unsafe/oversized values', () => {
  const validWebp = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';
  const validJpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/';

  assert.equal(sanitizeAvatarDataUrl(validWebp), validWebp);
  assert.equal(sanitizeAvatarDataUrl(validJpeg), validJpeg);
  assert.equal(sanitizeAvatarDataUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeAvatarDataUrl('data:image/svg+xml;base64,PHN2Zz4='), '');
  assert.equal(sanitizeAvatarDataUrl('https://example.com/photo.jpg'), '');
  assert.equal(
    sanitizeAvatarDataUrl(`data:image/jpeg;base64,${'A'.repeat(MAX_AVATAR_64_LENGTH)}`, MAX_AVATAR_64_LENGTH),
    ''
  );
});

test('getClientAvatarSrc enforces customAvatar > avatarDataUrl > legacy 64/128 > Google photoURL priority', () => {
  const custom = 'data:image/jpeg;base64,CUSTOM';
  const a64 = 'data:image/webp;base64,AAAA';
  const a128 = 'data:image/webp;base64,BBBB';
  const direct = 'data:image/jpeg;base64,CCCC';
  const google = 'https://lh3.googleusercontent.com/a/test-photo';

  assert.equal(
    getClientAvatarSrc({ customAvatar: custom, avatarDataUrl: direct, photoURL: google }, 64),
    custom
  );
  assert.equal(getClientAvatarSrc({ avatarDataUrl: direct, avatar64: a64, avatar128: a128, photoURL: google }, 64), direct);
  assert.equal(getClientAvatarSrc({ avatarDataUrl: direct, avatar64: a64, avatar128: a128 }, 128), direct);
  assert.equal(getClientAvatarSrc({ avatar64: a64, avatar128: a128 }, 64), a64);
  assert.equal(getClientAvatarSrc({ avatar64: a64, avatar128: a128 }, 128), a128);
  assert.equal(getClientAvatarSrc({ avatar64: '', avatar128: a128 }, 64), a128);
  assert.equal(getClientAvatarSrc({ avatar64: a64, avatar128: '' }, 128), a64);
  assert.equal(getClientAvatarSrc({ photoURL: google }, 64), google);
  assert.equal(sanitizeExternalPhotoUrl('http://insecure.example.com/a.jpg'), '');
  assert.equal(hasCustomOrWhatsAppAvatar({ photoURL: google }), false);
  assert.equal(hasCustomOrWhatsAppAvatar({ customAvatar: custom }), true);
  assert.equal(getClientAvatarSrc(null, 64), '');
});

test('getClientInitials extracts Georgian and Latin initials cleanly', () => {
  assert.equal(getClientInitials('ნინო ბერიძე'), 'ნბ');
  assert.equal(getClientInitials('მარიამ'), 'მა');
  assert.equal(getClientInitials('Eko Nails'), 'EN');
  assert.equal(getClientInitials(''), 'კ');
});
