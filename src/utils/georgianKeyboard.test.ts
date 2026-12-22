import assert from 'node:assert/strict';
import test from 'node:test';
import {
  convertLatinCharToGeorgian,
  convertLatinTextToGeorgian,
  isEligibleGeorgianInput,
  matchGeorgianOrTranslitRank,
  matchesGeorgianOrTranslit,
} from './georgianKeyboard';

test('convertLatinTextToGeorgian maps all 33 standard Georgian QWERTY letters accurately', () => {
  assert.equal(convertLatinTextToGeorgian('abgdevztTiklmno'), 'აბგდევზთტიკლმნო');
  assert.equal(convertLatinTextToGeorgian('pJrRsSufqycCZwWxjh'), 'პჟრღსშუფქყცჩძწჭხჯჰ');
  assert.equal(convertLatinTextToGeorgian('ekonails 599-12-34'), 'ეკონაილს 599-12-34');
});

test('convertLatinTextToGeorgian passes existing Georgian Unicode untouched', () => {
  assert.equal(convertLatinTextToGeorgian('მარიამ გელაშვილი'), 'მარიამ გელაშვილი');
  assert.equal(convertLatinCharToGeorgian('ა'), 'ა');
  assert.equal(convertLatinCharToGeorgian('5'), '5');
});

test('convertLatinTextToGeorgian handles auto-capitalized non-distinct keys while preserving Shift-distinct Georgian letters', () => {
  assert.equal(convertLatinTextToGeorgian('Mariam'), 'მარიამ');
  assert.equal(convertLatinTextToGeorgian('diRomi'), 'დიღომი');
  assert.equal(convertLatinTextToGeorgian('Tbilisi'), 'ტბილისი');
  assert.equal(convertLatinTextToGeorgian('tbilisi'), 'თბილისი');
  assert.equal(convertLatinTextToGeorgian('Saburtalo'), 'შაბურთალო');
});

test('matchesGeorgianOrTranslit matches Georgian queries, QWERTY Latin, and phonetic Latin', () => {
  assert.equal(matchesGeorgianOrTranslit('დიდი დიღომი', 'დიღ'), true);
  assert.equal(matchesGeorgianOrTranslit('დიდი დიღომი', 'diR'), true);
  assert.equal(matchesGeorgianOrTranslit('დიდი დიღომი', 'dig'), true);
  assert.equal(matchesGeorgianOrTranslit('მარიამ კვარაცხელია', 'mar'), true);
  assert.equal(matchesGeorgianOrTranslit('ჭავჭავაძის გამზირი', 'chav'), true);
  assert.equal(matchesGeorgianOrTranslit('საბურთალო', 'vake'), false);
  assert.equal(matchGeorgianOrTranslitRank('დიღომი', 'დიღ'), 2);
  assert.equal(matchGeorgianOrTranslitRank('დიდი დიღომი', 'დიღ'), 2);
});

test('isEligibleGeorgianInput excludes email, password, url, tel, number, numeric inputmode, and data-no-ka', () => {
  const makeMockEl = (overrides: Record<string, unknown>) => ({
    tagName: 'INPUT',
    type: 'text',
    disabled: false,
    readOnly: false,
    getAttribute: (name: string) => (overrides.attrs as Record<string, string> | undefined)?.[name] ?? null,
    closest: () => null,
    ...overrides,
  });

  assert.equal(isEligibleGeorgianInput(makeMockEl({ type: 'text' }) as unknown as EventTarget), true);
  assert.equal(isEligibleGeorgianInput(makeMockEl({ type: 'search' }) as unknown as EventTarget), true);
  assert.equal(isEligibleGeorgianInput(makeMockEl({ tagName: 'TEXTAREA' }) as unknown as EventTarget), true);

  for (const excludedType of ['email', 'password', 'url', 'tel', 'number', 'date', 'time']) {
    assert.equal(
      isEligibleGeorgianInput(makeMockEl({ type: excludedType }) as unknown as EventTarget),
      false,
      `Expected type="${excludedType}" to be excluded`
    );
  }

  assert.equal(
    isEligibleGeorgianInput(makeMockEl({ attrs: { 'data-no-ka': 'true' } }) as unknown as EventTarget),
    false
  );
  assert.equal(
    isEligibleGeorgianInput(makeMockEl({ attrs: { inputmode: 'numeric' } }) as unknown as EventTarget),
    false
  );
  assert.equal(isEligibleGeorgianInput(makeMockEl({ disabled: true }) as unknown as EventTarget), false);
  assert.equal(isEligibleGeorgianInput(makeMockEl({ readOnly: true }) as unknown as EventTarget), false);
});
