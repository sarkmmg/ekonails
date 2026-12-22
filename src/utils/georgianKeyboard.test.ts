import test from 'node:test';
import assert from 'node:assert/strict';
import {
  convertInsertedLatinDelta,
  convertLatinTextToGeorgian,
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

test('convertLatinTextToGeorgian maps shifted Georgian letters accurately', () => {
  assert.equal(convertLatinTextToGeorgian('WTRSCJ'), 'ჭტღშჩჟ');
});
