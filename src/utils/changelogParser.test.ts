import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatGeorgianReleaseDate,
  hasAnyReleaseNotes,
  normalizeVersion,
  parseReleaseNotes,
} from './changelogParser';

test('parses Georgian categorized release notes and strips technical APK/dist.zip lines', () => {
  const body = `
## EkoNails v2.5.0
- **Android APK:** \`EkoNails-v2.5.0.apk\`
- **OTA Web Bundle:** \`dist.zip\` (\`@capgo/capacitor-updater\`)

### ✨ ახალი ფუნქციები
- დაემატა „რა განახლდა“ ფანჯარა და ვერსიების ისტორია
- Google Calendar-ის 30 წუთით ადრე შეხსენებები

### 🔄 გაუმჯობესდა
- საქართველოს ქუჩების ძიება გახდა უფრო სწრაფი

### 🐛 გასწორდა
- მობილურ ეკრანზე ქვედა მენიუს დაშორების ხარვეზი
`;

  const parsed = parseReleaseNotes(body);
  assert.deepEqual(parsed.added, [
    'დაემატა „რა განახლდა“ ფანჯარა და ვერსიების ისტორია',
    'Google Calendar-ის 30 წუთით ადრე შეხსენებები',
  ]);
  assert.deepEqual(parsed.changed, ['საქართველოს ქუჩების ძიება გახდა უფრო სწრაფი']);
  assert.deepEqual(parsed.fixed, ['მობილურ ეკრანზე ქვედა მენიუს დაშორების ხარვეზი']);
  assert.equal(parsed.uncategorized.length, 0);
  assert.equal(parsed.technicalLinks.length, 2);
  assert.equal(hasAnyReleaseNotes(parsed), true);
});

test('parses English markdown headings and conventional commit inline tags', () => {
  const body = `
## Added
- Multi-car fuel profiles

## Changed
- Improved dark mode contrast

## Fixed
- Fixed parking rounding on 65-minute visits
`;

  const parsed = parseReleaseNotes(body);
  assert.deepEqual(parsed.added, ['Multi-car fuel profiles']);
  assert.deepEqual(parsed.changed, ['Improved dark mode contrast']);
  assert.deepEqual(parsed.fixed, ['Fixed parking rounding on 65-minute visits']);

  const inlineBody = `
- feat: დაემატა ახალი რეგიონების მხარდაჭერა
- improved: დაჩქარდა განრიგის ჩატვირთვა
- fix(calendar): გასწორდა კალენდრის სინქრონიზაცია
`;
  const inlineParsed = parseReleaseNotes(inlineBody);
  assert.deepEqual(inlineParsed.added, ['დაემატა ახალი რეგიონების მხარდაჭერა']);
  assert.deepEqual(inlineParsed.changed, ['დაჩქარდა განრიგის ჩატვირთვა']);
  assert.deepEqual(inlineParsed.fixed, ['გასწორდა კალენდრის სინქრონიზაცია']);
});

test('keeps plain uncategorized release notes as a clean bullet list', () => {
  const body = `
- განახლდა სერვისების ფასების სია
- გაუმჯობესდა ოფლაინ რეჟიმის სტაბილურობა
`;
  const parsed = parseReleaseNotes(body);
  assert.equal(parsed.added.length, 0);
  assert.equal(parsed.changed.length, 0);
  assert.equal(parsed.fixed.length, 0);
  assert.deepEqual(parsed.uncategorized, [
    'განახლდა სერვისების ფასების სია',
    'გაუმჯობესდა ოფლაინ რეჟიმის სტაბილურობა',
  ]);
});

test('formats Georgian release dates and normalizes version strings', () => {
  assert.equal(formatGeorgianReleaseDate('2026-12-19T10:00:00Z'), '19 დეკემბერი, 2026');
  assert.equal(normalizeVersion('v2.4.1'), '2.4.1');
  assert.equal(normalizeVersion('1.0.0'), '1.0.0');
});
