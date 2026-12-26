import test from 'node:test';
import assert from 'node:assert/strict';
import { Appointment, Client, UserSettings } from '../types';
import {
  computeDirectoryStatusCounts,
  enrichDirectoryClients,
  filterAndSortDirectoryClients,
  getAvailableDistrictOptions,
} from './clientsDirectory';

const SETTINGS: Pick<UserSettings, 'recurringMinDays' | 'recurringMaxDays'> = {
  recurringMinDays: 20,
  recurringMaxDays: 25,
};

function makeClient(overrides: Partial<Client>): Client {
  return {
    id: 'cli-1',
    ownerId: 'u-1',
    name: 'ნინო ბერიძე',
    phone: '+995 599 11 22 33',
    city: 'თბილისი',
    district: 'საბურთალო',
    street: 'პეკინის 14',
    apartment: 'ბინა 4',
    accessNotes: 'კოდი 1234',
    nailNotes: 'ნუდი',
    lat: 41.72,
    lng: 44.77,
    status: 'active',
    lastVisitDate: '',
    ...overrides,
  };
}

function makeApt(overrides: Partial<Appointment>): Appointment {
  return {
    id: 'apt-1',
    ownerId: 'u-1',
    clientId: 'cli-1',
    clientName: 'ნინო ბერიძე',
    clientPhone: '+995 599 11 22 33',
    city: 'თბილისი',
    district: 'საბურთალო',
    street: 'პეკინის 14',
    apartment: 'ბინა 4',
    accessNotes: '',
    lat: 41.72,
    lng: 44.77,
    date: '2026-05-01',
    startMinutes: 660,
    serviceIds: ['srv-1'],
    serviceNames: ['გელ-ლაქი'],
    baseDurationMinutes: 60,
    bufferMinutes: 10,
    useBuffer: false,
    totalDurationMinutes: 60,
    paidParking: false,
    parkingCost: 0,
    price: 60,
    travelKm: 3,
    travelMinutes: 12,
    travelCost: 4,
    travelSource: 'offline',
    transportMode: 'car',
    calendarEventId: '',
    notes: '',
    status: 'completed',
    ...overrides,
  };
}

test('enrichDirectoryClients classifies due, active, and new clients accurately', () => {
  const todayIso = '2026-05-25';
  const clients: Client[] = [
    makeClient({ id: 'c-due', name: 'ანა დრომოწეული', district: 'ვაკე', lastVisitDate: '2026-05-02' }),
    makeClient({ id: 'c-active', name: 'მარიამი აქტიური', district: 'საბურთალო', lastVisitDate: '2026-05-18' }),
    makeClient({ id: 'c-new', name: 'თამარი ახალი', district: 'ვერა', lastVisitDate: '' }),
  ];
  const appointments: Appointment[] = [
    makeApt({ id: 'a-1', clientId: 'c-active', date: '2026-05-18', status: 'completed' }),
    makeApt({ id: 'a-2', clientId: 'c-active', date: '2026-04-20', status: 'completed' }),
    makeApt({ id: 'a-3', clientId: 'c-due', date: '2026-05-02', status: 'completed' }),
    makeApt({ id: 'a-cancelled', clientId: 'c-new', date: '2026-05-20', status: 'cancelled' }),
  ];

  const enriched = enrichDirectoryClients(clients, appointments, SETTINGS, todayIso);
  const byId = new Map(enriched.map((e) => [e.client.id, e]));

  assert.equal(byId.get('c-due')?.directoryStatus, 'due');
  assert.equal(byId.get('c-due')?.statusLabelKa, 'დრო მოუწია');
  assert.equal(byId.get('c-due')?.visitCount, 1);

  assert.equal(byId.get('c-active')?.directoryStatus, 'active');
  assert.equal(byId.get('c-active')?.visitCount, 2);

  assert.equal(byId.get('c-new')?.directoryStatus, 'new');
  assert.equal(byId.get('c-new')?.visitCount, 0);

  const counts = computeDirectoryStatusCounts(enriched);
  assert.deepEqual(counts, { all: 3, online: 0, due: 1, active: 1, new: 1 });
});

