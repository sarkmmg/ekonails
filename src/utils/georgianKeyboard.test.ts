import test from 'node:test';
import assert from 'node:assert/strict';
import {
  convertInsertedLatinDelta,
  convertLatinCharToGeorgian,
  convertLatinTextToGeorgian,
  resolveLatinCharFromKeyboardEvent,
} from './georgianKeyboard';

test('convertInsertedLatinDelta converts Android TV single-character Latin appends sequentially', () => {
  let value = '';
  for (const ch of ['o', 'o', 'o', 'o', 'o']) {
    const nextRaw = value + ch;
    const res = convertInsertedLatinDelta(value, nextRaw, nextRaw.length, ch);
    assert.equal(res.changed, true);
    value = res.value;
    assert.equal(res.caret, value.length);
  }
  assert.equal(value, 'ოოოოო');
});

test('convertInsertedLatinDelta converts IME word commit while preserving existing English text', () => {
  const prev = 'Eko ';
  const next = 'Eko gamarjoba';
  const res = convertInsertedLatinDelta(prev, next, next.length, 'gamarjoba');
  assert.equal(res.changed, true);
  assert.equal(res.value, 'Eko გამარჯობა');
  assert.equal(res.caret, 'Eko გამარჯობა'.length);
});

test('convertInsertedLatinDelta handles mid-string insertion and preserves caret', () => {
  const prev = 'გამარჯობა!';
  const next = 'გამარჯობა eko!';
  const caretAfterInsert = 'გამარჯობა eko'.length;
  const res = convertInsertedLatinDelta(prev, next, caretAfterInsert, ' eko');
  assert.equal(res.changed, true);
  assert.equal(res.value, 'გამარჯობა ეკო!');
  assert.equal(res.caret, 'გამარჯობა ეკო'.length);
});

test('convertInsertedLatinDelta ignores deletions (backspace) and unchanged text', () => {
  const delRes = convertInsertedLatinDelta('გამარჯობა', 'გამარჯობ', 8, null);
  assert.equal(delRes.changed, false);
  assert.equal(delRes.value, 'გამარჯობ');

  const sameRes = convertInsertedLatinDelta('abc', 'abc', 3, null);
  assert.equal(sameRes.changed, false);
});

test('convertLatinTextToGeorgian maps all 7 shifted Georgian letters and lowercase counterparts accurately', () => {
  assert.equal(convertLatinTextToGeorgian('WTRSCZJ'), 'ჭთღშჩძჟ');
  assert.equal(convertLatinTextToGeorgian('wtrsczj'), 'წტრსცზჯ');
  assert.equal(convertLatinTextToGeorgian('Temqa'), 'თემქა');
  assert.equal(convertLatinTextToGeorgian('temqa'), 'ტემქა');
  assert.equal(convertLatinTextToGeorgian('Tbilisi'), 'თბილისი');
  assert.equal(convertLatinTextToGeorgian('telefoni'), 'ტელეფონი');
});

test('resolveLatinCharFromKeyboardEvent preserves exact Shift case for T->თ, t->ტ, and all Shift letters', () => {
  const shiftT = resolveLatinCharFromKeyboardEvent({ key: 'T', code: 'KeyT', shiftKey: true });
  const lowerT = resolveLatinCharFromKeyboardEvent({ key: 't', code: 'KeyT', shiftKey: false });
  assert.equal(shiftT, 'T');
  assert.equal(lowerT, 't');
  assert.equal(convertLatinCharToGeorgian(shiftT!), 'თ');
  assert.equal(convertLatinCharToGeorgian(lowerT!), 'ტ');

  // Even when a browser reports lowercase key with shiftKey=true on KeyW, preserve uppercase W -> ჭ
  const shiftW = resolveLatinCharFromKeyboardEvent({ key: 'w', code: 'KeyW', shiftKey: true });
  assert.equal(shiftW, 'W');
  assert.equal(convertLatinCharToGeorgian(shiftW!), 'ჭ');

  // Non-shifted KeyS -> ს, shifted KeyS -> შ
  assert.equal(
    convertLatinCharToGeorgian(resolveLatinCharFromKeyboardEvent({ key: 's', code: 'KeyS', shiftKey: false })!),
    'ს'
  );
  assert.equal(
    convertLatinCharToGeorgian(resolveLatinCharFromKeyboardEvent({ key: 'S', code: 'KeyS', shiftKey: true })!),
    'შ'
  );
});
