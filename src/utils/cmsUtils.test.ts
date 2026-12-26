import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PUBLIC_SITE_SETTINGS,
  SUPER_ADMIN_EMAIL,
  convertExternalImageUrl,
  deriveEnabledTelegramChatIds,
  extractFirstImageUrlFromText,
  getPortfolioCategoryLabel,
  isAuthorizedAdminEmail,
  normalizeGeorgianPhone,
  renderTelegramTemplate,
  sanitizeAdminEmailsList,
  sanitizePublicSiteSettings,
  sanitizeTelegramConfig,
} from './cmsUtils';
import {
  LEGACY_DEMO_CLIENT_NAMES,
  REAL_SEED_MIGRATION_FLAG,
  containsLegacyDemoData,
  filterOutLegacyDemoRecords,
} from './flexibleBooking';
import { Appointment, Client } from '../types';

function makeTestClient(id: string, name: string): Client {
  return {
    id,
    ownerId: 'u1',
    name,
    phone: '599 11 22 33',
    city: 'თბილისი',
    district: 'ვაკე',
    street: '',
    apartment: '',
    accessNotes: '',
    nailNotes: '',
    lat: 41.71,
    lng: 44.76,
    status: 'active',
    lastVisitDate: '2026-05-01',
  };
}

function makeTestAppointment(id: string, clientId: string, clientName: string): Appointment {
  return {
    id,
    ownerId: 'u1',
    clientId,
    clientName,
    clientPhone: '599 11 22 33',
    city: 'თბილისი',
    district: 'ვაკე',
    street: '',
    apartment: '',
    accessNotes: '',
    lat: 41.71,
    lng: 44.76,
    date: '2026-05-12',
    startMinutes: 600,
    baseDurationMinutes: 80,
    bufferMinutes: 10,
    useBuffer: true,
    totalDurationMinutes: 90,
    serviceIds: ['s1'],
    serviceNames: ['გელ-ლაქი'],
    paidParking: false,
    parkingCost: 2,
    price: 55,
    travelKm: 4,
    travelMinutes: 15,
    travelCost: 3,
    travelSource: 'offline',
    transportMode: 'car',
    calendarEventId: '',
    notes: '',
    status: 'scheduled',
  };
}

