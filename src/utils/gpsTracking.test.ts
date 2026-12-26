import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ARRIVAL_RADIUS_METERS,
  distanceMeters,
  evaluateGpsTrackingState,
} from './gpsTracking';
import { Appointment } from '../types';

function makeApt(overrides: Partial<Appointment>): Appointment {
  return {
    id: 'apt-1',
    ownerId: 'u1',
    clientId: 'cli-1',
    clientName: 'ნინო ბერიძე',
    clientPhone: '+995 599 42 18 70',
    city: 'თბილისი',
    district: 'საბურთალო',
    street: 'პეკინის 24',
    apartment: 'ბინა 14',
    accessNotes: '',
    lat: 41.7248,
    lng: 44.7736,
    date: '2026-05-10',
    startMinutes: 600, // 10:00
    serviceIds: ['srv-1'],
    serviceNames: ['გელ-ლაქი'],
    baseDurationMinutes: 60,
    bufferMinutes: 10,
    useBuffer: false,
    totalDurationMinutes: 60, // ends 11:00
    paidParking: false,
    parkingCost: 0,
    price: 55,
    travelKm: 3,
    travelMinutes: 15,
    travelCost: 1,
    travelSource: 'offline',
    transportMode: 'car',
    calendarEventId: '',
    notes: '',
    status: 'scheduled',
    ...overrides,
  };
}

test('distanceMeters returns ~0 for same point and accurate distance for Saburtalo to Vake', () => {
  assert.equal(distanceMeters({ lat: 41.7248, lng: 44.7736 }, { lat: 41.7248, lng: 44.7736 }), 0);
  const d = distanceMeters({ lat: 41.7248, lng: 44.7736 }, { lat: 41.7082, lng: 44.7659 });
  assert.ok(d > 1700 && d < 2200, `Expected ~1950m, got ${d}m`);
});

test('evaluateGpsTrackingState checks in within 200m of scheduled visit', () => {
  const apt1 = makeApt({ id: 'apt-1', startMinutes: 600, totalDurationMinutes: 60 });
  const res = evaluateGpsTrackingState({
    position: { lat: 41.7249, lng: 44.7737, timestampMs: 1_000_000 },
    todayIso: '2026-05-10',
    currentMinutes: 605,
    appointments: [apt1],
    activeCheckIn: null,
    dismissedDelayIds: new Set(),
    alreadyAutoCompletedIds: new Set(),
  });

  assert.ok(res.nextCheckIn);
  assert.equal(res.nextCheckIn?.appointmentId, 'apt-1');
  assert.ok((res.nextCheckIn?.distanceMeters ?? 999) <= ARRIVAL_RADIUS_METERS);
  assert.equal(res.autoCompleteAppointment, null);
});

test('evaluateGpsTrackingState auto-completes visit when departing >400m after >=20m dwell', () => {
  const apt1 = makeApt({ id: 'apt-1', startMinutes: 600, totalDurationMinutes: 60 });
  const arrivedAtMs = 1_000_000;
  const departedAtMs = arrivedAtMs + 25 * 60_000; // 25 min later

  const res = evaluateGpsTrackingState({
    // Now ~1.9 km away in Vake
    position: { lat: 41.7082, lng: 44.7659, timestampMs: departedAtMs },
    todayIso: '2026-05-10',
    currentMinutes: 630, // even before 11:00 end time, dwell >= 20 min
    appointments: [apt1],
    activeCheckIn: {
      appointmentId: 'apt-1',
      clientName: apt1.clientName,
      district: apt1.district,
      arrivedAtMs,
      distanceMeters: 25,
    },
    dismissedDelayIds: new Set(),
    alreadyAutoCompletedIds: new Set(),
  });

  assert.equal(res.nextCheckIn, null);
  assert.equal(res.autoCompleteAppointment?.id, 'apt-1');
});

test('evaluateGpsTrackingState does NOT auto-complete if specialist leaves after only 5m before end time', () => {
  const apt1 = makeApt({ id: 'apt-1', startMinutes: 600, totalDurationMinutes: 60 });
  const arrivedAtMs = 1_000_000;
  const departedAtMs = arrivedAtMs + 5 * 60_000; // only 5 min

  const res = evaluateGpsTrackingState({
    position: { lat: 41.7082, lng: 44.7659, timestampMs: departedAtMs },
    todayIso: '2026-05-10',
    currentMinutes: 605,
    appointments: [apt1],
    activeCheckIn: {
      appointmentId: 'apt-1',
      clientName: apt1.clientName,
      district: apt1.district,
      arrivedAtMs,
      distanceMeters: 20,
    },
    dismissedDelayIds: new Set(),
    alreadyAutoCompletedIds: new Set(),
  });

  assert.equal(res.autoCompleteAppointment, null);
  assert.equal(res.nextCheckIn, null);
});

