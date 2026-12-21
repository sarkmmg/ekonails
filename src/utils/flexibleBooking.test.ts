import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_DAYS_OFF,
  LEGACY_DEMO_CLIENT_NAMES,
  TBD_BADGE_LABELS,
  decodeAppointmentFromFirestore,
  encodeAppointmentForFirestore,
  formatSafePrice,
  hasAnyTbdFields,
  isDayOffDate,
  isDurationUnknown,
  isPriceUnknown,
  isServiceUnknown,
  isTimeUnknown,
  shouldMigrateLegacyDemoData,
} from './flexibleBooking';
import {
  createDefaultAppointments,
  createDefaultClients,
  createDefaultServices,
  createDefaultSettings,
} from '../data/sampleData';
import { buildDailyScheduleMetrics } from './scheduleSummary';
import { analyzeBidirectionalFit } from './scheduling';
import { filterAndGroupBookings } from './bookingsFilter';
import {
  buildAssistantContextSnapshot,
  buildAssistantSystemPrompt,
  sanitizeAssistantAction,
} from './assistantContext';
import { Appointment } from '../types';

test('real seed contains exact 22 unique clients, 38 visits, 3 rest days, and zero demo names', () => {
  const clients = createDefaultClients();
  const appointments = createDefaultAppointments();
  const settings = createDefaultSettings();

  assert.equal(clients.length, 22);
  const uniqueNames = new Set(clients.map((c) => c.name.trim()));
  assert.equal(uniqueNames.size, 22);

  // No legacy demo names remain
  for (const demoName of LEGACY_DEMO_CLIENT_NAMES) {
    assert.equal(
      clients.some((c) => c.name === demoName),
      false,
      `Found legacy demo client: ${demoName}`
    );
  }
  assert.equal(shouldMigrateLegacyDemoData(clients, false), false);

  assert.equal(appointments.length, 38);
  const completed = appointments.filter((a) => a.status === 'completed');
  const scheduled = appointments.filter((a) => a.status === 'scheduled');
  assert.equal(completed.length, 17);
  assert.equal(scheduled.length, 21);

  for (const apt of completed) {
    assert.ok(apt.date < '2026-12-21', `Expected completed visit before 2026-12-21, got ${apt.date}`);
  }
  for (const apt of scheduled) {
    assert.ok(apt.date >= '2026-12-21', `Expected scheduled visit >= 2026-12-21, got ${apt.date}`);
  }

  assert.deepEqual(settings.daysOff, [...DEFAULT_DAYS_OFF]);
  assert.equal(isDayOffDate('2026-12-17', settings.daysOff), true);
  assert.equal(isDayOffDate('2026-12-20', settings.daysOff), true);
  assert.equal(isDayOffDate('2026-12-23', settings.daysOff), true);
  assert.equal(isDayOffDate('2026-12-21', settings.daysOff), false);
});

test('shouldMigrateLegacyDemoData detects old demo clients and respects migration flag', () => {
  assert.equal(shouldMigrateLegacyDemoData([{ name: 'ნინო ბერიძე' }], false), true);
  assert.equal(shouldMigrateLegacyDemoData([{ name: 'მარიამ კალანდაძე' }], false), true);
  assert.equal(shouldMigrateLegacyDemoData([{ name: 'ნინო ბერიძე' }], true), false);
  assert.equal(shouldMigrateLegacyDemoData([{ name: 'დიკა' }, { name: 'მარინკა' }], false), false);
  assert.equal(shouldMigrateLegacyDemoData([], false), false);
});

test('TBD predicates and Firestore encode/decode round-trip preserve flexible bookings', () => {
  const flexibleApt: Appointment = {
    id: 'apt-flex-1',
    ownerId: 'uid-1',
    clientId: 'cli-1',
    clientName: 'თამო (ვიკასი)',
    clientPhone: '',
    city: 'თბილისი',
    district: 'საბურთალო',
    street: '',
    apartment: '',
    accessNotes: '',
    lat: 41.7278,
    lng: 44.7495,
    date: '2026-12-22',
    time: '',
    timeUnknown: true,
    serviceUnknown: true,
    priceUnknown: true,
    startMinutes: 0,
    serviceIds: [],
    serviceNames: [],
    baseDurationMinutes: 0,
    bufferMinutes: 0,
    useBuffer: false,
    totalDurationMinutes: 0,
    paidParking: false,
    parkingCost: 0,
    price: 0,
    travelKm: 0,
    travelMinutes: 0,
    travelCost: 0,
    travelSource: 'offline',
    transportMode: 'car',
    calendarEventId: '',
    notes: 'დრო და სერვისი დასაზუსტებელია',
    status: 'scheduled',
  };

  assert.equal(isTimeUnknown(flexibleApt), true);
  assert.equal(isServiceUnknown(flexibleApt), true);
  assert.equal(isDurationUnknown(flexibleApt), true);
  assert.equal(isPriceUnknown(flexibleApt), true);
  assert.equal(hasAnyTbdFields(flexibleApt), true);
  assert.equal(formatSafePrice(flexibleApt), TBD_BADGE_LABELS.price);

  const encoded = encodeAppointmentForFirestore(flexibleApt);
  // Satisfies strict Firestore rules
  assert.ok(encoded.serviceIds.length >= 1);
  assert.ok(encoded.totalDurationMinutes >= 5);
  assert.ok(encoded.startMinutes >= 0 && encoded.startMinutes <= 1439);

  // Simulate Firestore snapshot doc containing encoded fields without extra unknown keys
  const firestoreDoc: Appointment = {
    ...flexibleApt,
    time: undefined,
    timeUnknown: undefined,
    serviceUnknown: undefined,
    priceUnknown: undefined,
    ...encoded,
  };

  const decoded = decodeAppointmentFromFirestore(firestoreDoc);
  assert.equal(isTimeUnknown(decoded), true);
  assert.equal(isServiceUnknown(decoded), true);
  assert.equal(isPriceUnknown(decoded), true);
  assert.equal(decoded.time, '');
  assert.deepEqual(decoded.serviceIds, []);
  assert.deepEqual(decoded.serviceNames, []);
  assert.equal(decoded.totalDurationMinutes, 0);
  assert.equal(decoded.price, 0);
  assert.equal(decoded.calendarEventId, '');
});