test('filterAndSortDirectoryClients filters by search, phone digits, district, and status', () => {
  const todayIso = '2026-05-25';
  const clients: Client[] = [
    makeClient({
      id: 'c-1',
      name: 'ელენე ბერიძე',
      phone: '+995 599 10 20 30',
      district: 'ვაკე',
      street: 'ჭავჭავაძის 22',
      lastVisitDate: '2026-05-01',
    }),
    makeClient({
      id: 'c-2',
      name: 'სალომე კვარაცხელია',
      phone: '+995 577 44 55 66',
      district: 'საბურთალო',
      street: 'ყაზბეგის 10',
      lastVisitDate: '2026-05-20',
    }),
    makeClient({
      id: 'c-3',
      name: 'ნათია მაისურაძე',
      phone: '+995 555 99 88 77',
      city: 'რუსთავი',
      district: '',
      street: 'მეგობრობის 5',
      lastVisitDate: '',
    }),
  ];

  const enriched = enrichDirectoryClients(clients, [], SETTINGS, todayIso);
  const districts = getAvailableDistrictOptions(clients);
  assert.equal(districts.length, 3);
  assert.ok(districts.includes('რუსთავი'));

  // Search by phone digits ignoring spaces
  const byPhone = filterAndSortDirectoryClients(enriched, {
    search: '5774455',
    district: '',
    status: 'all',
    sortBy: 'name',
  });
  assert.deepEqual(byPhone.map((x) => x.client.id), ['c-2']);

  // Search by street
  const byStreet = filterAndSortDirectoryClients(enriched, {
    search: 'ჭავჭავაძის',
    district: '',
    status: 'all',
    sortBy: 'name',
  });
  assert.deepEqual(byStreet.map((x) => x.client.id), ['c-1']);

  // Filter by district
  const byDistrict = filterAndSortDirectoryClients(enriched, {
    search: '',
    district: 'რუსთავი',
    status: 'all',
    sortBy: 'name',
  });
  assert.deepEqual(byDistrict.map((x) => x.client.id), ['c-3']);

  // Filter by status = due
  const byStatus = filterAndSortDirectoryClients(enriched, {
    search: '',
    district: '',
    status: 'due',
    sortBy: 'name',
  });
  assert.deepEqual(byStatus.map((x) => x.client.id), ['c-1']);
});

test('filterAndSortDirectoryClients supports name, lastVisit, and visitCount sorting', () => {
  const todayIso = '2026-05-25';
  const clients: Client[] = [
    makeClient({ id: 'c-b', name: 'ბარბარე', lastVisitDate: '2026-05-10' }),
    makeClient({ id: 'c-a', name: 'ანა', lastVisitDate: '2026-05-22' }),
    makeClient({ id: 'c-c', name: 'გვანცა', lastVisitDate: '' }),
  ];
  const appointments: Appointment[] = [
    makeApt({ id: 'a1', clientId: 'c-b', date: '2026-05-10' }),
    makeApt({ id: 'a2', clientId: 'c-b', date: '2026-04-15' }),
    makeApt({ id: 'a3', clientId: 'c-b', date: '2026-03-20' }),
    makeApt({ id: 'a4', clientId: 'c-a', date: '2026-05-22' }),
  ];

  const enriched = enrichDirectoryClients(clients, appointments, SETTINGS, todayIso);

  const byName = filterAndSortDirectoryClients(enriched, {
    search: '',
    district: '',
    status: 'all',
    sortBy: 'name',
  });
  assert.deepEqual(byName.map((x) => x.client.id), ['c-a', 'c-b', 'c-c']);

  const byLastVisit = filterAndSortDirectoryClients(enriched, {
    search: '',
    district: '',
    status: 'all',
    sortBy: 'lastVisit',
  });
  assert.deepEqual(byLastVisit.map((x) => x.client.id), ['c-a', 'c-b', 'c-c']);

  const byVisitCount = filterAndSortDirectoryClients(enriched, {
    search: '',
    district: '',
    status: 'all',
    sortBy: 'visitCount',
  });
  assert.deepEqual(byVisitCount.map((x) => x.client.id), ['c-b', 'c-a', 'c-c']);
});
