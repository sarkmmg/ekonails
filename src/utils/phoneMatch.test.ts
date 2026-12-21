import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectDuplicateForBooking,
  findClientByPhone,
  getClientScheduledAppointments,
  mergeClientWithIncoming,
  normalizePhoneKey,
  phonesMatch,
} from './phoneMatch';
import { Appointment, Client } from '../types';

function makePhoneTestFixtures(): { clients: Client[]; appointments: Appointment[] } {
  const clients: Client[] = [
    {
      id: 'cli-test-1',
      ownerId: 'u1',
      name: 'დიკა',
      phone: '+995 599 42 18 70',
      city: 'თბილისი',
      district: 'საბურთალო',
      street: 'პეკინის 24',
      apartment: 'ბინა 12',
      accessNotes: '',
      nailNotes: '',
      lat: 41.7278,
      lng: 44.7495,
      status: 'scheduled',
      lastVisitDate: '2026-12-01',
    },
    {
      id: 'cli-test-2',
      ownerId: 'u1',
      name: 'მარინკა',
      phone: '+995 577 31 09 44',
      city: 'თბილისი',
      district: 'ვაკე',
      street: 'აბაშიძის 18',
      apartment: 'ბინა 4',
      accessNotes: '',
      nailNotes: '',
      lat: 41.7095,
      lng: 44.7568,
      status: 'scheduled',
      lastVisitDate: '2026-12-02',
    },
  ];

  const appointments: Appointment[] = [
    {
      id: 'apt-test-1',
      ownerId: 'u1',
      clientId: 'cli-test-1',
      clientName: 'დიკა',
      clientPhone: '+995 599 42 18 70',
      city: 'თბილისი',
      district: 'საბურთალო',
      street: 'პეკინის 24',
      apartment: 'ბინა 12',
      accessNotes: '',
      lat: 41.7278,
      lng: 44.7495,
      date: '2026-12-21',
      time: '12:00',
      startMinutes: 720,
      serviceIds: ['srv-1'],
      serviceNames: ['გელ-ლაქი + მოხსნა'],
      baseDurationMinutes: 75,
      bufferMinutes: 15,
      useBuffer: false,
      totalDurationMinutes: 75,
      paidParking: false,
      parkingCost: 0,
      price: 65,
      travelKm: 4,
      travelMinutes: 15,
      travelCost: 2,
      travelSource: 'offline',
      transportMode: 'car',
      calendarEventId: '',
      notes: '',
      status: 'scheduled',
    },
  ];

  return { clients, appointments };
}

test('normalizePhoneKey matches Georgian phone numbers across all formatting styles', () => {
  assert.equal(normalizePhoneKey('+995 599 12-34-56'), '599123456');
  assert.equal(normalizePhoneKey('599123456'), '599123456');
  assert.equal(normalizePhoneKey('995599123456'), '599123456');
  assert.equal(normalizePhoneKey('0 (599) 12 34 56'), '599123456');
  assert.equal(normalizePhoneKey('599 12 34'), '');
  assert.equal(normalizePhoneKey(''), '');
});

test('phonesMatch accurately compares formatted and unformatted numbers', () => {
  assert.equal(phonesMatch('+995 599 42 18 70', '599421870'), true);
  assert.equal(phonesMatch('599-42-18-70', '995 599 421870'), true);
  assert.equal(phonesMatch('+995 599 42 18 70', '+995 577 31 09 44'), false);
  assert.equal(phonesMatch('', ''), false);
});

test('findClientByPhone finds existing client regardless of name difference', () => {
  const { clients } = makePhoneTestFixtures();
  const match = findClientByPhone(clients, '599421870');
  assert.ok(match);
  assert.equal(match.id, 'cli-test-1');
  assert.equal(match.name, 'დიკა');
});

test('getClientScheduledAppointments returns only scheduled visits sorted chronologically', () => {
  const { clients, appointments } = makePhoneTestFixtures();
  const dika = clients.find((c) => c.id === 'cli-test-1')!;

  const active = getClientScheduledAppointments(appointments, dika);
  assert.equal(active.length, 1);
  assert.equal(active[0].id, 'apt-test-1');
  assert.equal(active[0].status, 'scheduled');
});

test('detectDuplicateForBooking triggers when new client phone matches existing client', () => {
  const { clients, appointments } = makePhoneTestFixtures();

  const match = detectDuplicateForBooking({
    phone: '599-42-18-70',
    isEdit: false,
    isCreatingNewClient: true,
    clients,
    appointments,
  });

  assert.ok(match);
  assert.equal(match.existingClient.id, 'cli-test-1');
  assert.equal(match.existingScheduledAppointments.length, 1);
});

test('detectDuplicateForBooking does NOT falsely trigger when editing the same client appointment', () => {
  const { clients, appointments } = makePhoneTestFixtures();

  const match = detectDuplicateForBooking({
    phone: '+995 599 42 18 70',
    isEdit: true,
    isCreatingNewClient: false,
    editingAppointmentId: 'apt-test-1',
    editingClientId: 'cli-test-1',
    clients,
    appointments,
  });

  assert.equal(match, null);
});

test('detectDuplicateForBooking triggers when editing and changing phone to another existing client', () => {
  const { clients, appointments } = makePhoneTestFixtures();

  const match = detectDuplicateForBooking({
    phone: '577310944',
    isEdit: true,
    isCreatingNewClient: false,
    editingAppointmentId: 'apt-test-1',
    editingClientId: 'cli-test-1',
    clients,
    appointments,
  });

  assert.ok(match);
  assert.equal(match.existingClient.id, 'cli-test-2');
});

test('mergeClientWithIncoming preserves existing ID, formatted phone, and updates non-empty fields', () => {
  const { clients } = makePhoneTestFixtures();
  const dika = clients.find((c) => c.id === 'cli-test-1')!;
  const merged = mergeClientWithIncoming(dika, {
    phone: '599421870',
    street: 'ვაჟა-ფშაველას 10',
    apartment: '',
    status: 'scheduled',
  });

  assert.equal(merged.id, 'cli-test-1');
  assert.equal(merged.street, 'ვაჟა-ფშაველას 10');
  assert.equal(merged.apartment, dika.apartment);
  assert.equal(merged.phone, '+995 599 42 18 70');
});
