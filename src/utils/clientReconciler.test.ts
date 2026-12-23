import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildClientDeletionKeys,
  migrateVitaToVika,
  reconcileClientsFromAppointments,
} from './clientReconciler';
import { mergeCustomerProfilesIntoClients } from './customerProfilesMerge';
import {
  createDefaultAppointments,
  createDefaultClients,
  createDefaultSettings,
} from '../data/sampleData';
import { enrichDirectoryClients } from './clientsDirectory';
import { Appointment, Client } from '../types';

function makeManualClient(overrides: Partial<Client> = {}): Client {
  return {
    id: 'cli-manual-giorgi',
    ownerId: 'uid-1',
    name: 'გიორგი მესხუ',
    phone: '+995 599 11 22 33',
    city: 'თბილისი',
    district: 'ვაკე',
    street: 'ჭავჭავაძე',
    apartment: '',
    accessNotes: '',
    nailNotes: 'ხელით დამატებული მომხმარებელი',
    lat: 41.7095,
    lng: 44.7568,
    status: 'active',
    lastVisitDate: '',
    ...overrides,
  };
}

test('reconcileClientsFromAppointments creates all 22 real users while preserving manually added clients', () => {
  const manualClient = makeManualClient();
  const appointments = createDefaultAppointments('uid-1');

  const result = reconcileClientsFromAppointments(
    [manualClient],
    appointments,
    'uid-1',
    '2026-12-21'
  );

  assert.equal(result.changed, true);
  // 1 manual client + 22 unique users from 38 visits = 23 total
  assert.equal(result.clients.length, 23);
  assert.equal(result.addedClients.length, 22);

  // Manually added user must be preserved intact
  const preserved = result.clients.find((c) => c.id === 'cli-manual-giorgi');
  assert.ok(preserved);
  assert.equal(preserved.name, 'გიორგი მესხუ');
  assert.equal(preserved.phone, '+995 599 11 22 33');

  // Verify real user stats are accurate (e.g. ვიკა has completed visit 2026-12-15 and upcoming visits)
  const vika = result.clients.find((c) => c.name === 'ვიკა');
  assert.ok(vika);
  assert.equal(vika.lastVisitDate, '2026-12-15');
  assert.equal(vika.status, 'scheduled');

  // Running a second time is a complete no-op (idempotent)
  const secondPass = reconcileClientsFromAppointments(
    result.clients,
    result.appointments,
    'uid-1',
    '2026-12-21'
  );
  assert.equal(secondPass.changed, false);
  assert.equal(secondPass.addedClients.length, 0);
  assert.equal(secondPass.clients.length, 23);
});

test('migrateVitaToVika renames ვიტა to ვიკა, merges duplicates into 1 client, and leaves თამო (ვიკასი) intact', () => {
  const baseClients = createDefaultClients('uid-1');
  const vikaExisting = baseClients.find((c) => c.id === 'cli-vika')!;
  const duplicateVita: Client = {
    ...vikaExisting,
    id: 'cli-vita',
    name: 'ვიტა',
    phone: '+995 555 99 88 77',
    district: 'ვერა',
    nailNotes: 'გელ-ლაქი უყვარს',
    lastVisitDate: '2026-12-18',
  };

  const clientsWithDuplicate: Client[] = [
    ...baseClients,
    duplicateVita,
  ];

  const baseApts = createDefaultAppointments('uid-1');
  const aptsWithLegacyVita: Appointment[] = baseApts.map((a, i) =>
    a.clientId === 'cli-vika' && i % 2 === 0
      ? { ...a, clientId: 'cli-vita', clientName: 'ვიტა' }
      : a
  );

  const migrated = migrateVitaToVika(clientsWithDuplicate, aptsWithLegacyVita);

  assert.equal(migrated.changed, true);
  assert.deepEqual(migrated.removedClientIds, ['cli-vita']);

  // Only ONE ვიკა exists, ZERO ვიტა exist
  const vikaClients = migrated.clients.filter((c) => c.name === 'ვიკა');
  const vitaClients = migrated.clients.filter((c) => c.name === 'ვიტა');
  assert.equal(vikaClients.length, 1);
  assert.equal(vitaClients.length, 0);

  // Merged client keeps non-empty phone, district, notes, and latest visit date
  assert.equal(vikaClients[0].id, 'cli-vika');
  assert.equal(vikaClients[0].phone, '+995 555 99 88 77');
  assert.equal(vikaClients[0].district, 'ვერა');
  assert.equal(vikaClients[0].nailNotes, 'გელ-ლაქი უყვარს');
  assert.equal(vikaClients[0].lastVisitDate, '2026-12-18');

  // All 5 visits now point to cli-vika with clientName === 'ვიკა'
  const vikaApts = migrated.appointments.filter((a) => a.clientId === 'cli-vika');
  assert.equal(vikaApts.length, 5);
  assert.equal(
    migrated.appointments.some((a) => a.clientName === 'ვიტა' || a.clientId === 'cli-vita'),
    false
  );

  // თამო (ვიკასი) must remain completely untouched
  const tamo = migrated.clients.find((c) => c.id === 'cli-tamo-vikasi');
  assert.ok(tamo);
  assert.equal(tamo.name, 'თამო (ვიკასი)');

  // Idempotent on second run
  const secondPass = migrateVitaToVika(migrated.clients, migrated.appointments);
  assert.equal(secondPass.changed, false);
});

test('enrichDirectoryClients counts visits accurately via clientName fallback when clientId is stale', () => {
  const settings = createDefaultSettings('uid-1');
  const client = makeManualClient({
    id: 'cli-fresh-id',
    name: 'დიკა',
    phone: '',
  });
  const aptWithStaleId: Appointment = {
    ...createDefaultAppointments('uid-1').find((a) => a.clientName === 'დიკა')!,
    clientId: 'stale-missing-id',
  };

  const enriched = enrichDirectoryClients([client], [aptWithStaleId], settings, '2026-12-21');
  assert.equal(enriched.length, 1);
  assert.equal(enriched[0].visitCount, 1);
});

test('deletedClientKeys prevents client resurrection by reconcileClientsFromAppointments and mergeCustomerProfilesIntoClients', () => {
  const baseClients = createDefaultClients('uid-1');
  const vika = baseClients.find((c) => c.id === 'cli-vika')!;
  const deletedKeys = buildClientDeletionKeys({
    id: vika.id,
    name: vika.name,
    phone: vika.phone,
    customerUid: 'cust-uid-vika',
  });

  const remainingClients = baseClients.filter((c) => c.id !== vika.id);
  const apts = createDefaultAppointments('uid-1');

  const deletedKeySet = new Set(deletedKeys);
  const reconciled = reconcileClientsFromAppointments(
    remainingClients,
    apts,
    'uid-1',
    '2026-12-21',
    deletedKeySet
  );
  assert.equal(
    reconciled.clients.some((c) => c.id === 'cli-vika' || c.name === 'ვიკა'),
    false
  );

  const merged = mergeCustomerProfilesIntoClients(
    reconciled.clients,
    [
      {
        uid: 'cust-uid-vika',
        name: 'ვიკა',
        phone: vika.phone,
        email: 'vika@example.com',
        city: 'თბილისი',
        district: 'ვაკე',
        address: '',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    'uid-1',
    {},
    deletedKeySet
  );
  assert.equal(
    merged.some((c) => c.customerUid === 'cust-uid-vika' || c.name === 'ვიკა'),
    false
  );
});
