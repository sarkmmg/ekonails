import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildExactAddressQuery,
  buildExactGoogleMapsSearchUrl,
  buildGoogleMapsMiniEmbedUrl,
  commitNumericValue,
  evaluatePostUpdatePrompt,
  getNextSwipePeriod,
  sanitizeNumericDraft,
} from './uiHelpers.ts';

describe('Numeric input sanitization & commit', () => {
  it('strips leading zeros when typing new digits without producing 0120 or 010', () => {
    assert.equal(sanitizeNumericDraft('0120', false), '120');
    assert.equal(sanitizeNumericDraft('010', false), '10');
    assert.equal(sanitizeNumericDraft('0005', false), '5');
    assert.equal(sanitizeNumericDraft('0', false), '0');
    assert.equal(sanitizeNumericDraft('', false), '');
  });

  it('preserves decimal inputs cleanly including 0.5 and Georgian comma', () => {
    assert.equal(sanitizeNumericDraft('0.5', true), '0.5');
    assert.equal(sanitizeNumericDraft('5,2', true), '5.2');
    assert.equal(sanitizeNumericDraft('03.15', true), '3.15');
    assert.equal(sanitizeNumericDraft('.75', true), '0.75');
    assert.equal(sanitizeNumericDraft('5.2.9', true), '5.29');
  });

  it('commits fallback on empty blur and clamps within min/max', () => {
    assert.equal(commitNumericValue('', { min: 5, max: 600, fallback: 5 }), 5);
    assert.equal(commitNumericValue('', { min: 0, max: 120, fallback: 0 }), 0);
    assert.equal(commitNumericValue('120', { min: 5, max: 600, fallback: 60 }), 120);
    assert.equal(commitNumericValue('999', { min: 5, max: 600, fallback: 60 }), 600);
    assert.equal(commitNumericValue('5.2', { min: 0, max: 40, fallback: 5.2, allowDecimal: true }), 5.2);
  });
});

describe('Exact Google Maps URL & mini-map embed builders', () => {
  it('builds exact search URL strictly from city, district, street without apartment or coords', () => {
    const query = buildExactAddressQuery('თბილისი', 'საბურთალო', 'პეკინის გამზ. 24');
    assert.equal(query, 'თბილისი, საბურთალო, პეკინის გამზ. 24');

    const url = buildExactGoogleMapsSearchUrl('თბილისი', 'საბურთალო', 'პეკინის გამზ. 24');
    assert.equal(
      url,
      `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent('თბილისი, საბურთალო, პეკინის გამზ. 24')}`
    );
    assert.ok(!url.includes('41.7'));
    assert.ok(!url.includes('ბინა'));
  });

  it('omits empty district cleanly for regional cities', () => {
    assert.equal(
      buildExactAddressQuery('რუსთავი', '', 'მეგობრობის გამზ. 14'),
      'რუსთავი, მეგობრობის გამზ. 14'
    );
  });

  it('builds embed URL or returns null when address is blank', () => {
    assert.equal(buildGoogleMapsMiniEmbedUrl('', '', ''), null);
    const embed = buildGoogleMapsMiniEmbedUrl('თბილისი', 'ვაკე', 'ჭავჭავაძის 37');
    assert.ok(embed?.startsWith('https://maps.google.com/maps?q='));
    assert.ok(embed?.includes('output=embed'));
  });
});

describe('Analytics horizontal touch swipe transitions', () => {
  it('switches week -> month -> year on left swipe and reverse on right swipe', () => {
    assert.equal(getNextSwipePeriod('week', -80, 10), 'month');
    assert.equal(getNextSwipePeriod('month', -80, 5), 'year');
    assert.equal(getNextSwipePeriod('year', -80, 5), null);

    assert.equal(getNextSwipePeriod('year', 80, 10), 'month');
    assert.equal(getNextSwipePeriod('month', 80, -10), 'week');
    assert.equal(getNextSwipePeriod('week', 80, 0), null);
  });

  it('ignores short gestures or vertical scroll gestures', () => {
    assert.equal(getNextSwipePeriod('week', -30, 0), null);
    assert.equal(getNextSwipePeriod('week', -70, 90), null);
  });
});

describe('First-install What’s New suppression', () => {
  it('suppresses modal and marks silent persistence on first install (null)', () => {
    const res = evaluatePostUpdatePrompt(null, '1.0.0');
    assert.equal(res.shouldShow, false);
    assert.equal(res.shouldPersistSilently, true);
    assert.equal(res.normalizedCurrent, '1.0.0');
  });

  it('shows modal only after an actual version upgrade', () => {
    const res = evaluatePostUpdatePrompt('1.0.0', '1.1.0');
    assert.equal(res.shouldShow, true);
    assert.equal(res.shouldPersistSilently, false);
  });

  it('does not show modal when version matches last seen', () => {
    const res = evaluatePostUpdatePrompt('v1.1.0', '1.1.0');
    assert.equal(res.shouldShow, false);
    assert.equal(res.shouldPersistSilently, false);
  });
});