describe('cmsUtils — Drive URLs, Phone Validation, Multi-Admin & Telegram Templates', () => {
  it('converts Google Drive share links into direct lh3 image URLs', () => {
    const fileUrl =
      'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz12345/view?usp=sharing';
    const res1 = convertExternalImageUrl(fileUrl);
    assert.equal(res1.ok, true);
    assert.equal(res1.wasGoogleDriveConverted, true);
    assert.equal(
      res1.url,
      'https://lh3.googleusercontent.com/d/1AbCdEfGhIjKlMnOpQrStUvWxYz12345'
    );

    const openUrl = 'https://drive.google.com/open?id=9ZyXwVuTsRqPoNmLkJiHgFeDcBa98765';
    const res2 = convertExternalImageUrl(openUrl);
    assert.equal(res2.ok, true);
    assert.equal(
      res2.url,
      'https://lh3.googleusercontent.com/d/9ZyXwVuTsRqPoNmLkJiHgFeDcBa98765'
    );
  });

  it('rejects unsafe javascript: or non-http schemes while keeping valid https and data:image URLs', () => {
    assert.equal(convertExternalImageUrl('javascript:alert(1)').ok, false);
    assert.equal(convertExternalImageUrl('data:text/html,<script>alert(1)</script>').ok, false);

    const httpsRes = convertExternalImageUrl('https://example.com/nail.jpg');
    assert.equal(httpsRes.ok, true);
    assert.equal(httpsRes.url, 'https://example.com/nail.jpg');

    const dataRes = convertExternalImageUrl('data:image/jpeg;base64,/9j/4AAQ');
    assert.equal(dataRes.ok, true);
    assert.equal(dataRes.url, 'data:image/jpeg;base64,/9j/4AAQ');

    assert.equal(getPortfolioCategoryLabel('french_design'), 'ფრენჩი / დიზაინი');
  });

  it('extracts and converts the first Google Drive URL from chat text', () => {
    const text =
      'დაამატე ეს ფოტო გალერეაში: https://drive.google.com/file/d/1234567890abcdefG/view?usp=drivesdk მადლობა';
    assert.equal(
      extractFirstImageUrlFromText(text),
      'https://lh3.googleusercontent.com/d/1234567890abcdefG'
    );
  });

  it('validates and formats Georgian mobile phone numbers (5XX XX XX XX)', () => {
    const res1 = normalizeGeorgianPhone('599123456');
    assert.equal(res1.valid, true);
    assert.equal(res1.formatted, '599 12 34 56');

    const res2 = normalizeGeorgianPhone('+995 (577) 11-22-33');
    assert.equal(res2.valid, true);
    assert.equal(res2.formatted, '577 11 22 33');

    const invalid = normalizeGeorgianPhone('12345');
    assert.equal(invalid.valid, false);
  });

  it('enforces immutable Super Admin and dynamic admin list sanitization', () => {
    assert.equal(isAuthorizedAdminEmail(SUPER_ADMIN_EMAIL, []), true);
    assert.equal(isAuthorizedAdminEmail('SARKMMG@GMAIL.COM', []), true);
    assert.equal(isAuthorizedAdminEmail('guest@gmail.com', ['eko@gmail.com']), false);
    assert.equal(isAuthorizedAdminEmail('eko@gmail.com', ['EKO@gmail.com']), true);

    const sanitized = sanitizeAdminEmailsList([
      SUPER_ADMIN_EMAIL,
      'Eko@gmail.com',
      'eko@gmail.com',
      'not-an-email',
    ]);
    assert.deepEqual(sanitized, ['eko@gmail.com']);
  });

  it('renders Telegram template variables cleanly', () => {
    const rendered = renderTelegramTemplate(
      'შეკვეთა: {name} ({phone}) — {service}, {date} {time}, {district}, {address}. {note}',
      {
        name: 'ნინო',
        phone: '599 12 34 56',
        service: 'გელ-ლაქი',
        date: '2026-05-12',
        time: '15:00',
        district: 'ვაკე',
        address: 'აბაშიძის 10',
        note: 'ფრენჩი',
      }
    );
    assert.equal(
      rendered,
      'შეკვეთა: ნინო (599 12 34 56) — გელ-ლაქი, 2026-05-12 15:00, ვაკე, აბაშიძის 10. ფრენჩი'
    );
  });

  it('defaults public site settings toggles to OFF (false) and strictly sanitizes values', () => {
    assert.equal(DEFAULT_PUBLIC_SITE_SETTINGS.showPricesOnPublicSite, false);
    assert.equal(DEFAULT_PUBLIC_SITE_SETTINGS.allowGuestBooking, false);

    const nullRes = sanitizePublicSiteSettings(null);
    assert.equal(nullRes.showPricesOnPublicSite, false);
    assert.equal(nullRes.allowGuestBooking, false);

    const validRes = sanitizePublicSiteSettings({
      showPricesOnPublicSite: true,
      allowGuestBooking: false,
    });
    assert.equal(validRes.showPricesOnPublicSite, true);
    assert.equal(validRes.allowGuestBooking, false);

    const invalidRes = sanitizePublicSiteSettings({
      showPricesOnPublicSite: 'true' as unknown as boolean,
      allowGuestBooking: 1 as unknown as boolean,
    });
    assert.equal(invalidRes.showPricesOnPublicSite, false);
    assert.equal(invalidRes.allowGuestBooking, false);
  });

  it('auto-migrates legacy Telegram chatIds (string[] and {id, label}[]) into recipients and derives enabled chatIds', () => {
    const fromStrings = sanitizeTelegramConfig({
      enabled: true,
      botToken: '123:ABC',
      chatIds: ['111111', '222222', '111111'],
    });
    assert.deepEqual(fromStrings.recipients, [
      { chatId: '111111', name: 'მიმღები', enabled: true },
      { chatId: '222222', name: 'მიმღები', enabled: true },
    ]);
    assert.deepEqual(fromStrings.chatIds, ['111111', '222222']);

    const fromLegacyObjects = sanitizeTelegramConfig({
      enabled: true,
      chatIds: [
        { id: '555', label: 'ეკო' },
        { id: '777', label: '' },
      ] as unknown as string[],
    });
    assert.deepEqual(fromLegacyObjects.recipients, [
      { chatId: '555', name: 'ეკო', enabled: true },
      { chatId: '777', name: 'მიმღები', enabled: true },
    ]);
    assert.deepEqual(fromLegacyObjects.chatIds, ['555', '777']);

    const withToggledOff = sanitizeTelegramConfig({
      enabled: true,
      recipients: [
        { chatId: '555', name: 'ეკო', enabled: true },
        { chatId: '777', name: 'გიორგი', enabled: false },
      ],
    });
    assert.equal(withToggledOff.recipients.length, 2);
    assert.deepEqual(withToggledOff.chatIds, ['555']);
    assert.deepEqual(deriveEnabledTelegramChatIds(withToggledOff.recipients), ['555']);
  });
});

describe('flexibleBooking — Cloud + Local Demo Data Purge v3', () => {
  it('uses ekonails_real_seed_v3 and purges all 8 legacy demo names while keeping real users', () => {
    assert.equal(REAL_SEED_MIGRATION_FLAG, 'ekonails_real_seed_v3');
    assert.ok(LEGACY_DEMO_CLIENT_NAMES.length >= 8);

    const mixedClients = [
      makeTestClient('c1', 'თეონა მამულაშვილი'),
      makeTestClient('c2', 'ლიკა ხუციშვილი'),
      makeTestClient('c3', 'სოფო მაისურაძე'),
      makeTestClient('c4', 'ნინო ბერიძე'),
      makeTestClient('c5', 'ვიკა (ვაკე)'),
    ];
    const mixedApts = [
      makeTestAppointment('a1', 'c1', 'თეონა მამულაშვილი'),
      makeTestAppointment('a2', 'c5', 'ვიკა (ვაკე)'),
    ];

    assert.equal(containsLegacyDemoData(mixedClients, mixedApts), true);
    const cleaned = filterOutLegacyDemoRecords(mixedClients, mixedApts);
    assert.equal(cleaned.removedClientIds.length, 4);
    assert.equal(cleaned.removedAppointmentIds.length, 1);
    assert.deepEqual(
      cleaned.clients.map((c) => c.name),
      ['ვიკა (ვაკე)']
    );
    assert.deepEqual(
      cleaned.appointments.map((a) => a.clientName),
      ['ვიკა (ვაკე)']
    );
  });
});