test('evaluateGpsTrackingState does NOT auto-complete on a drive-by even past scheduled end time', () => {
  const apt1 = makeApt({ id: 'apt-1', startMinutes: 600, totalDurationMinutes: 60 }); // ends 11:00 (660)
  const arrivedAtMs = 1_000_000;
  const departedAtMs = arrivedAtMs + 2 * 60_000; // 2 min drive-by

  const res = evaluateGpsTrackingState({
    position: { lat: 41.7082, lng: 44.7659, timestampMs: departedAtMs },
    todayIso: '2026-05-10',
    currentMinutes: 675, // 11:15 — past scheduled end time
    appointments: [apt1],
    activeCheckIn: {
      appointmentId: 'apt-1',
      clientName: apt1.clientName,
      district: apt1.district,
      arrivedAtMs,
      distanceMeters: 40,
    },
    dismissedDelayIds: new Set(),
    alreadyAutoCompletedIds: new Set(),
  });

  assert.equal(res.autoCompleteAppointment, null);
  assert.equal(res.nextCheckIn, null);
});

test('evaluateGpsTrackingState triggers smart delay alert when still at previous client <= travel + 10m before next visit', () => {
  const apt1 = makeApt({
    id: 'apt-1',
    clientName: 'ნინო ბერიძე',
    district: 'საბურთალო',
    lat: 41.7248,
    lng: 44.7736,
    startMinutes: 600, // 10:00 - 11:00
    totalDurationMinutes: 60,
  });
  const apt2 = makeApt({
    id: 'apt-2',
    clientName: 'მარიამ კალანდაძე',
    district: 'ვაკე',
    lat: 41.7082,
    lng: 44.7659,
    startMinutes: 680, // 11:20
    travelMinutes: 15,
  });

  // At 11:00 (20 min before 11:20), specialist is still at Saburtalo. travel=15 + buffer=10 => threshold 25 min -> triggers!
  const res = evaluateGpsTrackingState({
    position: { lat: 41.7248, lng: 44.7736, timestampMs: 2_000_000 },
    todayIso: '2026-05-10',
    currentMinutes: 660,
    appointments: [apt1, apt2],
    activeCheckIn: {
      appointmentId: 'apt-1',
      clientName: apt1.clientName,
      district: apt1.district,
      arrivedAtMs: 1_000_000,
      distanceMeters: 10,
    },
    dismissedDelayIds: new Set(),
    alreadyAutoCompletedIds: new Set(),
  });

  assert.ok(res.delayAlert);
  assert.equal(res.delayAlert?.appointmentId, 'apt-2');
  assert.equal(res.delayAlert?.clientName, 'მარიამ კალანდაძე');
  assert.equal(res.delayAlert?.district, 'ვაკე');
  assert.equal(res.delayAlert?.minutesUntilStart, 20);
});

test('evaluateGpsTrackingState suppresses delay alert if dismissed or already near next client', () => {
  const apt2 = makeApt({
    id: 'apt-2',
    clientName: 'მარიამ კალანდაძე',
    district: 'ვაკე',
    lat: 41.7082,
    lng: 44.7659,
    startMinutes: 680,
    travelMinutes: 15,
  });

  // Dismissed
  const resDismissed = evaluateGpsTrackingState({
    position: { lat: 41.7248, lng: 44.7736, timestampMs: 2_000_000 },
    todayIso: '2026-05-10',
    currentMinutes: 665,
    appointments: [apt2],
    activeCheckIn: null,
    dismissedDelayIds: new Set(['apt-2']),
    alreadyAutoCompletedIds: new Set(),
  });
  assert.equal(resDismissed.delayAlert, null);

  // Already arrived at Vake
  const resArrived = evaluateGpsTrackingState({
    position: { lat: 41.7082, lng: 44.7659, timestampMs: 2_000_000 },
    todayIso: '2026-05-10',
    currentMinutes: 665,
    appointments: [apt2],
    activeCheckIn: null,
    dismissedDelayIds: new Set(),
    alreadyAutoCompletedIds: new Set(),
  });
  assert.equal(resArrived.delayAlert, null);
  assert.equal(resArrived.nextCheckIn?.appointmentId, 'apt-2');
});
