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
import { createDefaultAppointments, createDefaultClients } from '../data/sampleData';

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
  const clients = createDefaultClients();
  const match = findClientByPhone(clients, '599421870');
  assert.ok(match);
  assert.equal(match.id, 'cli-nino');
  assert.equal(match.name, 'ნინო ბერიძე');
});

test('getClientScheduledAppointments returns only scheduled visits sorted chronologically', () => {
  const clients = createDefaultClients();
  const appointments = createDefaultAppointments();
  const nino = clients.find((c) => c.id === 'cli-nino')!;

  const active = getClientScheduledAppointments(appointments, nino);
  assert.equal(active.length, 1);
  assert.equal(active[0].id, 'apt-today-1');
  assert.equal(active[0].status, 'scheduled');
});

test('detectDuplicateForBooking triggers when new client phone matches existing client', () => {
  const clients = createDefaultClients();
  const appointments = createDefaultAppointments();

  const match = detectDuplicateForBooking({
    phone: '599-42-18-70',
    isEdit: false,
    isCreatingNewClient: true,
    clients,
    appointments,
  });

  assert.ok(match);
  assert.equal(match.existingClient.id, 'cli-nino');
  assert.equal(match.existingScheduledAppointments.length, 1);
});

test('detectDuplicateForBooking does NOT falsely trigger when editing the same client appointment', () => {
  const clients = createDefaultClients();
  const appointments = createDefaultAppointments();

  const match = detectDuplicateForBooking({
    phone: '+995 599 42 18 70',
    isEdit: true,
    isCreatingNewClient: false,
    editingAppointmentId: 'apt-today-1',
    editingClientId: 'cli-nino',
    clients,
    appointments,
  });

  assert.equal(match, null);
});

test('detectDuplicateForBooking triggers when editing and changing phone to another existing client', () => {
  const clients = createDefaultClients();
  const appointments = createDefaultAppointments();

  const match = detectDuplicateForBooking({
    phone: '577310944',
    isEdit: true,
    isCreatingNewClient: false,
    editingAppointmentId: 'apt-today-1',
    editingClientId: 'cli-nino',
    clients,
    appointments,
  });

  assert.ok(match);
  assert.equal(match.existingClient.id, 'cli-mariam');
});

test('mergeClientWithIncoming preserves existing ID, formatted phone, and updates non-empty fields', () => {
  const clients = createDefaultClients();
  const nino = clients.find((c) => c.id === 'cli-nino')!;
  const merged = mergeClientWithIncoming(nino, {
    phone: '599421870',
    street: 'ვაჟა-ფშაველას 10',
    apartment: '',
    status: 'scheduled',
  });

  assert.equal(merged.id, 'cli-nino');
  assert.equal(merged.street, 'ვაჟა-ფშაველას 10');
  assert.equal(merged.apartment, nino.apartment);
  assert.equal(merged.phone, '+995 599 42 18 70');
});
