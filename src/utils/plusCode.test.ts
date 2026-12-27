import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decodePlusCode,
  encodePlusCode,
  formatCompactPlusCodeForCoords,
  isFullPlusCode,
  isShortPlusCode,
  isValidPlusCode,
  parsePlusCodeFromText,
  recoverNearestPlusCode,
  shortenPlusCode,
} from './plusCode';

test('validates full, short, and invalid Plus Codes accurately', () => {
  assert.equal(isValidPlusCode('8HJVPRJH+WC2'), true);
  assert.equal(isFullPlusCode('8HJVPRJH+WC2'), true);
  assert.equal(isShortPlusCode('8HJVPRJH+WC2'), false);

  assert.equal(isValidPlusCode('PRJH+WC2'), true);
  assert.equal(isShortPlusCode('PRJH+WC2'), true);
  assert.equal(isFullPlusCode('PRJH+WC2'), false);

  assert.equal(isValidPlusCode('not a plus code'), false);
  assert.equal(isValidPlusCode('წერეთლის 45'), false);
  assert.equal(isValidPlusCode('+995 599 12 34 56'), false);
  assert.equal(isValidPlusCode('ABCD+1'), false);
  assert.equal(isValidPlusCode(''), false);
});

test('decodes full Plus Code directly without network or API key', () => {
  const full = parsePlusCodeFromText('8HJVPRJH+WC2');
  assert.ok(full);
  assert.equal(full.fullCode, '8HJVPRJH+WC2');
  assert.ok(Number.isFinite(full.lat) && Number.isFinite(full.lng));

  // Verify round-trip encode -> decode accuracy within ~5 meters
  const tbilisiEncoded = encodePlusCode(41.7151, 44.8271, 11);
  assert.equal(isFullPlusCode(tbilisiEncoded), true);
  const decoded = decodePlusCode(tbilisiEncoded);
  assert.ok(decoded);
  assert.ok(Math.abs(decoded.lat - 41.7151) < 0.0001);
  assert.ok(Math.abs(decoded.lng - 44.8271) < 0.0001);
});

test('recovers short Plus Code with Russian, Georgian, and English Tbilisi labels identically', () => {
  const ru = parsePlusCodeFromText('PRJH+WC2 Тбилиси');
  const ka = parsePlusCodeFromText('PRJH+WC2 თბილისი');
  const en = parsePlusCodeFromText('PRJH+WC2 Tbilisi');

  assert.ok(ru && ka && en);
  assert.equal(ru.cityName, 'თბილისი');
  assert.equal(ka.cityName, 'თბილისი');
  assert.equal(en.cityName, 'თბილისი');
  assert.equal(ru.fullCode, ka.fullCode);
  assert.equal(ka.fullCode, en.fullCode);
  assert.equal(ru.displayLabel, 'PRJH+WC2 · თბილისი');

  // Coordinates must land inside Tbilisi (~41.732, ~44.828)
  assert.ok(ru.lat > 41.6 && ru.lat < 41.85, `Unexpected Tbilisi lat: ${ru.lat}`);
  assert.ok(ru.lng > 44.6 && ru.lng < 45.0, `Unexpected Tbilisi lng: ${ru.lng}`);
});

test('recovers short Plus Code for Batumi and falls back to Tbilisi/home reference when city is omitted', () => {
  const batumiFull = encodePlusCode(41.6489, 41.6378, 11);
  const batumiShort = shortenPlusCode(batumiFull, 41.6168, 41.6367);
  const parsedBatumi = parsePlusCodeFromText(`${batumiShort} Батуми`);
  assert.ok(parsedBatumi);
  assert.equal(parsedBatumi.cityName, 'ბათუმი');
  assert.ok(Math.abs(parsedBatumi.lat - 41.6489) < 0.0002);
  assert.ok(Math.abs(parsedBatumi.lng - 41.6378) < 0.0002);

  // Without city name, defaults to Tbilisi center (or provided fallback reference)
  const bare = parsePlusCodeFromText('PRJH+WC2');
  assert.ok(bare);
  assert.equal(bare.cityName, 'თბილისი');
  assert.equal(bare.fullCode, recoverNearestPlusCode('PRJH+WC2', 41.7151, 44.8271));
});

test('ignores invalid text, phone numbers, and plain street addresses', () => {
  assert.equal(parsePlusCodeFromText('პეკინის გამზირი 24'), null);
  assert.equal(parsePlusCodeFromText('+995 599 12 34 56'), null);
  assert.equal(parsePlusCodeFromText('41.7151, 44.8271'), null);
  assert.equal(parsePlusCodeFromText('hello+world'), null);
  assert.equal(parsePlusCodeFromText(''), null);
});

test('formats compact Plus Code label for saved coordinates', () => {
  const compact = formatCompactPlusCodeForCoords(41.7151, 44.8271, 'თბილისი');
  assert.ok(compact);
  assert.ok(compact.shortCode.includes('+'));
  assert.ok(compact.label.endsWith('· თბილისი'));
});
