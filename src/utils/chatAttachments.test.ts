import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MESSENGER_EMOJI_CATEGORIES,
  extractDataUrlParts,
  formatFileSizeKa,
  insertEmojiAtCursor,
  isSupportedChatFile,
} from './chatAttachments';

test('insertEmojiAtCursor inserts emoji at exact cursor position or replaces selection', () => {
  const middle = insertEmojiAtCursor('გამარჯობა ეკო', ' 💅', 9, 9);
  assert.equal(middle.nextValue, 'გამარჯობა 💅 ეკო');
  assert.equal(middle.nextCursor, 9 + ' 💅'.length);

  const replaced = insertEmojiAtCursor('სალამი!', '✨', 6, 7);
  assert.equal(replaced.nextValue, 'სალამი✨');

  const end = insertEmojiAtCursor('მადლობა', ' 🙏', null, null);
  assert.equal(end.nextValue, 'მადლობა 🙏');
});

test('extractDataUrlParts parses base64 image data URLs and rejects invalid strings', () => {
  const parsed = extractDataUrlParts('data:image/jpeg;base64,/9j/4AAQSkZJRg==');
  assert.deepEqual(parsed, {
    mimeType: 'image/jpeg',
    base64Data: '/9j/4AAQSkZJRg==',
  });
  assert.equal(extractDataUrlParts('https://example.com/image.jpg'), null);
  assert.equal(extractDataUrlParts(''), null);
});

test('formatFileSizeKa and isSupportedChatFile handle images, txt, csv, pdf, and reject exe', () => {
  assert.equal(formatFileSizeKa(512), '512 B');
  assert.equal(formatFileSizeKa(2048), '2.0 KB');
  assert.equal(formatFileSizeKa(1024 * 1024 * 2.5), '2.5 MB');

  assert.equal(isSupportedChatFile(new File(['x'], 'nail.jpg', { type: 'image/jpeg' })), true);
  assert.equal(isSupportedChatFile(new File(['x'], 'notes.txt', { type: 'text/plain' })), true);
  assert.equal(isSupportedChatFile(new File(['x'], 'clients.csv', { type: 'text/csv' })), true);
  assert.equal(isSupportedChatFile(new File(['x'], 'pricelist.pdf', { type: 'application/pdf' })), true);
  assert.equal(isSupportedChatFile(new File(['x'], 'malware.exe', { type: 'application/octet-stream' })), false);

  const allEmojis = MESSENGER_EMOJI_CATEGORIES.flatMap((c) => c.emojis);
  for (const required of ['😊', '💅', '✨', '📅', '📍', '🚗', '💸', '🫶', '🤝']) {
    assert.ok(allEmojis.includes(required), `Missing emoji: ${required}`);
  }
});