test('buildDailyScheduleMetrics separates timed and TBD-time visits without NaN', () => {
  const appointments = createDefaultAppointments();
  const settings = createDefaultSettings();

  // 2026-12-25 has 1 timed (14:00 თამო (ვიკასი)) and 1 TBD-time (მარი (დიღომი))
  const dec25Apts = appointments.filter((a) => a.date === '2026-12-25');
  const dec25 = buildDailyScheduleMetrics(dec25Apts, settings);
  assert.equal(dec25.summary.visits, 2);
  assert.equal(dec25.summary.timedVisits, 1);
  assert.equal(dec25.enriched.length, 1);
  assert.equal(dec25.enriched[0].apt.clientName, 'თამო (ვიკასი)');
  assert.equal(dec25.tbdTimeItems.length, 1);
  assert.equal(dec25.tbdTimeItems[0].clientName, 'მარი (დიღომი)');
  assert.equal(dec25.summary.tbdTimeCount, 1);
  assert.equal(dec25.summary.tbdCount, 2);
  assert.equal(Number.isNaN(dec25.summary.revenue), false);
  assert.equal(Number.isNaN(dec25.summary.totalDistanceKm), false);

  // 2026-12-21 has 3 TBD-time visits: დიკა, მარინკა, ვიკა
  const dec21Apts = appointments.filter((a) => a.date === '2026-12-21');
  const dec21 = buildDailyScheduleMetrics(dec21Apts, settings);
  assert.equal(dec21.summary.visits, 3);
  assert.equal(dec21.summary.timedVisits, 0);
  assert.equal(dec21.tbdTimeItems.length, 3);
  assert.ok(dec21.tbdTimeItems.some((a) => a.clientName === 'ვიკა'));
  assert.equal(dec21.tbdTimeItems.some((a) => a.clientName === 'ვიტა'), false);
  assert.equal(dec21.summary.totalDistanceKm, 0);
  assert.equal(dec21.summary.revenue, 0);
});

test('analyzeBidirectionalFit ignores TBD-time peers on the same date', () => {
  const appointments = createDefaultAppointments();
  const settings = createDefaultSettings();
  const dec21 = appointments.filter((a) => a.date === '2026-12-21');

  const analysis = analyzeBidirectionalFit({
    date: '2026-12-21',
    proposedStartMinutes: 12 * 60,
    totalDurationMinutes: 60,
    targetCoords: { lat: 41.7278, lng: 44.7495 },
    dayAppointments: dec21,
    settings,
  });

  assert.equal(analysis.verdict, 'fits');
  assert.equal(analysis.prevAppointment, null);
  assert.equal(analysis.nextAppointment, null);
});

test('filterAndGroupBookings sorts timed visits before TBD-time visits on the same date', () => {
  const appointments = createDefaultAppointments();
  const result = filterAndGroupBookings(appointments, {
    filter: 'upcoming',
    searchQuery: '',
    todayIso: '2026-12-25',
    nowMinutes: 10 * 60,
  });

  const decGroup = result.groups.find((g) => g.monthKey === '2026-12');
  assert.ok(decGroup, 'Expected 2026-12 group');
  const dec25Items = decGroup.items.filter((a) => a.date === '2026-12-25');
  assert.equal(dec25Items.length, 2);
  assert.equal(dec25Items[0].clientName, 'თამო (ვიკასი)');
  assert.equal(isTimeUnknown(dec25Items[0]), false);
  assert.equal(dec25Items[1].clientName, 'მარი (დიღომი)');
  assert.equal(isTimeUnknown(dec25Items[1]), true);
});

test('assistantContext exposes daysOff and sanitizes flexible open_new_booking action', () => {
  const clients = createDefaultClients();
  const appointments = createDefaultAppointments();
  const services = createDefaultServices();
  const settings = createDefaultSettings();

  const snapshot = buildAssistantContextSnapshot({
    appointments,
    clients,
    services,
    settings,
    todayIso: '2026-12-20',
    currentMinutes: 13 * 60,
  });

  assert.deepEqual(snapshot.daysOff, [...DEFAULT_DAYS_OFF]);
  const prompt = buildAssistantSystemPrompt(snapshot);
  assert.ok(prompt.includes('timeUnknown'));
  assert.ok(prompt.includes('serviceUnknown'));
  assert.ok(prompt.includes('2026-12-20'));

  const sanitized = sanitizeAssistantAction({
    type: 'open_new_booking',
    label: 'ვიკას ჩაწერა ხვალ',
    payload: {
      date: '2026-12-21',
      clientName: 'ვიკა',
      timeUnknown: true,
      serviceUnknown: true,
    },
  });

  assert.ok(sanitized);
  assert.equal(sanitized.type, 'open_new_booking');
  assert.equal(sanitized.timeUnknown, true);
  assert.equal(sanitized.serviceUnknown, true);
  assert.equal(sanitized.payload?.timeUnknown, true);
  assert.equal(sanitized.payload?.serviceUnknown, true);
});
