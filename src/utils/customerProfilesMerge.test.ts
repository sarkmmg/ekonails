import test from 'node:test';
import assert from 'node:assert/strict';
import { Client, CustomerProfile } from '../types';
import {
  buildCustomerAvatarLookupMaps,
  makeWebsiteClientId,
  mergeCustomerProfilesIntoClients,
  WaAvatarCacheMap,
} from './customerProfilesMerge';

const CUSTOM_IMG = 'data:image/jpeg;base64,/9j/CUSTOM';
const WA_IMG = 'data:image/jpeg;base64,/9j/WHATSAPP';
const GOOGLE_PHOTO = 'https://lh3.googleusercontent.com/a/example-photo=s96-c';

function makeClient(overrides: Partial<Client> = {}): Client {
  return {
    id: 'client-1',
    ownerId: 'admin-1',
    name: 'ნინო ბერიძე',
    phone: '+995 599 11 22 33',
    city: 'თბილისი',
    district: 'ვაკე',
    street: 'ჭავჭავაძის 10',
    apartment: 'ბინა 4',
    accessNotes: '',
    nailNotes: '',
    lat: 41.71,
    lng: 44.75,
    status: 'active',
    lastVisitDate: '2026-12-10',
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-10T10:00:00.000Z',
    ...overrides,
  };
}

function makeProfile(overrides: Partial<CustomerProfile> = {}): CustomerProfile {
  return {
    uid: 'cust-uid-1',
    email: 'nino@example.com',
    name: 'ნინო ბერიძე',
    phone: '599112233',
    city: 'თბილისი',
    district: 'საბურთალო',
    address: 'პეკინის 25',
    note: '',
    customAvatar: '',
    photoURL: GOOGLE_PHOTO,
    registeredVia: 'google',
    createdAt: '2026-12-15T10:00:00.000Z',
    updatedAt: '2026-12-16T10:00:00.000Z',
    ...overrides,
  };
}

test('mergeCustomerProfilesIntoClients adds new website users with 0 visits and website badge metadata', () => {
  const profile = makeProfile({
    uid: 'new-user-42',
    name: 'მარიამ კახიძე',
    phone: '+995 577 88 99 00',
    email: 'mariam@example.com',
    registeredVia: 'email',
  });

  const merged = mergeCustomerProfilesIntoClients([makeClient()], [profile], 'admin-1', {});
  assert.equal(merged.length, 2);

  const webClient = merged.find((c) => c.customerUid === 'new-user-42');
  assert.ok(webClient);
  assert.equal(webClient.id, makeWebsiteClientId('new-user-42'));
  assert.equal(webClient.source, 'website');
  assert.equal(webClient.registeredVia, 'email');
  assert.equal(webClient.lastVisitDate, '');
  assert.equal(webClient.email, 'mariam@example.com');
});

test('mergeCustomerProfilesIntoClients deduplicates by normalized phone or email instead of duplicating', () => {
  const existing = makeClient({
    phone: '599 11 22 33',
    updatedAt: '2026-12-10T10:00:00.000Z',
  });
  const profile = makeProfile({
    uid: 'uid-dedup',
    phone: '+995 599 112233',
    district: 'საბურთალო',
    address: 'პეკინის 25',
    customAvatar: CUSTOM_IMG,
    updatedAt: '2026-12-20T12:00:00.000Z',
  });

  const merged = mergeCustomerProfilesIntoClients([existing], [profile], 'admin-1', {});
  assert.equal(merged.length, 1);
  assert.equal(merged[0].id, 'client-1');
  assert.equal(merged[0].customerUid, 'uid-dedup');
  assert.equal(merged[0].source, 'website');
  assert.equal(merged[0].customAvatar, CUSTOM_IMG);
  assert.equal(merged[0].district, 'საბურთალო');
  assert.equal(merged[0].street, 'პეკინის 25');
});

test('mergeCustomerProfilesIntoClients hydrates cached WhatsApp avatars and buildCustomerAvatarLookupMaps respects strict priority', () => {
  const profileGoogleOnly = makeProfile({
    uid: 'uid-google',
    phone: '+995 599 33 44 55',
    customAvatar: '',
    photoURL: GOOGLE_PHOTO,
  });
  const profileWithCustom = makeProfile({
    uid: 'uid-custom',
    phone: '+995 599 66 77 88',
    email: 'custom@example.com',
    customAvatar: CUSTOM_IMG,
    photoURL: GOOGLE_PHOTO,
  });

  const waCache: WaAvatarCacheMap = {
    '599334455': { dataUrl: WA_IMG, updatedAt: 1700000000000 },
    '599667788': { dataUrl: WA_IMG, updatedAt: 1700000000000 },
  };

  const merged = mergeCustomerProfilesIntoClients(
    [],
    [profileGoogleOnly, profileWithCustom],
    'admin-1',
    waCache
  );

  const maps = buildCustomerAvatarLookupMaps(merged, [profileGoogleOnly, profileWithCustom], waCache);
  // WhatsApp wins over Google photoURL
  assert.equal(maps.byUid['uid-google'], WA_IMG);
  assert.equal(maps.byPhone['599334455'], WA_IMG);
  // Custom uploaded avatar wins over WhatsApp & Google
  assert.equal(maps.byUid['uid-custom'], CUSTOM_IMG);
  assert.equal(maps.byPhone['599667788'], CUSTOM_IMG);
});
